import { describe, expect, it } from 'vitest';
import { classify, islandMask, surfaceMaps } from './surface.ts';

const SIZE = 32;
const full = new Uint8Array(SIZE * SIZE).fill(1);
/** Grey image; `light` gives the brightness of a texel. */
const image = (light: (x: number, y: number) => number): Uint8Array =>
  Uint8Array.from({ length: SIZE * SIZE * 3 }, (_, i) => light(Math.floor(i / 3) % SIZE, Math.floor(i / 3 / SIZE)));
const texel = (map: Uint8Array, x: number, y: number): number[] => [...map.subarray((y * SIZE + x) * 3, (y * SIZE + x) * 3 + 3)];

describe('surface maps', () => {
  it('marks the texels of the triangles only', () => {
    // The lower left half of the image, in two winding directions.
    for (const index of [[0, 1, 2], [2, 1, 0]]) {
      const mask = islandMask([0, 0, 0, 1, 1, 1], index, SIZE);
      expect(mask[20 * SIZE + 3]).toBe(1);
      expect(mask[3 * SIZE + 20]).toBe(0);
    }
  });

  it('makes a flat normal from one colour', () => {
    const { normal } = surfaceMaps(image(() => 90), full, SIZE, { outfit: 'cloth' });
    expect(texel(normal, 16, 16)).toEqual([128, 128, 255]);
  });

  it('leans the normals away from a light ridge: left side to the left, upper side up (green)', () => {
    const upright = surfaceMaps(image((x) => (x === 16 ? 200 : 90)), full, SIZE, { outfit: 'cloth' }).normal;
    expect(texel(upright, 15, 16)[0]).toBeLessThan(120);
    expect(texel(upright, 17, 16)[0]).toBeGreaterThan(136);
    const level = surfaceMaps(image((_, y) => (y === 16 ? 200 : 90)), full, SIZE, { outfit: 'cloth' }).normal;
    expect(texel(level, 16, 15)[1]).toBeGreaterThan(136);
    expect(texel(level, 16, 17)[1]).toBeLessThan(120);
  });

  it('makes no edge between two islands of different colour', () => {
    const mask = Uint8Array.from({ length: SIZE * SIZE }, (_, i) => (i % SIZE === 16 ? 0 : 1));
    // The islands do not know each other when the empty column between them is wider than a blur can see.
    const left = mask.map((v, i) => (i % SIZE < 16 ? v : 0));
    const { normal } = surfaceMaps(image((x) => (x < 16 ? 40 : 220)), left, SIZE, { outfit: 'cloth' });
    expect(texel(normal, 15, 16)).toEqual([128, 128, 255]);
  });

  it('knows skin, leather, cloth and armour', () => {
    expect(classify(0.85, 0.6, 0.48, 'cloth')[0]).toBeLessThan(0.6);
    expect(classify(0.3, 0.18, 0.1, 'cloth')[0]).toBeLessThan(0.7);
    expect(classify(0.1, 0.15, 0.35, 'cloth')).toEqual([0.86, 0]);
    expect(classify(0.7, 0.45, 0.15, 'armour')[1]).toBeGreaterThan(0.8);
    expect(classify(0.7, 0.05, 0.05, 'armour')[1]).toBe(0);
  });
});
