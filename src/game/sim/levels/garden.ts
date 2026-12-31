import type { BlockerDef, BoxDef, EnvironmentDef, LevelDef, ModelDef, PondDef, SkyDef } from '../level.ts';
import { STONE } from './kit.ts';
import { PLANT_SHAPES } from './plantCheck.ts';
import type { Parts } from './rock.ts';

/** Living things and ornaments of the levels: plants, statues, ponds, the fountain, and the objects of the sky. */

type P3 = [number, number, number];

export type PlantKind =
  | 'sakura' | 'maple' | 'green-tree' | 'cedar' | 'bamboo' | 'bush' | 'azalea' | 'hydrangea' | 'camellia' | 'fern' | 'grass-tuft' | 'reeds'
  | 'flowers' | 'lavender' | 'ivy';

/** One plant. `yaw` without a value comes from its place, so that two plants never look the same. */
export function plant(model: PlantKind, x: number, y: number, z: number, height: number,
  yaw = Math.abs(x * 12.9 + z * 78.2) % 6.28): ModelDef {
  return { model, pos: [x, y, z], height, yaw };
}

/** Small value -1..1 that depends only on the numbers given: levels need no random generator. */
const jitter = (a: number, b: number): number => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return (v - Math.floor(v)) * 2 - 1;
};

/** The trunk of a tree on the ground (x, y, z), so that nobody goes through it. */
export const trunk = (x: number, y: number, z: number): BlockerDef => ({ pos: [x, y + 1.2, z], size: [0.5, 2.4, 0.5] });

/**
 * Row of plants from (x0, z0) to (x1, z1), in turn of the kinds given, a little out of line. No plant reaches farther to the side than
 * `reach`: ferns and flowers are much wider than high and would go through the wall behind them. Keep the row 0.4 m from a wall.
 */
export function plantRow(
  kinds: PlantKind[], from: [number, number], to: [number, number], y: number, count: number, height: number, spread = 0.25,
  reach = 0.65,
): ModelDef[] {
  return Array.from({ length: count }, (_, i) => {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const x = from[0] + (to[0] - from[0]) * t + jitter(i, from[0]) * spread;
    const z = from[1] + (to[1] - from[1]) * t + jitter(i, from[1] + 7) * spread;
    const kind = kinds[i % kinds.length]!;
    const highest = kind === 'ivy' || height > 2 ? Infinity : reach / Math.max(...PLANT_SHAPES[kind]);
    const wanted = height * (1 + jitter(i, 3) * 0.22);
    return plant(kind, x, y, z, wanted < highest ? wanted : highest * (0.92 + jitter(i, 3) * 0.08));
  });
}

export type StatueKind = 'statue-swordsman' | 'statue-dragon' | 'statue-crane' | 'statue-fox' | 'statue-monk' | 'guardian-statue';

/** Width and depth of the statue models, as a part of their height. */
const STATUE_SIZE: Record<StatueKind, [number, number]> = {
  'statue-swordsman': [0.36, 0.37], 'statue-dragon': [0.37, 0.74], 'statue-crane': [0.5, 0.21], 'statue-fox': [0.34, 0.75],
  'statue-monk': [0.57, 0.57], 'guardian-statue': [0.48, 0.48],
};

/** Statue on a stone base of the height `base` (0 = none), with its colliders. */
export function addStatue(p: Parts, model: StatueKind, at: P3, height: number, yaw: number, base = 0.5): void {
  const [w, d] = STATUE_SIZE[model];
  const size: [number, number] = [w * height, d * height];
  if (base > 0) {
    p.boxes.push(
      { pos: [at[0], at[1] + base / 2, at[2]], size: [size[0] + 0.35, base, size[1] + 0.35], color: STONE, material: 'stone', yaw },
    );
    p.decor.push({ shape: 'box', pos: [at[0], at[1] + 0.06, at[2]], size: [size[0] + 0.6, 0.12, size[1] + 0.6], color: 0x77726a,
      material: 'stone', yaw });
  }
  p.models.push({ model, pos: [at[0], at[1] + base, at[2]], height, yaw });
  p.blockers.push({ pos: [at[0], at[1] + base + height / 2, at[2]], size: [size[0] * 0.9, height, size[1] * 0.9], yaw });
}

/** The dragon fountain: model, water, colliders for the round basin and the column, and a ring of paving around it. */
export function addFountain(p: Parts, fountains: NonNullable<LevelDef['fountains']>, at: P3, height: number, yaw = 0): void {
  const [x, y, z] = at;
  p.models.push({ model: 'dragon-fountain', pos: at, height, yaw });
  fountains.push({ pos: at, height, yaw });
  for (const turn of [0, Math.PI / 4]) {
    p.blockers.push({ pos: [x, y + height * 0.13, z], size: [height * 0.84, height * 0.26, height * 0.84], yaw: turn });
  }
  p.blockers.push({ pos: [x, y + height / 2, z], size: [height * 0.36, height, height * 0.36] });
  p.decor.push(
    { shape: 'cylinder', pos: [x, y + 0.015, z], size: [height * 1.5, 0.03, height * 1.5], color: 0x7d776b, material: 'stone' },
    { shape: 'cylinder', pos: [x, y + 0.03, z], size: [height * 1.2, 0.03, height * 1.2], color: 0x9b9484, material: 'stone' },
  );
}

