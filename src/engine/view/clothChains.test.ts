import { describe, expect, it } from 'vitest';
import { ClothChains, pushOut } from './clothChains.ts';
import type { ClothBody, ClothFrame, Vec } from './clothChains.ts';

const UP: Vec = { x: 0, y: 1, z: 0 };
const at = (x: number, y: number, z: number): Vec => ({ x, y, z });
const away = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Two chains side by side, 0.2 m apart, that hang from y = 1 at the front (z = 0.15) of the body. `x`, `y`: way of the body. */
function frame({ x = 0, y = 0, up = UP, bodies = [] as ClothBody[], ground = -Infinity } = {}): ClothFrame {
  const row = (height: number, z: number): Vec[] => [at(x - 0.1, y + height, z), at(x + 0.1, y + height, z)];
  return { top: row(1, 0.15), middle: row(0.8, 0.16), end: row(0.6, 0.17), bodies, ground, up };
}

/** A thigh from the hip: `lift` is the angle from straight down to the front. Its front is the side of the cloth. */
function thigh(lift: number): ClothBody {
  const [s, c] = [Math.sin(lift), Math.cos(lift)];
  const front = at(0, s, c);
  return { a: at(0, 0.85, 0), b: at(0, 0.85 - 0.45 * c, 0.45 * s), ra: 0.12, rb: 0.12, outside: [front, front] };
}

const play = (cloth: ClothChains, seconds: number, fps: number, pose: (t: number) => ClothFrame): void => {
  for (let n = 1; n <= Math.round(seconds * fps); n++) cloth.advance(1 / fps, pose(n / fps));
};

describe('ClothChains', () => {
  it('hangs in its cut when the body stands', () => {
    const cloth = new ClothChains(frame(), [[0, 1]]);
    play(cloth, 3, 60, () => frame());
    expect(away(cloth.points[0]!.now, frame().middle[0]!)).toBeLessThan(0.005);
    expect(away(cloth.points[3]!.now, frame().end[1]!)).toBeLessThan(0.005);
  });

  it('follows the body with a delay, then comes to rest', () => {
    const cloth = new ClothChains(frame(), [[0, 1]]);
    const pose = (t: number): ClothFrame => frame({ x: Math.min(t, 0.1) * 3 });
    play(cloth, 0.1, 60, pose);
    const late = pose(0.1).end[0]!.x - cloth.points[1]!.now.x;
    expect(late).toBeGreaterThan(0.01);
    play(cloth, 3, 60, () => pose(1));
    expect(away(cloth.points[1]!.now, pose(1).end[0]!)).toBeLessThan(0.005);
  });

  it('never stretches and never goes below the ground', () => {
    const cloth = new ClothChains(frame(), [[0, 1]]);
    play(cloth, 1, 60, (t) => {
      const now = frame({ x: Math.sin(t * 9) * 0.4, y: -Math.min(t, 0.3), ground: 0.35, bodies: [thigh(Math.abs(Math.sin(t * 7)) * 1.5)] });
      cloth.advance(0, now);
      return now;
    });
    const cut = frame();
    expect(away(cloth.points[0]!.now, cloth.points[1]!.now)).toBeCloseTo(away(cut.middle[0]!, cut.end[0]!), 5);
    for (const { now } of cloth.points) expect(now.y).toBeGreaterThan(0.33);
  });

  it('lies on a raised thigh and does not go through it', () => {
    const cloth = new ClothChains(frame(), [[0, 1]]);
    play(cloth, 1, 60, (t) => frame({ bodies: [thigh(Math.min(1, t * 5) * 1.5)] }));
    const leg = thigh(1.5);
    for (const { now } of cloth.points) {
      expect(pushOut({ ...now }, { ...leg, ra: 0.115, rb: 0.115 }, leg.outside[0]!)).toBe(false);
      expect(now.y).toBeGreaterThan(0.85);
    }
  });

  it('moves in the same way at 60 and at 240 pictures per second', () => {
    const ends = [60, 240].map((fps) => {
      const cloth = new ClothChains(frame(), [[0, 1]]);
      play(cloth, 0.5, fps, (t) => frame({ x: t * 2, bodies: [] }));
      return cloth.points[1]!.now;
    });
    expect(away(ends[0]!, ends[1]!)).toBeLessThan(0.02);
  });

  it('stays with the body in slow pictures and in one long picture', () => {
    const behind = (cloth: ClothChains, x: number): number => frame({ x }).end[0]!.x - cloth.points[1]!.now.x;
    const slow = new ClothChains(frame(), [[0, 1]]);
    play(slow, 1, 10, (t) => frame({ x: t * 4.5 }));
    expect(behind(slow, 4.5)).toBeLessThan(0.15);
    const hitch = new ClothChains(frame(), [[0, 1]]);
    play(hitch, 1, 60, (t) => frame({ x: t * 4.5 }));
    hitch.advance(0.1, frame({ x: 4.95 }));
    expect(behind(hitch, 4.95)).toBeLessThan(0.18);
  });

  it('starts again in its cut after a change of place', () => {
    const cloth = new ClothChains(frame(), [[0, 1]]);
    play(cloth, 0.2, 60, (t) => frame({ x: t * 3 }));
    cloth.advance(1 / 60, frame({ x: 20 }));
    expect(away(cloth.points[1]!.now, frame({ x: 20 }).end[0]!)).toBeLessThan(0.02);
  });
});

describe('pushOut', () => {
  it('puts a point on the surface at the side of the cloth, also from the far half of the limb', () => {
    const body: ClothBody = { a: at(0, 1, 0), b: at(0, 0, 0), ra: 0.1, rb: 0.1, outside: [] };
    const p = at(0.001, 0.5, -0.05);
    expect(pushOut(p, body, at(0, 0, 1))).toBe(true);
    expect(Math.hypot(p.x, p.z)).toBeCloseTo(0.1, 5);
    expect(p.z).toBeGreaterThan(0.09);
    expect(pushOut(at(0, 0.5, 0.2), body, at(0, 0, 1))).toBe(false);
  });
});
