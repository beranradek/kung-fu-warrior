import type { MadeBed, SoundId } from './bank.ts';
import { cook, cookBed } from './kitchen.ts';
import type { Sheet } from './kitchen.ts';

/** Order to the worker: the recordings, and what to make of them, the most important sounds first. */
export interface KitchenOrder { sheet: Sheet; sounds: { id: SoundId; variants: number }[]; beds: MadeBed[]; rate: number }
export type KitchenResult =
  | { sound: SoundId; variant: number; channels: Float32Array<ArrayBuffer>[] }
  | { bed: MadeBed; channels: Float32Array<ArrayBuffer>[] }
  | { done: true };

const reply = (result: KitchenResult, channels: Float32Array<ArrayBuffer>[] = []): void =>
  (self as unknown as Worker).postMessage(result, channels.map((x) => x.buffer));

self.onmessage = ({ data }: MessageEvent<KitchenOrder>): void => {
  const { sheet, sounds, beds, rate } = data;
  const one = (sound: SoundId, variant: number): void => {
    const channels = [cook(sound, variant, sheet, rate)];
    reply({ sound, variant, channels }, channels);
  };
  // First one variant of each sound, so that no sound is missing for long; then the beds and the other variants.
  for (const { id } of sounds) one(id, 0);
  for (const bed of beds) {
    const channels = cookBed(bed, rate);
    reply({ bed, channels }, channels);
  }
  for (const { id, variants } of sounds) for (let v = 1; v < variants; v++) one(id, v);
  reply({ done: true });
};
