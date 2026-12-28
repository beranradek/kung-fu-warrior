/** Gameplay numbers in one place. Times are in ticks (60 per second), distances in metres. */
export const Tuning = {
  player: {
    radius: 0.35,
    height: 1.8,
    eyeHeight: 1.62,
    crouchHeight: 1.1,
    crouchEyeHeight: 0.98,
    /** Walk speed in a full crouch, as a fraction of `speed`. */
    crouchSpeed: 0.45,
    /** Ticks to go from standing to a full crouch. */
    crouchTicks: 10,
    speed: 6.5,
    jumpSpeed: 7.5,
    gravity: 22,
    hp: 100,
    shurikens: 20,
  },
  katana: { damage: 50, range: 2.4, halfAngleCos: Math.cos((55 * Math.PI) / 180), windup: 8, cooldown: 28, pushImpulse: 180 },
  shuriken: { damage: 25, speed: 32, gravity: 4, cooldown: 14, ttl: 180, stuckTtl: 600, pushImpulse: 40 },
  enemy: {
    radius: 0.35,
    height: 1.8,
    hp: 100,
    speed: 3.2,
    patrolSpeed: 0.9,
    sightRange: 18,
    /** A crouched player is harder to see: the sight range is multiplied by this value. */
    crouchSight: 0.6,
    /** The enemy checks line of sight only each N-th tick (time slicing). */
    sightPeriod: 6,
    attackRange: 1.7,
    hitRange: 2.1,
    damage: 12,
    windup: 22,
    recover: 40,
    stagger: 18,
    gravity: 22,
  },
} as const;

/** Eye height of the player above the feet for a crouch amount of 0..1. */
export function eyeHeight(crouch: number): number {
  return Tuning.player.eyeHeight + (Tuning.player.crouchEyeHeight - Tuning.player.eyeHeight) * crouch;
}
