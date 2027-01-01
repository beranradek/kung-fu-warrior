import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decibels, filter, loudness, peak } from '../src/engine/audio/dsp.ts';
import type { Samples } from '../src/engine/audio/dsp.ts';
import { MADE_BEDS, SOUND_IDS, soundDef } from '../src/game/client/sound/bank.ts';
import { cook, cookBed } from '../src/game/client/sound/kitchen.ts';
import { RECORDINGS } from '../src/game/client/sound/recordings.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const round = (v: number): number => Math.round(v * 10) / 10;

/** Part of the energy in each band of the spectrum, in percent: below 60, 250, 1000, 4000, 10000 Hz and above. */
function spectrum(x: Samples, rate: number): number[] {
  const edges = [60, 250, 1000, 4000, 10000];
  const energy = (v: Samples): number => v.reduce((s, a) => s + a * a, 0);
  const all = energy(x) || 1;
  // Two filters in a row: 24 dB for each octave.
  const below = edges.map((f) => energy(filter(filter(x.slice(), rate, 'low', f, 0.54), rate, 'low', f, 1.31)) / all);
  return [...below, 1].map((v, i) => Math.round(Math.max(0, v - (below[i - 1] ?? 0)) * 100));
}

/** Reads a built file as the game gets it. */
export function decodeBuilt(url: string, channels: number, rate: number): Samples[] {
  const path = join(ROOT, 'public', url.replace(/\?.*/, ''));
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-ac', String(channels), '-ar', String(rate), '-f', 'f32le', '-'],
    { maxBuffer: 2 ** 30 });
  const all = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  return Array.from({ length: channels }, (_, c) => Float32Array.from({ length: all.length / channels }, (_, i) => all[i * channels + c]!));
}

/** Step at the join of a loop against the usual step from sample to sample (1 = not more than usual in this sound). */
export function joinStep(x: Samples, from: number, to: number): number {
  const steps: number[] = [];
  for (let i = from + 1; i < to; i += 7) steps.push(Math.abs(x[i]! - x[i - 1]!));
  steps.sort((a, b) => a - b);
  return Math.abs(x[from]! - x[to - 1]!) / Math.max(1e-6, steps[Math.floor(steps.length * 0.99)]!);
}

/** Length, peak, loudness and spectrum of each finished sound. The list goes to `.agent/sounds.txt`. */
export async function measure(rate: number): Promise<Record<string, unknown>> {
  const sheet = { samples: decodeBuilt(RECORDINGS.url, 1, rate)[0]!, rate };
  const lines = ['sound                 variants seconds  peak dB  loud dB (plan)  spectrum % <60 <250 <1k <4k <10k >10k   loudest at s'];
  const bad: string[] = [];
  const started = performance.now();
  for (const id of SOUND_IDS) {
    const { variants, loud: plan } = soundDef(id);
    const all = Array.from({ length: variants }, (_, v) => cook(id, v, sheet, rate));
    const tops = all.map(peak);
    const louds = all.map((x) => loudness([x], rate));
    const seconds = all.map((x) => x.length / rate);
    const first = all[0]!;
    let at = 0;
    for (let i = 0; i < first.length; i++) if (Math.abs(first[i]!) > Math.abs(first[at]!)) at = i;
    lines.push([
      id.padEnd(22), String(variants).padStart(5), `${round(Math.min(...seconds))}-${round(Math.max(...seconds))}`.padStart(9),
      round(decibels(Math.max(...tops))).toString().padStart(8), `${round(Math.min(...louds))}..${round(Math.max(...louds))}`.padStart(13),
      `(${plan})`.padStart(6), spectrum(first, rate).map((v) => String(v).padStart(4)).join(''), (at / rate).toFixed(3).padStart(10),
    ].join(' '));
    if (Math.max(...tops) > 0.91) bad.push(`${id}: clips`);
    if (Math.min(...louds) < plan - 4) bad.push(`${id}: ${round(Math.min(...louds))} dB in place of ${plan}`);
    if (all.some((x) => Math.abs(x[0]!) > 0.01 || Math.abs(x.at(-1)!) > 0.01)) bad.push(`${id}: starts or ends with a step`);
  }
  const cooked = performance.now() - started;
  const bedLine = (id: string, channels: Samples[], from: number, to: number): void => {
    const loud = round(loudness(channels, rate));
    const join = Math.max(...channels.map((x) => joinStep(x, from, to)));
    const top = Math.max(...channels.map(peak));
    const bands = spectrum(channels[0]!.slice(from, from + rate * 6), rate).join(' ');
    lines.push(`bed ${id.padEnd(12)} ${round((to - from) / rate)} s, ${channels.length} ch, peak ${round(decibels(top))}, loudest ${loud}, `
      + `join ${round(join)}, spectrum ${bands}`);
    if (join > 1.5) bad.push(`bed ${id}: step at the join`);
    if (top > 0.95) bad.push(`bed ${id}: clips`);
  };
  for (const id of MADE_BEDS) {
    const channels = cookBed(id, rate);
    bedLine(id, channels, 0, channels[0]!.length);
  }
  for (const [id, { url, from, to }] of Object.entries(RECORDINGS.beds)) {
    bedLine(id, decodeBuilt(url, 2, rate), Math.round(from * rate), Math.round(to * rate));
  }
  const path = join(ROOT, '.agent', 'sounds.txt');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${lines.join('\n')}\n`);
  return { ok: bad.length === 0, sounds: SOUND_IDS.length, cookMs: Math.round(cooked), list: path, bad };
}
