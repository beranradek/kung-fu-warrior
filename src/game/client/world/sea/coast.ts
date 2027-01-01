import * as THREE from 'three/webgpu';
import { attribute } from 'three/tsl';
import type { EnvironmentDef, SeaDef } from '../../../sim/index.ts';
import { lcg } from '../noise.ts';
import { daylight, farMaterial } from './air.ts';
import { fbm, ISLANDS, islandHeight, REACH, seabedHeight, smoothstep, WATER } from './seabed.ts';
import type { Island } from './seabed.ts';
import { bakeLight, Solids, terrain } from './solid.ts';

const SAND = new THREE.Color(0xb9ab8c);
const WET_SAND = new THREE.Color(0x74694f);
const ROCK = new THREE.Color(0x7b7365);
const DARK_ROCK = new THREE.Color(0x4a453d);
const MEADOW = new THREE.Color(0x62803f);
const HEATH = new THREE.Color(0x87854c);
const WOOD = 0x4a3524;
const PLANKS = 0x8f7656;

/** Colour of a rocky island or of the mainland: wet foot, bare cliff, green top. */
function landColour(x: number, y: number, z: number, steep: number, out: THREE.Color): void {
  const spot = fbm(x / 9, z / 9);
  out.copy(MEADOW).lerp(HEATH, smoothstep(0.35, 0.7, fbm(x / 31, z / 31)));
  out.lerp(ROCK, smoothstep(0.16, 0.36, steep + (spot - 0.5) * 0.25));
  // Layers in the stone.
  out.multiplyScalar(0.8 + 0.36 * spot + 0.1 * Math.sin(y * 2.1 + spot * 6) * smoothstep(0.2, 0.5, steep));
  out.lerp(SAND, (1 - smoothstep(0.6, 2.4, y)) * (1 - smoothstep(0.1, 0.3, steep)));
  out.lerp(DARK_ROCK, (1 - smoothstep(WATER + 0.3, WATER + 1.6, y)) * smoothstep(0.08, 0.3, steep));
}

/** Small dark trees in groups, where the ground is green and not steep. */
function addTrees(solids: Solids, count: number, place: () => [number, number], height: (x: number, z: number) => number): void {
  const rand = lcg(77 + count);
  for (let i = 0; i < count; i++) {
    const [x, z] = place();
    const y = height(x, z);
    if (y < 4 || fbm(x / 26, z / 26) < 0.48 || Math.abs(height(x + 3, z) - y) + Math.abs(height(x, z + 3) - y) > 3.2) continue;
    const h = 4 + rand() * 5;
    solids.round([x, y - 0.4, z], h * 0.32, h * 0.04, h, 5, rand() < 0.5 ? 0x35502e : 0x46602f);
  }
}

/** Light tower on the highest place of an island. */
function addLighthouse(solids: Solids, island: Island): void {
  let best = { x: island.x, z: island.z, y: -Infinity };
  for (let i = 0; i < 400; i++) {
    const x = island.x + ((i % 20) / 19 - 0.5) * island.r;
    const z = island.z + (Math.floor(i / 20) / 19 - 0.5) * island.r;
    const y = islandHeight(island, x, z);
    if (y > best.y) best = { x, y, z };
  }
  const { x, z } = best;
  const y = best.y - 1;
  solids.round([x, y, z], 3.4, 2.5, 15, 12, 0xd9d2c2);
  solids.round([x, y + 6, z], 3.05, 2.85, 2.4, 12, 0x9a4634);
  solids.round([x, y + 15, z], 3.3, 3.3, 0.6, 12, 0x4a4238);
  solids.round([x, y + 15.6, z], 1.7, 1.7, 2.6, 10, 0xf2d79a);
  solids.round([x, y + 18.2, z], 2.9, 0.2, 2.2, 12, 0x3d4650);
  solids.house([x + 6.5, y + 0.4, z + 2], [6, 3.2, 5], 0.3, 0xcfc6b2, 0x4a5058);
}

/** Wooden way on piles. */
function addBridge(solids: Solids, from: [number, number, number], to: [number, number], width: number,
  bed: (x: number, z: number) => number, rails: boolean): void {
  const [x0, y, z0] = from;
  const [x1, z1] = to;
  const length = Math.hypot(x1 - x0, z1 - z0);
  const yaw = Math.atan2(x1 - x0, z1 - z0);
  const side: [number, number] = [Math.cos(yaw), -Math.sin(yaw)];
  const spans = Math.ceil(length / 6);
  for (let i = 0; i < spans; i++) {
    const t = (i + 0.5) / spans;
    const at = (k: number, off: number): [number, number] => [x0 + (x1 - x0) * k + side[0] * off, z0 + (z1 - z0) * k + side[1] * off];
    const [mx, mz] = at(t, 0);
    solids.box([mx, y - 0.2, mz], [width, 0.36, length / spans - 0.05], PLANKS, [0, yaw, 0]);
    for (const s of [-1, 1]) {
      const [px, pz] = at(i / spans, (s * width) / 2);
      const foot = bed(px, pz) - 1;
      const top = y + (rails ? 1.1 : 0.5);
      solids.box([px, (top + foot) / 2, pz], [0.3, top - foot, 0.3], WOOD, [0, yaw, 0]);
      if (!rails) continue;
      const [rx, rz] = at(t, (s * width) / 2);
      for (const h of [0.55, 1.05]) solids.box([rx, y + h, rz], [0.1, 0.1, length / spans], WOOD, [0, yaw, 0]);
    }
  }
}

