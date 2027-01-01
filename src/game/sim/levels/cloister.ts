import type { LevelDef, ShaftDef } from '../level.ts';
import { addStatue, daySky, ivyWall, plant, plantRow } from './garden.ts';
import type { PlantKind } from './garden.ts';
import {
  bay, column, fence, floor, gateWall, GRANITE, GRANITE_DARK, GRANITE_WARM, GRASS, OAK, parts, path, rockEnvironment, rockLevel,
  SLATE, torch, wall,
} from './rock.ts';
import type { P2, PathNode } from './rock.ts';

/** Height of the cloister above the floor of the church. */
const TOP = 1.2;
const SEA = -78;
/** Outer walls of the cloister. */
const WEST = -13;
const EAST = 13;
const SOUTH = 5;
const NORTH = -17;
/** Width of the covered walk. */
const WALK = 3.2;
/** Edges of the garden. */
const G = { west: WEST + WALK, east: EAST - WALK, south: SOUTH - WALK, north: NORTH + WALK };
const EXIT_Z = NORTH + WALK / 2;

/** Steps from the church up to the cloister. */
const STEPS: PathNode[] = [{ at: [0, 0, 12.6] }, { at: [0, 0, 10.6] }, { at: [0, TOP, 7.4] }, { at: [0, TOP, 5.2] }];
/** Stairs from the cloister down to the lower rooms of the abbey. */
const DOWN: PathNode[] = [
  { at: [EAST, TOP, EXIT_Z] }, { at: [16, TOP, EXIT_Z] }, { at: [25.5, -3, EXIT_Z] }, { at: [32, -3, EXIT_Z] },
];

const p = parts();
path(p, STEPS, { width: 3.4, left: 'wall', right: 'wall', wallHeight: 6, material: 'stone', color: 0x8f897c });
path(p, DOWN, { width: WALK, left: 'wall', right: 'wall', wallHeight: 6, material: 'stone', color: 0x8f897c });

// The church: a long nave with two rows of columns and tall lit windows.
floor(p, [-6.5, 45], [6.5, 12], 0, 'stone', 0x8f897c, 3);
wall(p, [-6.5, 45], [-6.5, 12], -1, 14, 1, 'granite', GRANITE_WARM);
wall(p, [6.5, 45], [6.5, 12], -1, 14, 1, 'granite', GRANITE_WARM);
wall(p, [-7, 44.6], [7, 44.6], -1, 14, 1, 'granite', GRANITE_WARM);
gateWall(p, [-7, 12.4], [7, 12.4], 0, 14, 3.4, 4.2, 1.2, GRANITE_WARM);
p.boxes.push({ pos: [0, 14.5, 28.5], size: [14, 1, 34], color: GRANITE_DARK, material: 'granite' });
for (const z of [39, 33, 27, 21, 15.5]) {
  for (const x of [-3.5, 3.5]) column(p, x, z, 0, 10, 0.45);
  p.decor.push({ shape: 'box', pos: [0, 10.5, z], size: [8, 1, 0.9], color: GRANITE, material: 'granite' });
}
for (const z of [36, 30, 24, 18]) {
  for (const x of [-5.95, 5.95]) {
    p.decor.push({ shape: 'box', pos: [x, 7, z], size: [0.1, 6, 1.5], color: 0xffe2b0, material: 'glass' });
  }
}
p.decor.push(
  { shape: 'box', pos: [0, 0.6, 43], size: [3, 1.2, 1.4], color: GRANITE, material: 'granite' },
  { shape: 'cylinder', pos: [0, 7.5, 44.05], size: [4, 0.1, 4], color: 0xffe2b0, material: 'glass', pitch: Math.PI / 2 },
  // The bell tower with its spire and the golden figure, above the crossing of the church.
  { shape: 'box', pos: [0, 26, 30], size: [9, 22, 9], color: GRANITE, material: 'granite' },
  { shape: 'cone', pos: [0, 48, 30], size: [10, 22, 10], color: SLATE, material: 'slate' },
  { shape: 'sphere', pos: [0, 60, 30], size: [1.2, 2.6, 1.2], color: 0xffd76a, material: 'glow' },
);
p.blockers.push({ pos: [0, 0.8, 43], size: [3, 1.6, 1.4] });

