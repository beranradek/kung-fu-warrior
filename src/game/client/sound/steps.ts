/** Ground as the foot hears it. */
export type Ground = 'stone' | 'wood' | 'earth' | 'sand' | 'water';

const GROUNDS: Record<string, Ground> = {
  wood: 'wood', timber: 'wood', crate: 'wood', barrel: 'wood', 'star-barrel': 'wood', 'potion-chest': 'wood', door: 'wood', paper: 'wood',
  'training-dummy': 'wood', grass: 'earth', sand: 'sand', well: 'water', sea: 'water',
};

/** Materials of the levels are in `surfaces.ts`. What is not known is stone, as there. */
export const groundOf = (material: string | undefined): Ground => GROUNDS[material ?? ''] ?? 'stone';

/** A foot must come down by this much before its contact counts as a step (metres). */
const DROP = 0.08;
/** Speed of the foot at which it has the ground (metres per second). */
const STOPS = -0.12;
/** The foot is on the ground when it is this near to its lowest place of the last steps (metres). */
const NEAR_LOW = 0.065;
/** The lowest place is forgotten with this speed (metres per second): on stairs and slopes it changes. */
const FORGET = 0.08;
/** The same foot cannot step again sooner than this (seconds). */
const PAUSE = 0.16;
/** A person who did not move for this time makes no steps (seconds). One slow tick in a walk must not lose a step. */
const STANDS = 0.2;

/**
 * Finds the moment in which a foot of a clip gets to the ground: it came down from its highest place and now it stops. This needs no
 * knowledge of the clip or of the ground, so it works on stairs too.
 */
export class FootContact {
  private last = NaN;
  private top = NaN;
  private low = NaN;
  private since = 1;
  private still = STANDS;

  /**
   * `height` is the height of the foot bone against the person, `moves` is true while the person goes. True in the frame of the contact.
   * Call it for a standing person too: the lowest place of the foot must be known at the first step.
   */
  update(height: number, dt: number, moves: boolean): boolean {
    const speed = (height - this.last) / Math.max(dt, 1e-4);
    const fresh = Number.isNaN(this.last);
    this.last = height;
    this.since += dt;
    this.still = moves ? 0 : this.still + dt;
    if (fresh) {
      this.top = this.low = height;
      return false;
    }
    this.top = Math.max(this.top, height);
    this.low = Math.min(height, this.low + FORGET * dt);
    if (this.top - height < DROP || speed < STOPS || height > this.low + NEAR_LOW) return false;
    this.top = height;
    if (this.since < PAUSE || this.still >= STANDS) return false;
    this.since = 0;
    return true;
  }

  /** The person falls, jumps or is far away: the next step starts again. */
  rest(): void {
    this.last = NaN;
  }
}
