import type { LevelDef } from '../level.ts';
import { addStatue, daySky, ivyWall, plant, plantRow } from './garden.ts';
import {
  bay, boundsOf, column, floor, gateWall, GRANITE, GRANITE_DARK, GRANITE_WARM, OAK, parapet, parts, path, rockEnvironment, rockLevel,
  rockUnder, SLATE, spot, torch, tower, wall,
} from './rock.ts';
import type { PathNode } from './rock.ts';

const WIDTH = 5;
/** Height of the gatehouse and the guard hall. */
const HALL = 11;
/** Height of the west terrace and the church. */
const TOP = 19;
const SEA = -70;

/** The great outer stair: two flights between the abbey wall and the sea side. */
const OUTER: PathNode[] = [
  { at: [0, 0, 45] },
  { at: [0, 0, 38] },
  { at: [0, 6, 25] },
  { at: [0, 6, 19] },
  { at: [0, HALL, 8], left: 'open', right: 'open' },
  { at: [0, HALL, -12] },
];
/** The inner stair: out of the hall, a turn, and up between two high buildings to the terrace. */
const INNER: PathNode[] = [
  { at: [0, HALL, -12] },
  { at: [0, HALL, -18.5] },
  { at: [20.5, TOP, -18.5], left: 'open', right: 'open' },
  { at: [26, TOP, -18.5] },
];

const p = parts();
path(p, OUTER, { width: WIDTH, left: 'cliff', right: 'parapet' });
path(p, INNER, { width: WIDTH, left: 'cliff', right: 'cliff' });
wall(p, [-4, 45.6], [4, 45.6], -2, 7, 1.2);
p.decor.push({ shape: 'box', pos: [0, 1.8, 44.96], size: [3.4, 3.6, 0.12], color: OAK, material: 'door' });

// Gatehouse: a gate between two round towers with slate roofs.
gateWall(p, [-8, 6.5], [8, 6.5], HALL, HALL + 12, 3.6, 4.2, 2);
tower(p, -5, 8, 2.4, 2, HALL + 14, 6);
tower(p, 5, 8, 2.4, 2, HALL + 14, 6);

// Guard hall: a low dark room with four columns.
floor(p, [-7.5, 6], [7.5, -12.5], HALL, 'stone', 0x8f897c, 3);
wall(p, [-7.5, 6], [-7.5, -12.5], HALL - 1, HALL + 7, 1);
wall(p, [7.5, 6], [7.5, -12.5], HALL - 1, HALL + 7, 1);
gateWall(p, [-8, -12.5], [8, -12.5], HALL, HALL + 7, 3.6, 3.8, 1.2);
p.boxes.push({ pos: [0, HALL + 6.5, -3.2], size: [16, 1, 19.6], color: GRANITE_DARK, material: 'granite' });
for (const x of [-3.6, 3.6]) for (const z of [1, -7]) column(p, x, z, HALL, 6, 0.42);

// Two bridges go over the inner stair, from one building to the other.
for (const [x, y] of [[8.5, 18.6], [15, 21.8]] as const) {
  p.boxes.push({ pos: [x, y + 0.6, -18.5], size: [1.8, 1.2, 7], color: GRANITE_WARM, material: 'granite' });
  p.decor.push({ shape: 'box', pos: [x, y + 1.9, -18.5], size: [2.3, 0.14, 7], color: SLATE, material: 'slate' });
  for (const side of [-1, 1]) {
    p.decor.push({
      shape: 'box', pos: [x, y - 0.25, -18.5 + side * 1.9], size: [1.7, 0.5, 1.6], color: GRANITE_DARK, material: 'granite',
      pitch: side * 0.6,
    });
  }
}