// The cloister: a covered walk around a garden.
floor(p, [WEST - 0.5, SOUTH + 0.5], [EAST + 0.5, NORTH - 0.5], TOP, 'stone', 0x9a9488, 4);
p.decor.push({
  shape: 'box', pos: [0, TOP + 0.02, (G.south + G.north) / 2], size: [G.east - G.west - 0.5, 0.04, G.south - G.north - 0.5],
  color: GRASS, material: 'grass',
});
gateWall(p, [WEST - 0.5, SOUTH], [EAST + 0.5, SOUTH], TOP, TOP + 5, 3.4, 3.6, 0.8, GRANITE_WARM);
wall(p, [WEST - 0.5, NORTH], [EAST + 0.5, NORTH], TOP - 1, TOP + 5, 0.8, 'granite', GRANITE_WARM);
wall(p, [EAST, SOUTH], [EAST, NORTH + WALK], TOP - 1, TOP + 5, 0.8, 'granite', GRANITE_WARM);
wall(p, [EAST, NORTH + WALK], [EAST, NORTH], TOP + 3.4, TOP + 5, 0.8, 'granite', GRANITE_WARM);

// West wall: three wide bays open to the sea, with a low sill.
const BAYS = [-0.5, -6, -11.5];
const BAY = 4.2;
let from = SOUTH;
for (const z of [...BAYS, NORTH - BAY / 2]) {
  wall(p, [WEST, from], [WEST, z + BAY / 2], TOP - 1, TOP + 5, 0.8, 'granite', GRANITE_WARM);
  from = z - BAY / 2;
}
for (const z of BAYS) {
  wall(p, [WEST, z + BAY / 2], [WEST, z - BAY / 2], TOP - 1, TOP + 0.75, 0.8, 'granite', GRANITE);
  wall(p, [WEST, z + BAY / 2], [WEST, z - BAY / 2], TOP + 3.5, TOP + 5, 0.8, 'granite', GRANITE_WARM);
  fence(p, [WEST, z + BAY / 2], [WEST, z - BAY / 2], TOP + 0.75, TOP + 3.5);
  for (const side of [-1, 1]) {
    p.decor.push({
      shape: 'box', pos: [WEST, TOP + 3.3, z + side * BAY * 0.27], size: [0.78, 0.5, BAY * 0.6], color: GRANITE, material: 'granite',
      pitch: side * 0.45,
    });
  }
}
wall(p, [WEST - 0.6, SOUTH + 2], [WEST - 0.6, NORTH - 12], SEA, TOP - 1, 0.8, 'granite', GRANITE_DARK);

// Colonnade: a low wall around the garden with two rows of thin columns, one row moved by half a step.
const SILL = 0.45;
const SHAFT = 2.1;
const GAP = 2.4;
function colonnade(a: P2, b: P2, inward: P2): void {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const dir: P2 = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const at = (t: number, inset = 0): P2 => [a[0] + dir[0] * t - inward[0] * inset, a[1] + dir[1] * t - inward[1] * inset];
  // The sill has an opening in its middle; the garden is open there.
  for (const [t0, t1] of [[0, length / 2 - GAP / 2], [length / 2 + GAP / 2, length]] as const) {
    wall(p, at(t0, 0.3), at(t1, 0.3), TOP - 0.5, TOP + SILL, 0.9, 'granite', GRANITE);
    fence(p, at(t0, 0.3), at(t1, 0.3), TOP + SILL, TOP + SILL + SHAFT, 0.5);
    const count = Math.floor((t1 - t0) / 1.5);
    for (let i = 0; i <= count * 2; i++) {
      const t = t0 + 0.25 + ((t1 - t0 - 0.5) * i) / (count * 2);
      const [x, z] = at(t, i % 2 === 0 ? 0.08 : 0.52);
      p.decor.push(
        { shape: 'cylinder', pos: [x, TOP + SILL + SHAFT / 2, z], size: [0.15, SHAFT, 0.15], color: 0xb9a48c, material: 'granite' },
        { shape: 'box', pos: [x, TOP + SILL + SHAFT - 0.09, z], size: [0.3, 0.18, 0.3], color: GRANITE_WARM, material: 'granite' },
        { shape: 'box', pos: [x, TOP + SILL + 0.06, z], size: [0.26, 0.12, 0.26], color: GRANITE_WARM, material: 'granite' },
      );
    }
  }
  wall(p, at(-0.45, 0.3), at(length + 0.45, 0.3), TOP + SILL + SHAFT, TOP + SILL + SHAFT + 0.55, 0.9, 'granite', GRANITE_WARM);
}
colonnade([G.west, G.south], [G.east, G.south], [0, -1]);
colonnade([G.west, G.north], [G.east, G.north], [0, 1]);
colonnade([G.west, G.south], [G.west, G.north], [1, 0]);
colonnade([G.east, G.south], [G.east, G.north], [-1, 0]);

