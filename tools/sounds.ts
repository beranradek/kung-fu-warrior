/**
 * Build of the recorded sounds: cuts, filters and levels the raw recordings (`assets-raw/sounds/`, CC0 only) and writes small Ogg/Opus
 * files to `public/sounds/`. All short sounds are in one file (`effects.ogg`); each bed of a place is a file of its own.
 * The table of the parts goes to `src/game/client/sound/recordings.ts`.
 *
 *   npm run sounds              build all
 *   npm run sounds -- measure   length, peak, loudness and spectrum of each sound of the game (synthesis and recordings)
 */
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fade, filter, fromDecibels, loop, loudness, peak, resample } from '../src/engine/audio/dsp.ts';
import type { Samples } from '../src/engine/audio/dsp.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(ROOT, 'assets-raw', 'sounds');
const OUT = join(ROOT, 'public', 'sounds');
const TABLE = join(ROOT, 'src', 'game', 'client', 'sound', 'recordings.ts');
const RATE = 48000;

const bsb = (name: string): string => `bigsoundbank/${name}`;
const kenney = (pack: 'impact-sounds' | 'rpg-audio', name: string): string => `kenney/${pack}/Audio/${name}.ogg`;
const hit = (name: string, n: number): string => kenney('impact-sounds', `${name}_00${n}`);
const rpg = (name: string): string => kenney('rpg-audio', name);

/** A part of a recording. `low`: cut below this frequency. `speed` 0.5 = an octave deeper and two times as long. */
interface Clip { file: string; from?: number; to?: number; low?: number; high?: number; speed?: number; out?: number }

/** Variants of one sound. */
const row = (name: string, clips: readonly Clip[]): [string, readonly Clip[]] => [name, clips];
const count = (n: number): number[] => [...Array(n).keys()];
/** Parts of one file: start and end of each. */
const parts = (file: string, ranges: readonly (readonly [number, number])[], rest: Partial<Clip> = {}): Clip[] =>
  ranges.map(([from, to]) => ({ file, from, to, ...rest }));

