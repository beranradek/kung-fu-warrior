import * as THREE from 'three/webgpu';
import {
  color, float, materialColor, materialRoughness, mix, normalMap, normalWorld, positionWorld, smoothstep, texture, uv, vec2, vec3,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { stairsBoxes, stairsShape } from '../sim/index.ts';
import type { BoxDef, DecorDef, LevelDef } from '../sim/index.ts';
import { getRelief, getTexture, TILE_METRES } from './textures.ts';
import { noiseTexture } from './world/noise.ts';
import { waterMaterial } from './world/water.ts';

const matrix = new THREE.Matrix4();
const quat = new THREE.Quaternion();
const euler = new THREE.Euler();
const ONE = new THREE.Vector3(1, 1, 1);

function paint(geometry: THREE.BufferGeometry, hex: number): void {
  const color = new THREE.Color(hex);
  const count = geometry.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) color.toArray(colors, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function place(geometry: THREE.BufferGeometry, pos: readonly number[], yaw = 0, roll = 0, pitch = 0): void {
  quat.setFromEuler(euler.set(pitch, yaw, roll, 'YXZ'));
  geometry.applyMatrix4(matrix.compose(new THREE.Vector3(pos[0], pos[1], pos[2]), quat, ONE));
}

/**
 * Box with UVs in metres: a texture keeps the same scale on all boxes, whatever their size.
 * `tile` is the size of one texture repeat in metres.
 */
function boxGeometry(def: BoxDef, tile: number): THREE.BufferGeometry {
  const [sx, sy, sz] = def.size;
  const g = new THREE.BoxGeometry(sx, sy, sz);
  boxUv(g, def.pos, tile);
  paint(g, def.color);
  place(g, def.pos, def.yaw, 0, def.pitch);
  return g;
}

function boxUv(g: THREE.BufferGeometry, pos: readonly number[], tile: number): void {
  const position = g.getAttribute('position');
  const normal = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
  const [px, py, pz] = pos as [number, number, number];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) + px;
    const y = position.getY(i) + py;
    const z = position.getZ(i) + pz;
    if (Math.abs(normal.getY(i)) > 0.5) uv.setXY(i, x / tile, z / tile);
    else if (Math.abs(normal.getX(i)) > 0.5) uv.setXY(i, z / tile, y / tile);
    else uv.setXY(i, x / tile, y / tile);
  }
}

/** Number of sides of a round shape: large ones need more to look round. */
const roundness = (width: number): number => Math.min(56, Math.max(14, Math.round(width * 4)));

function decorGeometry(def: DecorDef): THREE.BufferGeometry {
  const [sx, sy, sz] = def.size;
  let g: THREE.BufferGeometry;
  switch (def.shape) {
    case 'cylinder': g = new THREE.CylinderGeometry(0.5, 0.5, 1, roundness(sx)); break;
    case 'cone': g = new THREE.ConeGeometry(0.5, 1, def.material === 'backdrop' ? 14 : roundness(sx)); break;
    case 'sphere': g = new THREE.IcosahedronGeometry(0.5, def.material === 'glow' ? 2 : 1); break;
    default: {
      const g = new THREE.BoxGeometry(sx, sy, sz);
      boxUv(g, def.pos, TILE_METRES[def.material ?? ''] ?? 2);
      paint(g, def.color);
      place(g, def.pos, def.yaw, def.roll, def.pitch);
      return g;
    }
  }
  // Texture scale in metres, as for boxes: around the shape and along its height.
  if (def.shape !== 'sphere') {
    const tile = TILE_METRES[def.material ?? ''] ?? 2;
    const uv = g.getAttribute('uv');
    const around = Math.max(1, Math.round((Math.PI * (sx + sz)) / 2 / tile));
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * around, (uv.getY(i) * sy) / tile);
  }
  // Icosahedron geometry has no index; the merge needs all parts in the same form.
  if (g.index) g = g.toNonIndexed();
  g.scale(sx, sy, sz);
  if (def.shape === 'cylinder') {
    // The flat ends get the texture from above, in metres, as the top of a box.
    const tile = TILE_METRES[def.material ?? ''] ?? 2;
    const [position, normal, uv] = [g.getAttribute('position'), g.getAttribute('normal'), g.getAttribute('uv')];
    for (let i = 0; i < position.count; i++) {
      if (Math.abs(normal.getY(i)) > 0.9) uv.setXY(i, (position.getX(i) + def.pos[0]) / tile, (position.getZ(i) + def.pos[2]) / tile);
    }
  }
  paint(g, def.color);
  place(g, def.pos, def.yaw, def.roll, def.pitch);
  return g;
}

