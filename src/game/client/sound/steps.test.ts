import { describe, expect, it } from 'vitest';
import { FootContact, groundOf } from './steps.ts';

const DT = 1 / 60;
/** Height of a foot that is half of the time on the ground; one step takes `period` ticks. */
const foot = (tick: number, period: number): number => 0.1 + 0.25 * Math.max(0, Math.sin((tick / period) * 2 * Math.PI));

function contacts(height: (tick: number) => number, ticks: number, moves: (tick: number) => boolean = () => true): number[] {
  const contact = new FootContact();
  return Array.from({ length: ticks }, (_, i) => i).filter((i) => contact.update(height(i), DT, moves(i)));
}

describe('Contact of a foot', () => {
  it('comes one time in each step, when the foot gets to the ground', () => {
    const hits = contacts((i) => foot(i, 40), 200);
    expect(hits.length).toBe(5);
    hits.forEach((tick, n) => expect(Math.abs(tick - (20 + n * 40))).toBeLessThanOrEqual(2));
  });

  it('is not lost when the person is slow for one tick', () => {
    expect(contacts((i) => foot(i, 40), 200, (i) => i % 7 !== 0).length).toBe(5);
  });

  it('does not come from a person who stands', () => {
    expect(contacts((i) => foot(i, 40), 200, () => false)).toEqual([]);
    expect(contacts(() => 0.1, 200)).toEqual([]);
  });

  it('comes on stairs too', () => {
    expect(contacts((i) => foot(i, 40) + i * 0.0008, 200).length).toBe(5);
  });

  it('starts again after a fall', () => {
    const contact = new FootContact();
    contact.update(0.5, DT, true);
    contact.rest();
    expect(contact.update(0.1, DT, true)).toBe(false);
  });
});

it('The ground of a step comes from the material', () => {
  const materials = ['timber', 'grass', 'sand', 'well', 'granite', undefined];
  expect(materials.map(groundOf)).toEqual(['wood', 'earth', 'sand', 'water', 'stone', 'stone']);
});
