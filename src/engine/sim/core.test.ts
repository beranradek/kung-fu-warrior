import { describe, expect, it } from 'vitest';
import { FixedStepper, hashState, lookDirection, Rng, World, defineComponent, wrapAngle, yawTowards } from './index.ts';

describe('Rng', () => {
  it('repeats the same sequence for the same seed', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    expect([a.next(), a.next(), a.next()]).toEqual([b.next(), b.next(), b.next()]);
  });

  it('gives values in [0, 1) and different streams for forks', () => {
    const r = new Rng(1);
    for (let i = 0; i < 1000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    expect(new Rng(5).fork(1).next()).not.toBe(new Rng(5).fork(2).next());
  });
});

describe('World', () => {
  const Pos = defineComponent<{ x: number }>('pos');

  it('stores components and removes entities at flush', () => {
    const w = new World();
    const a = w.create();
    const b = w.create();
    w.add(a, Pos, { x: 1 });
    w.add(b, Pos, { x: 2 });
    w.destroy(a);
    expect(w.count(Pos)).toBe(2);
    expect(w.flush()).toEqual([a]);
    expect([...w.each(Pos)]).toEqual([[b, { x: 2 }]]);
    expect(w.isAlive(a)).toBe(false);
  });

  it('throws on need() of an absent component', () => {
    const w = new World();
    expect(() => w.need(w.create(), Pos)).toThrow(/pos/);
  });
});

describe('FixedStepper', () => {
  it('runs whole steps and returns the interpolation factor', () => {
    const s = new FixedStepper(0.01, 5);
    let steps = 0;
    const alpha = s.advance(0.025, () => steps++);
    expect(steps).toBe(2);
    expect(alpha).toBeCloseTo(0.5);
  });

  it('limits catch-up steps after a long frame', () => {
    const s = new FixedStepper(0.01, 5);
    let steps = 0;
    s.advance(10, () => steps++);
    expect(steps).toBe(5);
  });
});

describe('math and hash', () => {
  it('hash does not depend on key order', () => {
    expect(hashState({ a: 1, b: [1, 2] })).toBe(hashState({ b: [1, 2], a: 1 }));
    expect(hashState({ a: 1 })).not.toBe(hashState({ a: 2 }));
  });

  it('look direction and yawTowards agree', () => {
    const d = lookDirection(0, 0, { x: 0, y: 0, z: 0 });
    expect(d.z).toBeCloseTo(-1);
    const yaw = yawTowards({ x: 0, y: 0, z: 0 }, { x: -3, y: 0, z: 0 });
    expect(lookDirection(yaw, 0, d).x).toBeCloseTo(-1);
    expect(wrapAngle(Math.PI * 3)).toBeCloseTo(Math.PI);
  });
});
