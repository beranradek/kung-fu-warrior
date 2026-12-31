import * as THREE from 'three/webgpu';
import {
  cameraPosition, cameraViewMatrix, color, float, mix, normalize, positionWorld, smoothstep, texture, uv, vec2, vec3,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { keepOutOfSurfaceBuffers } from '../../../engine/view/index.ts';
import type { LevelDef, PondDef } from '../../sim/index.ts';
import { lcg, noiseTexture, paintTexture, viewClock } from './noise.ts';

export interface WaterLook {
  color: number;
  /** Colour where the view is flat over the water: the sky in it. */
  far: number;
  /** 1 = not transparent. */
  opacity: number;
  /** Size of the waves in metres, their speed and their height. */
  scale: number;
  speed: number;
  height: number;
  /** Open sea: it goes over into the colour `far` between these distances, in place of the fog of the level. */
  horizon?: [number, number];
}

/** Water surface: two layers of small waves that move against each other. Level water only (the normal is up). */
export function waterMaterial(look: WaterLook): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.12, metalness: 0.1, transparent: look.opacity < 1 });
  const at = positionWorld.xz.div(look.scale);
  const t = viewClock.mul(look.speed / look.scale);
  const slope = (p: typeof at) => texture(noiseTexture(), p).ba.sub(0.5);
  const waves = slope(at.add(vec2(t, t.mul(0.6)))).add(slope(at.mul(1.7).sub(vec2(t.mul(0.8), t.mul(-0.5)))));
  const distance = positionWorld.sub(cameraPosition).length();
  // Far waves are smaller than a pixel: they get flat, or they flicker.
  const strength = float(look.height).mul(float(1).sub(smoothstep(30, 260, distance).mul(0.85)));
  const normal = normalize(vec3(waves.x.mul(strength), 1, waves.y.mul(strength)));
  material.normalNode = normal.transformDirection(cameraViewMatrix);
  const view = normalize(cameraPosition.sub(positionWorld));
  const grazing = float(1).sub(view.dot(normal).max(0)).pow(4);
  const water = mix(color(look.color), color(look.far), grazing);
  material.colorNode = water;
  if (look.horizon) {
    // The haze is light of the air, not a colour of the water: it is added without shade.
    const haze = smoothstep(look.horizon[0], look.horizon[1], distance);
    material.fog = false;
    // Bright streaks of the wind on far water, where the waves are too small to see.
    const streaks = texture(noiseTexture(), positionWorld.xz.mul(vec2(0.0021, 0.0083)).add(t.mul(0.02))).r;
    material.colorNode = water.mul(mix(float(0.72), float(1.3), streaks)).mul(float(1).sub(haze));
    material.emissiveNode = color(look.far).mul(haze).mul(0.92);
  }
  if (look.opacity < 1) {
    material.opacityNode = mix(float(look.opacity), float(0.9), grazing);
    material.depthWrite = false;
  }
  return material;
}

let streamMap: THREE.CanvasTexture | undefined;

/** Falling water: bright streaks that run along V. */
function streamMaterial(): THREE.MeshBasicNodeMaterial {
  streamMap ??= paintTexture(64, 256, (g) => {
    const rand = lcg(3);
    g.clearRect(0, 0, 64, 256);
    for (let i = 0; i < 150; i++) {
      const x = 6 + rand() * 52;
      const edge = Math.sin((x / 64) * Math.PI);
      g.fillStyle = `rgba(255,255,255,${(0.12 + rand() * 0.4) * edge})`;
      const y = rand() * 256;
      const h = 20 + rand() * 90;
      for (const wrap of [0, -256]) g.fillRect(x, y + wrap, 1 + rand() * 2.5, h);
    }
  });
  streamMap.wrapS = streamMap.wrapT = THREE.RepeatWrapping;
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const flow = texture(streamMap, uv().add(vec2(0, viewClock.mul(1.6))));
  material.colorNode = color(0xb8cfe2).mul(0.75);
  material.opacityNode = flow.a.mul(0.85);
  keepOutOfSurfaceBuffers(material);
  return material;
}

