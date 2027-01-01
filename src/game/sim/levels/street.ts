import type { BoxDef, LevelDef } from '../level.ts';
import { barrel } from './kit.ts';
import {
  bay, boundsOf, fence, floor, GRANITE, GRANITE_DARK, GRANITE_WARM, house, OAK, parapet, parts, path, rockEnvironment, rockLevel,
  houseKey, rockSilhouette, rockUnder, SLATE, spot, torch, wall,
} from './rock.ts';
import type { PathNode } from './rock.ts';
import { addStatue, ivyWall, plant, plantRow } from './garden.ts';
import type { PlantKind } from './garden.ts';
import { bedroom, livingRoom, storeRoom } from './rooms.ts';
import type { Household } from './rooms.ts';

const WIDTH = 4.5;
/** The street: from the gate at the foot up to the church square. */
const STREET: PathNode[] = [
  { at: [0, 0, 46] },
  { at: [0, 0, 38] },
  { at: [-3, 2, 24] },
  { at: [-6, 4, 10] },
  { at: [-2, 5.6, -3], right: 'parapet' },
  { at: [5, 7.4, -15] },
  { at: [6, 9, -28] },
  { at: [6, 9, -34] },
];
const SQUARE = 9;
const TOP = 14;
/** Stairs from the square up to the abbey, along the east wall of the church. */
const STEPS: PathNode[] = [
  { at: [12.5, SQUARE, -51], left: 'open', right: 'open' },
  { at: [12.5, SQUARE, -53.5] },
  { at: [12.5, TOP, -64] },
  { at: [12.5, TOP, -73] },
];

const p = parts();
/** Furniture and people of the three open houses. */
const home: Household = { parts: p, breakables: [], props: [], villagers: [] };
path(p, STREET, {
  width: WIDTH, left: 'houses', right: 'houses', seed: 1,
  rooms: {
    [houseKey(1, 'right', 0)]: livingRoom(home), [houseKey(2, 'left', 0)]: storeRoom(home), [houseKey(3, 'left', 0)]: bedroom(home),
  },
});
path(p, STEPS, { width: 4, left: 'wall', right: 'parapet', wallHeight: 4 });

// Shut gate behind the start.
wall(p, [-7, 47], [7, 47], -2, 7, 1.2);
p.decor.push({ shape: 'box', pos: [0, 1.8, 46.36], size: [3.4, 3.6, 0.12], color: OAK, material: 'door' });

// Church square. The two houses at its west side take x from -6 to 0: the open square is x from 0 to 18.
floor(p, [-7, -34], [19, -52.5], SQUARE, 'cobble');
house(p, [-6, -34], [-6, -43], -1, { base: SQUARE, floors: 2, sign: 0x2b3a55 });
house(p, [-6, -43], [-6, -52], -1, { base: SQUARE, floors: 1, plaster: 0xd9c7a6 });
house(p, [3.75, -34], [-6, -34], -1, { base: SQUARE, floors: 1, depth: 4 });
house(p, [18, -34], [8.25, -34], -1, { base: SQUARE, floors: 2, depth: 4, sign: 0x9c2b1f, plaster: 0xe3cdb2 });
parapet(p, [18, -34], [18, -52], SQUARE);
wall(p, [18.3, -30], [18.3, -75], -40, SQUARE - 0.55, 0.6);
wall(p, [14.5, -52.2], [18.5, -52.2], SQUARE - 2, SQUARE + 4, 0.8);