const CLIPS: Record<string, readonly Clip[]> = Object.fromEntries([
  // Steps.
  row('step-stone', count(5).map((i) => ({ file: hit('footstep_concrete', i), low: 110 }))),
  row('step-wood', count(5).map((i) => ({ file: hit('footstep_wood', i), low: 75 }))),
  row('step-earth', parts(bsb('0854.ogg'), [[1.3, 1.8], [5.9, 6.4], [7.7, 8.2], [21.25, 21.7], [22.9, 23.45], [25.7, 26.2]], { low: 120 })),
  row('step-sand', count(5).map((i) => ({ file: hit('footstep_snow', i), low: 90, high: 5000 }))),
  row('step-water', parts(bsb('0690.ogg'), [[7.1, 7.6], [7.9, 8.4], [13.8, 14.3], [17.7, 18.3], [36.6, 37], [41.2, 41.6]], { low: 90 })),
  row('step-leaves', parts(bsb('0137.ogg'), [[1.75, 2.15], [5.28, 5.6], [12.45, 12.75], [15.25, 15.75], [28.35, 28.75]], { low: 250 })),
  // Cloth, leather and armour.
  row('cloth', [1, 2, 3, 4].map((i) => ({ file: rpg(`cloth${i}`), low: 110 }))),
  row('leather', [
    { file: rpg('handleSmallLeather'), low: 80 }, { file: rpg('handleSmallLeather2'), low: 80 }, { file: rpg('dropLeather'), low: 70 },
  ]),
  row('armour', [
    { file: rpg('beltHandle1'), speed: 0.72 }, { file: rpg('beltHandle2'), speed: 0.75 }, { file: rpg('handleCoins2'), speed: 0.6 },
    { file: rpg('clothBelt2'), speed: 0.7, low: 120 },
  ]),
  // Steel: blades that are drawn, strike each other or stone.
  row('draw', [{ file: rpg('drawKnife1') }, { file: rpg('drawKnife2') }, { file: rpg('drawKnife3'), low: 200 }]),
  row('slice', [{ file: rpg('knifeSlice') }, { file: rpg('knifeSlice2') }, { file: bsb('0127.wav'), from: 0.05, to: 0.6, low: 150 }]),
  row('blade', [
    { file: bsb('2574.wav'), from: 0.08, to: 0.6, speed: 0.55 }, { file: bsb('2575.wav'), from: 0.08, to: 0.6, speed: 0.6 },
    { file: bsb('2578.wav'), from: 0.25, to: 0.75, speed: 0.6 },
  ]),
  row('anvil', parts(bsb('3590.wav'), [[2.24, 3.1], [6.34, 6.95], [10.54, 11.2], [18.86, 19.5]], { low: 300, out: 0.3 })),
  row('metal-light', count(5).map((i) => ({ file: hit('impactMetal_light', i), low: 200 }))),
  row('metal-medium', count(5).map((i) => ({ file: hit('impactMetal_medium', i), low: 120 }))),
  row('tin', count(3).map((i) => ({ file: hit('impactTin_medium', i), low: 120 }))),
  row('latch', [{ file: rpg('metalLatch'), low: 100 }, { file: rpg('metalClick'), low: 150 }]),
  // The links of the chain are above 10 kHz in the recording: one octave and more deeper they fit a nunchaku.
  row('chain', [
    { file: bsb('0355.wav'), from: 0.05, to: 0.38, speed: 0.42 }, { file: bsb('0355.wav'), from: 0.9, to: 1.25, speed: 0.42 },
    { file: bsb('0356.wav'), from: 0, to: 0.25, speed: 0.4 }, { file: bsb('0357.wav'), from: 0.02, to: 0.35, speed: 0.44 },
    { file: bsb('0357.wav'), from: 0.84, to: 1.2, speed: 0.42 },
  ]),
  // Wood.
  row('wood-light', count(5).map((i) => ({ file: hit('impactWood_light', i), low: 120 }))),
  row('wood-medium', count(5).map((i) => ({ file: hit('impactWood_medium', i), low: 80 }))),
  row('wood-heavy', count(5).map((i) => ({ file: hit('impactWood_heavy', i), low: 60 }))),
  row('plank', count(5).map((i) => ({ file: hit('impactPlank_medium', i), low: 70 }))),
  row('crack', [
    { file: bsb('1299.wav'), from: 1.11, to: 1.35, low: 200, speed: 0.7 },
    { file: bsb('1299.wav'), from: 3.72, to: 4.1, low: 200, speed: 0.7 },
    { file: bsb('1300.wav'), from: 0.16, to: 0.5, low: 200, speed: 0.65 },
    { file: bsb('1299.wav'), from: 1.9, to: 2.1, low: 200, speed: 0.65 },
  ]),
  row('chop', [{ file: rpg('chop'), low: 120 }]),
  row('creak', [1, 2, 3].map((i) => ({ file: rpg(`creak${i}`), low: 200, speed: 0.6 }))),
  row('door', [{ file: rpg('doorOpen_2'), low: 60, speed: 0.7 }]),
  row('arrow-hit', parts(bsb('0548.wav'), [[0.12, 0.5], [0.8, 1.15], [1.6, 2], [2.64, 3]], { low: 70 })),
  row('bow', [{ file: bsb('0549.wav'), from: 0.64, to: 0.91, low: 70 }, { file: bsb('0549.wav'), from: 0.1, to: 0.45, low: 70 }]),
  // Stone, glass, bodies.
  row('stone', count(5).map((i) => ({ file: hit('impactMining', i), low: 60 }))),
  row('plate', [0, 1, 2].map((i) => ({ file: hit('impactPlate_light', i), low: 250 }))),
  row('glass', count(4).map((i) => ({ file: hit('impactGlass_medium', i), low: 250 }))),
  row('clink', count(3).map((i) => ({ file: hit('impactGlass_light', i), low: 400 }))),
  row('punch', count(5).map((i) => ({ file: hit('impactPunch_medium', i), low: 65 }))),
  row('punch-heavy', count(5).map((i) => ({ file: hit('impactPunch_heavy', i), low: 50 }))),
  row('body-fall', [
    { file: bsb('2452.wav'), from: 0.1, to: 1.2, low: 55 }, { file: bsb('2453.wav'), from: 0.1, to: 0.95, low: 55 },
    { file: bsb('2454.wav'), from: 0.08, to: 1, low: 55 }, { file: bsb('2455.wav'), from: 0.1, to: 0.85, low: 55 },
  ]),
  // Bells and gongs.
  row('bell', [{ file: bsb('0292.wav'), to: 3, low: 200, out: 1 }, { file: bsb('2703.wav'), to: 3.2, low: 200, out: 1 }]),
  row('gong', [{ file: bsb('1482.wav'), to: 6, low: 50, out: 2.5 }, { file: bsb('1483.wav'), to: 6, low: 50, out: 2.5 }]),
  // Calls of birds.
  row('robin', parts(bsb('1670.wav'), [[0.15, 1.5], [1.55, 3]], { low: 1200 })),
  row('blackbird', parts(bsb('3503.wav'), [[0.5, 1.9], [2, 2.75]], { low: 800 })),
  row('nightingale', [{ file: bsb('3087.wav'), from: 0.05, to: 3, low: 900, out: 0.2 }]),
  row('owl', parts(bsb('1764.wav'), [[0.1, 1.2], [4.45, 6.6]], { low: 250 })),
  row('crow', [{ file: bsb('3462.wav'), low: 500, out: 0.1 }, { file: bsb('2764.wav'), low: 500 }, { file: bsb('2766.wav'), low: 500 }]),
  row('gull', parts(bsb('2573.ogg'), [[15.35, 16], [25.1, 25.8], [45.7, 47.1], [47.7, 49.4], [49.5, 53.3], [110.3, 112.1]],
    { low: 600, out: 0.15 })),
  row('wings', [{ file: bsb('0840.wav'), from: 0.1, to: 1.6, low: 150, out: 0.4 }]),
]);

