import type { SeaDef } from '../../../sim/index.ts';

/** Level of the water against the sand near the rock, in metres. */
export const WATER = -0.3;
/** The depth map covers the square from -REACH to REACH. */
export const REACH = 560;
/** Depth at which the map ends: deeper water looks the same. */
export const MAX_DEPTH = 8;
const DEEP = -14;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
export const smoothstep = (from: number, to: number, v: number): number => {
  const k = clamp01((v - from) / (to - from));
  return k * k * (3 - 2 * k);
};
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

function corner(x: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smoothstep(0, 1, x - ix);
  const fz = smoothstep(0, 1, z - iz);
  return lerp(lerp(corner(ix, iz), corner(ix + 1, iz), fx), lerp(corner(ix, iz + 1), corner(ix + 1, iz + 1), fx), fz);
}

/** Noise 0..1 with `octaves` sizes of detail. */
export function fbm(x: number, z: number, octaves = 3): number {
  let sum = 0;
  let size = 0.5;
  let all = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * 2 ** i + i * 17.3, z * 2 ** i - i * 9.1) * size;
    all += size;
    size /= 2;
  }
  return sum / all;
}

/** Island in the bay: middle, radius at the water and height. */
export interface Island { x: number; z: number; r: number; h: number }

/** The bay is open to the west and the north; the mainland is in the south (+Z). */
export const ISLANDS: readonly Island[] = [
  { x: -345, z: -95, r: 62, h: 34 }, { x: -470, z: 150, r: 84, h: 52 }, { x: -255, z: 205, r: 30, h: 17 },
  { x: -410, z: -350, r: 78, h: 40 }, { x: -95, z: -430, r: 48, h: 27 }, { x: 330, z: -260, r: 82, h: 58 }, { x: 395, z: 90, r: 60, h: 36 },
  { x: 215, z: 245, r: 26, h: 15 },
  // Single rocks in the water.
  { x: -205, z: -22, r: 9, h: 11 }, { x: -222, z: -31, r: 6, h: 6 }, { x: -176, z: 118, r: 8, h: 8 }, { x: -268, z: -190, r: 11, h: 15 },
  { x: -254, z: -205, r: 6, h: 7 }, { x: 205, z: -60, r: 9, h: 12 }, { x: 190, z: -73, r: 5, h: 5 }, { x: 60, z: -262, r: 10, h: 12 },
  { x: 175, z: 150, r: 7, h: 8 },
];

/** Height of an island at a place, against the sand; far below the water outside of it. */
export function islandHeight({ x: cx, z: cz, r, h }: Island, x: number, z: number): number {
  const d = Math.hypot(x - cx, z - cz) / r;
  if (d > 1.9) return DEEP;
  const scale = Math.max(4, r * 0.34);
  // 1 in the middle, 0 at the shore. The noise makes capes and coves.
  const inside = 1 - d * (0.66 + 0.68 * fbm((x + cx) / scale, (z - cz) / scale));
  if (inside < 0) return WATER + Math.max(DEEP, inside * 14);
  // A steep cliff at the shore, then a slope with ridges up to the top.
  const ridges = 1 - Math.abs(fbm((x - cz) / (r * 0.42), (z + cx) / (r * 0.42), 4) - 0.5) * 2;
  return WATER + h * (0.34 * smoothstep(0, 0.16, inside) + 0.66 * smoothstep(0.05, 1, inside) * (0.35 + 0.65 * ridges));
}

/** Distance to the shore of the mainland; negative on the land. */
const toMainland = (x: number, z: number): number => 455 - z + (fbm(x / 130, 5.5) - 0.5) * 150 - Math.abs(x) * 0.1;

/**
 * Height of the ground of the bay at a place, against the sand near the rock (metres). Level near the rock, where the walls stand;
 * then low banks and winding channels; at the end of the flats it goes down below the sea.
 */
export function seabedHeight(def: SeaDef, x: number, z: number, islands: readonly Island[] = ISLANDS): number {
  const away = Math.hypot(x, z);
  const loose = smoothstep(18, 60, away);
  const wide = fbm(x / 85, z / 85);
  let h = loose * ((fbm(x / 19 + 7, z / 19) - 0.5) * 0.34 + (wide - 0.5) * 0.7);
  const channel = Math.abs(fbm(x / 150 + 3.3, z / 150 - 1.7, 2) - 0.5);
  h -= 1.2 * loose * (1 - smoothstep(0.008, 0.05, channel));
  // One more channel comes near the rock and goes below the bridge.
  h -= 1.3 * smoothstep(20, 32, away) * (1 - smoothstep(3.5, 9, Math.abs(z - 42 - 9 * Math.sin(x / 31) - Math.abs(x) * 0.18)));
  h -= Math.max(0, away - (def.flats / 2) * (0.62 + 0.76 * wide)) * 0.05;
  const shore = toMainland(x, z);
  if (shore < 70) h = lerp(h, 2.5 + smoothstep(0, -190, shore) * 62 * fbm(x / 95, z / 95, 4) ** 1.5, smoothstep(70, -25, shore));
  for (const island of islands) h = Math.max(h, islandHeight(island, x, z));
  return Math.max(DEEP, h);
}

/** Depth of the water at a place; 0 on dry ground. */
export const depthAt = (def: SeaDef, x: number, z: number): number => Math.max(0, WATER - seabedHeight(def, x, z));

/** Depth map for the shader: `size` x `size` bytes, the root of the depth (fine steps near the shore). */
export function depthMap(def: SeaDef, size: number): Uint8Array {
  const out = new Uint8Array(size * size);
  const step = (2 * REACH) / size;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const depth = depthAt(def, (i + 0.5) * step - REACH, (j + 0.5) * step - REACH);
      out[j * size + i] = Math.round(255 * Math.sqrt(Math.min(1, depth / MAX_DEPTH)));
    }
  }
  return out;
}
