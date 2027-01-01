import { Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { isJump, trackPoses } from './poseTrack.ts';

const step = (metres: number, before: number, after: number, point = 'hero:RightHand', back = metres + after): boolean => (
  isJump({ point, metres, before, after, back })
);

describe('isJump', () => {
  it('finds one long step between short ones', () => {
    expect(step(0.1, 0.01, 0.02)).toBe(true);
  });

  it('accepts a fast strike and the start of a move', () => {
    expect(step(0.12, 0.11, 0.12) || step(0.1, 0, 0.09) || step(0.02, 0, 0)).toBe(false);
  });

  it('finds a motion that is too fast for a person; the tip of a weapon can be faster', () => {
    expect(step(0.3, 0.28, 0.29)).toBe(true);
    expect(step(0.3, 0.28, 0.29, 'hero:staff-tip')).toBe(false);
  });

  it('finds a pose that is wrong for one picture only', () => {
    expect(step(0.2, 0.01, 0.2, 'hero:RightHand', 0.01)).toBe(true);
  });
});

describe('trackPoses', () => {
  /** Plays one second at 240 pictures per second with a point at `x(picture)`. */
  const jumps = (x: (i: number) => number): number => {
    let i = 0;
    return trackPoses([{ label: 'combo', ticks: 60, action: {} }], 1 / 240, {
      step: () => undefined,
      frame: () => void i++,
      points: (out) => void out.set('hero:RightHand', new Vector3(x(i), 0, 0)),
    }).filter((s) => s.jump).length;
  };
  /** A legal fast strike: speeds up to 0.21 m per picture and slows down again. */
  const strike = (i: number): number => 2.1 * (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, (i - 100) / 31))));

  it('accepts a fast strike', () => {
    expect(jumps(strike)).toBe(0);
  });

  it('accepts a motion that goes on after one picture of rest (`PoseBlend` at a change of the motion)', () => {
    expect(jumps((i) => 0.04 * Math.min(i, 100) + 0.04 * Math.max(0, Math.min(i, 102) - 101))).toBe(0);
  });

  it('finds a smaller jump and a flicker in the same part as a fast strike', () => {
    expect(jumps((i) => strike(i) + (i >= 200 ? 0.2 : 0))).toBe(1);
    expect(jumps((i) => strike(i) + (i === 200 ? 0.2 : 0))).toBe(1);
  });

  it('finds a body that slides away from its place', () => {
    const slide = (stays?: number): number => {
      let i = 0;
      return trackPoses([{ label: 'walk', ticks: 60, action: {}, ...(stays ? { stays } : {}) }], 1 / 240, {
        step: () => undefined,
        frame: () => void i++,
        points: (out) => void out.set('hero:Hips', new Vector3(0, 1, i * 0.002)),
      }).filter((s) => s.jump).length;
    };
    expect(slide(0.3)).toBe(1);
    expect(slide()).toBe(0);
  });
});