/** A bed that runs without an end. `from`: start in the recording, `seconds`: length of the loop. */
interface Bed { file: string; from: number; seconds: number; low: number; high?: number; mono?: boolean; kbps?: number }

const BEDS: Record<string, Bed> = {
  shore: { file: bsb('0266.ogg'), from: 22, seconds: 30, low: 60 },
  cliff: { file: bsb('2570.ogg'), from: 134, seconds: 32, low: 50 },
  forest: { file: bsb('2749.ogg'), from: 93, seconds: 36, low: 250 },
  evening: { file: bsb('1859.ogg'), from: 139, seconds: 34, low: 300 },
  frogs: { file: bsb('0998.ogg'), from: 81, seconds: 20, low: 400, mono: true },
  stream: { file: bsb('0823.ogg'), from: 2, seconds: 14, low: 150, mono: true },
  fountain: { file: bsb('0913.ogg'), from: 27, seconds: 14, low: 150, mono: true },
  fire: { file: bsb('0031.ogg'), from: 8, seconds: 20, low: 120, mono: true },
};

/** Silence between two sounds in `effects.ogg`, so that the codec does not mix them (seconds). */
const GAP = 0.04;
/** Peak of each short sound in the file. */
const CLIP_PEAK = fromDecibels(-4);
/** Length of the cross-fade of a loop, and the part that the file has before and after the loop points (seconds). */
const OVERLAP = 2;
const MARGIN = 0.1;
/** Loudness of each bed, and the highest peak (a limiter takes the rest, for example a loud crack of the fire). */
const BED_LOUDNESS = -24;
const BED_PEAK = 0.7;

/** Many sounds come from one recording: it is read one time. */
const decoded = new Map<string, Samples[]>();

