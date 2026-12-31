import { describe, expect, it } from 'vitest';
import { createSkin } from './organic.ts';
import type { SkinOptions } from './organic.ts';

const ball: SkinOptions = { fingers: [{ blobs: [{ c: [0, 0, 0], r: [0.03, 0.03, 0.03] }] }], blend: 0.008, cell: 0.002, color: 0xc08060 };

/** Number of triangle edges that have no neighbour triangle: 0 for a closed surface. */
function openEdges(index: ArrayLike<number>): number {
  const edges = new Set<string>();
  for (let t = 0; t < index.length; t += 3) {
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]] as const) {
      const [p, q] = [index[t + a]!, index[t + b]!];
      const key = `${Math.min(p, q)}:${Math.max(p, q)}`;
      if (!edges.delete(key)) edges.add(key);
    }
  }
  return edges.size;
}

describe('createSkin', () => {
  it('puts all points on the surface of the shape', () => {
    const p = createSkin(ball).getAttribute('position');
    expect(p.count).toBeGreaterThan(500);
    for (let i = 0; i < p.count; i++) expect(Math.hypot(p.getX(i), p.getY(i), p.getZ(i))).toBeCloseTo(0.03, 4);
  });

  it('leaves no hole where it skips empty blocks, also at a thin bone and at cut cloth', () => {
    const bone = { a: [0, 0, 0], b: [0.01, 0.02, -0.07], ra: 0.009, rb: 0.004 } as const;
    const hand: SkinOptions = { ...ball, base: ball.fingers[0]!, fingers: [{ bones: [{ ...bone, a: [...bone.a], b: [...bone.b] }] }] };
    for (const options of [ball, hand, { ...hand, cloth: { thickness: 0.002, axis: 2, min: -0.05, max: 0.01 } } satisfies SkinOptions]) {
      expect(openEdges(createSkin(options).getIndex()!.array)).toBe(0);
    }
  });
});
