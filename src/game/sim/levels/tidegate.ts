import type { LevelDef, ModelDef } from '../level.ts';
import { addStatue, ivyWall, plant, plantRow } from './garden.ts';
import { barrel } from './kit.ts';
import {
  bay, BEAM, fence, flight, floor, gateWall, GRANITE_DARK, house, OAK, parts, rockEnvironment, rockLevel, rockSilhouette, slope, torch,
  tower, wall,
} from './rock.ts';

/** Height of the sand below the footbridge. */
const SAND = -3;
/** Height of the upper court, in front of the last gate. */
const UPPER = 1.6;
/** Height of the ground of the second court at `z`: it goes up to the north. */
const courtY = (z: number): number => (z > -4 ? 0 : z < -16 ? UPPER : ((-4 - z) / 12) * UPPER);

const p = parts();

// Footbridge over the sand: planks, piles and rails. Its part outside of the level is only for the eye.
const BRIDGE_END = 150;
floor(p, [-3, 62], [3, 20.5], 0, 'wood', 0x8a6a48, 0.4);
p.decor.push({ shape: 'box', pos: [0, -0.2, (62 + BRIDGE_END) / 2], size: [6, 0.4, BRIDGE_END - 62], color: 0x8a6a48, material: 'wood' });
for (let z = BRIDGE_END - 2; z > 21; z -= 4) {
  for (const x of [-2.9, 2.9]) {
    p.decor.push({ shape: 'cylinder', pos: [x, (SAND - 0.4) / 2, z], size: [0.34, -SAND + 0.4, 0.34], color: BEAM, material: 'wood' });
    p.decor.push({ shape: 'box', pos: [x, 0.55, z], size: [0.14, 1.1, 0.14], color: BEAM, material: 'wood' });
  }
}
for (const x of [-2.9, 2.9]) {
  for (const [y, w, h] of [[1.05, 0.1, 0.12], [0.55, 0.07, 0.08]] as const) {
    p.decor.push({
      shape: 'box', pos: [x, y, (20.5 + BRIDGE_END) / 2], size: [w, h, BRIDGE_END - 20.5], color: OAK, material: 'wood',
    });
  }
  fence(p, [x * 1.05, 62.5], [x * 1.05, 20], 0, 8);
}
fence(p, [-3.2, 62.3], [3.2, 62.3], 0, 8);

// Outer wall with the first gate and its towers.
gateWall(p, [-46, 19], [46, 19], 0, 9, 4.4, 4.4, 2.2);
wall(p, [-46, 19], [46, 19], SAND - 1, 0, 2.2);
for (const x of [-9, 9, -30, 30]) tower(p, x, 20.4, Math.abs(x) > 10 ? 4.2 : 3.2, SAND - 1, Math.abs(x) > 10 ? 11 : 12.5, 5);
for (let x = -44; x <= 44; x += 2.2) {
  if (Math.abs(Math.abs(x) - 9) < 3.4 || Math.abs(Math.abs(x) - 30) < 4.4) continue;
  p.decor.push({ shape: 'box', pos: [x, 9.45, 19.8], size: [1.1, 0.9, 0.6], color: 0x9a9488, material: 'granite' });
}

floor(p, [-2.2, 20.6], [2.2, 17.9], 0, 'cobble');

// First court, with a guard platform at its east side.
floor(p, [-11, 18], [11, -27], 0, 'cobble', 0x8d877a, 4);
wall(p, [-10.5, 19], [-10.5, -27], -1, 8, 1);
wall(p, [10.5, 19], [10.5, -27], -1, 8, 1);
p.boxes.push({ pos: [7.5, 0.85, 9], size: [5, 1.7, 10], color: GRANITE_DARK, material: 'granite' });
flight(p, [7.5, 0, 17.4], [7.5, 1.7, 14], 3, 0x9a9488);
p.boxes.push({ pos: [5.2, 2.0, 9], size: [0.4, 0.6, 10], color: GRANITE_DARK, material: 'granite' });

