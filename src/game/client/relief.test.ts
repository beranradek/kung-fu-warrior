import { describe, expect, it } from 'vitest';
import { blurWrapped, edgeDistance, labelStones, reliefMap } from './relief.ts';

const SIZE = 32;

/** Grey image: light stones of 16 x 16 pixels with dark joints of 2 pixels; the first stone goes over the left edge. */
function stones(): Uint8ClampedArray {
  const out = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const dark = (x + 8) % 16 < 2 || y % 16 < 2;
      out.fill(dark ? 60 : 220, (y * SIZE + x) * 4, (y * SIZE + x) * 4 + 3);
    }
  }
  return out;
}
const pixel = (map: Uint8ClampedArray, x: number, y: number): number[] => [...map.subarray((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 3)];

describe('Relief of level materials', () => {
  it('blurs and measures distances over the edge of a repeating texture', () => {
    const dot = new Float32Array(SIZE * SIZE);
    dot[0] = 9;
    const soft = blurWrapped(dot, SIZE, 1);
    expect(soft[SIZE * SIZE - 1]).toBeCloseTo(1);
    const inside = new Uint8Array(SIZE * SIZE).fill(1);
    inside[0] = 0;
    const distance = edgeDistance(inside, SIZE, 10);
    expect(distance[SIZE - 1]).toBeCloseTo(1);
    expect(distance[3]).toBeCloseTo(3);
    expect(distance[(SIZE / 2) * SIZE + SIZE / 2]).toBe(10);
  });

  it('finds each stone once, also a stone at the edge', () => {
    const image = stones();
    const inside = Uint8Array.from({ length: SIZE * SIZE }, (_, i) => (image[i * 4]! > 128 ? 1 : 0));
    const label = labelStones(inside, SIZE);
    expect(new Set(label).size).toBe(5);
    expect(label[5 * SIZE]).toBe(label[5 * SIZE + SIZE - 1]);
  });

  it('rounds the edges of a stone and keeps its middle flat', () => {
    const map = reliefMap(stones(), SIZE, { joint: 140, depth: 3, edge: 4, jointRough: 1.4 });
    expect(pixel(map, 17, 9)).toEqual([128, 128, 128]);
    // Left edge looks to the left, right edge to the right, upper edge (small y) up.
    expect(pixel(map, 11, 9)[0]).toBeLessThan(110);
    expect(pixel(map, 22, 9)[0]).toBeGreaterThan(146);
    expect(pixel(map, 17, 3)[1]).toBeGreaterThan(146);
    expect(pixel(map, 17, 14)[1]).toBeLessThan(110);
    // Joints are rougher.
    expect(pixel(map, 17, 0)[2]).toBeGreaterThan(170);
  });

  it('gives each stone its own tilt and roughness, the same at each start', () => {
    const relief = { joint: 140, depth: 2, edge: 3, tilt: 0.2, vary: 0.3 };
    const map = reliefMap(stones(), SIZE, relief);
    const middles = [pixel(map, 17, 9), pixel(map, 1, 9), pixel(map, 17, 25), pixel(map, 1, 25)];
    expect(new Set(middles.map(String)).size).toBe(4);
    expect(reliefMap(stones(), SIZE, relief)).toEqual(map);
  });
});
