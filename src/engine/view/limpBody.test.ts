import { describe, expect, it } from 'vitest';
import { LimpBody } from './limpBody.ts';
import type { Cast, LimpPoint } from './limpBody.ts';

/** A level floor at height 0 and a wall at x = 1. */
const room: Cast = (from, dir, length) => {
  const floor = dir.y < 0 ? from.y / -dir.y : Infinity;
  const wall = dir.x > 0 ? (1 - from.x) / dir.x : Infinity;
  const distance = Math.min(floor, wall);
  if (distance > length || distance < 0) return undefined;
  return { distance, normal: floor < wall ? { x: 0, y: 1, z: 0 } : { x: -1, y: 0, z: 0 } };
};
const point = (x: number, y: number, vx = 0): LimpPoint => ({ x, y, z: 0, vx, vy: 0, vz: 0, radius: 0.05, give: 1 });
const run = (body: LimpBody, seconds: number): void => {
  for (let t = 0; t < seconds; t += 1 / 60) body.advance(1 / 60, room);
};

describe('LimpBody', () => {
  it('falls, keeps the length of its links, and comes to rest on the ground', () => {
    const body = new LimpBody([point(0, 1), point(0, 1.5), point(0.2, 1.9)], [
      { a: 0, b: 1, min: 0.5, max: 0.5 }, { a: 1, b: 2, min: 0.45, max: 0.45 },
    ]);
    run(body, 5);
    expect(body.resting).toBe(true);
    for (const p of body.points) expect(p.y).toBeCloseTo(0.05, 1);
    const [a, b] = body.points;
    expect(Math.hypot(a!.x - b!.x, a!.y - b!.y, a!.z - b!.z)).toBeCloseTo(0.5, 1);
  });

  it('does not go through a wall', () => {
    const body = new LimpBody([point(0, 1, 12)], []);
    let farthest = 0;
    for (let i = 0; i < 120; i++) {
      body.advance(1 / 60, room);
      farthest = Math.max(farthest, body.points[0]!.x);
    }
    expect(farthest).toBeLessThanOrEqual(0.96);
    expect(farthest).toBeGreaterThan(0.9);
  });

  it('comes out of the ground without a jump, also from deep in it', () => {
    // As the physics does: a ray that starts in the ground hits at once.
    const solid: Cast = (from, dir, length) => (from.y < 0 ? { distance: 0, normal: { x: 0, y: 1, z: 0 } } : room(from, dir, length));
    const rod = new LimpBody([point(0, -0.6), point(0.1, 1)], [{ a: 0, b: 1, min: 1.6, max: 1.6 }]);
    let highest = 0;
    for (let i = 0; i < 240; i++) {
      rod.advance(1 / 60, solid);
      highest = Math.max(highest, rod.points[1]!.y);
    }
    expect(highest).toBeLessThan(1.8);
    for (const p of rod.points) expect(p.y).toBeCloseTo(0.05, 1);
  });

  it('gives the same result for the same input, also with other frame times', () => {
    const make = (): LimpBody => new LimpBody([point(0, 1, 2), point(0, 1.5)], [{ a: 0, b: 1, min: 0.5, max: 0.5 }]);
    const [a, b] = [make(), make()];
    for (let i = 0; i < 60; i++) a.advance(1 / 60, room);
    for (let i = 0; i < 120; i++) b.advance(1 / 120, room);
    expect(a.points[1]!.x).toBeCloseTo(b.points[1]!.x, 1);
  });

  it('bends a knee to the front only', () => {
    // Hips (right, left), a point above, knee and foot. The front is +Z.
    const points = [
      { ...point(-0.1, 1), give: 0 }, { ...point(0.1, 1), give: 0 }, { ...point(0.1, 1.5), give: 0 },
      { ...point(0.1, 0.6), z: -0.05 }, { ...point(0.1, 0.2), vz: 3 },
    ];
    const body = new LimpBody(points, [{ a: 1, b: 3, min: 0.4, max: 0.4 }, { a: 3, b: 4, min: 0.4, max: 0.4 }],
      [{ root: 1, middle: 3, end: 4, across: [0, 1], up: [1, 2], side: 1 }]);
    body.advance(1 / 60, () => undefined);
    const [, hip, , knee, foot] = body.points;
    expect(knee!.z - (hip!.z + foot!.z) / 2).toBeGreaterThan(-0.02);
  });
});
