import { add, fade, filter, hump, loop, noise, pinkNoise, pluck, resample, ring, seeded, shape, sweep } from '../../../engine/audio/dsp.ts';
import type { Curve, Partial3, Samples } from '../../../engine/audio/dsp.ts';

/** Makes one sound: one channel, or two for a bed. `seed` gives the variants of a sound. */
export type Recipe = (rate: number, seed: number) => Samples[];

/** Time from the start of each whoosh to its loudest moment: the director puts this moment on the hit. */
export const WHOOSH_PEAK = 0.12;

interface Whoosh {
  /** Length in seconds (at least 2 x `WHOOSH_PEAK` sounds even). */
  length: number;
  /** Frequency of the air at the start and the end, and in the fastest moment. */
  from: number;
  to: number;
  /** Sharpness of the air tone: wide (0.8) for cloth and arms, narrow (4) for a thin stick. */
  q: number;
  /** Deep part: the mass of a heavy weapon. */
  weight?: number;
  /** High tone of a thin edge. */
  edge?: number;
  /** Times that it goes around: a full turn sounds as more than one pass. */
  passes?: number;
}

/**
 * Air around a fast thing. The pitch and the level go up with the speed and down again; each variant is a little different.
 */
const whoosh = (w: Whoosh): Recipe => (rate, seed) => {
  const rand = seeded(seed * 97 + Math.round(w.to));
  const vary = (part: number): number => 1 + (rand() * 2 - 1) * part;
  const { passes = 1 } = w;
  const length = w.length * vary(0.06);
  const one = hump(length, WHOOSH_PEAK, 1.3);
  // The later passes are quieter and a little slower.
  const speed: Curve = (t) => {
    let v = one(t);
    for (let i = 1; i < passes; i++) v = Math.max(v, hump(length * 0.9, WHOOSH_PEAK, 1.3)(t - i * length * 0.52) * (1 - 0.28 * i));
    return v;
  };
  const seconds = length + (passes - 1) * length * 0.5;
  const top = w.to * vary(0.08);
  const air = filter(noise(seconds, rate, rand), rate, 'band', (t) => w.from + (top - w.from) * speed(t), w.q);
  const out = shape(filter(air, rate, 'low', (t) => 900 + top * 2.2 * speed(t)), rate, (t) => speed(t) ** 1.6 * Math.sqrt(w.q));
  if (w.weight) {
    const mass = filter(pinkNoise(seconds, rate, rand), rate, 'band', (t) => 70 + 130 * speed(t), 1.1);
    add(out, shape(mass, rate, (t) => speed(t) ** 2), rate, w.weight * 2.4);
  }
  if (w.edge) {
    const thin = filter(noise(seconds, rate, rand), rate, 'band', (t) => top * (1.7 + 0.9 * speed(t)), 14);
    add(out, shape(thin, rate, (t) => speed(t) ** 3), rate, w.edge * 3);
  }
  return [fade(out, rate, 0.004, 0.02)];
};

/** Blow on a soft body: a deep drop of the pitch, and the slap of the surface. */
const thud = (o: { deep: number; fall: number; slap: number; slapAt: number; click?: number }): Recipe => (rate, seed) => {
  const rand = seeded(seed * 31 + Math.round(o.deep));
  const deep = o.deep * (0.93 + rand() * 0.14);
  const out = sweep(o.fall * 5, rate, (t) => deep * (1 + 1.7 * Math.exp(-t / 0.018)), pluck(o.fall, 0.002));
  const skin = filter(noise(o.fall * 3, rate, rand), rate, 'band', o.slapAt * (0.9 + rand() * 0.2), 0.8);
  const slap = filter(skin, rate, 'low', o.slapAt * 2.5);
  add(out, shape(slap, rate, pluck(o.fall * 0.35, 0.001)), rate, o.slap * 3.4);
  // A little of the flesh that moves after the blow.
  const after = filter(pinkNoise(o.fall * 4, rate, rand), rate, 'low', 420);
  add(out, shape(after, rate, pluck(o.fall * 0.9, 0.012)), rate, 0.5);
  if (o.click) add(out, shape(filter(noise(0.01, rate, rand), rate, 'high', 2200), rate, pluck(0.002, 0.0002)), rate, o.click);
  return [fade(out, rate, 0.0005, 0.03)];
};

