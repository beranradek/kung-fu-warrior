import * as THREE from 'three/webgpu';
import { color, float, max, mix, normalize, positionLocal, smoothstep, texture, uniform, vec2, vec3 } from 'three/tsl';
import { keepOutOfSurfaceBuffers } from '../../../engine/view/index.ts';
import type { EnvironmentDef, SkyDef } from '../../sim/index.ts';
import { lcg, noiseTexture, viewClock } from './noise.ts';

const RADIUS = 200;
const STARS = 420;

/**
 * Sky dome around the camera: gradient, sun or moon with its glow, moving clouds that the sun lights from its side,
 * stars and a flock of birds. Fog does not change it. Without `heaven` it is the gradient only.
 */
export class Sky {
  readonly object = new THREE.Group();
  private readonly birds: Birds | undefined;

  constructor(env: EnvironmentDef) {
    const heaven = env.heaven;
    this.object.add(createDome(env, heaven));
    if (heaven?.stars) this.object.add(createStars(heaven.stars));
    if (heaven?.birds) {
      this.birds = new Birds(heaven.birds);
      this.object.add(this.birds.object);
    }
  }

  /** The sky is endless: it goes along with the camera. The birds stay above the level. */
  update(camera: THREE.Vector3, time: number): void {
    this.object.position.copy(camera);
    this.birds?.update(camera, time);
  }
}

/** Direction in the world as a shader node (unit length). */
type Direction = THREE.Node<'vec3'>;

/** Colour of the clear sky in a direction, with the glow of the light in the air; the sea and the haze take their colour from it. */
export function skyColor(env: EnvironmentDef, dir: Direction) {
  const height = max(dir.y, 0);
  const { horizon, mid, zenith } = env.sky;
  const sky = mix(mix(color(horizon), color(mid), smoothstep(0, 0.25, height)), color(zenith), smoothstep(0.22, 0.85, height));
  if (!env.heaven) return sky;
  const near = max(dir.dot(sunDirection(env)), 0);
  const light = color(env.key.color);
  const day = env.heaven.body === 'sun';
  return sky.add(light.mul(near.pow(6).mul(day ? 0.16 : 0.03))).add(light.mul(near.pow(90).mul(day ? 0.5 : 0.22)));
}

const sunDirection = (env: EnvironmentDef) => uniform(new THREE.Vector3(...env.key.pos).normalize());

function createDome(env: EnvironmentDef, heaven: SkyDef | undefined): THREE.Mesh {
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthWrite: false });
  const dir = normalize(positionLocal);
  const height = max(dir.y, 0);
  let sky = skyColor(env, dir);
  if (heaven) {
    const sun = sunDirection(env);
    const near = max(dir.dot(sun), 0);
    const light = color(env.key.color);
    const day = heaven.body === 'sun';
    const disc = day ? smoothstep(0.9993, 0.9996, near) : smoothstep(0.99925, 0.9994, near);
    // Dark areas on the moon.
    const spots = texture(noiseTexture(), dir.xy.mul(9)).r;
    const body = day ? light.mul(7) : vec3(1.5, 1.55, 1.7).mul(mix(float(0.62), float(1), smoothstep(0.35, 0.6, spots)));
    sky = mix(sky, body, disc);

    // Clouds on a flat layer above the camera: far clouds near the horizon get close together.
    const flat = dir.xz.div(height.add(0.14));
    const drift = viewClock.mul(0.0016);
    const base = flat.mul(0.11).add(vec2(drift, drift.mul(0.4)));
    const shape = (at: typeof base) => texture(noiseTexture(),
      at).r.mul(0.72).add(texture(noiseTexture(), at.mul(3.1).add(drift)).g.mul(0.28));
    const density = shape(base);
    const low = float(1 - heaven.clouds).mul(0.62).add(0.12);
    const cover = smoothstep(low, low.add(0.26), density);
    // One more sample towards the light: where the cloud gets thinner that way, the light reaches it.
    const towards = shape(base.add(sun.xz.mul(0.02)));
    const lit = smoothstep(-0.05, 0.09, density.sub(towards)).mul(0.65).add(near.pow(5).mul(0.6)).min(1);
    const cloud = mix(color(heaven.cloudShade), color(heaven.cloudLight), lit);
    // They go away into the haze at the horizon.
    sky = mix(sky, cloud, cover.mul(smoothstep(0.015, 0.2, height)).mul(0.9));
  }
  material.colorNode = sky;
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(RADIUS, 48, 24), material);
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  return mesh;
}