/** Ribbon of water on a throw path from `from` (out along `dir`) down to the height `endY`; two crossed ribbons. */
function stream(from: THREE.Vector3, dir: THREE.Vector3, speed: number, up: number, endY: number, width: number): THREE.BufferGeometry {
  const g = 9.8;
  const time = (up + Math.sqrt(up * up + 2 * g * Math.max(0.01, from.y - endY))) / g;
  const steps = 12;
  const position: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  const side = new THREE.Vector3(-dir.z, 0, dir.x);
  for (const across of [side, dir]) {
    const base = position.length / 3;
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * time;
      const x = from.x + dir.x * speed * t;
      const y = from.y + up * t - (g * t * t) / 2;
      const z = from.z + dir.z * speed * t;
      const w = (width * (0.7 + (i / steps) * 0.9)) / 2;
      for (const s of [-1, 1]) {
        position.push(x + across.x * w * s, y, z + across.z * w * s);
        uvs.push(s < 0 ? 0 : 1, -(t * 1.4));
      }
      if (i < steps) index.push(base + i * 2, base + i * 2 + 1, base + i * 2 + 2, base + i * 2 + 1, base + i * 2 + 3, base + i * 2 + 2);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  out.setIndex(index);
  return out;
}

/** Measures of the model `dragon-fountain`, as parts of its height. */
const FOUNTAIN = {
  basin: { y: 0.236, r: 0.385 }, lower: { y: 0.583, r: 0.205 }, upper: { y: 0.79, r: 0.163 },
  /** The two dragon heads look along +X and -X. */
  mouth: { y: 0.645, r: 0.255 },
};

/** Rings on the water where a stream comes down: they grow and fade. */
function rippleMaterial(): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const d = uv().sub(0.5).length().mul(2);
  const ring = (delay: number) => {
    const age = viewClock.mul(0.9).add(delay).fract();
    return smoothstep(0.1, 0, d.sub(age).abs()).mul(float(1).sub(age));
  };
  material.colorNode = color(0xb4cbdc).mul(0.5);
  material.opacityNode = ring(0).add(ring(0.5)).mul(0.4).mul(smoothstep(1, 0.8, d));
  keepOutOfSurfaceBuffers(material);
  return material;
}

/** Water of the fountain: three water levels, jets from the dragon mouths, thin streams over the rims, rings and drops. */
function createFountain(height: number): THREE.Group {
  const group = new THREE.Group();
  const at = (r: number, a: number, y: number): THREE.Vector3 => new THREE.Vector3(Math.cos(a) * r * height, y * height,
    Math.sin(a) * r * height);
  const discs = [FOUNTAIN.basin, FOUNTAIN.lower, FOUNTAIN.upper].map(({ y, r }) => (
    new THREE.CircleGeometry(r * height, 40).rotateX(-Math.PI / 2).translate(0, y * height, 0)));
  const surface = new THREE.Mesh(mergeGeometries(discs)!, waterMaterial({
    color: 0x1c4650, far: 0x8fb2c8, opacity: 0.72, scale: 1.4, speed: 0.12, height: 0.8,
  }));
  surface.receiveShadow = true;
  const streams: THREE.BufferGeometry[] = [];
  const rings: THREE.BufferGeometry[] = [];
  const pour = (r: number, a: number, y: number, speed: number, up: number, endY: number, width: number): void => {
    const from = at(r, a, y);
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    streams.push(stream(from, dir, speed, up, endY * height, width));
    const time = (up + Math.sqrt(up * up + 19.6 * (from.y - endY * height))) / 9.8;
    const size = 0.16 + width * 1.6;
    rings.push(new THREE.PlaneGeometry(size * 2, size * 2).rotateX(-Math.PI / 2)
      .translate(from.x + dir.x * speed * time, endY * height + 0.012, from.z + dir.z * speed * time));
  };
  for (const a of [0, Math.PI]) pour(FOUNTAIN.mouth.r, a, FOUNTAIN.mouth.y, 0.55, 0.5, FOUNTAIN.basin.y, 0.1);
  for (let i = 0; i < 8; i++) pour(0.178, (i / 8) * Math.PI * 2 + 0.2, 0.795, 0.05, 0, FOUNTAIN.lower.y, 0.09);
  for (const a of [0.7, 1.57, 2.44, 3.84, 4.71, 5.58]) pour(0.228, a, 0.592, 0.16, 0, FOUNTAIN.basin.y, 0.12);
  // Low jets from the lotus bud.
  for (let i = 0; i < 6; i++) pour(0.03, (i / 6) * Math.PI * 2, 0.97, 0.42, 1.1, FOUNTAIN.upper.y, 0.05);
  const falling = new THREE.Mesh(mergeGeometries(streams)!, streamMaterial());
  falling.renderOrder = 3;
  const ripples = new THREE.Mesh(mergeGeometries(rings)!, rippleMaterial());
  ripples.renderOrder = 2;
  group.add(surface, falling, ripples);
  return group;
}

