import type { PipelineQuality } from '../../engine/view/index.ts';
import type { LanternShadowOptions } from './lanternShadows.ts';
import type { SeaDetail } from './world/sea/water.ts';

/** Picture quality. `medium` is the default and the reference for the frame rate; `low` is for weak GPUs. */
export const QUALITY_NAMES = ['low', 'medium', 'high'] as const;
export type QualityName = (typeof QUALITY_NAMES)[number];

export interface Quality extends PipelineQuality {
  /** Drawn pixels for each pixel of the screen (along one side); more than 1 smooths fine patterns. */
  renderScale: number;
  /** Highest number of drawn pixels per CSS pixel. */
  maxPixelRatio: number;
  /** Side of the shadow map in pixels. */
  shadowMap: number;
  /** Lights with shadows for the nearest lanterns. */
  lanternShadows: LanternShadowOptions;
  /** Part of the rain and of the petals in the air. */
  particles: number;
  sea: SeaDetail;
}

export const QUALITIES: Record<QualityName, Quality> = {
  low: {
    renderScale: 0.8, maxPixelRatio: 0.8, shadowMap: 1024, particles: 0.5, sea: 'low',
    lanternShadows: { count: 0, size: 0, every: 1, soft: false },
    antialias: 'fxaa', reflections: false, reflectionQuality: 0, occlusionSamples: 0,
  },
  medium: {
    renderScale: 1, maxPixelRatio: 1.5, shadowMap: 2048, particles: 1, sea: 'medium',
    lanternShadows: { count: 1, size: 256, every: 2, soft: false },
    antialias: 'smaa', reflections: true, reflectionQuality: 0.4, occlusionSamples: 8,
  },
  high: {
    renderScale: 1.2, maxPixelRatio: 2, shadowMap: 4096, particles: 1, sea: 'high',
    lanternShadows: { count: 3, size: 512, every: 1, soft: true },
    antialias: 'smaa', reflections: true, reflectionQuality: 0.7, occlusionSamples: 16,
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
  try {
    store?.setItem(STORAGE_KEY, name);
  } catch {
    // The storage is full or blocked: the choice holds until the page closes.
  }
}

export const pixelRatio = (quality: Quality, device: number): number => Math.min(device * quality.renderScale, quality.maxPixelRatio);
