import type { LevelDef } from '../../sim/index.ts';
import { depthAt } from '../world/sea/seabed.ts';
import type { BedId, SoundId } from './bank.ts';

interface Spot { x: number; y: number; z: number }

/** A sound that is all around. `level` is its volume (0..1); `sea` beds get louder near the water. */
export interface BedPlan { bed: BedId; level: number; by?: 'sea' }
/** A sound from a place: water, a flame. */
export interface SourcePlan extends Spot { bed: BedId; level: number; near: number; reach: number }
/** A call now and then from a random direction: birds. Times in seconds, distances in metres. */
export interface CallPlan { sound: SoundId; every: readonly [number, number]; away: readonly [number, number]; up: number }

export interface AmbiencePlan { beds: BedPlan[]; sources: SourcePlan[]; calls: CallPlan[] }

const call = (sound: SoundId, from: number, to: number, away: readonly [number, number], up: number): CallPlan =>
  ({ sound, every: [from, to], away, up });
const gulls = (from: number, to: number): CallPlan => call('gull', from, to, [20, 70], 22);

/** What is special in each level. Rain, sea, water, flames and leaves come from the level definition. */
const PLACES: Record<string, { beds: BedPlan[]; calls?: CallPlan[] }> = {
  // Night and rain: the birds sleep, an owl calls.
  courtyard: { beds: [{ bed: 'wind-soft', level: 0.5 }], calls: [call('owl', 24, 50, [25, 45], 9)] },
  // Dusk in a wet street between houses.
  alley: {
    beds: [{ bed: 'evening', level: 0.45 }, { bed: 'crickets', level: 0.28 }, { bed: 'wind-soft', level: 0.35 }],
    calls: [call('crow', 20, 45, [25, 50], 14)],
  },
  // Garden in the wood by day.
  shrine: {
    beds: [{ bed: 'forest', level: 0.6 }, { bed: 'wind-soft', level: 0.35 }],
    calls: [call('robin', 9, 24, [12, 30], 6), call('blackbird', 14, 34, [15, 35], 7)],
  },
  // At the foot of the rock, just above the water.
  tidegate: { beds: [{ bed: 'wind-high', level: 0.45 }], calls: [gulls(5, 14)] },
  street: { beds: [{ bed: 'wind-soft', level: 0.5 }], calls: [gulls(9, 22), call('wings', 25, 60, [8, 16], 7)] },
  // High on the rock: the wind is the main sound.
  stairs: { beds: [{ bed: 'wind-high', level: 0.8 }], calls: [gulls(7, 18)] },
  cloister: {
    beds: [{ bed: 'forest', level: 0.35 }, { bed: 'wind-soft', level: 0.4 }],
    calls: [call('blackbird', 10, 26, [10, 25], 7), call('robin', 14, 30, [10, 25], 6), gulls(20, 45)],
  },
  ramparts: { beds: [{ bed: 'wind-high', level: 0.9 }], calls: [call('crow', 10, 26, [18, 40], 12), gulls(14, 32)] },
  // The last garden: petals, water, one nightingale.
  sakura: {
    beds: [{ bed: 'evening', level: 0.3 }, { bed: 'wind-soft', level: 0.4 }],
    calls: [call('nightingale', 12, 28, [14, 28], 6), call('blackbird', 18, 40, [18, 35], 7)],
  },
};
const TEST_GROUND = { beds: [{ bed: 'wind-soft', level: 0.35 } as BedPlan], calls: [] };

/** Number of rain streaks of a strong rain. */
const STRONG_RAIN = 1300;
/** A light with this much flicker is an open flame. */
const FLAME = 0.5;

/** All ambient sounds of a level. */
export function ambienceOf(level: LevelDef): AmbiencePlan {
  const place = PLACES[level.id] ?? TEST_GROUND;
  const beds = [...place.beds];
  const { environment: env, sea } = level;
  if (env.rain > 0) beds.push({ bed: 'rain', level: Math.min(1, 0.35 + 0.65 * (env.rain / STRONG_RAIN)) });
  if (env.petals) beds.push({ bed: 'leaves', level: Math.min(0.85, 0.3 + env.petals.count / 600) });
  if (sea) beds.push({ bed: 'sea-far', level: 0.45 }, { bed: level.id === 'ramparts' ? 'cliff' : 'shore', level: 1, by: 'sea' });
  const sources: SourcePlan[] = [];
  for (const { pos: [x, y, z] } of level.fountains ?? []) sources.push({ bed: 'fountain', x, y: y + 1, z, level: 1, near: 3, reach: 45 });
  for (const { pos: [x, y, z], size } of level.ponds ?? []) {
    sources.push({ bed: 'frogs', x, y, z: z + 1, level: 0.22, near: 3, reach: 40 });
    sources.push({ bed: 'stream', x, y, z, level: 0.45, near: Math.max(3, Math.min(...size) / 2), reach: 35 });
  }
  for (const { pos: [x, y, z], flicker = 0, range } of level.lights) {
    if (flicker >= FLAME) sources.push({ bed: 'fire', x, y, z, level: range > 18 ? 1 : 0.5, near: range > 18 ? 2.5 : 1.2, reach: 14 });
  }
  return { beds, sources, calls: [...(place.calls ?? [])] };
}

/** Recordings and made beds that the level needs. */
export const bedsOf = ({ beds, sources }: AmbiencePlan): BedId[] => [...new Set([...beds, ...sources].map((b) => b.bed))];

/** The water around the rock is at most this far from a level (metres), and the step of the search. */
const SEARCH = 200;
const GRID = 8;
/** Water of this depth has waves (metres). */
const DEEP = 0.25;

/** Places with water of the bay, for the distance to the sea. */
export function waterPlaces({ sea, playerStart }: LevelDef): Spot[] {
  const out: Spot[] = [];
  if (!sea) return out;
  const [cx, , cz] = playerStart.pos;
  for (let x = cx - SEARCH; x <= cx + SEARCH; x += GRID) {
    for (let z = cz - SEARCH; z <= cz + SEARCH; z += GRID) if (depthAt(sea, x, z) > DEEP) out.push({ x, y: sea.y, z });
  }
  return out;
}

/** Full level of the waves up to this distance from the water (metres). */
const SEA_NEAR = 14;

/** Level of the waves at a place: 1 at the water, less far away and high above it. */
export function seaLevel(at: Spot, water: readonly Spot[]): number {
  let best = Infinity;
  for (const w of water) best = Math.min(best, (w.x - at.x) ** 2 + (w.y - at.y) ** 2 + (w.z - at.z) ** 2);
  return best === Infinity ? 0 : SEA_NEAR / Math.max(SEA_NEAR, Math.sqrt(best));
}

/** Length of the rays that look for a roof and for walls (metres). */
const ROOF = 5;
const WALL = 7;

/**
 * How much of a house is around a place, 0..1: a roof above it, and walls on most sides. An arch or a tree is not a house.
 * `blocked` tells if something solid is in this direction nearer than `length`.
 */
export function indoors(blocked: (dx: number, dy: number, dz: number, length: number) => boolean): number {
  if (!blocked(0, 1, 0, ROOF)) return 0;
  let walls = 0;
  for (let i = 0; i < 8; i++) if (blocked(Math.cos((i * Math.PI) / 4), 0, Math.sin((i * Math.PI) / 4), WALL)) walls++;
  return Math.min(1, Math.max(0, (walls - 3) / 3));
}
