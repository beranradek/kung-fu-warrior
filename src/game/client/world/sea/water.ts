import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, cameraViewMatrix, color, float, max, mix, normalize, positionLocal, positionWorld, sin, smoothstep, texture,
  uniform, vec2, vec3,
} from 'three/tsl';
import type { EnvironmentDef, SeaDef } from '../../../sim/index.ts';
import { noiseTexture, viewClock } from '../noise.ts';
import { skyColor } from '../sky.ts';
import { daylight, dull, inHaze } from './air.ts';
import { depthAt, depthMap, MAX_DEPTH, REACH, WATER } from './seabed.ts';

type Float = THREE.Node<'float'>;
type Vec2 = THREE.Node<'vec2'>;

/** How much work the water is: `high` has clouds in it and fine foam, `low` has no small waves. */
export type SeaDetail = 'low' | 'medium' | 'high';

/** Long waves from the open sea: direction, length and height (metres), speed (metres per second). */
const SWELL = [
  { dir: [0.94, 0.34], length: 41, height: 0.3, speed: 6.2 },
  { dir: [0.99, -0.12], length: 23, height: 0.17, speed: 4.8 },
  { dir: [0.72, 0.69], length: 13, height: 0.085, speed: 3.7 },
] as const;
/** The water comes up a beach and goes back by this height, each `LAP_SECONDS`. */
const LAP = 0.045;
const LAP_SECONDS = 7;
/** End of the surface. From the highest place of the game it is less than one degree below the real horizon. */
const END = 4600;
const MAP_SIZE = 384;