// West terrace: open to the sea at the south and at the east. The front of the abbey church is at its north side.
floor(p, [25.5, -3], [51, -33], TOP, 'stone', 0x9a9488, 3);
parapet(p, [26, -3.3], [50.7, -3.3], TOP, false);
parapet(p, [50.7, -3.3], [50.7, -33], TOP, false);
wall(p, [25.5, -3.5], [51, -3.5], SEA, TOP - 0.55, 0.8);
wall(p, [50.9, -3.5], [50.9, -52], SEA, TOP - 0.55, 0.8);
wall(p, [26, -3], [26, -16], TOP - 1, TOP + 11, 1, 'granite', GRANITE_DARK);
wall(p, [26, -21], [26, -33], TOP - 1, TOP + 11, 1, 'granite', GRANITE_DARK);
gateWall(p, [25.5, -33], [51, -33], TOP, TOP + 17, 3.8, 4.6, 1.6, GRANITE_WARM);
p.boxes.push({ pos: [38.25, TOP + 8.5, -48.5], size: [25.5, 17, 20], color: GRANITE_WARM, material: 'granite' });
for (const side of [-1, 1]) {
  p.decor.push({
    shape: 'box', pos: [38.25 + side * 6.6, TOP + 21, -43], size: [15.6, 0.3, 21.4], color: SLATE, material: 'slate', roll: -side * 0.6,
  });
}
p.decor.push(
  { shape: 'box', pos: [38.25, TOP + 31, -50], size: [8, 28, 8], color: GRANITE, material: 'granite' },
  { shape: 'cone', pos: [38.25, TOP + 57, -50], size: [9, 24, 9], color: SLATE, material: 'slate' },
  { shape: 'sphere', pos: [38.25, TOP + 70, -50], size: [1.2, 2.4, 1.2], color: 0xffd76a, material: 'glow' },
  { shape: 'cylinder', pos: [38.25, TOP + 10.5, -32.1], size: [4.4, 0.14, 4.4], color: 0xffd9a0, material: 'glass', pitch: Math.PI / 2 },
);
for (const x of [31, 45.5]) {
  p.decor.push({ shape: 'box', pos: [x, TOP + 6, -32.15], size: [1.5, 5, 0.12], color: 0xffd9a0, material: 'glass' });
}
tower(p, 50.4, -3.6, 2.6, SEA, TOP + 3.2, 4);
floor(p, [36, -33], [40.5, -38], TOP, 'stone', 0x8f897c, 3);
p.boxes.push({ pos: [38.25, TOP + 3, -38.2], size: [5, 6, 0.4], color: 0x0c0c10 });
wall(p, [35.9, -33.8], [35.9, -38], TOP, TOP + 6, 0.4, 'default', 0x0c0c10);
wall(p, [40.6, -33.8], [40.6, -38], TOP, TOP + 6, 0.4, 'default', 0x0c0c10);

torch(p, 2.1, 2.9, 37.5);
torch(p, -2.1, 8.9, 19.5);
torch(p, -6.7, HALL + 3.2, -3, 26, 15);
torch(p, 6.7, HALL + 3.2, -3, 26, 15);
torch(p, 2.2, HALL + 3.0, -15.5);
torch(p, 35.6, TOP + 3.2, -32.2);
torch(p, 40.9, TOP + 3.2, -32.2);

rockUnder(p, [...OUTER, ...INNER], SEA, 11);
bay(p, SEA, 220);
p.decor.push({ shape: 'cone', pos: [300, SEA + 12, 120], size: [110, 26, 70], color: 0x6a7782, material: 'backdrop' });

// Beams of light through the gate of the hall, statues in the hall and on the terrace, a small garden at the church.
addStatue(p, 'statue-swordsman', [-6.2, HALL, -7], 2.6, Math.PI / 2, 0.6);
addStatue(p, 'statue-swordsman', [6.2, HALL, 1], 2.6, -Math.PI / 2, 0.6);
addStatue(p, 'statue-dragon', [31.4, TOP, -30], 2.2, 0.3, 0.8);
addStatue(p, 'statue-dragon', [45.2, TOP, -30], 2.2, -0.3, 0.8);
addStatue(p, 'statue-crane', [47.6, TOP, -6.4], 1.8, -2.4, 0.4);
p.models.push(
  plant('green-tree', 29.8, TOP, -26, 5.8), plant('green-tree', 48, TOP, -16.5, 6),
  ...plantRow(['lavender', 'bush', 'flowers', 'azalea'], [27.2, -23.4], [27.2, -31.6], TOP, 8, 0.75),
  ...plantRow(['bush', 'lavender', 'flowers'], [49.9, -8], [49.9, -31], TOP, 15, 0.65),
  ...plantRow(['flowers', 'bush', 'lavender'], [30, -4.2], [46, -4.2], TOP, 12, 0.6),
  ...plantRow(['flowers', 'azalea'], [27.6, -31.7], [35, -31.7], TOP, 6, 0.6),
  ...plantRow(['azalea', 'flowers'], [41.6, -31.7], [49, -31.7], TOP, 6, 0.6),
  ...ivyWall([26.6, -5], [26.6, -14], TOP + 3.6, Math.PI / 2, 4, 3.6), ...ivyWall([-2.45, 44], [-2.45, 27], 5.4, Math.PI / 2, 6, 3.6),
  ...plantRow(['fern', 'grass-tuft', 'flowers'], [-2, 44], [-2, 38.6], 0, 5, 0.5),
  ...plantRow(['fern', 'flowers'], [-2, 24], [-2, 21.3], 6, 3, 0.5),
);
p.blockers.push({ pos: [29.8, TOP + 1.2, -26], size: [0.5, 2.4, 0.5] }, { pos: [48, TOP + 1.2, -16.5], size: [0.5, 2.4, 0.5] });

