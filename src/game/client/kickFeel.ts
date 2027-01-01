import { TICK_DT } from '../../engine/sim/index.ts';
import { Tuning } from '../sim/index.ts';
import { STRIKE_SECONDS } from './strikes.ts';
import type { KickKind } from './strikes.ts';

/** Place (x, y, z) and turn (x, y, z) of a hand in camera space, for a left hand (`viewModel.ts`). */
type HandPose = [number, number, number, number, number, number];

interface KickFeel {
  /** Largest turn of the head in the kick (radians: pitch, yaw, roll) and its way (metres: up, forward). */
  head: { pitch: number; yaw: number; roll: number; up: number; forward: number };
  /** Place of the hips in first person (metres to the right and forward): else a low leg is below the picture. */
  show?: [number, number];
  /** The lead hand (left) and the rear hand (right, as a mirror image) keep the balance. */
  lead: HandPose;
  rear: HandPose;
  /**
   * What the kick does to the body of an enemy: the back bends by `bend` radians along the kick (negative = it folds over the
   * foot in the belly); `side` turns this direction to the left of the player (radians).
   */
  bend: number;
  side: number;
}

const OPEN: HandPose = [-0.42, -0.22, -0.42, 0.7, 0.4, 1.4];

/** The feel of each kick. The angles of the head are small: more of it makes people sick. */
export const KICK_FEEL: Record<KickKind, KickFeel> = {
  front: {
    head: { pitch: -0.1, yaw: 0, roll: 0.008, up: -0.02, forward: 0.07 },
    lead: [-0.19, -0.2, -0.38, 1.05, -0.2, 1.5], rear: [-0.38, -0.34, -0.28, 0.6, 0.3, 1.5], bend: -0.5, side: 0,
  },
  roundhouse: {
    head: { pitch: -0.02, yaw: 0.05, roll: 0.055, up: -0.03, forward: 0.03 },
    lead: [-0.12, -0.15, -0.4, 1.2, -0.3, 1.5], rear: [-0.46, -0.38, -0.28, 0.4, 0.4, 1.4], bend: 0.5, side: 1.1,
  },
  side: {
    head: { pitch: -0.035, yaw: -0.02, roll: -0.05, up: -0.03, forward: -0.05 },
    lead: [-0.13, -0.2, -0.36, 1.1, -0.5, 1.5], rear: [-0.26, -0.24, -0.6, 0.5, 0.15, 1.5], bend: 0.45, side: 0,
  },
  crescent: {
    head: { pitch: 0.02, yaw: -0.05, roll: -0.04, up: 0.01, forward: 0 },
    lead: OPEN, rear: OPEN, bend: 0.5, side: -1.1,
  },
  axe: {
    head: { pitch: -0.085, yaw: 0, roll: 0, up: -0.05, forward: 0.06 },
    lead: [-0.34, -0.36, -0.4, 0.5, 0.1, 1.5], rear: [-0.36, -0.36, -0.38, 0.5, 0.1, 1.5], bend: -0.4, side: 0,
  },
  back: {
    head: { pitch: -0.07, yaw: 0.07, roll: 0.05, up: -0.04, forward: -0.03 },
    lead: [-0.1, -0.24, -0.5, 0.9, -0.3, 1.5], rear: [-0.46, -0.3, -0.2, 0.6, 0.5, 1.4], bend: -0.55, side: 0,
  },
  sweep: {
    head: { pitch: -0.26, yaw: 0, roll: 0.06, up: -0.14, forward: -0.04 }, show: [-0.3, 0.38],
    lead: [-0.3, -0.52, -0.42, -0.2, 0.1, 1.2], rear: [-0.3, -0.5, -0.46, -0.2, 0.1, 1.2], bend: 0, side: 0,
  },
  flying: {
    head: { pitch: -0.05, yaw: 0, roll: 0.03, up: 0, forward: 0.05 },
    lead: [-0.4, -0.18, -0.44, 0.8, 0.3, 1.4], rear: [-0.42, -0.3, -0.34, 0.7, 0.4, 1.4], bend: 0.55, side: 0,
  },
};

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (v: number): number => v * v * (3 - 2 * v);

const CUT_SECONDS = 0.12;

/**
 * Small moves of the camera or of the body that go with a kick. A block or a new strike can end a kick at any moment: what is left of
 * the move then fades out, as `PoseBlend` does it for the bones.
 */
export class KickOffset {
  private readonly shown: number[];
  private readonly gap: number[];
  private last = -1;
  private left = 0;

  constructor(size: number) {
    this.shown = new Array<number>(size).fill(0);
    this.gap = new Array<number>(size).fill(0);
  }

  /** `wanted`: the move at `seconds` of the strike that runs now (-1 = none). Returns the move for this picture. */
  update(seconds: number, wanted: readonly number[], dt: number): readonly number[] {
    if (seconds < this.last) {
      this.left = 1;
      for (let i = 0; i < wanted.length; i++) this.gap[i] = this.shown[i]! - wanted[i]!;
    }
    this.last = seconds;
    const k = smooth(this.left);
    for (let i = 0; i < wanted.length; i++) this.shown[i] = wanted[i]! + this.gap[i]! * k;
    this.left = Math.max(0, this.left - dt / CUT_SECONDS);
    return this.shown;
  }
}

/** 0..1: how much the body is in the kick at `seconds`: all of it at the hit, then back. */
export function kickWeight(kind: KickKind, seconds: number): number {
  if (seconds < 0) return 0;
  const hit = Tuning.kick.windup * TICK_DT;
  const end = STRIKE_SECONDS[kind];
  return smooth(clamp01(seconds / hit)) * (1 - smooth(clamp01((seconds - hit * 1.3) / (end - hit * 1.3))));
}
