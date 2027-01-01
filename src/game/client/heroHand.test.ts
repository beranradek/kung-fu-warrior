import { describe, expect, it } from 'vitest';
import { HERO_POSES, heroHold } from './heroHand.ts';

describe('hand of the hero', () => {
  it('has four fingers and a thumb in each pose, and no joint bends backward', () => {
    for (const [name, pose] of Object.entries(HERO_POSES)) {
      expect(pose.fingers, name).toHaveLength(4);
      expect(pose.thumb, name).toHaveLength(3);
      for (const [a, b, c] of pose.fingers) expect(Math.min(a, b, c), name).toBeGreaterThanOrEqual(0);
    }
  });

  it('closes the fist more than a grip, and the thicker handle needs more room', () => {
    const bend = (pose: keyof typeof HERO_POSES): number => HERO_POSES[pose].fingers.reduce((sum, [a, b, c]) => sum + a + b + c, 0);
    for (const grip of ['katana', 'nunchaku', 'staff'] as const) expect(bend('fist')).toBeGreaterThan(bend(grip));
    expect(heroHold('staff').room).toBeGreaterThan(heroHold('katana').room);
  });
});
