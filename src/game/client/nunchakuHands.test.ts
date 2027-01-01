import { describe, expect, it } from 'vitest';
import { NunchakuHands, PASS_EVERY } from './nunchakuHands.ts';

const DT = 1 / 60;
const STRIKE_SECONDS = 0.4;

/** One strike of `seconds`, then `rest` seconds without a strike. Returns the largest `both` and the holders seen. */
function play(hands: NunchakuHands, seconds: number, rest = 0): { both: number; holders: number[] } {
  const seen = { both: 0, holders: [hands.holder as number] };
  const tick = (strike: number): void => {
    const before = hands.holder;
    const bothBefore = hands.both;
    hands.advance(DT, strike);
    // The hand changes only when the two hands hold the sticks.
    if (hands.holder !== before) {
      expect(bothBefore).toBe(1);
      seen.holders.push(hands.holder);
    }
    seen.both = Math.max(seen.both, hands.both);
  };
  hands.strike();
  for (let t = 0; t < seconds; t += DT) tick(t / STRIKE_SECONDS);
  for (let t = 0; t < rest; t += DT) tick(-1);
  return seen;
}

describe('NunchakuHands', () => {
  it('starts in the right hand and keeps it for the first strikes', () => {
    const hands = new NunchakuHands();
    for (let i = 1; i < PASS_EVERY; i++) play(hands, 0.25);
    expect(hands.holder).toBe(1);
    expect(hands.both).toBe(0);
  });

  it('passes to the left hand after each third strike and back after the next three', () => {
    const hands = new NunchakuHands();
    for (let i = 0; i < PASS_EVERY; i++) play(hands, 0.25);
    play(hands, 0.25);
    expect(hands.holder).toBe(-1);
    for (let i = 0; i < PASS_EVERY - 1; i++) play(hands, 0.25);
    play(hands, 0.25);
    expect(hands.holder).toBe(1);
  });

  it('goes back to the right hand through a hold in two hands when the strikes stop', () => {
    const hands = new NunchakuHands();
    for (let i = 0; i < PASS_EVERY - 1; i++) play(hands, 0.25);
    const seen = play(hands, 0.4, 3);
    expect(seen.holders).toEqual([1, -1, 1]);
    expect(seen.both).toBe(1);
    expect(hands.holder).toBe(1);
    expect(hands.both).toBe(0);
  });

  it('holds in two hands after each second row of strikes that ends in the right hand', () => {
    const hands = new NunchakuHands();
    expect(play(hands, 0.4, 3).both).toBe(0);
    const second = play(hands, 0.4, 3);
    expect(second.both).toBe(1);
    expect(second.holders).toEqual([1]);
    expect(hands.both).toBe(0);
  });

  it('a strike cuts a long hold short', () => {
    const hands = new NunchakuHands();
    play(hands, 0.4, 3);
    play(hands, 0.4, 1.1);
    expect(hands.both).toBe(1);
    play(hands, 0.18);
    expect(hands.both).toBe(0);
    expect(hands.holder).toBe(1);
  });

  it('reset puts the nunchaku into the right hand', () => {
    const hands = new NunchakuHands();
    for (let i = 0; i < PASS_EVERY + 1; i++) play(hands, 0.25);
    expect(hands.holder).toBe(-1);
    hands.reset();
    expect(hands.holder).toBe(1);
    expect(hands.both).toBe(0);
  });
});
