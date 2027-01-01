import type { RecipeName } from './recipes.ts';
import type { BedName, ClipName } from './recordings.ts';

/** Where a part of a sound comes from: a recording (its variants come in turn) or the synthesis. */
export type Source = { clip: ClipName } | { made: RecipeName };
/** `level`: decibels against the other parts. `speed`: 2 = an octave higher. `at`: start in seconds. */
export type Part = Source & { level?: number; speed?: number; at?: number };

export type SoundGroup = 'Weapons' | 'Hits' | 'Guard' | 'Steps and bodies' | 'Shogun' | 'Things' | 'Birds' | 'Signals';

export interface SoundDef {
  group: SoundGroup;
  parts: readonly Part[];
  variants: number;
  /** Loudness of the finished sound in decibels (`loudness` in `dsp.ts`): the volume plan of the game is this column. */
  loud: number;
  /** 0..9: who keeps a voice when all are in use. */
  priority: number;
  /** Number of the same sound at one time. */
  max: number;
  /** Random change of the pitch (0.05 = 5 percent up or down). */
  vary: number;
  /** Full level up to this distance, then it falls; not played beyond `reach` (metres). */
  near: number;
  reach: number;
  /** It is part of the surroundings: volume of the ambience. */
  ambient?: boolean;
}

const clip = (name: ClipName, level = 0, speed = 1, at = 0): Part => ({ clip: name, level, speed, at });
const made = (name: RecipeName, level = 0, speed = 1, at = 0): Part => ({ made: name, level, speed, at });

type Options = Partial<Omit<SoundDef, 'group' | 'parts' | 'loud'>>;
const group = (name: SoundGroup, base: Options) => (loud: number, parts: readonly Part[], o: Options = {}): SoundDef => (
  { group: name, parts, loud, variants: 3, priority: 4, max: 3, vary: 0.05, near: 3, reach: 40, ...base, ...o });

const weapon = group('Weapons', { priority: 4, max: 3, vary: 0.06, variants: 4, reach: 25 });
const hits = group('Hits', { priority: 7, max: 4, vary: 0.05, variants: 4, reach: 45 });
const guard = group('Guard', { priority: 7, max: 3, vary: 0.04, variants: 4, reach: 45 });
const step = group('Steps and bodies', { priority: 1, max: 5, vary: 0.07, variants: 5, near: 2.5, reach: 22 });
const body = group('Steps and bodies', { priority: 4, max: 3, vary: 0.05, variants: 4, reach: 35 });
const boss = group('Shogun', { priority: 8, max: 2, vary: 0.03, variants: 3, near: 5, reach: 60 });
const thing = group('Things', { priority: 5, max: 4, vary: 0.06, variants: 4, reach: 40 });
const bird = group('Birds', { priority: 2, max: 2, vary: 0.05, variants: 2, near: 12, reach: 200, ambient: true });
const signal = group('Signals', { priority: 8, max: 1, vary: 0, variants: 1 });

