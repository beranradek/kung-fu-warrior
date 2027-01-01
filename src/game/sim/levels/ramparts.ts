import type { LevelDef } from '../level.ts';
import { addStatue, daySky, ivyWall, plant, plantRow } from './garden.ts';
import {
  bay, boundsOf, floor, FOOT, GRANITE_DARK, OAK, parapet, parts, path, rockEnvironment, rockLevel, rockUnder, spot, torch, tower, wall,
} from './rock.ts';
import type { PathNode } from './rock.ts';

const WIDTH = 3.6;
const SEA = -24;
/** Height of the bastion and of the gate at the end. */
const BASTION = -9;
const GATE = -13;

/** Wall walk: from the abbey down along the sea side of the rock. */
const WALK: PathNode[] = [
  { at: [0, 0, 45] },
  { at: [0, 0, 36] },
  { at: [0, -4, 27] },
  { at: [0, -4, 14], left: 'houses' },
  { at: [3, -6.2, -2] },
  { at: [3, -6.2, -10] },
  { at: [20, BASTION, -10], left: 'open', right: 'open' },
  { at: [26, BASTION, -10] },
];
/** Last stairs: from the bastion down to the gate of the village. */
const LAST: PathNode[] = [
  { at: [35, BASTION, -19], left: 'open', right: 'open' },
  { at: [35, BASTION, -21] },
  { at: [35, GATE, -30] },
  { at: [35, GATE, -39] },
];

const p = parts();
path(p, WALK, { width: WIDTH, left: 'cliff', right: 'parapet', seed: 3 });
path(p, LAST, { width: WIDTH, left: 'cliff', right: 'parapet' });
wall(p, [-3, 45.6], [3, 45.6], -2, 6, 1.2);
p.decor.push({ shape: 'box', pos: [0, 1.8, 44.96], size: [3, 3.6, 0.12], color: OAK, material: 'door' });

// Watch tower at the wall walk.
tower(p, 5.4, 20.5, 3, SEA - FOOT, -1.5, 5);

// The round bastion: a wide platform with merlons all around.
floor(p, [25.5, -0.5], [44.5, -19.5], BASTION, 'cobble', 0x8d877a, 3);
parapet(p, [25.8, -0.8], [44.2, -0.8], BASTION);
parapet(p, [44.2, -0.8], [44.2, -19.2], BASTION);
parapet(p, [44.2, -19.2], [36.8, -19.2], BASTION);
parapet(p, [33.2, -19.2], [25.8, -19.2], BASTION);
wall(p, [25.8, -0.5], [25.8, -8.2], BASTION - 1, BASTION + 9, 1, 'granite', GRANITE_DARK);
wall(p, [25.8, -11.8], [25.8, -19.5], BASTION - 1, BASTION + 9, 1, 'granite', GRANITE_DARK);
p.decor.push({
  shape: 'cylinder', pos: [35, (BASTION + SEA - FOOT) / 2 - 0.4, -10], size: [27, BASTION - SEA + FOOT - 0.8, 27],
  color: 0x9a9488, material: 'granite',
});
// Signal fire in an iron basket.
p.decor.push(
  { shape: 'cylinder', pos: [40.5, BASTION + 0.5, -4.5], size: [0.9, 1, 0.9], color: 0x1c1c20 },
  { shape: 'sphere', pos: [40.5, BASTION + 1.15, -4.5], size: [0.8, 0.6, 0.8], color: 0xffa040, material: 'glow' },
);
p.blockers.push({ pos: [40.5, BASTION + 0.7, -4.5], size: [0.9, 1.4, 0.9] });
p.lights.push({ pos: [40.5, BASTION + 1.6, -4.5], color: 0xff8a30, intensity: 60, range: 22, flicker: 0.8 });

// The gate of the village, seen from the inside: the walk ends where it started.
wall(p, [32, -39.6], [38, -39.6], GATE - 1, GATE + 7, 1.2);

torch(p, -1.5, 2.9, 44);
torch(p, -1.5, -1.1, 26);
torch(p, 1.5, -3.6, -9.6);
torch(p, 33.5, GATE + 2.9, -33);

rockUnder(p, [...WALK, ...LAST], SEA, 9);
bay(p, { y: SEA, flats: 150 });
// The abbey on the top of the rock, behind the walker.
p.decor.push(
  { shape: 'cylinder', pos: [-70, 10, 30], size: [120, 40, 110], color: 0x5d6670, material: 'backdrop' },
  { shape: 'box', pos: [-70, 44, 30], size: [70, 30, 44], color: 0x626b76, material: 'backdrop' },
  { shape: 'box', pos: [-70, 70, 30], size: [14, 30, 14], color: 0x626b76, material: 'backdrop' },
  { shape: 'cone', pos: [-70, 98, 30], size: [12, 28, 12], color: 0x59626c, material: 'backdrop' },
  { shape: 'sphere', pos: [-70, 114, 30], size: [2.4, 4, 2.4], color: 0xffd76a, material: 'glow' },
);

