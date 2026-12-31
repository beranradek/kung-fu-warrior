import { describe, expect, it } from 'vitest';
import { pixelRatio, QUALITIES, readQuality, saveQuality } from './quality.ts';

describe('Quality presets', () => {
  it('takes the address first, then the saved value, then medium', () => {
    const items = new Map<string, string>();
    const store = { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v) };
    expect(readQuality(null, store)).toBe('medium');
    saveQuality('low', store);
    expect(readQuality(null, store)).toBe('low');
    expect(readQuality('high', store)).toBe('high');
    expect(readQuality('ultra', store)).toBe('low');
    expect(readQuality(null, { getItem: () => 'broken' })).toBe('medium');
    expect(readQuality(null, undefined)).toBe('medium');
  });

  it('draws fewer pixels with a lower quality', () => {
    for (const device of [1, 1.25, 2, 3]) {
      expect(pixelRatio(QUALITIES.low, device)).toBeLessThan(pixelRatio(QUALITIES.medium, device));
      expect(pixelRatio(QUALITIES.medium, device)).toBeLessThanOrEqual(pixelRatio(QUALITIES.high, device));
    }
    expect(pixelRatio(QUALITIES.medium, 1)).toBe(1);
  });

  it('goes on when the storage is full', () => {
    expect(() => saveQuality('low', { setItem: () => { throw new Error('full'); } })).not.toThrow();
  });
});