/** Tones of a struck plate of steel: not in tune with each other. */
const steel = (base: number, fall: number): Partial3[] => (
  [[1, 1, 1], [2.76, 0.7, 0.72], [5.4, 0.5, 0.5], [8.93, 0.28, 0.3], [1.02, 0.5, 0.9], [2.71, 0.35, 0.6]] as const
).map(([f, a, k]) => [base * f, a * 0.4, fall * k] as const);

/** Warm tones of a small bell or a bowl for the signals of the interface. */
const bowl = (f: number, level: number, fall: number): Partial3[] =>
  [[f, level, fall], [f * 1.003, level * 0.6, fall * 0.9], [f * 2.71, level * 0.3, fall * 0.4], [f * 5.15, level * 0.1, fall * 0.18]];

/** Notes one after the other. */
const notes = (seconds: number, rows: readonly (readonly [at: number, frequency: number, level: number, fall: number])[]): Recipe =>
  (rate) => {
    const out = new Float32Array(Math.round(seconds * rate));
    for (const [at, f, level, fall] of rows) add(out, ring(seconds - at, rate, bowl(f, level, fall), 0.004), rate, 1, at);
    return [fade(out, rate, 0.001, 0.15)];
  };

/** Two different channels of the same bed: wide, without a place. */
const wide = (make: (rate: number, rand: () => number) => Samples): Recipe => (rate, seed) =>
  [make(rate, seeded(seed * 2 + 11)), make(rate, seeded(seed * 2 + 12))];

/** Slow random motion between 0 and 1 that comes back to its start after `period` seconds. */
function gusts(period: number, rand: () => number, parts = 5): Curve {
  const waves = Array.from({ length: parts }, (_, i) => (
    { n: i + 1 + Math.floor(rand() * 2), phase: rand() * Math.PI * 2, a: 1 / (i + 1.5) }));
  const sum = waves.reduce((s, w) => s + w.a, 0);
  return (t) => 0.5 + (0.5 * waves.reduce((s, w) => s + w.a * Math.sin((Math.PI * 2 * w.n * t) / period + w.phase), 0)) / sum;
}

const BED_SECONDS = 16;
const BED_OVERLAP = 2;

/**
 * Wind: pink noise in two bands that move with the gusts. The gusts have the length of the loop, so they go on over the join.
 */
const wind = (low: number, high: number, whistle: number): Recipe => wide((rate, rand) => {
  const seconds = BED_SECONDS + BED_OVERLAP;
  const gust = gusts(BED_SECONDS, rand);
  const out = filter(filter(pinkNoise(seconds, rate, rand), rate, 'low', (t) => low + (high - low) * gust(t), 0.6), rate, 'high', 70);
  shape(out, rate, (t) => 0.3 + 0.7 * gust(t) ** 1.5);
  if (whistle > 0) {
    const tone = filter(noise(seconds, rate, rand), rate, 'band', (t) => high * (0.9 + 0.5 * gust(t)), 9);
    add(out, shape(tone, rate, (t) => gust(t) ** 3), rate, whistle);
  }
  return loop(out, rate, BED_OVERLAP);
});

/** Many small drops: each is a short tone of a bubble. `perSecond` of them, over `hiss` of the far rain. */
const rain: Recipe = wide((rate, rand) => {
  const seconds = BED_SECONDS + BED_OVERLAP;
  const out = filter(filter(noise(seconds, rate, rand), rate, 'high', 900), rate, 'low', 7500);
  const gust = gusts(BED_SECONDS, rand, 3);
  shape(out, rate, (t) => 0.2 + 0.07 * gust(t));
  add(out, filter(pinkNoise(seconds, rate, rand), rate, 'band', 480, 0.6), rate, 0.3);
  for (let i = 0; i < seconds * 70; i++) {
    const f = 1500 + 3800 * rand() ** 2;
    const fall = 0.003 + 0.01 * rand();
    add(out, sweep(fall * 5, rate, (t) => f * (1 + t * 6), pluck(fall, 0.0006)), rate, 0.05 + 0.3 * rand() ** 4, rand() * (seconds - 0.1));
  }
  return loop(out, rate, BED_OVERLAP);
});