/** Far chain of mountains behind the mainland: some rows of ridges, higher to the back. */
function mountains(): THREE.BufferGeometry {
  const steps = 120;
  const rows = 16;
  const position: number[] = [];
  const index: number[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i <= steps; i++) {
      // From the east over the south to the south-west; low at the two ends.
      const u = i / steps;
      const a = -0.5 + u * 3.25;
      const r = 1150 + j * 75;
      const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
      const ends = smoothstep(0, 0.22, u) * (1 - smoothstep(0.72, 1, u));
      const ridge = 1 - Math.abs(fbm(x / 390 + 3, z / 390, 4) - 0.5) * 2.3;
      const back = j === rows - 1 ? 0.4 : Math.sin((j / (rows - 1)) * Math.PI * 0.72);
      position.push(x, j === 0 ? -12 : -6 + 300 * ends * Math.max(0.05, ridge) ** 1.5 * back, z);
      if (i === steps || j === rows - 1) continue;
      const k = j * (steps + 1) + i;
      index.push(k, k + 1, k + steps + 1, k + 1, k + steps + 2, k + steps + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  const normal = flat.getAttribute('normal');
  const at = flat.getAttribute('position');
  const colors = new Float32Array(at.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < at.count; i++) {
    const y = at.getY(i);
    c.setHex(0x566b48).lerp(new THREE.Color(0x77736c), smoothstep(60, 150, y + (1 - Math.abs(normal.getY(i))) * 60));
    c.lerp(new THREE.Color(0xe6ebf0), smoothstep(190, 230, y));
    c.toArray(colors, i * 3);
  }
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return flat;
}

/** Sand flats near the rock, with wet low places. The material is the one of the level, with its ripples. */
export function sandGeometry(def: SeaDef, tile: number): THREE.BufferGeometry {
  const half = Math.min(REACH, def.flats * 0.72 + 40);
  const area: Parameters<typeof terrain>[0] = { x: [-half, half], z: [-half, half], cell: 5 };
  // Small squares only where the player comes near the sand.
  if (def.bridge) area.fine = { reach: 85, cell: 2 };
  const g = terrain(area, (x, z) => seabedHeight(def, x, z, []), WATER - 0.5,
    (_x, y, _z, _steep, out) => void out.copy(WET_SAND).lerp(SAND, smoothstep(WATER + 0.03, WATER + 0.42, y)));
  const at = g.getAttribute('position');
  const uv = new Float32Array(at.count * 2);
  for (let i = 0; i < at.count; i++) uv.set([at.getX(i) / tile, at.getZ(i) / tile], i * 2);
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/**
 * Islands, rocks, mainland with a village, mountains, bridge and pier, with the light in their colours. Three meshes: the west, the
 * east and the land in the south, so that the part behind the camera is not drawn.
 */
export function createCoast(def: SeaDef, env: EnvironmentDef): THREE.Group {
  const [west, east, south] = [new Solids(), new Solids(), new Solids()];
  const rand = lcg(5);
  for (const island of ISLANDS) {
    const { x, z, r } = island;
    const solids = x < 0 ? west : east;
    const reach = r * 1.45;
    const height = (px: number, pz: number): number => islandHeight(island, px, pz);
    solids.add(terrain({ x: [x - reach, x + reach], z: [z - reach, z + reach], cell: Math.max(1.3, r / 15) }, height, WATER - 1,
      landColour));
    if (r < 20) continue;
    const place = (): [number, number] => [x + (rand() - 0.5) * r * 1.5, z + (rand() - 0.5) * r * 1.5];
    addTrees(solids, Math.round(r * 1.6), place, (px, pz) => height(px, pz));
  }
  addLighthouse(west, ISLANDS[0]!);

  const land = (x: number, z: number): number => seabedHeight(def, x, z, []);
  // It goes down below the water at its two ends.
  const coast = (x: number, z: number): number => land(x, z) - 90 * smoothstep(1150, 1450, Math.abs(x));
  south.add(terrain({ x: [-1500, 1500], z: [300, 1050], cell: 18 }, coast, WATER - 0.6, landColour));
  addTrees(south, 700, () => [(rand() - 0.5) * 900, 420 + rand() * 220], land);
  // Village at the end of the bridge.
  for (let i = 0; i < 22; i++) {
    const x = (i - 11) * 9 + (rand() - 0.5) * 6;
    let z = 380;
    while (land(x, z) < 2.6 && z < 620) z += 3;
    z += 4 + (i % 3) * 11;
    const size: [number, number, number] = [6 + rand() * 4, 3.4 + rand() * 2.4, 5.5 + rand() * 2];
    south.house([x, land(x, z), z], size, (rand() - 0.5) * 0.7, rand() < 0.6 ? 0xd8ccb2 : 0xb5a68c, rand() < 0.5 ? 0x4a5560 : 0x7a4a36);
  }

  // Pier for the boats, on the west side of the rock.
  addBridge(west, [-46, 1.5, 36], [-128, 47], 3.4, land, false);
  addBridge(west, [-127, 1.5, 38], [-125, 60], 4.4, land, false);
  south.add(mountains());
  if (def.bridge) {
    const [x, y, z] = def.bridge;
    let end = z;
    while (land(x, end) < 1.6 && end < 620) end += 4;
    addBridge(south, [x, y - def.y, z], [x, end], 5.8, land, true);
  }
  const group = new THREE.Group();
  const material = farMaterial(env, attribute<'vec3'>('color', 'vec3'));
  for (const solids of [west, east, south]) group.add(new THREE.Mesh(bakeLight(solids.merge(), daylight(env)), material));
  group.name = 'coast';
  group.position.y = def.y;
  return group;
}