// The church: nave, west tower with a slate spire, door and a round window.
const church: BoxDef[] = [
  { pos: [2.2, SQUARE + 5, -62], size: [16.4, 14, 19], color: GRANITE_WARM, material: 'granite' },
  { pos: [-3.5, SQUARE + 11, -55.5], size: [5, 26, 5], color: GRANITE, material: 'granite' },
];
p.boxes.push(...church);
for (const side of [-1, 1]) {
  p.decor.push({
    shape: 'box', pos: [2.2 + side * 4.3, SQUARE + 14.6, -62], size: [10.4, 0.3, 19.6], color: SLATE, material: 'slate',
    roll: -side * 0.62,
  });
}
p.decor.push(
  { shape: 'cone', pos: [-3.5, SQUARE + 28.5, -55.5], size: [6.6, 9, 6.6], color: SLATE, material: 'slate' },
  { shape: 'box', pos: [3.5, SQUARE + 1.7, -52.45], size: [2.4, 3.4, 0.14], color: OAK, material: 'door' },
  { shape: 'box', pos: [3.5, SQUARE + 3.6, -52.4], size: [3.2, 0.4, 0.3], color: GRANITE_DARK, material: 'granite' },
  { shape: 'cylinder', pos: [3.5, SQUARE + 7.4, -52.46], size: [2.8, 0.12, 2.8], color: 0xffd9a0, material: 'glass', pitch: Math.PI / 2 },
  { shape: 'box', pos: [-3.5, SQUARE + 15, -52.96], size: [1.0, 2.4, 0.1], color: 0x15161a },
  // Well in the middle of the square.
  { shape: 'cylinder', pos: [4, SQUARE + 0.45, -42], size: [2.2, 0.9, 2.2], color: GRANITE_DARK, material: 'granite' },
  { shape: 'cylinder', pos: [4, SQUARE + 0.88, -42], size: [1.7, 0.06, 1.7], color: 0x1c2a33, material: 'well' },
);
p.blockers.push({ pos: [4, SQUARE + 0.6, -42], size: [1.9, 1.2, 1.9] }, { pos: [4, SQUARE + 0.6, -42], size: [1.9, 1.2, 1.9], yaw: 0.78 });

// End of the stairs: the door of the abbey.
wall(p, [9.5, -73.5], [15.5, -73.5], TOP - 1, TOP + 6, 1);
fence(p, [10.3, -51], [10.3, -53], SQUARE, SQUARE + 6);
torch(p, -1.9, 2.9, 37);
torch(p, -3.6, 6.9, 10.5);
torch(p, 2.9, 10.0, -15.5);
torch(p, 0.4, SQUARE + 2.9, -43);
torch(p, 10.75, TOP + 2.6, -67);
torch(p, 8.4, SQUARE + 2.9, -34.4);

rockUnder(p, [...STREET, { at: [4, SQUARE, -45] }, { at: [6, SQUARE, -62] }, ...STEPS], -32);
bay(p, { y: -32, flats: 250 });
rockSilhouette(p, -40, -110, -190, 1.15, 0x66707c);

// Green in the street: plants at the feet of the houses, ivy, trees and a statue on the square.
const along = (index: number, t: number, across: number, kind: PlantKind, height: number): void => {
  const [x, y, z] = spot(STREET, WIDTH, index, t, across);
  p.models.push(plant(kind, x, y - 0.17, z, height));
};
const GREEN: PlantKind[] = ['bush', 'flowers', 'azalea', 'fern', 'hydrangea', 'lavender'];
for (const [index, steps] of [[0, 3], [1, 6], [2, 6], [3, 5], [4, 5], [5, 5]] as const) {
  for (let i = 0; i < steps; i++) {
    // Not in front of the doors of the open houses.
    const t = (i + 0.5) / steps;
    for (const side of [-1, 1]) {
      if ((i + index + (side > 0 ? 1 : 0)) % 3 === 0) continue;
      const door = [[1, -1], [2, 1], [3, 1]].some(([k, s]) => k === index && s === side) && t < 0.45;
      if (!door) along(index, t, side * (WIDTH / 2 - 0.47), GREEN[(i * 2 + index + (side > 0 ? 3 : 0)) % GREEN.length]!, 0.55);
    }
  }
}
p.models.push(
  plant('green-tree', 16, SQUARE, -40.8, 4.3), plant('green-tree', 2.8, SQUARE, -46.8, 5.1),
  ...plantRow(['lavender', 'flowers', 'bush'], [17.2, -39], [17.2, -50.5], SQUARE, 9, 0.6),
  ...plantRow(['azalea', 'bush', 'flowers'], [5.6, -51.9], [9.6, -51.9], SQUARE, 5, 0.65),
  ...ivyWall([10.4, -53], [10.4, -62], SQUARE + 3.4, Math.PI / 2, 5, 3), ...ivyWall([-0.8, -52.35], [1.8, -52.35], SQUARE + 2.6, 0, 3, 3),
  plant('cedar', -19, -2, -8, 15), plant('green-tree', 18, -1, 4, 10), plant('green-tree', -22, -4, 27, 11),
  plant('green-tree', 17, -4, 30, 9),
  plant('cedar', 24, -4, -20, 14),
);
p.blockers.push({ pos: [16, SQUARE + 1.2, -40.8], size: [0.5, 2.4, 0.5] }, { pos: [2.8, SQUARE + 1.2, -46.8], size: [0.5, 2.4, 0.5] });
addStatue(p, 'statue-monk', [13.2, SQUARE, -40.6], 1.7, -Math.PI / 2, 0.6);
addStatue(p, 'statue-fox', [6.6, SQUARE, -50.4], 1.2, 0, 0.5);
addStatue(p, 'statue-crane', [1.6, SQUARE, -36.6], 1.6, 0.8, 0.4);