/** Leaves and petals in the air: soft, high, in small groups of movements. */
const leaves: Recipe = wide((rate, rand) => {
  const seconds = BED_SECONDS + BED_OVERLAP;
  const gust = gusts(BED_SECONDS, rand);
  const out = filter(filter(noise(seconds, rate, rand), rate, 'high', 1800), rate, 'low', (t) => 3200 + 3000 * gust(t));
  shape(out, rate, (t) => 0.1 + 0.5 * gust(t) ** 2);
  for (let i = 0; i < seconds * 22; i++) {
    const at = rand() * (seconds - 0.1);
    const flick = filter(noise(0.03 + 0.04 * rand(), rate, rand), rate, 'band', 2600 + 3000 * rand(), 1.6);
    add(out, shape(flick, rate, hump(flick.length / rate, 0.008)), rate, 0.7 * rand() * (0.2 + gust(at)), at);
  }
  return loop(out, rate, BED_OVERLAP);
});

/** The sea from far: a deep noise that swells in slow waves. */
const farSea: Recipe = wide((rate, rand) => {
  const seconds = BED_SECONDS + BED_OVERLAP;
  const swell = gusts(BED_SECONDS, rand, 3);
  const out = filter(filter(pinkNoise(seconds, rate, rand), rate, 'low', (t) => 260 + 520 * swell(t), 0.6), rate, 'high', 55);
  return loop(shape(out, rate, (t) => 0.35 + 0.65 * swell(t) ** 1.4), rate, BED_OVERLAP);
});

/** Crickets of a warm night: pairs of short high pulses from some places. */
const crickets: Recipe = wide((rate, rand) => {
  const seconds = BED_SECONDS + BED_OVERLAP;
  const out = filter(pinkNoise(seconds, rate, rand), rate, 'high', 3000);
  shape(out, rate, () => 0.03);
  for (let voice = 0; voice < 4; voice++) {
    const f = 3900 + 900 * rand();
    const level = 0.1 + 0.25 * rand();
    const pulse = sweep(0.02, rate, () => f, hump(0.02, 0.008));
    for (let at = rand(); at < seconds - 0.3; at += 0.55 + 0.35 * rand()) {
      for (let k = 0; k < 3; k++) add(out, pulse, rate, level, at + k * 0.034);
    }
  }
  return loop(out, rate, BED_OVERLAP);
});

/** Ring of a parry: clear, high, long - no other sound of a fight is like it. */
const parry: Recipe = (rate, seed) => {
  const base = 1180 * (1 + 0.03 * ((seed % 3) - 1));
  const out = ring(1.3, rate, [...steel(base, 0.34), [base * 1.5, 0.4, 0.5], [base * 2, 0.35, 0.42]], 0.0005);
  add(out, shape(filter(noise(0.05, rate, seeded(seed)), rate, 'high', 3000), rate, pluck(0.006, 0.0003)), rate, 0.9);
  return [fade(out, rate, 0.0003, 0.2)];
};

/**
 * Warning before the blow on the ground: a low drum, then steel that swells up to the blow. 0.97 s is the wind-up of the strike.
 */
const warning: Recipe = (rate, seed) => {
  const seconds = 0.97;
  const rise: Curve = (t) => (t / seconds) ** 2.2;
  const out = ring(seconds, rate, [[392, 1.1, 6], [397, 1.1, 6], [587, 0.9, 6], [1108, 0.8, 6], [1661, 0.6, 6]]);
  shape(out, rate, (t) => rise(t) * (0.75 + 0.25 * Math.sin(Math.PI * 2 * (7 + 9 * (t / seconds)) * t)));
  const air = filter(noise(seconds, rate, seeded(seed + 5)), rate, 'band', (t) => 500 + 2600 * rise(t), 2);
  add(out, shape(air, rate, rise), rate, 1.6);
  for (const at of [0, 0.16]) add(out, sweep(0.5, rate, (t) => 74 * (1 + 1.2 * Math.exp(-t / 0.02)), pluck(0.11, 0.002)), rate, 1.3, at);
  return [fade(out, rate, 0.001, 0.02)];
};

