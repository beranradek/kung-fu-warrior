import type { LevelDef, ModelDef } from '../level.ts';
import { stairsBoxes, stairsShape } from '../stairs.ts';
import type { PlantKind } from './garden.ts';

/**
 * Finds plants that grow through something: houses, roofs, walls, doors, stairs, statues, ponds, fountains, the way of the player.
 * Tests use it for all levels. A plant is a stack of discs with the real size of its model.
 */

/** Models that are plants: those of the garden and the two older tree files. */
export type PlantModel = PlantKind | 'maple-tree' | 'pine-tree';

/**
 * Radius of the model in ten layers of a plant of the height 1; the last layer has also what is higher. `flora.test.ts` compares it with
 * the models. Ivy is not here: it belongs on walls.
 */
export const PLANT_SHAPES: Record<Exclude<PlantModel, 'ivy'>, readonly number[]> = {
  sakura: [0.14, 0.05, 0.54, 0.61, 0.7, 0.76, 0.7, 0.7, 0.51, 0],
  maple: [0.12, 0.04, 0.06, 0.4, 0.6, 0.62, 0.62, 0.67, 0.63, 0.6],
  'green-tree': [0.12, 0.04, 0.05, 0.42, 0.59, 0.59, 0.61, 0.59, 0.56, 0.48],
  cedar: [0.25, 0.24, 0.22, 0.2, 0.19, 0.16, 0.14, 0.12, 0.09, 0.06],
  bamboo: [0.15, 0.17, 0.31, 0.32, 0.33, 0.32, 0.33, 0.37, 0.41, 0.33],
  bush: [0.95, 0.91, 0.95, 0.89, 0.9, 0.86, 0.79, 0.83, 0.73, 0.54],
  azalea: [0.9, 0.91, 0.89, 0.94, 0.92, 0.79, 0.89, 0.67, 0.68, 0.54],
  hydrangea: [0.95, 0.97, 0.92, 0.9, 0.92, 0.8, 0.91, 0.67, 0.8, 0.76],
  camellia: [0.89, 0.96, 0.88, 0.97, 0.87, 0.9, 0.82, 0.7, 0.72, 0.68],
  fern: [0.26, 0, 0, 0, 0, 0.69, 0.8, 0.84, 0, 0],
  'grass-tuft': [1.13, 0, 0, 0, 0, 0, 0, 1.18, 1.21, 0.91],
  reeds: [0.43, 0, 0, 0, 0, 0, 0, 0.48, 0.41, 0.49],
  flowers: [1.27, 0, 0, 0, 0, 0, 0, 0.99, 0.98, 1.34],
  lavender: [0.99, 0, 0, 0, 0, 0, 0, 0.99, 1.1, 1.01],
  'maple-tree': [0.22, 0.11, 0.07, 0.1, 0.2, 0.15, 0.05, 0.18, 0.26, 0.26],
  'pine-tree': [0.16, 0.12, 0.23, 0.21, 0.26, 0.27, 0.26, 0.23, 0.18, 0.15],
};

/** Plants grow in these. */
const SOIL = ['grass', 'ground', 'sand'];
/** Leaves may touch a thing by this much: the outer leaves are thin, and a plant at the foot of a wall looks right. */
const TOUCH = 0.35;
/** The ground below a plant is not even, so its lowest part may be in it. */
const GROUND = 0.3;
/** Distance of the tested heights: less than the thickness of a roof. */
const STEP = 0.1;
/** Half of the width of the way that stays free, and the height of a person below the leaves. */
const WAY = 0.9;
const HEAD = 2.1;

export interface PlantFault {
  model: string;
  pos: readonly [number, number, number];
  height: number;
  /** What the plant goes through, and how deep (metres). */
  hits: string;
  depth: number;
}

export interface Solid {
  name: string;
  pos: readonly [number, number, number];
  size: readonly [number, number, number];
  yaw?: number;
  pitch?: number;
  roll?: number;
}

/** The discs of a plant at its place, or undefined for a model that is not a plant. */
export const plantLayers = (m: ModelDef): { y0: number; y1: number; r: number }[] | undefined => {
  const shape = (PLANT_SHAPES as Record<string, readonly number[] | undefined>)[m.model];
  const step = m.height / (shape?.length ?? 1);
  return shape?.map((r, i) => ({ y0: m.pos[1] + i * step, y1: m.pos[1] + (i + 1) * step, r: r * m.height }));
};

/** How deep the disc at (x, y, z) is in a box. A sloped box can cut the disc far from its middle, so points of the disc are tested too. */
function depthInBox(solid: Solid, x: number, y: number, z: number, r: number): number {
  let depth = depthAt(solid, x, y, z, r);
  if (!solid.pitch && !solid.roll) return depth;
  for (let d = r - TOUCH; d > 0; d -= 0.25) {
    if (r - d <= depth) continue;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      if (depthAt(solid, x + Math.cos(a) * d, y, z + Math.sin(a) * d, 0) > 0) depth = Math.max(depth, r - d + 0.01);
    }
  }
  return depth;
}