// Lean-to slate roofs of the walk.
const LEAN = 0.4;
const SLAB = (WALK + 1.1) / Math.cos(LEAN);
const ROOF_Y = TOP + SILL + SHAFT + 0.62 + (Math.tan(LEAN) * (WALK + 1.1)) / 2;
for (const [z, pitch] of [[SOUTH - WALK / 2 - 0.35, -LEAN], [NORTH + WALK / 2 + 0.35, LEAN]] as const) {
  p.decor.push({ shape: 'box', pos: [0, ROOF_Y, z], size: [EAST - WEST + 0.4, 0.14, SLAB], color: SLATE, material: 'slate', pitch });
}
for (const [x, roll] of [[WEST + WALK / 2 + 0.35, -LEAN], [EAST - WALK / 2 - 0.35, LEAN]] as const) {
  p.decor.push({
    shape: 'box', pos: [x, ROOF_Y, (SOUTH + NORTH) / 2], size: [SLAB, 0.14, SOUTH - NORTH + 0.4], color: SLATE, material: 'slate', roll,
  });
}

// Garden: box hedges around a well, and gravel paths in a cross.
p.decor.push(
  { shape: 'box', pos: [0, TOP + 0.045, -6], size: [G.east - G.west - 0.6, 0.03, 1.5], color: 0xcabfa6, material: 'sand' },
  { shape: 'box', pos: [0, TOP + 0.045, -6], size: [1.5, 0.03, G.south - G.north - 0.6], color: 0xcabfa6, material: 'sand' },
  { shape: 'cylinder', pos: [0, TOP + 0.4, -6], size: [1.9, 0.8, 1.9], color: GRANITE, material: 'granite' },
  { shape: 'cylinder', pos: [0, TOP + 0.79, -6], size: [1.5, 0.05, 1.5], color: 0x1c2a33, material: 'sea' },
);
p.blockers.push({ pos: [0, TOP + 0.5, -6], size: [1.7, 1, 1.7] }, { pos: [0, TOP + 0.5, -6], size: [1.7, 1, 1.7], yaw: 0.78 });
for (const sx of [-1, 1]) {
  for (const sz of [-1, 1]) {
    const x = sx * 5;
    const z = -6 + sz * 3.9;
    p.boxes.push(
      { pos: [x, TOP + 0.3, z - 1.9], size: [6.4, 0.6, 0.5], color: 0x3f6a34, material: 'grass' },
      { pos: [x, TOP + 0.3, z + 1.9], size: [6.4, 0.6, 0.5], color: 0x3f6a34, material: 'grass' },
      { pos: [x + sx * 3.0, TOP + 0.3, z], size: [0.5, 0.6, 3.3], color: 0x3f6a34, material: 'grass' },
    );
    // Inside the hedge: a small tree or a statue between flowers; on the hedge a line of leaves.
    const beds: PlantKind[][] = [['lavender', 'flowers'], ['hydrangea', 'azalea'], ['camellia', 'flowers'], ['azalea', 'lavender']];
    const bed = beds[(sx + 1) + (sz + 1) / 2]!;
    p.models.push(
      ...plantRow(bed, [x - 2.5, z - 1.1], [x + 2.5, z - 1.1], TOP + 0.04, 6, 0.6),
      ...plantRow([bed[1]!, bed[0]!], [x - 2.5, z + 1.1], [x + 2.5, z + 1.1], TOP + 0.04, 6, 0.6),
      ...plantRow(['bush'], [x - 3, z - 1.9], [x + 3, z - 1.9], TOP + 0.02, 9, 0.8, 0.05),
      ...plantRow(['bush'], [x - 3, z + 1.9], [x + 3, z + 1.9], TOP + 0.02, 9, 0.8, 0.05),
      ...plantRow(['bush'], [x + sx * 3, z - 1.2], [x + sx * 3, z + 1.2], TOP + 0.02, 4, 0.8, 0.05),
    );
    if (sx * sz > 0) p.models.push(plant('sakura', x, TOP, z, 3.6));
    else addStatue(p, sx > 0 ? 'statue-monk' : 'statue-crane', [x, TOP, z], sx > 0 ? 1.4 : 1.6, sx > 0 ? -Math.PI / 2 : 0.8, 0.5);
  }
}

