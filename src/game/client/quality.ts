import type { PipelineQuality } from '../../engine/view/index.ts';

/** Picture quality. `medium` is the default and the reference for the frame rate; `low` is for weak GPUs. */
export const QUALITY_NAMES = ['low', 'medium', 'high'] as const;
export type QualityName = (typeof QUALITY_NAMES)[number];

export interface Quality extends PipelineQuality {
  /** Highest number of device pixels per CSS pixel, and the part of that resolution that is drawn. */
  maxPixelRatio: number;
  renderScale: number;
  /** Side of the shadow map in pixels. */
  shadowMap: number;
  /** Part of the rain and of the petals in the air. */
  particles: number;
}

export const QUALITIES: Record<QualityName, Quality> = {
  low: {
    maxPixelRatio: 1, renderScale: 0.8, shadowMap: 1024, particles: 0.5,
    antialias: 'fxaa', reflections: false, reflectionQuality: 0, occlusionSamples: 0,
  },
  medium: {
    maxPixelRatio: 1.5, renderScale: 1, shadowMap: 2048, particles: 1,
    antialias: 'smaa', reflections: true, reflectionQuality: 0.4, occlusionSamples: 8,
  },
  high: {
    maxPixelRatio: 2, renderScale: 1, shadowMap: 4096, particles: 1,
    antialias: 'traa', reflections: true, reflectionQuality: 0.7, occlusionSamples: 16,
  },
};

const STORAGE_KEY = 'kung-fu-warrior.quality';

export const isQuality = (name: unknown): name is QualityName => (QUALITY_NAMES as readonly unknown[]).includes(name);

/** The quality from the page address, else the one that the player selected before, else `medium`. */
export function readQuality(wanted: string | null, store: Pick<Storage, 'getItem'> | undefined): QualityName {
  if (isQuality(wanted)) return wanted;
  const saved = store?.getItem(STORAGE_KEY);
  return isQuality(saved) ? saved : 'medium';
}

export function saveQuality(name: QualityName, store: Pick<Storage, 'setItem'> | undefined): void {
  store?.setItem(STORAGE_KEY, name);
}

export const pixelRatio = (quality: Quality, device: number): number => Math.min(device, quality.maxPixelRatio) * quality.renderScale;
