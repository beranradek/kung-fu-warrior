import { describe, expect, it } from 'vitest';
import type { Transform } from '../sim/index.ts';
import { PlayerMotion } from './playerMotion.ts';

const at: Transform = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 } as Transform;

/** Seconds until the head rests after a landing from a fall, with frames of `dt` seconds. */
function settleSeconds(dt: number): number {
  const m = new PlayerMotion();
  m.step(at, at, false, -9, 0);
  m.step(at, at, true, 0, 0);
  let last = 0;
  for (let time = 0; time < 10; time += dt) {
    m.advance(dt, false);
    expect(Number.isFinite(m.landing)).toBe(true);
    if (Math.abs(m.landing) > 0.004) last = time;
  }
  return last;
}

describe('PlayerMotion', () => {
  it('dips the head after a landing and comes to rest in less than a second', () => {
    expect(settleSeconds(1 / 60)).toBeGreaterThan(0.1);
    expect(settleSeconds(1 / 60)).toBeLessThan(1);
  });

  it('comes to rest as fast at a low frame rate and after a long frame', () => {
    for (const dt of [1 / 30, 1 / 14, 1 / 10, 0.25]) expect(settleSeconds(dt), `dt ${dt}`).toBeLessThan(1);
  });
});
