import { TICK_DT } from '../../engine/sim/index.ts';
import { strikeWindup } from '../sim/index.ts';
import type { StrikeKind, Weapon } from '../sim/index.ts';
import type { HandSide } from './nunchakuHands.ts';

/** Time that the view shows a strike, in seconds. The simulation decides the hit; this is only the motion. */
export const STRIKE_SECONDS: Record<StrikeKind, number> = {
  katana: 0.5, cleave: 0.72, dash: 0.56, plunge: 0.6, whirl: 0.7,
  nunchaku: 0.4, spin: 0.62, staff: 0.46, thrust: 0.55, jab: 0.26, cross: 0.26, palms: 0.36, elbow: 0.58,
  backfist: 0.32, hook: 0.32, uppercut: 0.58, front: 0.55, roundhouse: 0.58, side: 0.6, crescent: 0.6, axe: 0.62, back: 0.6,
  sweep: 0.8, flying: 0.58,
};

const KICKS = ['front', 'roundhouse', 'side', 'crescent', 'axe', 'back', 'sweep', 'flying'] as const;
export type KickKind = (typeof KICKS)[number];

export function isKick(strike: StrikeKind): strike is KickKind {
  return (KICKS as readonly StrikeKind[]).includes(strike);
}

/** State of the attacks, taken from the view model so that all views of the player play the same motion. */
export interface AttackState {
  /** Fraction 0..1 of the katana swing, or -1. */
  swing: number;
  /** Which katana cut, nunchaku strike or staff strike runs or ran last (each weapon has its own row of motions). */
  cut: number;
  /** The strike that runs or ran last, and its time in seconds (-1 = no strike runs). */
  strike: StrikeKind;
  seconds: number;
  /** Time of the change from the pose of the moment into this strike (`strikeBlend`). */
  blend: number;
  /** Fraction 0..1 of the throw, or -1. */
  throw: number;
  ammo: number;
  /** Weapons that the player has. */
  owned: readonly Weapon[];
  weapon: Weapon;
  /** The weapon that the hands show. It follows `weapon` after the hands went down and came back. */
  shown: Weapon;
  /**
   * The hand that holds the nunchaku, and 0..1 how much the other hand is on the weapon too: on the free stick
   * (`NunchakuHands`), on the grip of the katana, or on the staff.
   */
  holder: HandSide;
  both: number;
  /** 0..1: the weapon or the forearms are up in a block. */
  block: number;
}

export const newAttackState = (): AttackState => (
  { swing: -1, cut: 0, strike: 'katana', seconds: -1, blend: 0, throw: -1, ammo: 0, owned: [], weapon: 'katana', shown: 'katana', holder: 1,
    both: 0, block: 0 }
);

/** Longest change from one motion into the next strike, in seconds. */
const MAX_BLEND = 0.16;
/** The same for a kick: the player must see the bent knee before the leg goes out. */
const KICK_BLEND = 0.1;

/**
 * Time in which the body goes from the pose of the moment into a new strike. It is over when the simulation resolves the hit,
 * so the hand or the weapon is at its target then.
 */
export const strikeBlend = (strike: StrikeKind, weapon: Weapon): number =>
  Math.min(isKick(strike) ? KICK_BLEND : MAX_BLEND, strikeWindup(strike, weapon) * TICK_DT);

/** Strikes that the katana can make. `dash` and `plunge` are also strikes of other weapons. */
export function isCut(strike: StrikeKind, shown: Weapon): boolean {
  return strike === 'katana' || strike === 'cleave' || (shown === 'katana' && (strike === 'dash' || strike === 'plunge'));
}