// Plants on the wall walk and on the bastion, statues that look out over the bay.
addStatue(p, 'statue-dragon', [42.6, BASTION, -2.6], 2.1, 2.4, 0.7);
addStatue(p, 'statue-swordsman', [27.4, BASTION, -17.6], 2.4, 0.8, 0.7);
addStatue(p, 'guardian-statue', [32.2, BASTION, -17.8], 1.6, 0, 0.4);
addStatue(p, 'guardian-statue', [37.8, BASTION, -17.8], 1.6, 0, 0.4);
p.models.push(
  ...plantRow(['bush', 'lavender', 'flowers', 'azalea'], [29.4, -1.7], [40, -1.7], BASTION, 9, 0.65),
  ...plantRow(['flowers', 'bush', 'lavender'], [43.4, -5], [43.4, -16], BASTION, 9, 0.65),
  ...plantRow(['fern', 'flowers', 'grass-tuft'], [-1.4, 44], [-1.4, 37], 0, 6, 0.5),
  ...ivyWall([-1.75, 44], [-1.75, 29], 3.4, Math.PI / 2, 6, 3.6),
  ...ivyWall([26.35, -2], [26.35, -7.6], BASTION + 3.2, Math.PI / 2, 3, 3.4),
  ...ivyWall([26.35, -12.6], [26.35, -18], BASTION + 3.2, Math.PI / 2, 3, 3.4),
  plant('green-tree', 29, BASTION, -14.8, 4.9),
  // Trees on the terraces of the rock below the wall.
  plant('cedar', 12.4, -10.4, 38, 9), plant('green-tree', 13.2, -12.4, 27, 7.4), plant('cedar', 12.8, -12.4, 9, 10),
  plant('green-tree', 16.1, -16, 3.2, 7.2),
);
p.blockers.push({ pos: [29, BASTION + 1.2, -14.8], size: [0.45, 2.4, 0.45] });

const on = (index: number, t: number, across = 0): [number, number, number] => spot(WALK, WIDTH, index, t, across);

/**
 * Tide Rock 5: the way back. The wall walk goes down along the sea side of the rock, by a watch tower, to a round
 * bastion. The last enemies hold it; behind them, stairs go down to the gate of the village.
 */
export const ramparts: LevelDef = rockLevel(p, {
  id: 'ramparts',
  name: 'Sea Ramparts',
  weapons: ['katana', 'nunchaku', 'shuriken', 'staff'],
  playerStart: { pos: [0, 0, 43], yaw: 0 },
  props: [
    { pos: [-1, -3.5, 17], size: [1, 1, 1], color: 0xa9793f, material: 'crate', hp: 100 },
    { pos: [28, BASTION + 0.53, -2.5], size: [0.72, 1.05, 0.72], color: 0x7a4a2a, material: 'barrel', hp: 50 },
    { pos: [29, BASTION + 0.53, -3.1], size: [0.72, 1.05, 0.72], color: 0x7a4a2a, material: 'barrel', hp: 50 },
    { pos: [42, BASTION + 0.5, -17], size: [1, 1, 1], color: 0xa9793f, material: 'crate', hp: 100 },
  ],
  breakables: [],
  villagers: [
    { kind: 'villager-elder', pos: on(0, 0.75, -0.9), yaw: Math.PI / 2 },
    { kind: 'villager-worker', pos: [29.4, BASTION + 0.1, -4.6], yaw: Math.PI },
  ],
  bounds: boundsOf([...WALK, ...LAST].map((n) => n.at).concat([[44.5, BASTION, -10]]), 6),
  enemies: [
    { kind: 'ninja', pos: on(2, 0.5), yaw: Math.PI },
    { kind: 'chainman', pos: on(3, 0.5), yaw: Math.PI },
    { kind: 'swordsman', pos: on(4, 0.5), yaw: Math.PI },
    { kind: 'archer', pos: on(5, 0.85), yaw: -Math.PI / 2 },
    { kind: 'guard', pos: [30, BASTION + 0.1, -6], yaw: Math.PI / 2, patrol: [[30, -4], [41, -4], [41, -16], [30, -16]] },
    { kind: 'brawler', pos: [32, BASTION + 0.1, -14], yaw: Math.PI / 2 },
    { kind: 'archer', pos: [42, BASTION + 0.1, -10], yaw: Math.PI / 2 },
    { kind: 'ninja', pos: [38, BASTION + 0.1, -15], yaw: Math.PI / 2 },
    { kind: 'brute', pos: [36, BASTION + 0.1, -10], yaw: Math.PI / 2 },
    { kind: 'guard', pos: [35, GATE + 0.1, -33], yaw: Math.PI },
  ],
  exit: {
    door: { pos: [35, GATE + 1.75, -36.5], size: [WIDTH, 3.5, 0.3], color: OAK, material: 'door' },
    zone: { pos: [35, GATE + 1.5, -38], size: [WIDTH, 3, 1.6] },
    next: 'sakura',
    approach: [...WALK.map((n): [number, number] => [n.at[0], n.at[2]]), [35, -10], [35, -19], [35, -21], [35, -30], [35, -36]],
  },
  // Sunset over the bay: a low red sun, long shadows, the tide comes back.
  environment: rockEnvironment({
    sky: { horizon: 0xf6b98a, mid: 0xb7a6c0, zenith: 0x3d4f86 },
    heaven: daySky({
      clouds: 0.55, cloudLight: 0xffc49a, cloudShade: 0x8a7a9c, birds: { count: 15, height: 12, radius: 58, color: 0x4a4450 },
    }),
    fog: { color: 0xcdbdb6, density: 0.005 },
    key: { pos: [30, 14, 24], color: 0xffc08a, intensity: 2.8 },
    ambient: { sky: 0xa9b4d0, ground: 0x6a5c54, intensity: 1.5 },
    glowColor: 0xff9a50,
    wetness: 0.35,
  }),
});
