/** Volumes of the player, 0..1. `music` has no sound yet, so the help panel does not show it. */
export interface SoundSettings { master: number; effects: number; ambience: number; music: number; muted: boolean }
export type VolumeName = Exclude<keyof SoundSettings, 'muted'>;

export const DEFAULT_SOUND: Readonly<SoundSettings> = { master: 0.8, effects: 1, ambience: 0.8, music: 0.7, muted: false };
const STORAGE_KEY = 'kung-fu-warrior.sound';

/** Volumes that the player selected before. A missing or wrong value gives the default. */
export function readSound(store: Pick<Storage, 'getItem'> | undefined): SoundSettings {
  const settings = { ...DEFAULT_SOUND };
  try {
    const saved = JSON.parse(store?.getItem(STORAGE_KEY) ?? 'null') as Record<string, unknown> | null;
    for (const name of ['master', 'effects', 'ambience', 'music'] as const) {
      const value = saved?.[name];
      if (typeof value === 'number' && value >= 0 && value <= 1) settings[name] = value;
    }
    settings.muted = saved?.muted === true;
  } catch {
    // Damaged settings: keep the defaults.
  }
  return settings;
}

export function saveSound(settings: SoundSettings, store: Pick<Storage, 'setItem'> | undefined): void {
  try {
    store?.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // The storage is full or blocked: the choice holds until the page closes.
  }
}

/** Gain for a volume: half of the slider sounds about half as loud. */
export const volumeGain = (volume: number): number => volume * volume;

/** Gain of the whole output. */
export const masterGain = ({ master, muted }: SoundSettings): number => (muted ? 0 : volumeGain(master));