function decode(file: string, channels: number): Samples[] {
  const key = `${file} ${channels}`;
  const known = decoded.get(key) ?? read(file, channels);
  decoded.set(key, known);
  return known;
}

function read(file: string, channels: number): Samples[] {
  const path = join(RAW, file);
  if (!existsSync(path)) throw new Error(`No raw recording ${path}. See docs/decisions for the storage of raw files.`);
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-ac', String(channels), '-ar', String(RATE), '-f', 'f32le', '-'],
    { maxBuffer: 2 ** 30 });
  const all = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  return count(channels).map((c) => Float32Array.from({ length: all.length / channels }, (_, i) => all[i * channels + c]!));
}

async function encode(channels: readonly Samples[], path: string, kbps: number): Promise<void> {
  const length = channels[0]!.length;
  const all = new Float32Array(length * channels.length);
  channels.forEach((x, c) => x.forEach((v, i) => (all[i * channels.length + c] = v)));
  // No metadata, and no random number of the stream: the same input gives the same file.
  const coder = spawn('ffmpeg', [
    '-y', '-v', 'error', '-f', 'f32le', '-ar', String(RATE), '-ac', String(channels.length), '-i', '-',
    '-c:a', 'libopus', '-b:a', `${kbps}k`,
    '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', path,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  coder.stdin.end(Buffer.from(all.buffer));
  const [code] = await once(coder, 'close') as [number];
  if (code !== 0) throw new Error(`ffmpeg failed for ${path}`);
}

function scale(x: Samples, k: number): Samples {
  for (let i = 0; i < x.length; i++) x[i]! *= k;
  return x;
}

function cut(clip: Clip): Samples {
  const [all] = decode(clip.file, 1);
  let x = all!.slice(Math.round((clip.from ?? 0) * RATE), clip.to === undefined ? undefined : Math.round(clip.to * RATE));
  if (clip.speed) x = resample(x, clip.speed);
  filter(x, RATE, 'high', clip.low ?? 60);
  if (clip.high) filter(x, RATE, 'low', clip.high);
  // Silence at the two ends: the sound must start at once.
  const floor = peak(x) * 0.01;
  let start = x.findIndex((v) => Math.abs(v) > floor * 2);
  start = Math.max(0, start - Math.round(0.002 * RATE));
  let end = x.length;
  while (end > start + 1 && Math.abs(x[end - 1]!) < floor * 0.5) end--;
  x = fade(x.slice(start, end), RATE, 0.0015, Math.min(clip.out ?? 0.03, (end - start) / RATE / 2));
  return scale(x, CLIP_PEAK / peak(x));
}

/** Holds the peaks below `limit`: the level goes down 5 ms before a peak and comes back slowly. */
function limit(channels: readonly Samples[], limit: number): void {
  const length = channels[0]!.length;
  const gain = new Float32Array(length).fill(1);
  for (let i = 0; i < length; i++) for (const x of channels) gain[i] = Math.min(gain[i]!, limit / Math.max(limit, Math.abs(x[i]!)));
  const up = 1 / (0.15 * RATE);
  const down = 1 / (0.005 * RATE);
  for (let i = 1; i < length; i++) gain[i] = Math.min(gain[i]!, gain[i - 1]! + up);
  for (let i = length - 2; i >= 0; i--) gain[i] = Math.min(gain[i]!, gain[i + 1]! + down);
  for (const x of channels) for (let i = 0; i < length; i++) x[i]! *= gain[i]!;
}

function bedLoop(bed: Bed): Samples[] {
  const from = Math.round(bed.from * RATE);
  const length = Math.round((bed.seconds + OVERLAP) * RATE);
  const channels = decode(bed.file, bed.mono ? 1 : 2).map((x) => {
    const part = filter(x.slice(from, from + length), RATE, 'high', bed.low);
    if (part.length < length) throw new Error(`${bed.file} is too short`);
    return loop(bed.high ? filter(part, RATE, 'low', bed.high) : part, RATE, OVERLAP);
  });
  // Level from the whole loop, not from its loudest moment.
  const mean = count(8).map((i) => {
    const n = Math.floor(channels[0]!.length / 8);
    return 10 ** (loudness(channels.map((x) => x.slice(i * n, (i + 1) * n)), RATE) / 10);
  }).reduce((a, b) => a + b) / 8;
  const k = fromDecibels(BED_LOUDNESS - 10 * Math.log10(mean));
  for (const x of channels) scale(x, k);
  limit(channels, BED_PEAK);
  // Some more of the loop at the two ends: the codec then has the same sound around the two loop points.
  const margin = Math.round(MARGIN * RATE);
  return channels.map((x) => {
    const out = new Float32Array(x.length + 2 * margin);
    out.set(x.subarray(x.length - margin));
    out.set(x, margin);
    out.set(x.subarray(0, margin), margin + x.length);
    return out;
  });
}

const round = (v: number): number => Math.round(v * 1e5) / 1e5;
const hash = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex').slice(0, 10);

async function build(): Promise<Record<string, unknown>> {
  mkdirSync(OUT, { recursive: true });
  mkdirSync(dirname(TABLE), { recursive: true });
  const sounds = Object.entries(CLIPS).map(([id, clips]) => ({ id, pieces: clips.map(cut) }));
  const pieces = sounds.flatMap((s) => s.pieces);
  const gap = Math.round(GAP * RATE);
  const sheet = new Float32Array(pieces.reduce((n, x) => n + x.length + gap, gap));
  let at = gap;
  const table = sounds.flatMap((s) => [`    '${s.id}': [`, ...s.pieces.map((x) => {
    sheet.set(x, at);
    const line = `      [${round(at / RATE)}, ${round(x.length / RATE)}],`;
    at += x.length + gap;
    return line;
  }), '    ],']);
  const effects = join(OUT, 'effects.ogg');
  const files: Promise<void>[] = [encode([sheet], effects, 64)];
  const beds = Object.entries(BEDS).map(([id, bed]) => {
    const path = join(OUT, `${id}.ogg`);
    files.push(encode(bedLoop(bed), path, bed.kbps ?? (bed.mono ? 48 : 72)));
    return { id, seconds: bed.seconds, path };
  });
  await Promise.all(files);
  const bedTable = beds.map(({ id, seconds, path }) => (
    `    ${id}: { url: '/sounds/${id}.ogg?v=${hash(path)}', from: ${MARGIN}, to: ${round(MARGIN + seconds)} },`));
  writeFileSync(TABLE, [
    '/** Made by `npm run sounds` (tools/sounds.ts): do not change it by hand. */', 'export const RECORDINGS = {',
    `  url: '/sounds/effects.ogg?v=${hash(effects)}',`,
    '  /** Start and length of each variant of a sound in the file, in seconds. */', '  clips: {', ...table, '  },',
    '  /** Beds of the places, with the two loop points in seconds. */', '  beds: {', ...bedTable, '  },', '} as const;', '',
    'export type ClipName = keyof typeof RECORDINGS.clips;', 'export type BedName = keyof typeof RECORDINGS.beds;', '',
  ].join('\n'));
  const sizes = [effects, ...beds.map((b) => b.path)].map((path) => ({ file: path.slice(OUT.length + 1), bytes: statSync(path).size }));
  return {
    ok: true, sounds: pieces.length, seconds: round(sheet.length / RATE), bytes: sizes.reduce((n, f) => n + f.bytes, 0),
    files: Object.fromEntries(sizes.map((f) => [f.file, f.bytes])),
  };
}

if (import.meta.main) {
  try {
    const result = process.argv[2] === 'measure' ? await (await import('./measureSounds.ts')).measure(RATE) : await build();
    console.log(JSON.stringify(result, null, 1));
  } catch (error) {
    console.log(JSON.stringify({ ok: false, error: String(error) }));
    process.exitCode = 1;
  }
}