/** All short sounds of the game. */
export const SOUNDS = {
  'swing-blade': weapon(-22, [made('air-blade')]),
  'swing-blade-heavy': weapon(-20, [made('air-blade-heavy')]),
  'swing-staff': weapon(-21, [made('air-staff')]),
  'swing-staff-heavy': weapon(-20, [made('air-staff-heavy')]),
  'swing-staff-turn': weapon(-19, [made('air-staff-turn')]),
  'swing-chain': weapon(-22, [made('air-chain'), clip('chain', -15)]),
  'swing-chain-turn': weapon(-20, [made('air-chain-turn'), clip('chain', -13)]),
  'swing-hand': weapon(-26, [made('air-hand'), clip('cloth', -12)]),
  'swing-hand-heavy': weapon(-24, [made('air-hand-heavy'), clip('cloth', -10)]),
  'swing-kick': weapon(-24, [made('air-kick'), clip('cloth', -9)]),
  'swing-kick-turn': weapon(-22, [made('air-kick-turn'), clip('cloth', -9)]),
  'swing-sweep': weapon(-22, [made('air-sweep'), clip('cloth', -8), clip('step-sand', -12, 0.8, 0.08)]),
  'swing-hammer': weapon(-18, [made('air-hammer')], { priority: 6 }),
  'star-throw': weapon(-22, [made('air-star'), clip('metal-light', -26, 1.6)]),
  'star-fly': weapon(-28, [made('fly-star')], { near: 1.5, priority: 2 }),
  'bow-draw': weapon(-27, [clip('creak', 0, 0.9), clip('leather', -6)], { priority: 6 }),
  'bow-shot': weapon(-21, [clip('bow')], { priority: 6, variants: 2 }),
  'arrow-fly': weapon(-25, [made('fly-arrow')], { near: 2, priority: 5 }),
  'weapon-steel': weapon(-28, [clip('draw')], { variants: 3, priority: 2 }),
  'weapon-wood': weapon(-30, [clip('wood-light', 0, 0.9), clip('cloth', -4)], { priority: 2 }),
  'weapon-chain': weapon(-30, [clip('chain')], { priority: 2 }),
  'weapon-hands': weapon(-33, [clip('cloth')], { priority: 2 }),

  'hit-blade': hits(-15, [made('thud-blade'), clip('slice', -3), clip('blade', -12)]),
  'hit-blade-heavy': hits(-14, [made('thud-foot', 0, 1.05), clip('slice', -2, 0.85), clip('blade', -10, 0.9), clip('punch-heavy', -5)]),
  'hit-staff': hits(-15, [made('thud-staff'), clip('wood-medium', -5), clip('punch', -6)]),
  'hit-chain': hits(-15.5, [made('thud-chain'), clip('wood-light', -6, 1.1), clip('chain', -13)]),
  'hit-hand': hits(-17, [made('thud-hand'), clip('punch', -3)]),
  'hit-hand-heavy': hits(-15, [made('thud-hand-heavy'), clip('punch-heavy', -2)]),
  'hit-foot': hits(-15, [made('thud-foot'), clip('punch-heavy', -4), clip('cloth', -12)]),
  'hit-sweep': hits(-16, [made('thud-foot', 0, 1.2), clip('leather', -3), clip('cloth', -6)]),
  'hit-star': hits(-18, [made('thud-blade', 0, 1.3), clip('slice', -4, 1.4)]),
  'hit-arrow': hits(-18, [clip('arrow-hit'), made('thud-hand', -3)]),
  'hit-hammer': hits(-14, [made('thud-hand-heavy', 0, 0.8), clip('punch-heavy'), clip('wood-heavy', -4)]),
  /** The player takes a hit: a deep blow at the head, on top of the sound of the weapon. */
  'player-hurt': hits(-17, [made('thud-hand-heavy', 0, 0.7)], { priority: 8 }),

  'block-steel': guard(-16, [clip('metal-medium'), clip('blade', -5), clip('metal-light', -7)]),
  'block-wood': guard(-16, [clip('wood-heavy'), clip('plank', -3, 1.2), made('thud-staff', -9)]),
  'block-chain': guard(-17, [clip('wood-light'), clip('chain', -5)]),
  'block-arms': guard(-18, [clip('punch', 0, 1.15), clip('leather', -4), made('thud-hand', -6)]),
  parry: guard(-11, [made('parry'), clip('anvil', -3), clip('metal-light', -5)], { priority: 9, variants: 3, vary: 0.02 }),
  dodge: guard(-25, [clip('cloth'), made('air-hand', -2)]),

  'step-stone': step(-30, [clip('step-stone')]),
  'step-wood': step(-29, [clip('step-wood')]),
  'step-earth': step(-31, [clip('step-earth')]),
  'step-sand': step(-31, [clip('step-sand')]),
  'step-water': step(-29, [clip('step-water')]),
  'step-leaves': step(-34, [clip('step-leaves')]),
  jump: body(-28, [clip('cloth'), clip('leather', -5)], { priority: 3 }),
  'land-hard': body(-20, [made('thud-land'), clip('leather', -4), clip('cloth', -8)]),
  'body-fall': body(-18, [clip('body-fall')]),
  'get-up': body(-28, [clip('cloth', 0, 0.85), clip('leather', -3)], { priority: 2 }),
  'weapon-drop-steel': body(-22, [clip('metal-light', 0, 0.9), clip('blade', -4)], { priority: 3 }),
  'weapon-drop-wood': body(-23, [clip('wood-medium', 0, 1.1), clip('wood-light', -4, 0.9, 0.11)], { priority: 3 }),

  'boss-step': boss(-20, [made('thud-step'), clip('step-stone', -6, 0.75), clip('armour', -7)], { variants: 5, priority: 5, max: 3 }),
  'boss-swing': boss(-15, [made('air-great'), clip('armour', -12)]),
  'boss-warning': boss(-12, [made('warning')], { variants: 1, priority: 9, vary: 0 }),
  'boss-charge': boss(-16, [clip('blade', 0, 0.7), clip('armour', -3), made('air-great', -8, 0.7)], { variants: 2, priority: 9 }),
  'boss-slam': boss(-11, [made('boom'), clip('stone', -1, 0.7), clip('stone', -4, 1, 0.05), clip('metal-medium', -12, 0.6)],
    { priority: 9 }),
  'boss-rage': boss(-12, [clip('gong', 0, 0.8), made('boom', -6)], { variants: 1, priority: 9 }),
  'boss-fall': boss(-13, [clip('body-fall', 0, 0.8), clip('armour', -3), clip('metal-medium', -6, 0.6), made('boom', -10)]),
  'boss-hit': boss(-16, [clip('metal-medium', 0, 0.8), made('thud-hand-heavy', -2)], { priority: 7, variants: 4 }),

  'wood-hit': thing(-18, [clip('wood-medium'), clip('crack', -6), made('thud-staff', -8)]),
  'wood-cut': thing(-17.5, [clip('chop'), clip('crack', -4), clip('wood-medium', -6)]),
  'wood-break': thing(-15, [
    clip('wood-heavy'), clip('crack', -2), clip('plank', -2), clip('crack', -6, 0.8, 0.06),
    clip('wood-light', -6, 0.9, 0.13), clip('plank', -8, 1.2, 0.2),
  ], { priority: 7 }),
  'vase-break': thing(-16, [clip('plate'), clip('glass', -6, 0.8), clip('plate', -5, 1.3, 0.05), clip('clink', -9, 0.8, 0.13)],
    { priority: 7 }),
  'piece-wood': thing(-25, [clip('wood-light')], { variants: 5, priority: 1, max: 5, reach: 20 }),
  'piece-board': thing(-23, [clip('plank', 0, 1.15)], { variants: 5, priority: 1, max: 4, reach: 20 }),
  'piece-iron': thing(-25, [clip('tin', 0, 1.2)], { variants: 3, priority: 1, reach: 20 }),
  'strike-stone': thing(-17, [clip('metal-light', 0, 1.1), clip('stone', -5)]),
  'strike-wood': thing(-19, [clip('arrow-hit'), clip('wood-medium', -5)]),
  'strike-soft': thing(-21, [clip('step-sand', 0, 0.8), made('thud-step', -4)]),
  'strike-blunt': thing(-19, [made('thud-hand'), clip('wood-medium', -3), clip('leather', -8)]),
  'strike-blunt-stone': thing(-19, [clip('stone', 0, 1.1), made('thud-hand', -3)]),
  'strike-glass': thing(-19, [clip('glass')]),
  'door-open': thing(-16, [clip('door'), clip('creak', -8, 0.7, 0.25), clip('stone', -12, 0.6)],
    { variants: 1, max: 1, priority: 8, near: 9, reach: 120 }),
  'take-potion': thing(-19, [clip('clink'), made('gulp', -2, 1, 0.1)], { variants: 2 }),
  'take-stars': thing(-20, [clip('metal-light', 0, 1.3), clip('latch', -4, 1.2), clip('metal-light', -4, 1.5, 0.08)], { variants: 3 }),
  'take-weapon': thing(-19, [clip('leather'), clip('latch', -3), clip('draw', 0, 1, 0.08)], { variants: 2 }),

  robin: bird(-30, [clip('robin')]),
  blackbird: bird(-30, [clip('blackbird')]),
  nightingale: bird(-31, [clip('nightingale')], { variants: 1 }),
  owl: bird(-31, [clip('owl')]),
  crow: bird(-31, [clip('crow')], { variants: 3 }),
  gull: bird(-29, [clip('gull')], { variants: 6, max: 3 }),
  wings: bird(-32, [clip('wings')], { variants: 1 }),

  'new-weapon': signal(-18, [made('notes-weapon')]),
  heal: signal(-23, [made('notes-heal')]),
  'points-won': signal(-25, [made('notes-won')], { priority: 5, max: 2 }),
  'points-lost': signal(-18, [made('notes-lost')]),
  'stealth-on': signal(-19, [made('veil-on')]),
  'stealth-off': signal(-20, [made('veil-off')]),
  'stealth-ready': signal(-24, [made('notes-ready')], { priority: 6 }),
  'help-open': signal(-24, [made('notes-open')]),
  'help-close': signal(-24, [made('notes-close')]),
  click: signal(-25, [made('tick')], { max: 2 }),
  view: signal(-27, [made('tick-low')]),
  'level-start': signal(-19, [clip('gong')]),
  'level-clear': signal(-18, [clip('bell'), made('notes-ready', -4, 0.5)]),
  victory: signal(-14, [made('notes-victory'), clip('gong', -4), clip('bell', -5, 1, 1.35)], { priority: 9 }),
  death: signal(-15, [made('notes-death'), clip('gong', -2, 0.55)], { priority: 9 }),
} satisfies Record<string, SoundDef>;

export type SoundId = keyof typeof SOUNDS;
export const SOUND_IDS = Object.keys(SOUNDS) as SoundId[];
/** The entry with the full type: `SOUNDS` itself keeps the names of its keys. */
export const soundDef = (id: SoundId): SoundDef => SOUNDS[id];

export type MadeBed = 'wind-soft' | 'wind-high' | 'rain' | 'leaves' | 'sea-far' | 'crickets';
export type BedId = BedName | MadeBed;
export const MADE_BEDS: readonly MadeBed[] = ['wind-soft', 'wind-high', 'rain', 'leaves', 'sea-far', 'crickets'];
/** Loudness of each finished bed, before the level of its place. `tools/sounds.ts` gives the recordings the same one. */
export const BED_LOUDNESS = -24;
