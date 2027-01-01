import { describe, expect, it } from 'vitest';
import { Bindings } from '../bindings.ts';
import { DEFAULT_SOUND, masterGain, readSound, saveSound, volumeGain } from './settings.ts';

function memory(text?: string): Pick<Storage, 'getItem' | 'setItem'> {
  let saved = text ?? null;
  return { getItem: () => saved, setItem: (_, v) => void (saved = v) };
}

describe('Sound settings', () => {
  it('are saved and come back', () => {
    const store = memory();
    const mine = { master: 0.3, effects: 0.5, ambience: 0, music: 1, muted: true };
    saveSound(mine, store);
    expect(readSound(store)).toEqual(mine);
  });

  it('are the defaults without a storage and with damaged data', () => {
    for (const store of [undefined, memory(), memory('{'), memory('7'), memory('{"master":"loud","effects":4,"ambience":-1,"muted":1}')]) {
      expect(readSound(store)).toEqual(DEFAULT_SOUND);
    }
  });

  it('give no output when muted, and keep the volume', () => {
    expect(masterGain({ ...DEFAULT_SOUND, muted: true })).toBe(0);
    expect(masterGain(DEFAULT_SOUND)).toBeCloseTo(volumeGain(DEFAULT_SOUND.master));
  });

  it('have a mute key on F2 and minus', () => {
    const keys = new Bindings();
    expect([keys.commandOf('F2'), keys.commandOf('Minus')]).toEqual(['mute', 'mute']);
  });
});