/** Masonry of the walls that the level calls `granite`. A wall keeps one kind; the kinds change from building to building. */
const MASONRY = ['granite', 'rubble', 'granite', 'ashlar'];

function masonry(def: BoxDef): string {
  const [sx, , sz] = def.size;
  // Small stones (steps, sills, merlons) are cut stones in all buildings.
  if (Math.max(...def.size) < 2.5) return 'granite';
  const yaw = def.yaw ?? 0;
  // Parts of one wall (at the two sides of a gate and above it) are in one plane: its distance from the origin is the key.
  const [x, , z] = def.pos;
  const acrossWall = sx < sz ? x * Math.cos(yaw) - z * Math.sin(yaw) : z;
  const plane = Math.min(sx, sz) < 3 ? acrossWall : x + z;
  const key = Math.round(plane / 5) * 3 + Math.round(yaw * 2) + (def.color % 7);
  return MASONRY[((key % MASONRY.length) + MASONRY.length) % MASONRY.length]!;
}

/** How strong age shows on a material: dark streaks below edges, stains, moss. 0 = no change. */
const AGE: Record<string, number> = {
  granite: 1, rubble: 1, ashlar: 0.9, stone: 0.9, plaster: 0.6, timber: 0.45, slate: 0.7, roof: 0.6, cobble: 0.7, ground: 0.6, boulder: 0.9,
};
const MOSSY = new Set(['granite', 'rubble', 'ashlar', 'stone', 'cobble', 'slate', 'roof', 'ground', 'boulder']);

/**
 * Changes the colour over metres, so that the repeat of the texture does not show: stains, streaks of rain water on walls,
 * moss on some places. All from one noise texture in world space.
 */
function weathered(material: THREE.MeshStandardNodeMaterial, name: string, wetness: number): void {
  const age = AGE[name];
  if (age === undefined) return;
  const p = positionWorld;
  const flat = smoothstep(0.5, 0.8, normalWorld.y);
  const wall = vec2(p.x.add(p.z.mul(0.83)), p.y);
  const wide = texture(noiseTexture(), mix(wall.mul(vec2(0.045, 0.06)), p.xz.mul(0.05), flat)).r;
  const fine = texture(noiseTexture(), mix(wall.mul(vec2(0.21, 0.018)), p.xz.mul(0.23), flat)).g;
  const stain = mix(float(1 - 0.42 * age), float(1 + 0.16 * age), smoothstep(0.25, 0.75, wide.mul(0.6).add(fine.mul(0.4))));
  const base = materialColor.mul(stain);
  if (!MOSSY.has(name)) {
    material.colorNode = base;
    return;
  }
  const grows = smoothstep(0.6, 0.78, wide.mul(0.55).add(fine.mul(0.45)).add(flat.mul(0.02))).mul(0.5 + wetness * 0.3);
  material.colorNode = mix(base, color(name === 'slate' || name === 'roof' ? 0x9aa86a : 0x7f9552).mul(materialColor.g), grows);
}

const STONE_LIKE = new Set(['ground', 'stone', 'granite', 'rubble', 'ashlar', 'cobble', 'sand']);
/** Size of the puddles against the paving. */
const PUDDLE_SCALE = 0.23;

/**
 * Normal and roughness of a material from its relief texture (one read per pixel). On wet ground the puddles are smooth, and
 * the water in them fills the joints: the normal is flat there.
 */
export function embossed(material: THREE.MeshStandardNodeMaterial, name: string, wetness: number): void {
  const map = getRelief(name);
  if (!map) return;
  const relief = texture(map);
  const slope = relief.rg.mul(2).sub(1);
  let rough = relief.b.mul(255 / 128);
  let shown = slope;
  if (name === 'ground' && wetness > 0) {
    const puddle = texture(getTexture('puddles')!, uv().mul(PUDDLE_SCALE)).g;
    shown = slope.mul(smoothstep(0.08, 0.45, puddle));
    rough = mix(1, rough, smoothstep(0.08, 0.45, puddle)).mul(puddle);
  }
  const up = float(1).sub(shown.dot(shown)).max(0.04).sqrt();
  material.normalNode = normalMap(vec3(shown, up).mul(0.5).add(0.5));
  material.roughnessNode = materialRoughness.mul(rough).clamp(0.04, 1);
}

