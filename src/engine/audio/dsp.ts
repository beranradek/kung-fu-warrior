/**
 * Small generators and filters for sound, on plain arrays: no Web Audio. The same code runs in a worker of the game, in the tests and
 * in the build tool. Times are in seconds, levels from -1 to 1.
 */

/** One channel of sound. */
export type Samples = Float32Array<ArrayBuffer>;
/** Function of the time in seconds. */
export type Curve = (t: number) => number;

const TAU = Math.PI * 2;

/** Random numbers 0..1 from a seed: a recipe gives the same sound each time. */
export function seeded(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

const samples = (seconds: number, rate: number): number => Math.max(1, Math.round(seconds * rate));

/** White noise. */
export function noise(seconds: number, rate: number, rand: () => number): Samples {
  const out = new Float32Array(samples(seconds, rate));
  for (let i = 0; i < out.length; i++) out[i] = rand() * 2 - 1;
  return out;
}

/** Pink noise: the same energy in each octave, as wind and water have (filter of Paul Kellet). */
export function pinkNoise(seconds: number, rate: number, rand: () => number): Samples {
  const out = new Float32Array(samples(seconds, rate));
  let [b0, b1, b2] = [0, 0, 0];
  for (let i = 0; i < out.length; i++) {
    const w = rand() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.099046;
    b1 = 0.963 * b1 + w * 0.2965164;
    b2 = 0.57 * b2 + w * 1.0526913;
    out[i] = (b0 + b1 + b2 + w * 0.1848) * 0.25;
  }
  return out;
}

export type FilterKind = 'low' | 'band' | 'high';

/**
 * State variable filter whose frequency can move with the time (form of Andrew Simper: stable for each speed of the change).
 * `q` is the sharpness: 0.7 = flat, 10 = it rings. The band output has a gain of 1 at its frequency. Writes into `x`.
 */
export function filter(x: Samples, rate: number, kind: FilterKind, frequency: number | Curve, q = 0.707): Samples {
  const at = typeof frequency === 'number' ? undefined : frequency;
  const k = 1 / q;
  let [a1, a2, a3, g] = [0, 0, 0, 0];
  const tune = (f: number): void => {
    g = Math.tan(Math.PI * Math.min(0.45, Math.max(5, f) / rate));
    a1 = 1 / (1 + g * (g + k));
    a2 = g * a1;
    a3 = g * a2;
  };
  if (!at) tune(frequency as number);
  let [s1, s2] = [0, 0];
  for (let i = 0; i < x.length; i++) {
    // 16 samples are 0.3 ms: no step can be heard.
    if (at && (i & 15) === 0) tune(at(i / rate));
    const v0 = x[i]!;
    const v3 = v0 - s2;
    const v1 = a1 * s1 + a2 * v3;
    const v2 = s2 + a2 * s1 + a3 * v3;
    s1 = 2 * v1 - s1;
    s2 = 2 * v2 - s2;
    x[i] = kind === 'low' ? v2 : kind === 'band' ? v1 * k : v0 - k * v1 - v2;
  }
  return x;
}

/** Changes the level with the time. Writes into `x`. */
export function shape(x: Samples, rate: number, level: Curve): Samples {
  for (let i = 0; i < x.length; i++) x[i]! *= level(i / rate);
  return x;
}

/** Sine with a moving frequency. */
export function sweep(seconds: number, rate: number, frequency: Curve, level: Curve): Samples {
  const out = new Float32Array(samples(seconds, rate));
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    phase += (TAU * frequency(t)) / rate;
    out[i] = Math.sin(phase) * level(t);
  }
  return out;
}

/** One tone of a body that rings: frequency, level and time in which it falls to a third. */
export type Partial3 = readonly [frequency: number, level: number, fall: number];

/** A struck body (bell, blade, board): tones that fade, each with its own speed. */
export function ring(seconds: number, rate: number, partials: readonly Partial3[], attack = 0.001): Samples {
  const out = new Float32Array(samples(seconds, rate));
  partials.forEach(([f, level, fall], n) => {
    const step = (TAU * f) / rate;
    const keep = Math.exp(-1 / (fall * rate));
    let a = level;
    for (let i = 0; i < out.length; i++) {
      out[i]! += Math.sin(i * step + n * 1.3) * a;
      a *= keep;
    }
  });
  return shape(out, rate, (t) => Math.min(1, t / attack));
}