// Ivy on the walls of the walk, pots at the doors, statues in the church.
p.models.push(
  ...ivyWall([EAST - 0.42, 3], [EAST - 0.42, -11], TOP + 2.2, -Math.PI / 2, 5, 2.4),
  ...ivyWall([-10, NORTH + 0.42], [10, NORTH + 0.42], TOP + 2.3, 0, 7, 2.4),
  ...plantRow(['fern', 'camellia'], [EAST - 0.95, -1], [EAST - 0.95, -11], TOP, 5, 0.75),
  ...plantRow(['camellia', 'fern'], [-9, NORTH + 0.65], [9, NORTH + 0.65], TOP, 6, 0.75, 0.05, 0.45),
);
addStatue(p, 'statue-swordsman', [-5.5, 0, 38.6], 2.4, Math.PI / 2, 0.7);
addStatue(p, 'statue-monk', [5.4, 0, 27], 1.7, -Math.PI / 2, 0.7);
addStatue(p, 'statue-dragon', [-5.3, 0, 21], 1.8, Math.PI / 2, 0.7);

/** Sun through the tall west windows of the church, and over the roof into the walk. */
const shafts: ShaftDef[] = [36, 30, 24, 18].map((z) => (
  { from: [-5.8, 8.6, z], to: [2.6, 0, z - 3], width: [1.7, 2.6], color: 0xffe3ae, strength: 0.26 }
));

// Buildings of the abbey around the cloister: the dining hall at the north, the dormitory at the east.
p.decor.push(
  { shape: 'box', pos: [0, TOP + 5, NORTH - 5.4], size: [EAST - WEST + 1, 12, 10], color: GRANITE_WARM, material: 'granite' },
  { shape: 'box', pos: [0, TOP + 11.6, NORTH - 3.0], size: [EAST - WEST + 1.6, 0.2, 6.6], color: SLATE, material: 'slate', pitch: 0.7 },
  { shape: 'box', pos: [EAST + 5.5, TOP + 4, -4], size: [10, 12, 18], color: GRANITE_WARM, material: 'granite' },
  { shape: 'box', pos: [EAST + 3.2, TOP + 10.7, -4], size: [6.6, 0.2, 18.6], color: SLATE, material: 'slate', roll: 0.7 },
);
for (const x of [-9, -3, 3, 9]) {
  p.decor.push({ shape: 'box', pos: [x, TOP + 7.6, NORTH - 0.36], size: [0.9, 3.4, 0.1], color: 0xffe2b0, material: 'glass' });
}

// End of the stairs down.
p.boxes.push({ pos: [32.4, 0, EXIT_Z], size: [0.6, 8, 5.4], color: 0x0c0c10 });

torch(p, -5.7, 3.4, 33, 26, 16);
torch(p, 5.7, 3.4, 21, 26, 16);
torch(p, 1.5, 3.4, 13.2);
torch(p, EAST - 0.6, TOP + 2.9, 0);
torch(p, 0, TOP + 2.9, NORTH + 0.6);
torch(p, 21, 1.6, EXIT_Z - 1.4);

