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
    // One empty column between a dark and a light island.
    const mask = Uint8Array.from({ length: SIZE * SIZE }, (_, i) => (i % SIZE === 16 ? 0 : 1));
    const { normal } = surfaceMaps(image((x) => (x < 16 ? 40 : 220)), mask, SIZE, { outfit: 'cloth' });
    for (const x of [8, 15, 17, 24]) expect(texel(normal, x, 16)).toEqual([128, 128, 255]);
  });

  it('knows skin, leather, cloth and armour', () => {
    expect(classify(0.85, 0.6, 0.48, 'cloth')[0]).toBeLessThan(0.6);
    expect(classify(0.3, 0.18, 0.1, 'cloth')[0]).toBeLessThan(0.7);
    expect(classify(0.1, 0.15, 0.35, 'cloth')).toEqual([0.86, 0]);
    expect(classify(0.7, 0.45, 0.15, 'armour')[1]).toBeGreaterThan(0.8);
    expect(classify(0.7, 0.05, 0.05, 'armour')[1]).toBe(0);
  });

  it('knows moss on stone, iron on wood and patina on bronze', () => {
    const rgb = (hex: number): [number, number, number] => [(hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
    const [moss, stone] = [classify(...rgb(0x8a9a18), 'stone'), classify(...rgb(0x9c9c94), 'stone')];
    expect(moss[0]).toBeGreaterThan(stone[0] + 0.2);
    expect(stone[1]).toBe(0);
    expect(classify(...rgb(0x86a0b0), 'wood')[1]).toBeGreaterThan(0.5);
    expect(classify(...rgb(0x6b4326), 'wood')[1]).toBe(0);
    expect(classify(...rgb(0x9a5a20), 'bronze')[0]).toBeLessThan(classify(...rgb(0x0f5c5c), 'bronze')[0]);
  });

  it('gives a flat colour small pits with `grain` and none without it, the same in each build', () => {
    const size = 32;
    const flat = new Uint8Array(size * size * 3).fill(150);
    const mask = new Uint8Array(size * size).fill(1);
    const normals = (grain?: number): Uint8Array => surfaceMaps(flat, mask, size, { outfit: 'stone', grain }).normal;
    expect(new Set(normals()).size).toBeLessThanOrEqual(2);
    expect(new Set(normals(1)).size).toBeGreaterThan(8);
    expect(normals(1)).toEqual(normals(1));
  });
});
