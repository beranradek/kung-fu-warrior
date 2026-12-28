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
  /** Two sticks on a chain: faster than the katana, wider arc, less damage, a small push. */
  nunchaku: {
    damage: 26, range: 2.25, halfAngleCos: Math.cos((70 * Math.PI) / 180), windup: 6, cooldown: 15, pushImpulse: 120,
    knock: 1.5,
    /** Each `finisher`-th strike of a row is a full spin: it hits all around and pushes harder. */
    finisher: 4, finisherDamage: 34, finisherKnock: 5, finisherWindup: 11, finisherCooldown: 30,
    comboTicks: 45,
  },
  /** Long staff, in two hands: long reach, wide arc, a push. Each `finisher`-th strike of a row is a thrust: narrow, far, hard. */
  staff: {
    damage: 34, range: 3.0, halfAngleCos: Math.cos((65 * Math.PI) / 180), windup: 9, cooldown: 22, pushImpulse: 200, knock: 3,
    finisher: 3, finisherDamage: 46, finisherKnock: 7, finisherWindup: 10, finisherCooldown: 30, finisherRange: 3.4,
    finisherHalfAngleCos: Math.cos((25 * Math.PI) / 180), comboTicks: 50,
  },
  /**
   * Things that dead enemies leave. The player takes a thing inside `radius` (flat distance) and `height`.
   * The chances are per dead enemy; the `Low` values count when the player has at most `lowHp` health or `lowShurikens` stars.
   */
  pickup: {
    radius: 1.0, height: 1.6, health: 25, shurikens: 4, maxShurikens: 30, healthChance: 0.35, healthChanceLow: 0.75, lowHp: 50,
    shurikenChance: 0.4, shurikenChanceLow: 0.8, lowShurikens: 6, staffChance: 0.7,
  },
  shuriken: { damage: 25, speed: 32, gravity: 4, cooldown: 14, ttl: 180, stuckTtl: 600, pushImpulse: 40 },
  /** Hand strikes. Each `finisher`-th strike of a row hits harder and pushes the enemy away. */
  fists: {
    damage: 18, range: 1.75, halfAngleCos: Math.cos((50 * Math.PI) / 180), windup: 5, cooldown: 13, pushImpulse: 70,
    finisher: 4, finisherDamage: 40, finisherKnock: 7, finisherWindup: 12, finisherCooldown: 32,
    /** Push of the third strike (two palms). */
    pushKnock: 3,
    /** A pause longer than this (ticks) ends the row. */
    comboTicks: 40,
  },
  kick: {
    damage: 32, range: 2.15, halfAngleCos: Math.cos((45 * Math.PI) / 180), windup: 10, cooldown: 32, pushImpulse: 260,
    /** Speed that the enemy gets from a kick (metres per second). */
    knock: 6,
    /** A kick in the air hits harder by this factor. */
    flyingFactor: 1.5,
  },
  /** Values for all enemy kinds. The values of one kind are in `EnemyKinds`. */
  enemy: {
    sightRange: 18,
    /** A crouched player is harder to see: the sight range is multiplied by this value. */
    crouchSight: 0.6,
    /** The enemy checks line of sight only each N-th tick (time slicing). */
    sightPeriod: 6,
    gravity: 22,
    /** Part of the push speed that stays after one tick. */
    knockFade: 0.86,
  },
  arrow: { gravity: 3, ttl: 150, stuckTtl: 600 },
  /**
   * Speed on a slope: the part of the speed that is lost at a rise of 1 m per metre (45 degrees). A stair of 30 degrees
   * (0.58 m per metre) takes about a quarter of the speed on the way up and a tenth on the way down.
   */
  slope: { uphill: 0.45, downhill: 0.18 },
} as const;

/** Eye height of the player above the feet for a crouch amount of 0..1. */
export function eyeHeight(crouch: number): number {
  return Tuning.player.eyeHeight + (Tuning.player.crouchEyeHeight - Tuning.player.eyeHeight) * crouch;
}

export interface EnemyKindDef {
  radius: number;
  height: number;
  hp: number;
  speed: number;
  patrolSpeed: number;
  /** Distance at which the attack starts, and distance at which it still hits when the wind-up ends. */
  attackRange: number;
  hitRange: number;
  damage: number;
  windup: number;
  recover: number;
  stagger: number;
  /** A hit below this damage does not stop the enemy. */
  staggerFrom: number;
  /** How much of a push (kick) moves the enemy: 1 = all, 0 = none. */
  knock: number;
  /** Shoots arrows from `attackRange` when it sees the player. */
  arrowSpeed?: number;
}

/**
 * Enemy kinds. `guard`: staff, the standard. `ninja`: fast and weak. `brute`: slow, strong, hard to stop. `archer`: shoots.
 * `brawler`: no weapon, comes very near and hits with fast punches that follow each other quickly.
 */
export const EnemyKinds: Record<string, EnemyKindDef> = {
  guard: {
    radius: 0.35, height: 1.8, hp: 100, speed: 3.2, patrolSpeed: 0.9, attackRange: 1.7, hitRange: 2.1, damage: 12,
    windup: 22, recover: 40, stagger: 18, staggerFrom: 1, knock: 1,
  },
  ninja: {
    radius: 0.32, height: 1.72, hp: 60, speed: 5.2, patrolSpeed: 1.2, attackRange: 1.6, hitRange: 2.0, damage: 9,
    windup: 13, recover: 26, stagger: 22, staggerFrom: 1, knock: 1.3,
  },
  brute: {
    radius: 0.48, height: 2.05, hp: 240, speed: 2.8, patrolSpeed: 0.5, attackRange: 2.0, hitRange: 2.6, damage: 28,
    windup: 34, recover: 52, stagger: 14, staggerFrom: 40, knock: 0.3,
  },
  brawler: {
    radius: 0.35, height: 1.85, hp: 90, speed: 3.9, patrolSpeed: 1.0, attackRange: 1.25, hitRange: 1.65, damage: 8,
    windup: 14, recover: 16, stagger: 16, staggerFrom: 1, knock: 1,
  },
  archer: {
    radius: 0.35, height: 1.8, hp: 70, speed: 3.0, patrolSpeed: 0.9, attackRange: 15, hitRange: 30, damage: 10,
    windup: 52, recover: 80, stagger: 24, staggerFrom: 1, knock: 1, arrowSpeed: 23,
  },
};

export function enemyKind(kind: string): EnemyKindDef {
  return EnemyKinds[kind] ?? EnemyKinds.guard!;
}