// Second gate, beside the middle of the wall.
gateWall(p, [-10, 2], [2, 2], 0, 7.5, 3.8, 3.9, 1.3);
wall(p, [2, 2], [10, 2], -1, 7.5, 1.3);

// Second court: it goes up to the last gate. Two houses stand at its west side.
slope(p, [0, 0, -4], [0, UPPER, -16], 20);
floor(p, [-10, -16], [10, -27], UPPER, 'cobble');
house(p, [-6, 0.8], [-6, -8.5], 1, { base: 0, street: (t) => courtY(0.8 - 9.3 * t), depth: 4, floors: 1, sign: 0x2b3a55 });
house(p, [-6, -8.5], [-6, -17], 1, { base: 0, street: (t) => courtY(-8.5 - 8.5 * t), depth: 4, floors: 2, plaster: 0xd9c7a6 });

// The last gate, between two towers.
gateWall(p, [-10, -26], [10, -26], UPPER, 11, 4, 4.2, 2.4);
tower(p, -5, -24.6, 2.5, 0, 13, 5);
tower(p, 5, -24.6, 2.5, 0, 13, 5);
floor(p, [-2, -25], [2, -31], UPPER, 'cobble');
wall(p, [-2.5, -27], [-2.5, -31], 0, 7, 1);
wall(p, [2.5, -27], [2.5, -31], 0, 7, 1);
p.boxes.push({ pos: [0, 4, -31.2], size: [6, 8, 0.6], color: 0x0c0c10 });

torch(p, -3.4, 3.2, 17.6);
torch(p, 3.4, 3.2, 17.6);
torch(p, -6.6, 3.2, 1.2);
torch(p, -3, UPPER + 3.2, -24.4, 24, 14);
torch(p, 3, UPPER + 3.2, -24.4, 24, 14);
torch(p, 9.7, 4.6, 9);

bay(p, { y: SAND, flats: 230, bridge: [0, 0, BRIDGE_END] });
// The rock with the abbey stands high above the walls.
rockSilhouette(p, 0, -6, -165, 1.0, 0x5f6874);

// Plants on the sand and in the courts, statues at the gates.
addStatue(p, 'guardian-statue', [-4.2, 0, 15.4], 1.8, Math.PI, 0.5);
addStatue(p, 'statue-swordsman', [9.2, 0, -8.6], 2.4, -Math.PI / 2, 0.7);
addStatue(p, 'statue-dragon', [-7.8, UPPER, -23.4], 1.9, 0.6, 0.5);
// Not in the channel below the bridge.
const dry = (m: ModelDef): boolean => Math.abs(m.pos[2] - 42) > 9;
p.models.push(
  ...plantRow(['grass-tuft', 'reeds', 'grass-tuft'], [-6, 58], [-7, 26], SAND, 14, 0.9, 1.8).filter(dry),
  ...plantRow(['reeds', 'grass-tuft', 'grass-tuft'], [6, 57], [7, 26.5], SAND, 14, 0.9, 1.8).filter(dry),
  ...plantRow(['bush', 'azalea', 'fern', 'hydrangea'], [-9.5, 16.8], [-9.5, 3.4], 0, 11, 0.8),
  ...plantRow(['bush', 'fern', 'azalea'], [9.4, 1], [9.4, -3.6], 0, 4, 0.8),
  ...plantRow(['lavender', 'bush', 'flowers'], [9.4, -17], [9.4, -23.8], UPPER, 6, 0.65),
  ...plantRow(['flowers', 'fern'], [3.7, 3.1], [9, 3.1], 0, 5, 0.5),
  ...ivyWall([-9.95, 16], [-9.95, 4], 3.2, Math.PI / 2, 6, 3.2), ...ivyWall([9.95, 0], [9.95, -14], 3.4, -Math.PI / 2, 6, 3.2),
  ...ivyWall([-9, 17.85], [-3.6, 17.85], 3.6, Math.PI, 3, 3), ...ivyWall([3.6, 20.15], [6, 20.15], 4, 0, 2, 3.4),
  plant('green-tree', 7.2, 0, -5.1, 5.1), plant('green-tree', -17, -1, 8, 10), plant('green-tree', 17, -1, -8, 10.4),
  plant('cedar', -17, -1, -18, 15),
  plant('cedar', 18, -1, 10, 14),
);
p.blockers.push({ pos: [7.2, 1.2, -5.1], size: [0.5, 2.4, 0.5] });