const outer = (index: number, t: number, across = 0): [number, number, number] => spot(OUTER, WIDTH, index, t, across);

/**
 * Tide Rock 3: the great stair of the abbey. Two flights go up to the gatehouse and the guard hall; the inner stair
 * goes on below two bridges to the west terrace, high above the bay.
 */
export const stairs: LevelDef = rockLevel(p, {
  id: 'stairs',
  name: 'Abbey Stairs',
  weapons: ['katana', 'nunchaku', 'shuriken', 'staff'],
  playerStart: { pos: [0, 0, 43], yaw: 0 },
  props: [
    { pos: [-1.6, 6.5, 20.5], size: [1, 1, 1], color: 0xa9793f, material: 'crate', hp: 100 },
    { pos: [-5.6, HALL + 0.5, 3.5], size: [1, 1, 1], color: 0xa9793f, material: 'crate', hp: 100 },
    { pos: [-5.4, HALL + 0.5, 2.2], size: [1, 1, 1], color: 0xa9793f, material: 'crate', hp: 100 },
    { pos: [28.5, TOP + 0.53, -6], size: [0.72, 1.05, 0.72], color: 0x7a4a2a, material: 'barrel', hp: 50 },
  ],
  breakables: [],
  villagers: [
    { kind: 'villager-elder', pos: [1.6, 6.1, 21.6], yaw: Math.PI / 2 },
    { kind: 'villager-woman', pos: [31, TOP + 0.1, -11], yaw: Math.PI, patrol: [[31, -11], [36, -7]] },
  ],
  shafts: [
    { from: [0, HALL + 5.4, 5.4], to: [0, HALL, -4], width: [3.2, 4.6], color: 0xfff0cc, strength: 0.2 },
    { from: [0.8, HALL + 4.4, -12], to: [-1.4, HALL, -5.6], width: [2.6, 3.8], color: 0xffe9c4, strength: 0.16 },
  ],
  bounds: boundsOf([...OUTER, ...INNER].map((n) => n.at).concat([[51, TOP, -38]]), 9),
  enemies: [
    { kind: 'brawler', pos: outer(2, 0.4), yaw: Math.PI },
    { kind: 'archer', pos: outer(2, 0.8, 1.2), yaw: Math.PI },
    { kind: 'swordsman', pos: [0, HALL + 0.1, 3], yaw: Math.PI },
    { kind: 'ninja', pos: [-4.5, HALL + 0.1, -4], yaw: Math.PI },
    { kind: 'guard', pos: [3, HALL + 0.1, -8], yaw: Math.PI, patrol: [[5, -9], [5, 2], [-5, 2], [-5, -9]] },
    { kind: 'chainman', pos: [0, HALL + 0.1, -17], yaw: Math.PI },
    { kind: 'archer', pos: [23, TOP + 0.1, -18.5], yaw: Math.PI / 2 },
    { kind: 'ninja', pos: [40, TOP + 0.1, -9], yaw: Math.PI },
    { kind: 'guard', pos: [45, TOP + 0.1, -24], yaw: Math.PI, patrol: [[46, -28], [46, -8], [31, -8], [31, -28]] },
    { kind: 'brute', pos: [38, TOP + 0.1, -26], yaw: Math.PI },
  ],
  exit: {
    door: { pos: [38.25, TOP + 2.3, -33], size: [3.8, 4.6, 0.4], color: OAK, material: 'door' },
    zone: { pos: [38.25, TOP + 1.5, -36], size: [3.8, 3, 2] },
    next: 'cloister',
    approach: [
      ...OUTER.map((n): [number, number] => [n.at[0], n.at[2]]), [0, -18.5], [20.5, -18.5], [28, -18.5], [38.25, -24], [38.25, -32],
    ],
  },
  // High noon above the bay: clear light, a far horizon.
  environment: rockEnvironment({
    sky: { horizon: 0xe6dcc8, mid: 0x9dbbd8, zenith: 0x3c64a0 },
    heaven: daySky({ clouds: 0.42, birds: { count: 15, height: 44, radius: 60, color: 0xe4e8ec } }),
    fog: { color: 0xc6d0d8, density: 0.0022 },
    key: { pos: [18, 40, 28], color: 0xfff0d8, intensity: 3.0 },
    wetness: 0.1,
  }),
});