/** The greatsword hits the ground: a deep blow that moves away, and falling dirt. */
const boom: Recipe = (rate, seed) => {
  const rand = seeded(seed + 3);
  const out = sweep(1.5, rate, (t) => 38 + 70 * Math.exp(-t / 0.05), pluck(0.3, 0.002));
  const crash = filter(pinkNoise(1.4, rate, rand), rate, 'low', (t) => 250 + 2600 * Math.exp(-t / 0.07));
  add(out, shape(crash, rate, pluck(0.22, 0.001)), rate, 3.2);
  const dirt = filter(noise(1.3, rate, rand), rate, 'band', 1500, 0.7);
  add(out, shape(dirt, rate, (t) => pluck(0.28, 0.12)(t) * (0.3 + 0.7 * rand() ** 6)), rate, 0.9, 0.1);
  return [fade(out, rate, 0.0005, 0.2)];
};

/** Breath of air for stealth: into the shadow (`to` low) or out of it. */
const veil = (from: number, to: number): Recipe => (rate, seed) => {
  const seconds = 0.9;
  const at: Curve = (t) => from * (to / from) ** Math.min(1, t / 0.7);
  const out = filter(noise(seconds, rate, seeded(seed + 41)), rate, 'band', at, 3);
  shape(out, rate, hump(seconds, to < from ? 0.18 : 0.5));
  add(out, sweep(seconds, rate, (t) => at(t) * 0.5, (t) => hump(seconds, 0.3)(t) * 0.12), rate);
  return [fade(out, rate, 0.005, 0.1)];
};

/** A thing that flies past: the star spins (`flutter`), the arrow does not. */
const flight = (frequency: number, flutter: number): Recipe => (rate, seed) => {
  const seconds = 0.6;
  const rand = seeded(seed + 77);
  const out = filter(noise(seconds, rate, rand), rate, 'band', (t) => frequency * (1.15 - 0.35 * t), 5);
  shape(out, rate, (t) => hump(seconds, 0.08)(t) * (flutter ? 0.55 + 0.45 * Math.sin(Math.PI * 2 * flutter * t) : 1));
  return [out];
};

/** Potion: three bubbles that go up. */
const gulp: Recipe = (rate) => {
  const out = new Float32Array(Math.round(0.6 * rate));
  [[0, 300], [0.13, 360], [0.27, 430]].forEach(([at, f]) => {
    add(out, sweep(0.11, rate, (t) => f! * (1 + 7 * t), hump(0.11, 0.03)), rate, 0.8, at);
  });
  return [fade(out, rate, 0.002, 0.05)];
};

/** Flat click of a key of the interface. */
const tick = (f: number): Recipe => (rate) =>
  [fade(ring(0.12, rate, [[f, 0.8, 0.014], [f * 2.3, 0.3, 0.006]], 0.0008), rate, 0.0005, 0.03)];

