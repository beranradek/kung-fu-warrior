import type { LevelDef } from '../level.ts';
import { alley } from './alley.ts';
import { courtyard } from './courtyard.ts';
import { barrel, potionChest, ramp, starBarrel, trainingPost } from './kit.ts';
import { furniture } from './rooms.ts';
import { shrineLevel as shrine } from './shrine.ts';
import { cloister } from './cloister.ts';
import { ramparts } from './ramparts.ts';
import { sakuraLevel as sakura } from './sakura.ts';
import { stairs } from './stairs.ts';
import { street } from './street.ts';
import { tidegate } from './tidegate.ts';

/** Flat arena for unit tests and for the asset viewer. */
export const arena: LevelDef = {
  id: 'arena',
  name: 'Arena',
  playerStart: { pos: [0, 0, 8], yaw: 0 },
  boxes: [{ pos: [0, -0.5, 0], size: [60, 1, 60], color: 0x777777, material: 'ground' }],
  props: [],
  breakables: [],
  blockers: [],
  decor: [],
  models: [],
  lights: [],
  bounds: { min: [-30, -2, -30], max: [30, 40, 30] },
  enemies: [],
  environment: {
    sky: { horizon: 0xc8d4e0, mid: 0x9fb4c8, zenith: 0x5f7fa8 },
    fog: { color: 0x9fb4c8, density: 0.004 },
    key: { pos: [-10, 20, 12], color: 0xffffff, intensity: 2.8 },
    ambient: { sky: 0xaab4c4, ground: 0x6b5a48, intensity: 2.0 },
    reflections: 0.6,
    glowColor: 0xffb060,
    wetness: 0,
    rain: 0,
    exposure: 1,
    bloom: { strength: 0, radius: 0.5, threshold: 1 },
    screenReflections: 0,
    ambientOcclusion: 0,
  },
};

/**
 * Test ground for slopes and stairs: the arena with a street that goes up 2 m over 12 m (to the north), and a flight
 * of stairs of 3 m to the east of it. No enemies; `spawn` of the agent CLI puts them in.
 */
export const hill: LevelDef = {
  ...arena,
  id: 'hill',
  name: 'Hill',
  boxes: [
    ...arena.boxes,
    ramp([0, 0, 4], [0, 2, -8], 4, 0x8d877a, 'cobble'),
    { pos: [0, 1, -14], size: [4, 2, 12], color: 0x8d877a, material: 'cobble' },
    { pos: [10, 1.5, -11], size: [4, 3, 12], color: 0x9a9488, material: 'granite' },
  ],
  stairs: [{ from: [10, 0, 0], to: [10, 3, -5], width: 4, color: 0x9a9488, material: 'granite' }],
};

/**
 * Test ground for breakable things: one of each in a row along X (3 m apart, 0 m is the barrel), and two crates on each other. No
 * enemies. The player stands in front of the barrel.
 */
export const workshop: LevelDef = {
  ...arena,
  id: 'workshop',
  name: 'Workshop',
  playerStart: { pos: [0, 0, 1.4], yaw: 0 },
  props: [
    barrel(0, 0), { ...starBarrel, pos: [3, 0.53, 0] },
    { pos: [6, 0.5, 0], size: [1, 1, 1], color: 0x8a5a30, material: 'crate', hp: 100 },
    { pos: [6, 1.4, 0], size: [0.8, 0.8, 0.8], color: 0x8a5a30, material: 'crate', yaw: 0.3, hp: 100 },
    furniture('stool', 9, 0), furniture('vase', 12, 0),
  ],
  breakables: [
    trainingPost(15, 0, 0), potionChest(18, 0), furniture('table', 21, 0), furniture('shelf', 24, 0),
    furniture('chest', 27, 0), furniture('bed', -4, 0), furniture('screen', -9, 0),
  ],
  bounds: { min: [-30, -2, -30], max: [30, 40, 30] },
};

export { alley, cloister, courtyard, ramparts, sakura, shrine, stairs, street, tidegate };

/**
 * The campaign is `courtyard` -> `alley` -> `shrine`, then the Tide Rock: `tidegate` -> `street` -> `stairs` -> `cloister` ->
 * `ramparts`, and at the end `sakura` with the boss (see `LevelDef.exit.next`).
 */
export const levels: Record<string, LevelDef> = {
  courtyard, alley, shrine, tidegate, street, stairs, cloister, ramparts, sakura, arena, hill, workshop,
};

export function getLevel(id: string): LevelDef {
  const level = levels[id];
  if (!level) throw new Error(`Unknown level "${id}". Known: ${Object.keys(levels).join(', ')}`);
  return level;
}