/**
 * Tide Rock 1: at low tide a footbridge goes over the sand to the walls of the island. Three gates, one behind the
 * other, guard the way into the village.
 */
export const tidegate: LevelDef = rockLevel(p, {
  id: 'tidegate',
  name: 'Tide Gate',
  weapons: ['katana', 'nunchaku', 'shuriken', 'staff'],
  playerStart: { pos: [0, 0, 59], yaw: 0 },
  props: [
    barrel(-8.6, 15), barrel(-8.9, 13.8, 1.1), { pos: [-8.4, 0.5, 5], size: [1, 1, 1], color: 0xa9793f, material: 'crate', hp: 100 },
    { pos: [8, UPPER + 0.5, -18], size: [1, 1, 1], color: 0xa9793f, material: 'crate', hp: 100 },
    { ...barrel(8.6, -20.5, 0.7), pos: [8.6, UPPER + 0.53, -20.5] },
  ],
  breakables: [],
  villagers: [
    { kind: 'villager-worker', pos: [2.1, 0.1, 50], yaw: Math.PI / 2 },
    { kind: 'villager-elder', pos: [-8.4, 0.1, 10], yaw: -Math.PI / 2, patrol: [[-8.4, 10], [-8.4, 7]] },
    { kind: 'villager-woman', pos: [6.8, 0.1, -1], yaw: Math.PI / 2 },
  ],
  bounds: { min: [-12, -5, -32], max: [12, 30, 63] },
  enemies: [
    { kind: 'guard', pos: [0, 0.1, 40], yaw: Math.PI, patrol: [[0, 42], [0, 30]] },
    { kind: 'brawler', pos: [1, 0.1, 27], yaw: Math.PI },
    { kind: 'ninja', pos: [-5, 0.1, 10], yaw: Math.PI },
    { kind: 'archer', pos: [7.5, 1.8, 8], yaw: Math.PI },
    { kind: 'swordsman', pos: [0, 0.1, 6], yaw: Math.PI, patrol: [[-7, 6], [3, 6], [3, 13], [-7, 13]] },
    { kind: 'chainman', pos: [4, 0.1, -2], yaw: Math.PI },
    { kind: 'guard', pos: [-1, courtY(-12) + 0.2, -12], yaw: Math.PI },
    { kind: 'ninja', pos: [-6, UPPER + 0.1, -21], yaw: Math.PI },
    { kind: 'archer', pos: [7.6, UPPER + 0.1, -21.4], yaw: Math.PI },
    { kind: 'brute', pos: [0, UPPER + 0.1, -20], yaw: Math.PI },
  ],
  exit: {
    door: { pos: [0, UPPER + 2.1, -26], size: [4, 4.2, 0.4], color: OAK, material: 'door' },
    zone: { pos: [0, UPPER + 1.5, -28.6], size: [4, 3, 2] },
    next: 'street',
    approach: [[0, 22], [0, 12], [-4, 5], [-4, -1], [0, -10], [0, -24]],
  },
  // Early morning at low tide: cool haze, the sun low in the east.
  environment: rockEnvironment({
    sky: { horizon: 0xf3d2b0, mid: 0xa9bfd2, zenith: 0x4a6c9c },
    fog: { color: 0xc9cfd2, density: 0.008 },
    key: { pos: [26, 20, 30], color: 0xffe6c2, intensity: 2.6 },
    wetness: 0.5,
  }),
});
