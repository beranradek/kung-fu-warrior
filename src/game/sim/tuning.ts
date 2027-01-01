import type { Weapon } from './actions.ts';
import type { StrikeKind, WeaponDrop } from './components.ts';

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
  katana: {
    damage: 50, range: 2.4, halfAngleCos: Math.cos((55 * Math.PI) / 180), windup: 8, cooldown: 28, pushImpulse: 180, knock: 0,
    /** A pause longer than this (ticks) starts the row of cuts again. */
    comboTicks: 50,
  },
  /** Each fourth cut of the katana, in two hands from above the head: slow, narrow, and it throws the enemy back. */
  cleave: { damage: 85, range: 2.5, halfAngleCos: Math.cos((40 * Math.PI) / 180), windup: 12, cooldown: 40, pushImpulse: 320, knock: 5 },
  /** First strike out of a run, with the katana or the staff: far and narrow. `run` = ticks of the run before it, `speed` = its input. */
  dash: {
    damage: 60, staffDamage: 44, extraRange: 0.8, halfAngleCos: Math.cos((30 * Math.PI) / 180), windup: 9, cooldown: 34,
    pushImpulse: 240, knock: 4, run: 20, speed: 0.7,
  },
  /** Strike down out of a jump. It goes where the player faces, whatever the height; `drop` is the largest difference of height. */
  plunge: {
    /** Ticks in the air before the attack is this strike. */
    air: 5,
    damage: { katana: 75, staff: 52, nunchaku: 42 }, extraRange: 0.1, halfAngleCos: Math.cos((45 * Math.PI) / 180),
    windup: 10, cooldown: 36, pushImpulse: 260, knock: 4, drop: 2.6,
  },
  /** Last strike of the long row of the staff: a full turn that hits all around. */
  whirl: { damage: 42, range: 2.9, windup: 13, cooldown: 40, knock: 6 },
  /**
   * Block of the player. `through`: part of the damage that gets through with each weapon. A hit from `heavyFrom` damage on has at
   * least `heavyThrough`. In the first `parryTicks` of a block nothing gets through and a light enemy staggers; after a block
   * the next `parryRest` ticks give no parry. `arc`: cosine of half the angle in front that it covers.
   */
  block: {
    through: { fists: 0.5, katana: 0.2, nunchaku: 0.45, shuriken: 0.7, staff: 0.15 } satisfies Record<Weapon, number>,
    heavyFrom: 25, heavyThrough: 0.5, parryTicks: 9, parryRest: 24, arc: 0.5, speed: 0.5,
    /** Only these stop an arrow. */
    arrows: ['katana', 'nunchaku', 'staff'] as readonly Weapon[],
  },
  /** Two sticks on a chain: faster than the katana, wider arc, less damage, a small push. */
  nunchaku: {
    damage: 26, range: 2.25, halfAngleCos: Math.cos((70 * Math.PI) / 180), windup: 6, cooldown: 15, pushImpulse: 120,
    knock: 1.5,
    /** The last strike of a row is a full spin: it hits all around and pushes harder. */
    finisherDamage: 34, finisherKnock: 5, finisherWindup: 11, finisherCooldown: 30,
    comboTicks: 45,
  },
  /** Long staff, in two hands: long reach, wide arc, a push. `finisher*` is its thrust: narrow, far, hard. The row: `STAFF_ROW`. */
  staff: {
    damage: 34, range: 3.0, halfAngleCos: Math.cos((65 * Math.PI) / 180), windup: 9, cooldown: 22, pushImpulse: 200, knock: 3,
    finisherDamage: 46, finisherKnock: 7, finisherWindup: 10, finisherCooldown: 30, finisherRange: 3.4,
    finisherHalfAngleCos: Math.cos((25 * Math.PI) / 180), comboTicks: 50,
  },
  /**
   * Things that dead enemies leave. The player takes a thing inside `radius` (flat distance) and `height`.
   * The chances are per dead enemy; the `Low` values count when the player has at most `lowHp` health or `lowShurikens` stars.
   */
  pickup: {
    radius: 1.0, height: 1.6, health: 25, shurikens: 4, maxShurikens: 30, healthChance: 0.35, healthChanceLow: 0.75, lowHp: 50,
    shurikenChance: 0.5, shurikenChanceLow: 0.8, lowShurikens: 6,
    /** Part of the full health in a potion. */
    potion: 0.5,
  },
  shuriken: { damage: 25, speed: 32, gravity: 4, cooldown: 14, ttl: 180, stuckTtl: 600, pushImpulse: 40 },
  /** Hand strikes. The last strike of a row hits harder and pushes the enemy away. */
  fists: {
    damage: 18, range: 1.75, halfAngleCos: Math.cos((50 * Math.PI) / 180), windup: 5, cooldown: 13, pushImpulse: 70,
    finisherDamage: 40, finisherKnock: 7, finisherWindup: 12, finisherCooldown: 32,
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
  /**
   * Kick from a crouch: a turn on the ground with the leg out. It does little damage, but it throws an enemy down (`EnemyKindDef.swept`).
   * The enemy lies for `downTicks` and gets up in `riseTicks`; strikes hit it all this time, but they do not keep it down.
   * After it the enemy only staggers from a sweep for `steadyTicks`. The player is slow in a sweep, and `missTicks` slower to
   * strike again when it hits nobody.
   */
  sweep: {
    damage: 16, range: 2.15, halfAngleCos: Math.cos((65 * Math.PI) / 180), windup: 10, cooldown: 50, pushImpulse: 200, knock: 1.5,
    missTicks: 16, speed: 0.25, downTicks: 64, riseTicks: 90, steadyTicks: 240,
    /** Height of an enemy that lies: a star flies over it. */
    lyingHeight: 0.75,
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
    /** An enemy raises its guard this much outside the range of a strike, and in this arc in front of the player (cosine). */
    guardMargin: 0.3, guardArc: 0.5,
    /** Speed of the step to the side in a dodge. */
    dodgeSpeed: 4,
  },
  /** The player blends with the background: no enemy sees them. `cooldown` runs from the moment of use (5 minutes). */
  stealth: {
    duration: 15 * 60, cooldown: 5 * 60 * 60,
    /** An enemy that lost the player searches for this time. It walks a little faster than on patrol. */
    searchTicks: 240, searchSpeed: 1.3,
  },
  /** Points. The base points of each enemy are in `EnemyKinds`; the rule is in `score.ts`. */
  score: { step: 5, villagerHurt: 50, villagerKilled: 300 },
  /** Peaceful people. Distances in metres, times in ticks. */
  villager: {
    radius: 0.33, height: 1.7, hp: 60, walkSpeed: 0.9, fleeSpeed: 4.4, gravity: 22, knockFade: 0.86,
    /** A hit nearer than this frightens them; so does a strike of the player that is very near. */
    alarmRange: 8, strikeRange: 3,
    fleeTicks: 150, cowerTicks: 300, hurtTicks: 24,
    /** They give way to a player who comes nearer than this. */
    giveWay: 0.85, giveWaySpeed: 1.8,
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

/** One attack of an enemy that has more than one. The first move whose range fits is used, in turn. */
export interface AttackMove {
  id: 'cut' | 'slam' | 'charge';
  /** Distance to the player at which the move starts. */
  minRange: number;
  range: number;
  /** Distance at which it hits when the wind-up ends. */
  hitRange: number;
  damage: number;
  windup: number;
  recover: number;
  /** The last ticks of the wind-up are a run straight ahead: the enemy does not turn any more. */
  lunge?: { ticks: number; speed: number };
  /** A shock wave on the ground, all around: a player in the air is not hit. Other moves hit only to the front. */
  ground?: boolean;
}

/** One way to stop a strike. `dodge` is a step to the side, to the left and to the right in turn. */
export interface Guard {
  act: 'block' | 'blockLow' | 'dodge' | 'duck';
  /** Part of the damage that gets through. */
  through: number;
  /** Strikes that it stops. All others land as usual. A strike is in one guard of a kind only. */
  stops: StrikeKind[];
}

/** Guards of an enemy against strikes of the player. */
export interface EnemyDefence {
  /**
   * The guard goes up for the strike with number `first`, then for each `every`-th one. Only strikes that it could stop count.
   * The guard stays up for `ticks`: a quick second strike can meet the same guard.
   */
  first: number;
  every: number;
  /** Time that the guard is up. */
  ticks: number;
  guards: Guard[];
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
  /** What a sweep of the legs does: without a value the enemy falls. */
  swept?: 'staggers' | 'stands';
  /** Shoots arrows from `attackRange` when it sees the player. */
  arrowSpeed?: number;
  /** Base points for the player who kills it. */
  points: number;
  /** Name for the health bar at the top of the screen. Only a boss has one. */
  boss?: string;
  /** More than one attack. The single attack in the fields above is then not used. */
  moves?: AttackMove[];
  /** Below this part of its health the enemy gets faster: times are multiplied by `time`, speed by `speed`. */
  rage?: { below: number; time: number; speed: number };
  defence?: EnemyDefence;
  /** Part of the damage of a thrown star that goes through the armour. */
  starDamage?: number;
  /** Weapon that it leaves for a player who does not have it yet. */
  leaves?: WeaponDrop;
  /** It carries throwing stars and leaves some now and then. */
  stars?: boolean;
}

/**
 * Enemy kinds. `recruit`: bare hands, the weakest. `swordsman`: katana. `chainman`: nunchaku, quick. `guard`: staff.
 * `ninja`: fast and weak. `brute`: slow, strong, hard to stop. `archer`: shoots.
 * `shogun`: the boss of the last level, with three moves and a rage.
 * `brawler`: no weapon, comes very near and hits with fast punches that follow each other quickly.
 */
export const EnemyKinds: Record<string, EnemyKindDef> = {
  guard: {
    radius: 0.35, height: 1.8, hp: 100, speed: 3.2, patrolSpeed: 0.9, attackRange: 1.7, hitRange: 2.1, damage: 12,
    windup: 22, recover: 40, stagger: 18, staggerFrom: 1, knock: 1, points: 100, leaves: 'staff',
  },
  recruit: {
    radius: 0.35, height: 1.8, hp: 60, speed: 3, patrolSpeed: 0.9, attackRange: 1.25, hitRange: 1.65, damage: 5,
    windup: 26, recover: 44, stagger: 20, staggerFrom: 1, knock: 1.1, points: 60,
  },
  swordsman: {
    radius: 0.35, height: 1.8, hp: 100, speed: 3.2, patrolSpeed: 0.9, attackRange: 1.65, hitRange: 2.05, damage: 12,
    windup: 24, recover: 38, stagger: 18, staggerFrom: 1, knock: 1, points: 130, leaves: 'katana',
  },
  chainman: {
    radius: 0.35, height: 1.85, hp: 90, speed: 3.6, patrolSpeed: 1.0, attackRange: 1.5, hitRange: 1.9, damage: 9,
    windup: 20, recover: 30, stagger: 16, staggerFrom: 1, knock: 1, points: 140, leaves: 'nunchaku',
  },
  ninja: {
    radius: 0.32, height: 1.72, hp: 60, speed: 5.2, patrolSpeed: 0.75, attackRange: 1.6, hitRange: 2.0, damage: 9,
    windup: 13, recover: 26, stagger: 22, staggerFrom: 1, knock: 1.3, points: 120, stars: true,
    // Quick on its feet: only wide or far strikes catch it. It dodges the first cut, because two cuts in a row kill it.
    // It goes down below round strikes to the head.
    defence: { first: 1, every: 2, ticks: 28, guards: [
      { act: 'dodge', through: 0,
        stops: ['katana', 'cleave', 'nunchaku', 'staff', 'plunge', 'jab', 'cross', 'backfist', 'palms', 'elbow', 'front', 'side', 'axe'] },
      { act: 'duck', through: 0, stops: ['hook', 'roundhouse', 'crescent'] },
    ] },
  },
  brute: {
    radius: 0.48, height: 2.05, hp: 240, speed: 2.8, patrolSpeed: 0.5, attackRange: 2.0, hitRange: 2.6, damage: 28,
    windup: 34, recover: 52, stagger: 14, staggerFrom: 40, knock: 0.3, points: 300, swept: 'staggers',
  },
  brawler: {
    radius: 0.35, height: 1.85, hp: 90, speed: 3.9, patrolSpeed: 1.0, attackRange: 1.25, hitRange: 1.65, damage: 8,
    windup: 14, recover: 16, stagger: 16, staggerFrom: 1, knock: 1, points: 90,
    // Bare forearms stop bare hands and, less well, a straight kick to the belly; not a weapon or a round kick.
    defence: { first: 2, every: 2, ticks: 26, guards: [
      { act: 'block', through: 0.25, stops: ['jab', 'cross', 'backfist', 'palms', 'hook'] },
      { act: 'blockLow', through: 0.4, stops: ['front', 'side'] },
    ] },
  },
  archer: {
    radius: 0.35, height: 1.8, hp: 70, speed: 3.0, patrolSpeed: 0.9, attackRange: 15, hitRange: 30, damage: 10,
    windup: 52, recover: 80, stagger: 24, staggerFrom: 1, knock: 1, arrowSpeed: 23, points: 110,
  },
  // The last enemy of the game: a big knight in black armour.
  shogun: {
    radius: 0.6, height: 2.5, hp: 1000, speed: 3.1, patrolSpeed: 0.6, attackRange: 2.6, hitRange: 3.2, damage: 22,
    windup: 34, recover: 34, stagger: 10, staggerFrom: 10000, knock: 0, points: 2000, boss: 'THE BLACK SHOGUN', starDamage: 0.5,
    swept: 'stands',
    moves: [
      { id: 'cut', minRange: 0, range: 2.6, hitRange: 3.3, damage: 20, windup: 34, recover: 34 },
      { id: 'slam', minRange: 0, range: 3.4, hitRange: 4.6, damage: 30, windup: 58, recover: 62, ground: true },
      { id: 'charge', minRange: 4.5, range: 8.5, hitRange: 2.6, damage: 24, windup: 62, recover: 50, lunge: { ticks: 26, speed: 15 } },
    ],
    rage: { below: 0.5, time: 0.75, speed: 1.3 },
  },
};

export function enemyKind(kind: string): EnemyKindDef {
  return EnemyKinds[kind] ?? EnemyKinds.guard!;
}