const lift = (box: BoxDef, at: [number, number, number]): BoxDef => ({ ...box, pos: [at[0], at[1] + box.size[1] / 2, at[2]] });
const crate = (at: [number, number, number]): BoxDef => (
  { pos: [at[0], at[1] + 0.5, at[2]], size: [1, 1, 1], color: 0xa9793f, material: 'crate', hp: 100 }
);
const on = (index: number, t: number, across = 0): [number, number, number] => spot(STREET, WIDTH, index, t, across);

/**
 * Tide Rock 2: the one street of the village. It winds up between half-timbered houses to the church square;
 * stairs along the church go on to the abbey.
 */
export const street: LevelDef = rockLevel(p, {
  id: 'street',
  name: 'Grand Street',
  weapons: ['katana', 'nunchaku', 'shuriken', 'staff'],
  playerStart: { pos: [0, 0, 44], yaw: 0 },
  props: [
    lift(barrel(0, 0), on(0, 0.6, 1.6)), lift(barrel(0, 0, 1.2), on(0, 0.75, 1.5)), crate(on(2, 0.5, -1.6)),
    lift(barrel(0, 0, 0.5), on(4, 0.3, 1.5)), crate([1, SQUARE, -50.6]), crate([1.2, SQUARE, -49.4]),
    lift(barrel(0, 0, 2.1), [14.3, SQUARE, -35.8]), ...home.props,
  ],
  breakables: home.breakables,
  villagers: [
    ...home.villagers, { kind: 'villager-elder', pos: on(3, 0.35, -1.3), yaw: Math.PI / 2 },
    { kind: 'villager-woman', pos: [11.6, SQUARE + 0.1, -39.6], yaw: 0, patrol: [[11.6, -39.6], [8.8, -39.2]] },
    { kind: 'villager-worker', pos: [6.6, SQUARE + 0.1, -42.4], yaw: Math.PI / 2 },
  ],
  bounds: boundsOf([...STREET, ...STEPS].map((n) => n.at), 14),
  enemies: [
    { kind: 'brawler', pos: on(1, 0.85), yaw: Math.PI },
    { kind: 'swordsman', pos: on(2, 0.6), yaw: Math.PI, patrol: [[-4.5, 17], [-5.8, 11]] },
    { kind: 'ninja', pos: on(3, 0.7, 1), yaw: Math.PI },
    { kind: 'guard', pos: on(4, 0.6, -1), yaw: Math.PI },
    { kind: 'chainman', pos: on(5, 0.7), yaw: Math.PI },
    { kind: 'archer', pos: [15, SQUARE + 0.1, -47], yaw: Math.PI },
    { kind: 'ninja', pos: [2, SQUARE + 0.1, -40], yaw: Math.PI, patrol: [[2, -40], [2, -47.5], [10, -47.5], [10, -40]] },
    { kind: 'brute', pos: [8, SQUARE + 0.1, -46], yaw: Math.PI },
    { kind: 'archer', pos: [12.5, TOP + 0.1, -66.5], yaw: Math.PI },
  ],
  exit: {
    door: { pos: [12.5, TOP + 1.75, -70.5], size: [4, 3.5, 0.3], color: OAK, material: 'door' },
    zone: { pos: [12.5, TOP + 1.5, -72], size: [4, 3, 1.6] },
    next: 'stairs',
    approach: [...STREET.map((n): [number, number] => [n.at[0], n.at[2]]), [12.5, -45], [12.5, -53.5], [12.5, -64], [12.5, -69]],
  },
  // Late afternoon: warm low sun along the street, haze over the bay.
  environment: rockEnvironment({ key: { pos: [-14, 30, 26], color: 0xffe0b0, intensity: 2.9 } }),
});