export const RECIPES = {
  // Weapons and limbs of the hero and of the enemies.
  'air-blade': whoosh({ length: 0.3, from: 700, to: 3000, q: 1.6, edge: 0.9 }),
  'air-blade-heavy': whoosh({ length: 0.42, from: 380, to: 2100, q: 1.3, weight: 0.8, edge: 0.7 }),
  'air-staff': whoosh({ length: 0.34, from: 260, to: 1250, q: 2.2, weight: 0.5 }),
  'air-staff-heavy': whoosh({ length: 0.44, from: 200, to: 900, q: 2, weight: 1 }),
  'air-staff-turn': whoosh({ length: 0.5, from: 220, to: 1050, q: 2.2, weight: 0.9, passes: 2 }),
  'air-chain': whoosh({ length: 0.27, from: 500, to: 2000, q: 3.2, edge: 0.25 }),
  'air-chain-turn': whoosh({ length: 0.34, from: 450, to: 1800, q: 3.2, edge: 0.25, passes: 3 }),
  'air-hand': whoosh({ length: 0.24, from: 350, to: 1100, q: 0.9 }),
  'air-hand-heavy': whoosh({ length: 0.3, from: 250, to: 850, q: 0.9, weight: 0.5 }),
  'air-kick': whoosh({ length: 0.34, from: 220, to: 800, q: 1, weight: 0.6 }),
  'air-kick-turn': whoosh({ length: 0.42, from: 200, to: 950, q: 1.1, weight: 0.7 }),
  'air-sweep': whoosh({ length: 0.5, from: 160, to: 620, q: 1, weight: 0.8 }),
  'air-great': whoosh({ length: 0.55, from: 180, to: 1150, q: 1.3, weight: 1.5, edge: 0.45 }),
  'air-hammer': whoosh({ length: 0.5, from: 130, to: 560, q: 1.2, weight: 1.7 }),
  'air-star': whoosh({ length: 0.26, from: 900, to: 3600, q: 2.4, edge: 0.4 }),
  'fly-star': flight(3300, 34),
  'fly-arrow': flight(2100, 0),
  // Blows on a body.
  'thud-hand': thud({ deep: 105, fall: 0.05, slap: 0.9, slapAt: 950 }),
  'thud-hand-heavy': thud({ deep: 82, fall: 0.075, slap: 0.9, slapAt: 700 }),
  'thud-foot': thud({ deep: 70, fall: 0.085, slap: 0.75, slapAt: 560 }),
  'thud-staff': thud({ deep: 95, fall: 0.06, slap: 0.8, slapAt: 1300, click: 0.9 }),
  'thud-chain': thud({ deep: 125, fall: 0.045, slap: 0.9, slapAt: 1700, click: 1.2 }),
  'thud-blade': thud({ deep: 90, fall: 0.05, slap: 1.1, slapAt: 2300 }),
  'thud-step': thud({ deep: 62, fall: 0.06, slap: 0.3, slapAt: 300 }),
  'thud-land': thud({ deep: 72, fall: 0.07, slap: 0.5, slapAt: 380 }),
  parry, warning, boom,
  // Signals.
  'veil-on': veil(1500, 260),
  'veil-off': veil(300, 1400),
  gulp,
  tick: tick(1150),
  'tick-low': tick(620),
  'notes-open': notes(0.7, [[0, 392, 0.5, 0.16], [0.07, 587.3, 0.5, 0.2]]),
  'notes-close': notes(0.7, [[0, 587.3, 0.5, 0.16], [0.07, 392, 0.5, 0.2]]),
  'notes-won': notes(0.9, [[0, 880, 0.4, 0.14], [0.08, 1174.7, 0.5, 0.25]]),
  'notes-lost': notes(1, [[0, 233.1, 0.7, 0.2], [0.14, 174.6, 0.8, 0.3]]),
  'notes-heal': notes(1, [[0, 523.3, 0.35, 0.2], [0.09, 659.3, 0.35, 0.2], [0.18, 880, 0.4, 0.3]]),
  'notes-weapon': notes(1.9, [[0, 293.7, 0.5, 0.4], [0.13, 440, 0.5, 0.4], [0.26, 587.3, 0.5, 0.5], [0.42, 880, 0.4, 0.7]]),
  'notes-ready': notes(1.3, [[0, 659.3, 0.4, 0.35], [0.16, 987.8, 0.35, 0.5]]),
  'notes-victory': notes(4.5, [
    [0, 293.7, 0.5, 0.9], [0.28, 440, 0.45, 0.9], [0.56, 587.3, 0.45, 1], [0.95, 659.3, 0.4, 1], [1.35, 880, 0.5, 1.5],
    [1.37, 440, 0.4, 1.6],
  ]),
  'notes-death': notes(3.5, [[0, 146.8, 0.9, 1], [0.5, 138.6, 0.9, 1.1], [1.1, 110, 1, 1.5]]),
  // Beds.
  'wind-soft': wind(160, 620, 0),
  'wind-high': wind(220, 1100, 0.35),
  rain, leaves, 'sea-far': farSea, crickets,
} satisfies Record<string, Recipe>;

export type RecipeName = keyof typeof RECIPES;

/** A recipe at another pitch. */
export const make = (name: RecipeName, rate: number, seed: number, speed = 1): Samples[] => {
  const channels = RECIPES[name](rate, seed);
  return speed === 1 ? channels : channels.map((x) => resample(x, speed));
};