/** The same for a disc whose middle is at the height of the box; 0 or less = outside. */
export function depthAt(solid: Solid, x: number, y: number, z: number, r: number): number {
  const [hx, hy, hz] = [solid.size[0] / 2, solid.size[1] / 2, solid.size[2] / 2];
  const turn = (a: number, b: number, angle = 0): [number, number] =>
    [a * Math.cos(angle) - b * Math.sin(angle), a * Math.sin(angle) + b * Math.cos(angle)];
  // Into the space of the box: back through yaw (Y), pitch (X) and roll (Z).
  let [px, py, pz] = [x - solid.pos[0], y - solid.pos[1], z - solid.pos[2]];
  [px, pz] = turn(px, pz, solid.yaw);
  [py, pz] = turn(py, pz, -(solid.pitch ?? 0));
  [px, py] = turn(px, py, -(solid.roll ?? 0));
  if (Math.abs(py) > hy) return 0;
  const [ox, oz] = [Math.abs(px) - hx, Math.abs(pz) - hz];
  const outside = ox > 0 || oz > 0 ? Math.hypot(Math.max(0, ox), Math.max(0, oz)) : Math.max(ox, oz);
  return r - outside;
}

/** Distance from a point to the line through `points` on the ground. */
export function distanceToWay(points: readonly (readonly [number, number])[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1]!;
    const [dx, dz] = [points[i]![0] - ax, points[i]![1] - az];
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
}

/** All things of a level that a plant must not go through. */
export function levelSolids(level: LevelDef): Solid[] {
  const trees = level.models.filter((m) => m.height > HEAD && plantLayers(m));
  return [
    ...level.boxes.filter((b) => !SOIL.includes(b.material ?? '')).map((b) => ({ ...b, name: `box ${b.material ?? ''}` })),
    ...level.breakables.map((b) => ({ ...b, name: `furniture ${b.material ?? ''}` })),
    ...level.props.map((b) => ({ ...b, name: `prop ${b.material ?? ''}` })),
    // Round stones lie between the plants of a bank; hills are far away.
    ...level.decor.filter((d) => d.shape !== 'sphere' && ![...SOIL, 'backdrop'].includes(d.material ?? ''))
      .map((d) => ({ ...d, name: `decor ${d.material ?? d.shape}` })),
    // High or long and thin blockers are the limits of the level and not things. Those at the place of a tree are its trunk.
    ...level.blockers.filter((b) => b.size[1] < 8 && !(Math.min(b.size[0], b.size[2]) < 0.5 && Math.max(b.size[0], b.size[2]) > 4))
      .filter((b) => !trees.some((t) => Math.hypot(t.pos[0] - b.pos[0], t.pos[2] - b.pos[2]) < 0.1))
      .map((b) => ({ ...b, name: 'statue or rock' })),
    ...(level.stairs ?? []).flatMap((s) => stairsBoxes(stairsShape(s))).map((b) => ({ ...b, name: 'stairs' })),
    ...(level.exit ? [{ ...level.exit.door, name: 'exit door' }] : []),
    ...(level.fountains ?? []).map((f) =>
      ({ name: 'fountain', pos: f.pos, size: [f.height * 1.2, f.height, f.height * 1.2] as const, yaw: f.yaw })),
  ];
}

export function plantFaults(level: LevelDef): PlantFault[] {
  const solids = levelSolids(level);
  const start = level.playerStart.pos;
  const way = level.exit
    ? [[start[0], start[2]] as const, ...(level.exit.approach ?? []), [level.exit.zone.pos[0], level.exit.zone.pos[2]] as const] : [];
  const faults: PlantFault[] = [];
  for (const m of level.models) {
    const layers = plantLayers(m);
    if (!layers) continue;
    const found = new Map<string, number>();
    const hit = (name: string, depth: number): void => void found.set(name, Math.max(found.get(name) ?? 0, depth));
    const [x, y, z] = m.pos;
    for (const { y0, y1, r } of layers) {
      if (r === 0) continue;
      for (let h = y0; h < y1; h += STEP) {
        if (h < y + Math.min(GROUND, m.height * 0.4)) continue;
        for (const s of solids) {
          if (Math.hypot(s.pos[0] - x, s.pos[2] - z) > r + Math.hypot(...s.size) / 2) continue;
          const depth = depthInBox(s, x, h, z, r);
          if (depth > TOUCH) hit(s.name, depth);
        }
      }
      // Low plants beside the way are fine when their middle is beside it; leaves of a tree must be above the head.
      const near = distanceToWay(way, x, z);
      if (m.height > HEAD ? y0 < y + HEAD && near < WAY + r - TOUCH : near < WAY) hit('way of the player', WAY + r - near);
    }
    for (const pond of level.ponds ?? []) {
      const inside = Math.min(pond.size[0] / 2 - Math.abs(x - pond.pos[0]), pond.size[1] / 2 - Math.abs(z - pond.pos[2]));
      if (inside > 0 && Math.abs(y - pond.pos[1]) < 2) hit('pond', inside);
    }
    for (const [hits, depth] of found) faults.push({ model: m.model, pos: m.pos, height: m.height, hits, depth });
  }
  return faults;
}
