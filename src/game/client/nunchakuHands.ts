/** Hand of the player: 1 = right, -1 = left. */
export type HandSide = 1 | -1;

/** Each `PASS_EVERY`-th strike of the nunchaku ends with a pass to the other hand. */
export const PASS_EVERY = 3;
/** A pass starts when this fraction of the strike is over (after the hit), or when no strike runs. */
const PASS_FROM = 0.4;
/** Parts of a change of hands, in seconds: the free hand takes the free stick, the two hands hold, one hand lets go. */
const JOIN_SECONDS = 0.11;
const RELEASE_SECONDS = 0.14;
const PASS_HOLD_SECONDS = 0.04;
/** Hold in two hands when the player does not attack. */
const REST_HOLD_SECONDS = 0.7;
/** Time without a strike after which the nunchaku goes back to the right hand. */
const REST_AFTER_SECONDS = 0.8;
/** Each `GUARD_EVERY`-th row of strikes that ends in the right hand ends with a hold in two hands. */
const GUARD_EVERY = 2;

const smooth = (v: number): number => v * v * (3 - 2 * v);

type Phase = 'none' | 'join' | 'hold' | 'release';

/**
 * Which hand holds the nunchaku. The player passes it to the other hand after each third strike. When the strikes
 * stop, the nunchaku goes back to the right hand, with a moment in two hands. Each change goes through the two-hand
 * hold: the free hand takes the free stick, then the other hand lets its stick go.
 * This is view-only state; the first-person hands and the hero model read it, so the two views agree.
 */
export class NunchakuHands {
  /** The hand that holds the nunchaku. */
  holder: HandSide = 1;
  /** 0..1: how much the other hand holds the free stick. */
  both = 0;
  private phase: Phase = 'none';
  private time = 0;
  private to: HandSide = 1;
  private hold = 0;
  private pass = false;
  private strikes = 0;
  private idle = 0;
  /** Strikes since the last rest, and the number of rows that ended in the right hand. */
  private row = 0;
  private rows = 0;

  /** The nunchaku went away or came into the hands: it is in the right hand. */
  reset(): void {
    this.holder = 1;
    this.both = 0;
    this.phase = 'none';
    this.pass = false;
    this.strikes = 0;
    this.row = 0;
    this.idle = 0;
  }

  /** A strike of the nunchaku started. */
  strike(): void {
    this.strikes++;
    this.row++;
    this.idle = 0;
    if (this.strikes % PASS_EVERY === 0) this.pass = true;
    // A strike does not wait for a long hold.
    if (this.phase === 'join' || this.phase === 'hold') this.hold = Math.min(this.hold, PASS_HOLD_SECONDS);
  }

  /** `strike` is the fraction 0..1 of the nunchaku strike that runs, or -1. */
  advance(dt: number, strike: number): void {
    const resting = strike < 0;
    this.idle = resting ? this.idle + dt : 0;
    if (this.phase === 'none') {
      if (this.pass && (resting || strike >= PASS_FROM)) {
        this.pass = false;
        this.start(this.holder === 1 ? -1 : 1, PASS_HOLD_SECONDS);
      } else if (resting && this.idle >= REST_AFTER_SECONDS && this.row > 0) {
        this.row = 0;
        if (this.holder === -1) this.start(1, REST_HOLD_SECONDS);
        else if (++this.rows % GUARD_EVERY === 0) this.start(1, REST_HOLD_SECONDS);
      }
      return;
    }
    this.time += dt;
    if (this.phase === 'join') {
      this.both = smooth(Math.min(1, this.time / JOIN_SECONDS));
      if (this.time >= JOIN_SECONDS) this.next('hold');
    } else if (this.phase === 'hold') {
      this.both = 1;
      if (this.time >= this.hold) {
        this.holder = this.to;
        this.next('release');
      }
    } else {
      this.both = 1 - smooth(Math.min(1, this.time / RELEASE_SECONDS));
      if (this.time >= RELEASE_SECONDS) this.next('none');
    }
  }

  private start(to: HandSide, hold: number): void {
    this.to = to;
    this.hold = hold;
    this.next('join');
  }

  private next(phase: Phase): void {
    this.phase = phase;
    this.time = 0;
    if (phase === 'none') this.both = 0;
  }
}
