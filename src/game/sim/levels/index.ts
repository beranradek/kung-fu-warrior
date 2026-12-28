import type { LevelDef } from '../level.ts';
import { courtyard } from './courtyard.ts';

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

export { courtyard };

export const levels: Record<string, LevelDef> = { courtyard, arena };

export function getLevel(id: string): LevelDef {
  const level = levels[id];
  if (!level) throw new Error(`Unknown level "${id}". Known: ${Object.keys(levels).join(', ')}`);
  return level;
}