/** 0 at the two ends, 1 at `peak`; `sharp` > 1 makes it narrow. */
export const hump = (length: number, peak: number, sharp = 1): Curve => (t) => {
  if (t <= 0 || t >= length) return 0;
  const u = t < peak ? t / peak : (length - t) / (length - peak);
  return Math.sin((u * Math.PI) / 2) ** (2 * sharp);
};

/** Starts at once (in `attack` seconds) and falls to a third in `fall` seconds. */
export const pluck = (fall: number, attack = 0.001): Curve => (t) => Math.min(1, t / attack) * Math.exp(-Math.max(0, t - attack) / fall);

/** Adds `x` into `to` from the time `at`. The part behind the end of `to` is lost. */
export function add(to: Samples, x: Samples, rate: number, level = 1, at = 0): Samples {
  const from = Math.round(at * rate);
  const end = Math.min(to.length, from + x.length);
  for (let i = Math.max(0, from); i < end; i++) to[i]! += x[i - from]! * level;
  return to;
}

/** A longer or shorter copy: `speed` 2 = an octave higher and half as long. */
export function resample(x: Samples, speed: number): Samples {
  const out = new Float32Array(Math.max(1, Math.floor(x.length / speed)));
  for (let i = 0; i < out.length; i++) {
    const at = i * speed;
    const k = Math.floor(at);
    const a = x[k] ?? 0;
    out[i] = a + ((x[k + 1] ?? a) - a) * (at - k);
  }
  return out;
}

/** Soft ends: no click at the start and at the end. */
export function fade(x: Samples, rate: number, fadeIn = 0.001, fadeOut = 0.008): Samples {
  const a = Math.min(x.length, samples(fadeIn, rate));
  const b = Math.min(x.length, samples(fadeOut, rate));
  for (let i = 0; i < a; i++) x[i]! *= i / a;
  for (let i = 0; i < b; i++) x[x.length - 1 - i]! *= i / b;
  return x;
}

/**
 * Makes a loop: the last `overlap` seconds fade into the start, with the same energy all the way. The result is shorter by `overlap`,
 * and its end goes on into its start without a step.
 */
export function loop(x: Samples, rate: number, overlap: number): Samples {
  const n = samples(overlap, rate);
  const length = x.length - n;
  const out = x.slice(0, length);
  for (let i = 0; i < n; i++) {
    const u = ((i / n) * Math.PI) / 2;
    out[i] = x[i]! * Math.sin(u) + x[length + i]! * Math.cos(u);
  }
  return out;
}

export function peak(x: Samples): number {
  let max = 0;
  for (const v of x) max = Math.max(max, Math.abs(v));
  return max;
}

export const decibels = (level: number): number => 20 * Math.log10(Math.max(level, 1e-6));
export const fromDecibels = (db: number): number => 10 ** (db / 20);

/** The ear takes the energy of about this time together (seconds). */
const EAR = 0.2;

/**
 * Loudness in decibels: energy of the loudest `EAR` seconds, with less weight for deep tones and more for high ones, as the ear has it
 * (near to the K weighting of ITU-R BS.1770).
 */
export function loudness(channels: readonly Samples[], rate: number): number {
  const window = samples(EAR, rate);
  const energy = new Float64Array(channels[0]!.length);
  for (const channel of channels) {
    const low = filter(channel.slice(), rate, 'high', 70);
    const high = filter(low.slice(), rate, 'high', 1700);
    for (let i = 0; i < low.length; i++) energy[i]! += ((low[i]! + high[i]! * 0.58) ** 2) / channels.length;
  }
  let sum = 0;
  let max = 0;
  for (let i = 0; i < energy.length; i++) {
    sum += energy[i]!;
    if (i >= window) sum -= energy[i - window]!;
    max = Math.max(max, sum);
  }
  return 10 * Math.log10(Math.max(1e-12, max / window));
}
