import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BoxDef, DecorDef, LevelDef } from '../sim/index.ts';
import { getTexture, TILE_METRES } from './textures.ts';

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

function place(geometry: THREE.BufferGeometry, pos: readonly number[], yaw = 0, roll = 0): void {
  quat.setFromEuler(euler.set(0, yaw, roll, 'YXZ'));
  geometry.applyMatrix4(matrix.compose(new THREE.Vector3(pos[0], pos[1], pos[2]), quat, ONE));
}

/**
 * Box with UVs in metres: a texture keeps the same scale on all boxes, whatever their size.
 * `tile` is the size of one texture repeat in metres.
 */
function boxGeometry(def: BoxDef, tile: number): THREE.BufferGeometry {
  const [sx, sy, sz] = def.size;
  const g = new THREE.BoxGeometry(sx, sy, sz);
  const position = g.getAttribute('position');
  const normal = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
  const [px, py, pz] = def.pos;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) + px;
    const y = position.getY(i) + py;
    const z = position.getZ(i) + pz;
    if (Math.abs(normal.getY(i)) > 0.5) uv.setXY(i, x / tile, z / tile);
    else if (Math.abs(normal.getX(i)) > 0.5) uv.setXY(i, z / tile, y / tile);
    else uv.setXY(i, x / tile, y / tile);
  }
  paint(g, def.color);
  place(g, def.pos, def.yaw);
  return g;
}

function decorGeometry(def: DecorDef): THREE.BufferGeometry {
  const [sx, sy, sz] = def.size;
  let g: THREE.BufferGeometry;
  switch (def.shape) {
    case 'cylinder': g = new THREE.CylinderGeometry(0.5, 0.5, 1, 14); break;
    case 'cone': g = new THREE.ConeGeometry(0.5, 1, 14); break;
    case 'sphere': g = new THREE.IcosahedronGeometry(0.5, 1); break;
    default: return boxGeometry({ pos: def.pos, size: def.size, color: def.color, yaw: def.yaw }, TILE_METRES[def.material ?? ''] ?? 2);
  }
  // Icosahedron geometry has no index; the merge needs all parts in the same form.
  if (g.index) g = g.toNonIndexed();
  g.scale(sx, sy, sz);
  paint(g, def.color);
  place(g, def.pos, def.yaw, def.roll);
  return g;
}

/** `wetness` 0..1 makes surfaces smoother; the ground also gets puddles. Glow materials are brighter than white so they bloom. */
function materialFor(name: string, wetness: number): THREE.Material {
  if (name === 'glow') {
    const glow = new THREE.MeshBasicMaterial({ vertexColors: true });
    glow.color.setScalar(3.2);
    return glow;
  }
  const dry = name === 'roof' ? 0.6 : name === 'foliage' || name === 'backdrop' ? 1 : 0.9;
  const soak = name === 'ground' || name === 'stone' ? 0.75 : name === 'roof' || name === 'wood' || name === 'door' ? 0.55 : 0.2;
  const roughness = name === 'foliage' || name === 'backdrop' ? 1 : dry * (1 - wetness * soak);
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, map: getTexture(name) ?? null, roughness, flatShading: name === 'foliage',
  });
  // The light-and-dark pattern of the texture also works as a height map: joints and gaps catch the light.
  if (name === 'stone' || name === 'wood' || name === 'door' || name === 'roof') {
    material.bumpMap = getTexture(name) ?? null;
    material.bumpScale = name === 'roof' ? 3 : 1.5;
  }
  if (name === 'paper') {
    // Paper screens are lit from behind.
    material.emissive.setHex(0xffb870);
    material.emissiveMap = getTexture('paper') ?? null;
    material.emissiveIntensity = 1.6;
  }
  if (name === 'ground' && wetness > 0) {
    const puddles = getTexture('puddles')!;
    puddles.repeat.set(0.23, 0.23);
    material.roughnessMap = puddles;
    material.roughness = 1 - wetness * 0.55;
    material.bumpMap = getTexture('ground') ?? null;
    material.bumpScale = 1.5;
  }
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
    const name = box.material ?? 'default';
    add(name, boxGeometry(box, TILE_METRES[name] ?? 2));
  }
  for (const decor of level.decor) add(decor.material ?? 'default', decorGeometry(decor));

  const meshes: THREE.Mesh[] = [];
  const materials: THREE.Material[] = [];
  for (const [name, list] of groups) {
    const merged = mergeGeometries(list, false);
    if (!merged) throw new Error(`Static geometry merge failed for material "${name}"`);
    for (const g of list) g.dispose();
    const material = materialFor(name, wetness);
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