const KOI_PATTERNS: [number, number, number][] = [[0xf4efe6, 0xe2491c, 0.5], [0xf08a24, 0xfff2dc, 0.25], [0xf4efe6, 0x23232a, 0.35],
  [0xe8b030, 0xf0651c, 0.4]];
const KOI_LENGTH = 0.42;

/** Body of a koi, nose along -Z, with tail and fins. The vertex colours give the spots. */
function koiGeometry(pattern: [number, number, number], seed: number): THREE.BufferGeometry {
  const rand = lcg(seed);
  const body = new THREE.SphereGeometry(0.5, 10, 14);
  body.rotateX(Math.PI / 2);
  const p = body.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    // Round head, thin tail.
    const k = z < 0 ? 1 : 1 - z * 1.35;
    p.setXYZ(i, p.getX(i) * 0.3 * k, p.getY(i) * 0.3 * k, z);
  }
  const fin = (points: number[]): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    g.computeVertexNormals();
    return g;
  };
  const parts = [
    body.toNonIndexed(),
    fin([0, 0, 0.42, 0, 0.13, 0.78, 0, 0, 0.62, 0, 0, 0.42, 0, 0, 0.62, 0, -0.12, 0.76]),
    fin([0, 0.13, -0.15, 0, 0.25, 0.08, 0, 0.09, 0.2]),
    fin([0.12, -0.04, -0.2, 0.32, -0.08, 0.02, 0.1, -0.05, 0.0]), fin([-0.12, -0.04, -0.2, -0.1, -0.05, 0.0, -0.32, -0.08, 0.02]),
  ];
  for (const g of parts) g.deleteAttribute('uv');
  const merged = mergeGeometries(parts)!;
  const spots = Array.from({ length: 5 }, () => [(rand() - 0.5) * 0.3, rand() - 0.55] as const);
  const base = new THREE.Color(pattern[0]);
  const spot = new THREE.Color(pattern[1]);
  const q = merged.getAttribute('position');
  const colors = new Float32Array(q.count * 3);
  for (let i = 0; i < q.count; i++) {
    const marked = spots.some(([x, z]) => Math.hypot((q.getX(i) - x) * 1.4, q.getZ(i) - z) < pattern[2] * 0.42) && q.getY(i) > -0.04;
    (marked ? spot : base).toArray(colors, i * 3);
  }
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.scale(KOI_LENGTH, KOI_LENGTH, KOI_LENGTH);
  return merged;
}

interface Koi {
  mesh: THREE.Mesh;
  /** Slow closed path: two circles with different speeds. */
  a: number;
  b: number;
  speed: number;
  rx: number;
  rz: number;
  phase: number;
  depth: number;
}

/** Shallow ornamental pond: clear water, koi that swim in slow curves, lily pads with some flowers. */
class Pond {
  readonly object = new THREE.Group();
  private readonly koi: Koi[] = [];
  private readonly next = { x: 0, z: 0 };
  private readonly now = { x: 0, z: 0 };

