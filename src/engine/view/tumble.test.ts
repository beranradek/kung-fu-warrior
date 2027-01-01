import { describe, expect, it } from 'vitest';
import { createTumbler, tumble } from './tumble.ts';
import type { Surface, Tumbler } from './tumble.ts';

const floor: Surface = { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0 };
const plank = (over: Partial<Tumbler> = {}): Tumbler => ({ ...createTumbler(), hx: 0.05, hy: 0.4, hz: 0.012, y: 1, ...over });

function run(t: Tumbler, seconds: number, ...more: Surface[]): void {
  for (let i = 0; i < seconds * 90; i++) tumble(t, 1 / 90, floor, ...more);
}

describe('tumble', () => {
  it.each([
    ['flat', {}], ['turning', { wx: 9, wy: -4, wz: 7 }], ['on its end', { y: 0.4 }], ['fast', { vx: 6, vy: 5, vz: -3, wx: 15 }],
  ] as const)('a plank comes to rest flat on the ground: %s', (_, start) => {
    const t = plank(start);
    run(t, 6);
    expect(t.asleep).toBe(true);
    expect(t.y).toBeGreaterThan(0);
    expect(t.y).toBeLessThan(0.03);
  });

  it.each([0.05, 0.16, 0.195])('boards of width %f m sleep at each rate of steps', (width) => {
    for (const rate of [60, 90, 120]) {
      for (let k = 0; k < 12; k++) {
        const t = plank({ hx: width / 2, hy: 0.42, hz: 0.0125, vx: k % 4, wx: k * 1.3 - 7, wy: 5 - k, wz: k * 0.7 });
        for (let i = 0; i < 8 * rate; i++) tumble(t, 1 / rate, floor);
        expect(t.asleep, `${rate} ${k}`).toBe(true);
        expect(t.y).toBeLessThan(0.03);
      }
    }
  });

  it('a ring comes to rest flat', () => {
    const t = plank({ hx: 0.37, hy: 0.37, hz: 0.025, round: true, y: 0.8, vx: 1, wz: 3 });
    run(t, 12);
    expect(t.asleep).toBe(true);
    expect(t.y).toBeLessThan(0.05);
  });

  it('a wall stops a piece', () => {
    const t = plank({ vx: 8, wy: 5 });
    run(t, 4, { x: 1.5, y: 0, z: 0, nx: -1, ny: 0, nz: 0 });
    expect(t.x).toBeLessThan(1.51);
  });

  it('a faster piece goes farther', () => {
    const [slow, fast] = [plank({ vx: 1.5, vy: 1 }), plank({ vx: 5, vy: 2 })];
    run(slow, 6);
    run(fast, 6);
    expect(fast.x).toBeGreaterThan(slow.x + 1);
  });
});