/** `wetness` 0..1 makes surfaces smoother; the ground also gets puddles. Glow materials are brighter than white so they bloom. */
function materialFor(name: string, wetness: number, sky: number): THREE.Material {
  if (name === 'glow') {
    const glow = new THREE.MeshBasicMaterial({ vertexColors: true });
    glow.color.setScalar(3.2);
    return glow;
  }
  if (name === 'sea') {
    // The bay: long slow waves; far away it takes the colour of the sky at the horizon.
    return waterMaterial({ color: 0x1f5a78, far: sky, opacity: 1, scale: 9, speed: 0.55, height: 1.0, horizon: [500, 1500] });
  }
  const matte = name === 'foliage' || name === 'backdrop' || name === 'grass';
  const dry = name === 'roof' || name === 'slate' ? 0.6 : matte ? 1 : 0.9;
  const soak = STONE_LIKE.has(name) ? 0.75 : name === 'roof' || name === 'slate' || name === 'wood' || name === 'door' ? 0.55 : 0.2;
  const roughness = matte ? 1 : dry * (1 - wetness * soak);
  const material = new THREE.MeshStandardNodeMaterial({
    vertexColors: true, map: getTexture(name) ?? null, roughness, flatShading: name === 'foliage' || name === 'boulder',
  });
  weathered(material, name, wetness);
  embossed(material, name, wetness);
  if (name === 'paper' || name === 'glass') {
    // Paper screens are lit from behind.
    material.emissive.setHex(0xffb870);
    material.emissiveMap = getTexture(name) ?? null;
    material.emissiveIntensity = name === 'glass' ? 0.9 : 1.6;
  }
  if (name === 'ground' && wetness > 0) material.roughness = 1 - wetness * 0.55;
  return material;
}

export interface StaticLevelMesh {
  meshes: THREE.Mesh[];
  /** Lit materials, for the wireframe debug layer. */
  materials: THREE.Material[];
}

/**
 * Static batching: all static boxes and decoration of one material become one mesh, so the level costs one draw call per material.
 * Far-away decoration (`backdrop`) is kept apart because it must not cast or receive shadows.
 */
export function buildStaticLevel(level: LevelDef): StaticLevelMesh {
  const wetness = level.environment.wetness;
  const groups = new Map<string, THREE.BufferGeometry[]>();
  const add = (name: string, g: THREE.BufferGeometry): void => {
    const list = groups.get(name) ?? [];
    list.push(g.index ? g.toNonIndexed() : g);
    groups.set(name, list);
  };
  for (const box of level.boxes) {
    const name = box.material === 'granite' ? masonry(box) : box.material ?? 'default';
    add(name, boxGeometry(box, TILE_METRES[name] ?? 2));
  }
  for (const decor of level.decor) add(decor.material ?? 'default', decorGeometry(decor));
  // Stairs: the simulation has a slope; the steps are for the eye (and for the feet of the characters).
  for (const def of level.stairs ?? []) {
    const name = def.material ?? 'stone';
    for (const step of stairsBoxes(stairsShape(def))) add(name, boxGeometry({ ...step, color: def.color }, TILE_METRES[name] ?? 2));
  }

  const meshes: THREE.Mesh[] = [];
  const materials: THREE.Material[] = [];
  for (const [name, list] of groups) {
    const merged = mergeGeometries(list, false);
    if (!merged) throw new Error(`Static geometry merge failed for material "${name}"`);
    for (const g of list) g.dispose();
    const material = materialFor(name, wetness, level.environment.sky.horizon);
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `static:${name}`;
    const lit = name !== 'glow' && name !== 'backdrop';
    mesh.castShadow = lit;
    mesh.receiveShadow = lit;
    if (lit) materials.push(material);
    meshes.push(mesh);
  }
  return { meshes, materials };
}