  constructor(def: PondDef, geometries: THREE.BufferGeometry[], koiMaterial: THREE.Material) {
    const [sx, sz] = def.size;
    const rand = lcg(Math.round(def.pos[0] * 7 + def.pos[2] * 13) + 101);
    this.object.position.set(...def.pos);
    const surface = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz).rotateX(-Math.PI / 2), waterMaterial({
      color: 0x174a44, far: 0x9fbcc4, opacity: 0.34, scale: 3.4, speed: 0.07, height: 0.34,
    }));
    surface.receiveShadow = true;
    surface.renderOrder = 1;
    this.object.add(surface);
    for (let i = 0; i < def.koi; i++) {
      const mesh = new THREE.Mesh(geometries[i % geometries.length]!, koiMaterial);
      mesh.scale.setScalar(0.75 + rand() * 0.5);
      this.object.add(mesh);
      this.koi.push({
        mesh, a: 0.25 + rand() * 0.2, b: 0.6 + rand() * 0.5, speed: (rand() < 0.5 ? -1 : 1) * (0.28 + rand() * 0.2),
        rx: sx / 2 - 0.7, rz: sz / 2 - 0.7, phase: rand() * 40, depth: Math.max(0.09, def.depth * (0.3 + rand() * 0.3)),
      });
    }
    this.addLilies(def, rand);
  }

  private addLilies(def: PondDef, rand: () => number): void {
    if (def.lilies <= 0) return;
    const pad = new THREE.CircleGeometry(1, 18, 0.22, Math.PI * 2 - 0.44).rotateX(-Math.PI / 2);
    const pads = new THREE.InstancedMesh(pad,
      new THREE.MeshStandardMaterial({ color: 0x4f8a3a, roughness: 0.55, side: THREE.DoubleSide }), def.lilies);
    const petals: THREE.BufferGeometry[] = [];
    for (const [count, tilt, size] of [[8, 0.35, 0.12], [6, 0.8, 0.1], [4, 1.2, 0.07]] as const) {
      for (let i = 0; i < count; i++) {
        const g = new THREE.SphereGeometry(1, 6, 4).scale(size * 0.36, size * 0.1, size).translate(0, 0, size * 0.9);
        petals.push(g.rotateX(-tilt).rotateY((i / count) * Math.PI * 2 + tilt));
      }
    }
    const flowerCount = Math.ceil(def.lilies / 4);
    const flowers = new THREE.InstancedMesh(mergeGeometries(petals)!, new THREE.MeshStandardMaterial({
      color: 0xf7b6cf, roughness: 0.6, emissive: 0x6a2a40, emissiveIntensity: 0.5,
    }), flowerCount);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const tint = new THREE.Color();
    // The pads lie in some groups near the edge.
    const groups = Array.from({ length: Math.max(2, Math.round(def.lilies / 7)) }, () => {
      const a = rand() * Math.PI * 2;
      return [Math.cos(a) * (def.size[0] / 2 - 1.1), Math.sin(a) * (def.size[1] / 2 - 1.1)] as const;
    });
    for (let i = 0; i < def.lilies; i++) {
      const [gx, gz] = groups[i % groups.length]!;
      const limit = (v: number, half: number): number => Math.max(-half + 0.35, Math.min(half - 0.35, v));
      const x = limit(gx + (rand() - 0.5) * 2.4, def.size[0] / 2);
      const z = limit(gz + (rand() - 0.5) * 2.4, def.size[1] / 2);
      const size = 0.17 + rand() * 0.16;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6.28);
      const at = new THREE.Vector3(x, 0.012 + i * 0.0006, z);
      pads.setMatrixAt(i, m.compose(at, q, new THREE.Vector3(size, 1, size)));
      pads.setColorAt(i, tint.setHSL(0.27 + rand() * 0.06, 0.45, 0.42 + rand() * 0.2));
      if (i < flowerCount) flowers.setMatrixAt(i, m.compose(at.setY(0.05), q, new THREE.Vector3(1, 1, 1)));
    }
    pads.receiveShadow = true;
    pads.renderOrder = flowers.renderOrder = 2;
    this.object.add(pads, flowers);
  }

  private place(k: Koi, time: number, out: { x: number; z: number }): void {
    const t = time * k.speed + k.phase;
    out.x = (Math.sin(t) * (1 - k.a) + Math.sin(t * 2.3 + k.b) * k.a) * k.rx;
    out.z = (Math.cos(t * 0.83 + k.b) * (1 - k.a) + Math.cos(t * 1.9) * k.a) * k.rz;
  }

  update(time: number): void {
    for (const k of this.koi) {
      this.place(k, time, this.now);
      this.place(k, time + 0.05, this.next);
      const yaw = Math.atan2(this.now.x - this.next.x, this.now.z - this.next.z);
      k.mesh.position.set(this.now.x, -k.depth, this.now.z);
      // The body swings with the strokes of the tail.
      k.mesh.rotation.set(0, yaw + Math.sin(time * 6 + k.phase) * 0.13, Math.sin(time * 6 + k.phase) * 0.06);
    }
  }
}

/** All ornamental water of a level. */
export class Waters {
  readonly object = new THREE.Group();
  private readonly ponds: Pond[] = [];

  constructor(level: LevelDef) {
    for (const f of level.fountains ?? []) {
      const fountain = createFountain(f.height);
      fountain.position.set(...f.pos);
      fountain.rotation.y = f.yaw ?? 0;
      this.object.add(fountain);
    }
    if (!level.ponds?.length) return;
    const geometries = KOI_PATTERNS.map((pattern, i) => koiGeometry(pattern, i + 5));
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, side: THREE.DoubleSide });
    for (const def of level.ponds) {
      const pond = new Pond(def, geometries, material);
      this.ponds.push(pond);
      this.object.add(pond.object);
    }
  }

  update(time: number): void {
    for (const pond of this.ponds) pond.update(time);
  }
}