bay(p, SEA, 240);
// A small island far out in the bay.
p.decor.push(
  { shape: 'cone', pos: [-330, SEA + 9, -120], size: [120, 24, 80], color: 0x6a7782, material: 'backdrop' },
  { shape: 'box', pos: [-150, SEA + 0.05, -30], size: [220, 0.04, 260], color: 0x4f6f84, material: 'sea' },
);

/**
 * Tide Rock 4: the top of the rock. From the nave of the abbey church, steps go up to the cloister: a garden in a
 * covered walk of thin double columns, with three bays wide open to the sea. Stairs at its far corner go down again.
 */
export const cloister: LevelDef = rockLevel(p, {
  id: 'cloister',
  name: 'Cloister Garden',
  weapons: ['katana', 'nunchaku', 'shuriken', 'staff'],
  playerStart: { pos: [0, 0, 40.5], yaw: 0 },
  props: [
    { pos: [-5.2, 0.5, 14.5], size: [1, 1, 1], color: 0xa9793f, material: 'crate', hp: 100 },
    { pos: [EAST - 1, TOP + 0.53, SOUTH - 1], size: [0.72, 1.05, 0.72], color: 0x7a4a2a, material: 'barrel', hp: 50 },
    { pos: [WEST + 1, TOP + 0.53, NORTH + 1], size: [0.72, 1.05, 0.72], color: 0x7a4a2a, material: 'barrel', hp: 50 },
  ],
  breakables: [],
  shafts,
  villagers: [
    { kind: 'villager-elder', pos: [3.6, 0.1, 35.4], yaw: Math.PI / 2 },
    { kind: 'villager-woman', pos: [EAST - 1.5, TOP + 0.1, -8], yaw: Math.PI / 2, patrol: [[EAST - 1.5, -8], [EAST - 1.5, -4]] },
    { kind: 'villager-worker', pos: [1.2, TOP + 0.1, -8.6], yaw: Math.PI },
  ],
  bounds: { min: [WEST - 1, -6, NORTH - 1], max: [33, 30, 45.5] },
  enemies: [
    { kind: 'guard', pos: [0, 0.1, 29], yaw: Math.PI, patrol: [[0, 31], [0, 19]] },
    { kind: 'swordsman', pos: [1.5, 0.1, 18], yaw: Math.PI },
    { kind: 'ninja', pos: [WEST + 1.6, TOP + 0.1, 1], yaw: Math.PI },
    { kind: 'chainman', pos: [EAST - 1.6, TOP + 0.1, 0], yaw: Math.PI },
    { kind: 'brute', pos: [-2.6, TOP + 0.1, -6], yaw: Math.PI },
    { kind: 'archer', pos: [WEST + 1.6, TOP + 0.1, -12], yaw: Math.PI },
    { kind: 'archer', pos: [-3, TOP + 0.1, EXIT_Z], yaw: Math.PI },
  ],
  exit: {
    door: { pos: [29.5, -3 + 1.75, EXIT_Z], size: [0.3, 3.5, WALK], color: OAK, material: 'door' },
    zone: { pos: [31, -1.5, EXIT_Z], size: [1.8, 3, WALK] },
    next: 'ramparts',
    approach: [
      // Round the walk by its west side: the bot then meets the enemies of all four sides.
      [0, 12.6], [0, 7.4], [0, SOUTH - WALK / 2], [WEST + WALK / 2, SOUTH - WALK / 2], [WEST + WALK / 2, EXIT_Z], [16, EXIT_Z],
      [25.5, EXIT_Z], [29, EXIT_Z],
    ],
  },
  // Clear afternoon on the top of the rock: bright garden, deep shade in the walk, the bay far below.
  environment: rockEnvironment({
    sky: { horizon: 0xe9dcc4, mid: 0x9dbbd8, zenith: 0x3a62a0 },
    heaven: daySky({ clouds: 0.46, birds: { count: 15, height: 24, radius: 46, color: 0xe4e8ec } }),
    petals: { count: 60, color: 0xffd0de },
    fog: { color: 0xc8d2da, density: 0.002 },
    key: { pos: [-22, 38, 16], color: 0xfff1da, intensity: 3.1 },
    wetness: 0.05,
    ambient: { sky: 0xb4c8dc, ground: 0x6f6a5c, intensity: 1.7 },
  }),
});
