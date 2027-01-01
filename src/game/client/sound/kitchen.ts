import { add, fade, fromDecibels, loudness, peak, resample } from '../../../engine/audio/dsp.ts';
import type { Samples } from '../../../engine/audio/dsp.ts';
import { BED_LOUDNESS, soundDef } from './bank.ts';
import type { MadeBed, SoundId } from './bank.ts';
import { make } from './recipes.ts';
import { RECORDINGS } from './recordings.ts';

/** Highest peak of a finished sound. */
const PEAK = 0.9;

/** All recordings of `effects.ogg`, decoded: one channel. */
export interface Sheet { samples: Samples; rate: number }

/** A blow has a short high peak: up to this much of it (factor) is pressed into the room below `PEAK`. It gets loud and does not clip. */
const DRIVE = 2.4;
/** Below this level the press changes nothing. */
const KNEE = 0.5;

const press = (v: number): number => {
  const a = Math.abs(v);
  return a <= KNEE ? v : Math.sign(v) * (KNEE + (PEAK - KNEE) * Math.tanh((a - KNEE) / (PEAK - KNEE)));
};

/** Raises or lowers the channels to a loudness. A sound whose peak is too high for it stays quieter. */
function level(channels: Samples[], target: number, rate: number): Samples[] {
  const top = Math.max(...channels.map(peak));
  const gain = Math.min(fromDecibels(target - loudness(channels, rate)), (PEAK * DRIVE) / Math.max(top, 1e-6));
  for (const x of channels) for (let i = 0; i < x.length; i++) x[i] = press(x[i]! * gain);
  return channels;
}

/** One variant of a sound: its parts, mixed and levelled. */
export function cook(id: SoundId, variant: number, sheet: Sheet, rate: number): Samples {
  const def = soundDef(id);
  const layers = def.parts.map((part, n) => {
    let x: Samples;
    if ('made' in part) x = make(part.made, rate, variant + 1, part.speed)[0]!;
    else {
      const takes = RECORDINGS.clips[part.clip];
      // Each part takes its own step through its variants: two sounds then seldom have the same mix.
      const [start, seconds] = takes[(variant + n) % takes.length]!;
      const from = Math.round(start * sheet.rate);
      x = resample(sheet.samples.slice(from, from + Math.round(seconds * sheet.rate)), (part.speed ?? 1) * (sheet.rate / rate));
    }
    // The levels of the parts are against each other, so each part starts from the same loudness.
    const gain = fromDecibels((part.level ?? 0) - 20 - loudness([x], rate));
    return { x, gain, at: part.at ?? 0 };
  });
  const out = new Float32Array(Math.max(...layers.map(({ x, at }) => x.length + Math.round(at * rate))));
  for (const { x, gain, at } of layers) add(out, x, rate, gain, at);
  return level([fade(out, rate, 0.0005, 0.005)], def.loud, rate)[0]!;
}

/** A bed from the synthesis: two channels that join without a step. */
export const cookBed = (id: MadeBed, rate: number): Samples[] => level(make(id, rate, 1), BED_LOUDNESS, rate);

