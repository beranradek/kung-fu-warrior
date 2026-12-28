/** Gameplay numbers in one place. Times are in ticks (60 per second), distances in metres. */
export const Tuning = {
  player: {
    radius: 0.35,
    height: 1.8,
    eyeHeight: 1.62,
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