/** Depth of the hole of a pond. A character steps out of it without a jump. */
const HOLE = 0.32;

/** Level ground with a rectangular hole for a pond (`pond.size`), made of four boxes. */
export function groundWithPond(
  p: Parts, min: [number, number], max: [number, number], top: number, thickness: number, color: number, material: string,
  pond: { x: number; z: number; sx: number; sz: number },
): void {
  const add = (x0: number, z0: number, x1: number, z1: number): void => {
    if (x1 - x0 < 0.01 || z1 - z0 < 0.01) return;
    p.boxes.push({ pos: [(x0 + x1) / 2, top - thickness / 2, (z0 + z1) / 2], size: [x1 - x0, thickness, z1 - z0], color, material });
  };
  const x0 = pond.x - pond.sx / 2;
  const x1 = pond.x + pond.sx / 2;
  const z0 = pond.z - pond.sz / 2;
  const z1 = pond.z + pond.sz / 2;
  add(min[0], min[1], max[0], z0);
  add(min[0], z1, max[0], max[1]);
  add(min[0], z0, x0, z1);
  add(x1, z0, max[0], z1);
}

/**
 * Shallow koi pond in a hole of the ground (`groundWithPond`): floor, water, a rim of round stones and plants of the bank.
 * `open` = ranges of X on the north and south side that stay free of high plants (for a path or a bridge).
 */
export function addPond(
  p: Parts, ponds: PondDef[], pond: { x: number; z: number; sx: number; sz: number }, top: number, koi: number, open?: [number, number],
): void {
  const { x, z, sx, sz } = pond;
  p.boxes.push({ pos: [x, top - HOLE - 0.5, z], size: [sx + 0.4, 1, sz + 0.4], color: 0x6f6a55, material: 'sand' });
  ponds.push({ pos: [x, top - 0.07, z], size: [sx, sz], depth: HOLE - 0.07, koi, lilies: Math.round((sx * sz) / 3.2) });
  const around = 2 * (sx + sz);
  const count = Math.round(around / 0.62);
  for (let i = 0; i < count; i++) {
    let t = (i / count) * around;
    let px = x - sx / 2;
    let pz = z - sz / 2;
    if (t < sx) px += t;
    else if ((t -= sx) < sz) [px, pz] = [px + sx, pz + t];
    else if ((t -= sz) < sx) [px, pz] = [px + sx - t, pz + sz];
    else pz += sz - (t - sx);
    const free = open !== undefined && px > open[0] && px < open[1];
    if (free) continue;
    const size = 0.55 + jitter(i, x) * 0.17;
    const tone = 0x74 + Math.round(jitter(i, 9) * 16);
    p.decor.push({
      shape: 'sphere', pos: [px + jitter(i, 1) * 0.08, top - 0.03, pz + jitter(i, 2) * 0.08], size: [size * 1.25, size * 0.62, size],
      color: (tone << 16) | ((tone - 2) << 8) | (tone - 12), material: 'boulder', yaw: jitter(i, 4) * 3,
    });
    const out: [number, number] = [Math.sign(px - x) * (Math.abs(px - x) > sx / 2 - 0.05 ? 0.5 : 0),
      Math.sign(pz - z) * (Math.abs(pz - z) > sz / 2 - 0.05 ? 0.5 : 0)];
    if (i % 5 === 0) p.models.push(plant('reeds', px + out[0] * 0.5, top - 0.05, pz + out[1] * 0.5, 1.05 + jitter(i, 6) * 0.25));
    else if (i % 5 === 2) p.models.push(plant(i % 2 ? 'fern' : 'grass-tuft', px + out[0], top, pz + out[1], 0.5));
    else if (i % 10 === 4) p.models.push(plant('flowers', px + out[0], top, pz + out[1], 0.45));
  }
}

/** Objects of the sky for a day or a night. `change` sets the values that are different. */
export function daySky(change: Partial<SkyDef> = {}): SkyDef {
  return {
    body: 'sun', clouds: 0.5, cloudLight: 0xffffff, cloudShade: 0x9aa7bb,
    birds: { count: 13, height: 34, radius: 70, color: 0x39404a }, ...change,
  };
}

/** Joins the parts of a garden into the lists of a level that is written as one object. */
export function withGarden(level: LevelDef, garden: Parts, rest: Partial<LevelDef> = {},
  environment: Partial<EnvironmentDef> = {}): LevelDef {
  const boxes: BoxDef[] = [...level.boxes, ...garden.boxes];
  return {
    ...level, ...rest, boxes, decor: [...level.decor, ...garden.decor], blockers: [...level.blockers, ...garden.blockers],
    models: [...level.models, ...garden.models], lights: [...level.lights, ...garden.lights],
    environment: { ...level.environment, ...environment },
  };
}

/** Ivy in patches on a wall from (x0, z0) to (x1, z1) that looks along `yaw`. */
export function ivyWall(from: [number, number], to: [number, number], y: number, yaw: number, count: number, height = 2): ModelDef[] {
  return Array.from({ length: count }, (_, i) => {
    const t = (i + 0.5 + jitter(i, from[0]) * 0.35) / count;
    const x = from[0] + (to[0] - from[0]) * t;
    const z = from[1] + (to[1] - from[1]) * t;
    return plant('ivy', x, y + jitter(i, 5) * 0.4, z, height * (1 + jitter(i, 8) * 0.3), yaw);
  });
}
