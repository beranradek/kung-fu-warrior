import { describe, expect, it } from 'vitest';
import { KickOffset, kickWeight } from './kickFeel.ts';

describe('Weight of a kick', () => {
  it('is zero before and after the kick and full at the hit', () => {
    expect([kickWeight('front', -1), kickWeight('front', 0), kickWeight('front', 2)]).toEqual([0, 0, 0]);
    expect(kickWeight('front', 10 / 60)).toBeCloseTo(1);
  });

  it('goes out softly when a block or a new strike ends the kick at the hit', () => {
    const offset = new KickOffset(1);
    const dt = 1 / 240;
    let last = 0;
    let largest = 0;
    for (let i = 0; i < 120; i++) {
      const seconds = i < 45 ? i * dt : -1;
      const [v] = offset.update(seconds, [kickWeight('sweep', seconds)], dt) as [number];
      largest = Math.max(largest, Math.abs(v - last));
      last = v;
    }
    expect(largest).toBeLessThan(0.06);
    expect(last).toBe(0);
  });
});