/** Rings around the rock, close together near it. */
function surface(def: SeaDef): THREE.BufferGeometry {
  const around = 96;
  const radii = Array.from({ length: 62 }, (_, i) => (i < 40 ? i * 5 : 200 * (END / 200) ** ((i - 39) / 22)));
  const position: number[] = [];
  const depth: number[] = [];
  const index: number[] = [];
  radii.forEach((r, ring) => {
    for (let k = 0; k <= around; k++) {
      const a = (k / around) * Math.PI * 2;
      const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
      position.push(x, 0, z);
      depth.push(depthAt(def, x, z));
      if (ring === 0 || k === around) continue;
      const i = ring * (around + 1) + k;
      const below = i - around - 1;
      index.push(below, below + 1, i, i, below + 1, i + 1);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('depth', new THREE.Float32BufferAttribute(depth, 1));
  g.setIndex(index);
  return g;
}

const phaseOf = (wave: (typeof SWELL)[number], at: Vec2) => (
  at.dot(vec2(...wave.dir)).sub(viewClock.mul(wave.speed)).mul((Math.PI * 2) / wave.length));

/** Surface of the sea with its own light model: no lamps and no shadows reach it, so it costs less than a lit material. */
function seaMaterial(env: EnvironmentDef, map: THREE.Texture, detail: SeaDetail): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({ fog: false });
  const noise = noiseTexture();
  const slope = (p: Vec2) => texture(noise, p).ba.sub(0.5);
  const light = daylight(env);
  const sun = uniform(light.dir);
  const t = viewClock;

  // The swell lifts the surface where there is water below it, and the beach gets its slow coming and going.
  const ground = attribute<'float'>('depth', 'float');
  const place = positionLocal.xz;
  const near = float(1).sub(smoothstep(120, 260, place.length()));
  let lift: Float = sin(t.mul((Math.PI * 2) / LAP_SECONDS).add(place.x.mul(0.02))).mul(LAP);
  for (const wave of SWELL) lift = lift.add(sin(phaseOf(wave, place)).mul(wave.height / 2).mul(smoothstep(0.5, 5, ground)).mul(near));
  material.positionNode = positionLocal.add(vec3(0, lift, 0));

  const at = positionWorld.xz;
  const way = cameraPosition.sub(positionWorld);
  const distance = way.length();
  const view = normalize(way);
  const root = texture(map, at.div(2 * REACH).add(0.5)).r;
  // Outside of the map all water is deep.
  const edge = smoothstep(REACH - 60, REACH - 5, max(at.x.abs(), at.y.abs()));
  const depth = mix(root.mul(root).mul(MAX_DEPTH), float(MAX_DEPTH), edge);
  const open = smoothstep(0.2, 3.5, depth);

  // Slope of the surface: swell, waves of the wind, and small ripples near the eye.
  let tilt: Vec2 = vec2(0, 0);
  for (const wave of SWELL) {
    const steep = (wave.height / 2) * ((Math.PI * 2) / wave.length);
    tilt = tilt.add(vec2(...wave.dir).mul(phaseOf(wave, at).cos().mul(steep)));
  }
  tilt = tilt.mul(open).mul(float(1).sub(smoothstep(500, 2200, distance).mul(0.7)));
  const wind = slope(at.div(31).sub(vec2(t.mul(0.05), t.mul(0.018)))).mul(float(0.34).mul(open.mul(0.75).add(0.25)));
  tilt = tilt.add(wind.mul(float(1).sub(smoothstep(300, 2000, distance).mul(0.6))));
  if (detail !== 'low') {
    let fine: Vec2 = slope(at.div(5.1).sub(vec2(t.mul(0.11), t.mul(-0.03))));
    if (detail === 'high') fine = fine.add(slope(at.div(3.7).add(vec2(t.mul(0.07), t.mul(0.12)))));
    else fine = fine.mul(1.4);
    tilt = tilt.add(fine.mul(float(0.3).mul(float(1).sub(smoothstep(40, 420, distance).mul(0.85)))));
  }
  const normal = normalize(vec3(tilt.x.negate(), 1, tilt.y.negate()));

  // Light that comes out of the water: sand through shallow water, green over the banks, dark blue where it is deep.
  const day = light.air.clone().add(light.sun.clone().multiplyScalar(Math.max(0.25, light.dir.y)));
  const shallow = mix(color(0x8d8264), color(0x4a8a7e), smoothstep(0.02, 1.3, depth));
  const body = mix(shallow, color(0x0b3a52), smoothstep(0.6, 6.5, depth));
  // Back light in the crests of the waves.
  const crest = smoothstep(0.02, 0.2, tilt.dot(vec2(light.dir.x, light.dir.z)).negate()).mul(open);
  const inner = mix(body, color(0x2f9a8e), crest.mul(0.35)).mul(vec3(day.r, day.g, day.b)).mul(0.8);

  // Mirror of the sky. Far away one pixel has many waves, which show more of the high sky: the mirror gets weaker there.
  const ray = view.negate().reflect(normal);
  const up = normalize(vec3(ray.x, ray.y.abs().add(smoothstep(60, 900, distance).mul(0.12)), ray.z));
  let sky: THREE.Node<'vec3'> = skyColor(env, up);
  if (detail === 'high' && env.heaven) {
    const flat = up.xz.div(up.y.add(0.14)).mul(0.11);
    const cloud = texture(noise, flat).r.mul(0.72).add(texture(noise, flat.mul(3.1)).g.mul(0.28));
    const low = (1 - env.heaven.clouds) * 0.62 + 0.12;
    sky = mix(sky, color(env.heaven.cloudLight), smoothstep(low, low + 0.26, cloud).mul(0.55).mul(smoothstep(0.02, 0.2, up.y)));
  }
  const mirror = float(1).sub(view.dot(normal).clamp(0, 1)).pow(5).mul(0.84).add(0.03);
  let lit: THREE.Node<'vec3'> = mix(inner, sky, mirror);

  // Path of the sun: a wide soft shine and sparks on the small waves.
  const sparkle = max(up.dot(sun), 0);
  const sunlight = color(env.key.color).mul(env.key.intensity / 3);
  lit = lit.add(sunlight.mul(sparkle.pow(26).mul(0.34).add(sparkle.pow(420).mul(7))).mul(mirror.mul(1.6).add(0.12)));

  // Foam: a wet edge, lines that run to the shore, and white caps on the open sea.
  const grain = texture(noise, at.div(detail === 'high' ? 4.3 : 7).add(t.mul(0.004)));
  const loose = texture(noise, at.div(63).sub(vec2(t.mul(0.021), t.mul(0.006))));
  // The caps need noises that do not repeat together, and they stand on the crests: across the wind, long and thin.
  const along = vec2(at.x.mul(0.94).add(at.y.mul(0.34)), at.y.mul(0.94).sub(at.x.mul(0.34)));
  const breaks = texture(noise, along.div(vec2(17, 47)).sub(vec2(t.mul(0.07), 0)));
  const run = sin(depth.mul(5.2).add(t.mul(0.85)).add(loose.r.mul(9)));
  const wash = loose.g.mul(0.07).add(0.03);
  const shore = float(1).sub(smoothstep(wash.mul(0.4), wash, depth)).mul(0.9)
    .add(smoothstep(0.72, 1, run).mul(float(1).sub(smoothstep(0.2, 1.7, depth))).mul(smoothstep(0.35, 0.6, breaks.r)).mul(0.75));
  const caps = smoothstep(0.85, 0.97, breaks.g.add(loose.a.sub(0.5).mul(0.9))).mul(smoothstep(0.42, 0.68, grain.g))
    .mul(smoothstep(2.5, 6, depth)).mul(float(1).sub(smoothstep(350, 1100, distance))).mul(0.5);
  let foam: Float = shore.mul(smoothstep(0.42, 0.66, grain.r)).add(caps);
  if (detail === 'high') foam = foam.mul(smoothstep(0.15, 0.5, texture(noise, at.div(1.3)).r).mul(0.5).add(0.6));
  lit = mix(lit, vec3(day.r, day.g, day.b).mul(0.82), foam.min(0.92));

  material.colorNode = inHaze(env, lit);
  dull(material, normal.transformDirection(cameraViewMatrix));
  return material;
}

/** The water around the rock. */
export class SeaWater {
  readonly mesh: THREE.Mesh;
  private readonly env: EnvironmentDef;
  private readonly map: THREE.DataTexture;
  private detail: SeaDetail;

  constructor(def: SeaDef, env: EnvironmentDef, detail: SeaDetail) {
    this.env = env;
    this.detail = detail;
    this.map = new THREE.DataTexture(depthMap(def, MAP_SIZE), MAP_SIZE, MAP_SIZE, THREE.RedFormat);
    this.map.magFilter = this.map.minFilter = THREE.LinearFilter;
    this.map.needsUpdate = true;
    this.mesh = new THREE.Mesh(surface(def), seaMaterial(env, this.map, detail));
    this.mesh.position.y = def.y + WATER;
    this.mesh.name = 'sea';
    this.mesh.frustumCulled = false;
  }

  setDetail(detail: SeaDetail): void {
    if (detail === this.detail) return;
    this.detail = detail;
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.material = seaMaterial(this.env, this.map, detail);
  }
}