function createStars(brightness: number): THREE.Points {
  const rand = lcg(99);
  const position = new Float32Array(STARS * 3);
  const colors = new Float32Array(STARS * 3);
  for (let i = 0; i < STARS; i++) {
    const y = 0.12 + rand() * 0.88;
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    position.set([Math.cos(a) * r * (RADIUS - 5), y * (RADIUS - 5), Math.sin(a) * r * (RADIUS - 5)], i * 3);
    const v = (0.25 + rand() * rand() * 0.75) * brightness;
    colors.set([v, v, v * 1.1], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const material = new THREE.PointsNodeMaterial({
    vertexColors: true, fog: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending,
  });
  keepOutOfSurfaceBuffers(material);
  const points = new THREE.Points(geometry, material);
  points.renderOrder = -1;
  points.frustumCulled = false;
  return points;
}

/** Points of one bird, wing tip to wing tip along X; it flies along -Z. Two triangles per wing and two for the body. */
const BIRD: [number, number, number][] = [
  [0, 0, -0.16], [0, 0, 0.12], [0.45, 1, 0.02], [0.45, 1, 0.02], [0, 0, 0.12], [1, 2.2, 0.16],
  [0, 0, -0.16], [-0.45, 1, 0.02], [0, 0, 0.12], [-0.45, 1, 0.02], [-1, 2.2, 0.16], [0, 0, 0.12],
  [0, 0, -0.5], [0.07, 0, 0], [-0.07, 0, 0], [0, 0, 0.12], [-0.1, 0, 0.42], [0.1, 0, 0.42],
];

/** Flock that flies in wide circles. All birds are one mesh; the wings beat and rest in turn. */
export class Birds {
  readonly object: THREE.Mesh;
  private readonly def: NonNullable<SkyDef['birds']>;
  private readonly position: THREE.BufferAttribute;
  private readonly own: { angle: number; radius: number; height: number; phase: number; size: number }[] = [];

  constructor(def: NonNullable<SkyDef['birds']>) {
    this.def = def;
    const rand = lcg(31);
    for (let i = 0; i < def.count; i++) {
      // Two loose groups on the circle.
      const group = i % 3 === 0 ? 2.4 : 0;
      this.own.push({
        angle: group + (rand() - 0.5) * 0.9, radius: def.radius * (0.85 + rand() * 0.3), height: def.height + (rand() - 0.5) * 9,
        phase: rand() * 6, size: 0.75 + rand() * 0.4,
      });
    }
    const geometry = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(def.count * BIRD.length * 3), 3);
    this.position.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.position);
    this.object = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: def.color, side: THREE.DoubleSide, fog: false }));
    this.object.frustumCulled = false;
  }

  update(camera: THREE.Vector3, time: number): void {
    let n = 0;
    for (const bird of this.own) {
      const a = bird.angle + (time * 7) / this.def.radius;
      const x = Math.cos(a) * bird.radius - camera.x;
      const z = Math.sin(a) * bird.radius - camera.z;
      const y = bird.height + Math.sin(time * 0.4 + bird.phase) * 2;
      // Some wing beats, then a glide.
      const beat = Math.sin(time * 0.7 + bird.phase) > -0.2 ? Math.sin(time * 9 + bird.phase * 3) * 0.32 : 0.12;
      // Direction of the flight, and the lean into the turn.
      const fx = -Math.sin(a);
      const fz = Math.cos(a);
      for (const [px, wing, pz] of BIRD) {
        const s = bird.size;
        const across = px * s * 0.9;
        const up = wing * beat * s + across * 0.18;
        this.position.setXYZ(n++, x - fz * across - fx * pz * s, y + up, z + fx * across - fz * pz * s);
      }
    }
    this.position.needsUpdate = true;
  }
}
