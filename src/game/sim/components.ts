import { defineComponent } from '../../engine/sim/index.ts';
import type { Entity } from '../../engine/sim/index.ts';
import type { Weapon } from './actions.ts';
import type { StairsShape } from './stairs.ts';

/** Position (feet for characters, centre for boxes) and orientation. `q*` is set for physics-driven props only. */
export interface Transform {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

export interface Health {
  hp: number;
  max: number;
}

export interface Player {
  velY: number;
  grounded: boolean;
  /** Ticks until the next melee attack is possible. */
  meleeCooldown: number;
  /** Ticks until the active swing hits. -1 = no swing in progress. */
  meleeHitIn: number;
  /** The strike that is in progress or was last. */
  strike: StrikeKind;
  /** The weapon that this strike is made with. */
  strikeWeapon: Weapon;
  /** Ticks that the block is up. 0 = no block. A hit in the first ticks is a parry. */
  block: number;
  /** Ticks until a new block can parry again. */
  parryRest: number;
  /** Ticks since the player left the ground. A step on stairs is only a few of them. */
  air: number;
  /** Ticks that the player runs forward without a stop. */
  run: number;
  weapon: Weapon;
  /** Number of strikes in the row that runs now. The rows are in `systems/player.ts`. */
  combo: number;
  /** Ticks since the last strike started; a long pause ends the row. */
  comboTicks: number;
  /** Number of kicks made; the kicks of `KICK_ROW` come in turn. */
  kicks: number;
  throwCooldown: number;
  shurikens: number;
  /** Weapons that the player has, in the order in which the player got them. Only these can be selected. */
  weapons: Weapon[];
  /** 0 = stands, 1 = full crouch. It changes over some ticks; the collider height and the eye height follow it. */
  crouch: number;
  /** Points of the player. A hurt villager can take it below zero. */
  score: number;
  /** Ticks that the player stays hidden from enemies. 0 = visible. */
  stealth: number;
  /** Ticks until the player can hide again. It starts to run at the moment of use. */
  stealthCooldown: number;
}

/**
 * Strikes of the player. Hand strikes come in two rows in turn: `jab` (left), `cross` (right), `palms` (push with two hands),
 * then the finisher `elbow`; `backfist`, `cross`, `hook`, then the finisher `uppercut`.
 * Kicks: `front`, `roundhouse`, `side`, `crescent`, `axe` and `back` (with a turn) in turn; `sweep` from a crouch; `flying` in the air.
 * Katana: `katana` (a cut), each fourth is `cleave` (from above the head, in two hands).
 * Nunchaku: `nunchaku`, each fourth is `spin`.
 * Staff: `staff` (wide strikes) with the finishers `thrust` and `whirl` (all around) in turn.
 * `dash`: first strike out of a run (katana, staff). `plunge`: strike down from a jump (katana, nunchaku, staff).
 */
export type StrikeKind =
  | 'katana' | 'cleave' | 'nunchaku' | 'spin' | 'staff' | 'thrust' | 'whirl' | 'dash' | 'plunge' 
  | 'jab' | 'cross' | 'elbow' | 'palms' | 'backfist'
  | 'hook' | 'uppercut' | 'front' | 'roundhouse' | 'side' | 'crescent' | 'axe' | 'back' | 'sweep' | 'flying';

export type EnemyState = 'idle' | 'patrol' | 'chase' | 'windup' | 'recover' | 'stagger' | 'guard' | 'search'
  | 'down' | 'rise' | 'dead';

export interface Enemy {
  kind: string;
  state: EnemyState;
  /** Ticks spent in the current state. */
  stateTicks: number;
  velY: number;
  grounded: boolean;
  /** Waypoints (x, z) that the enemy walks between while it has not seen the player. Empty = stands still. */
  patrol: [number, number][];
  patrolIndex: number;
  /** Speed from a push (kick), in metres per second. It fades in some ticks. */
  knockX: number;
  knockZ: number;
  /** Ticks in which a sweep of the legs only staggers it: it got up a moment ago and looks out for the next one. */
  steady: number;
  /** Number of attacks made; the view uses it to change the attack motion. */
  attacks: number;
  /** Number of hits that the enemy took. Fewer hits give more points. */
  hits: number;
  /** Number of strikes that the enemy could stop with its guard. `EnemyDefence` says which of them it stops. */
  threats: number;
  /** Index in `EnemyDefence.guards` of the guard that is up or was last, and the number of guards that went up. */
  guard: number;
  guards: number;
  /** Index in `EnemyKindDef.moves` of the attack that runs now. */
  move: number;
  /** True after a kind with `rage` fell below its health limit. */
  raged: boolean;
  /** See `EnemyPlaceDef`. */
  drop?: PickupKind;
  waits?: number;
  /** Last known place of the player: the enemy goes there when it loses the player. */
  lastX: number;
  lastZ: number;
  /** Way round a thing that stands between it and the player: ticks left, and number of tries since its last attack. */
  around: number;
  tries: number;
}

export type VillagerState = 'idle' | 'walk' | 'flee' | 'cower' | 'hurt' | 'dead';

/** Peaceful person. Villagers never fight; they run away from a fight. */
export interface Villager {
  kind: string;
  state: VillagerState;
  stateTicks: number;
  velY: number;
  grounded: boolean;
  /** Waypoints (x, z) of a calm walk. Empty = stands still. */
  patrol: [number, number][];
  patrolIndex: number;
  knockX: number;
  knockZ: number;
  /** Ticks in which the person did not get on while running away. */
  stuck: number;
}

export interface Projectile {
  owner: Entity;
  vx: number;
  vy: number;
  vz: number;
  /** Remaining life in ticks. */
  ttl: number;
  damage: number;
  /** True after the projectile hit the world - it stays in place as decoration until `ttl` ends. */
  stuck: boolean;
  /** Fall acceleration in metres per second squared. */
  gravity: number;
}

/** What the view draws for the entity. The simulation does not use it. */
export type Renderable =
  | { kind: 'box'; sx: number; sy: number; sz: number; color: number; material: string }
  | { kind: 'character'; character: string }
  | { kind: 'shuriken' }
  | { kind: 'pickup'; pickup: PickupKind }
  | { kind: 'arrow' };

export interface Prop {
  dynamic: boolean;
}

/**
 * The ground below a character, read again each tick. `gx` and `gz` are the slope: metres of height per metre along X and Z.
 * The view uses it for the lean of the body and for the feet.
 */
export interface Ground {
  gx: number;
  gz: number;
  /** True on a flight of stairs. */
  stairs: boolean;
  /** Height of the ground below the middle of the character, or `NaN` when there is none near the feet. */
  y: number;
}

/** A prop that the katana can break (wooden barrel, crate, training post). At zero `hp` the entity is removed. */
export interface Breakable {
  hp: number;
  maxHp: number;
  /** Full size of the box, for the debris of the view. */
  size: [number, number, number];
  drop?: Drop;
}

/**
 * A thing on the ground that the player takes when they walk over it. Dead enemies and broken things leave them.
 * `health` is a small gourd; `potion` gives half of the full health.
 */
export type PickupKind = 'health' | 'potion' | 'shurikens' | WeaponDrop;
/** Weapons that a defeated fighter leaves for the player. */
export type WeaponDrop = 'katana' | 'nunchaku' | 'staff';

export interface Drop {
  kind: PickupKind;
  /** Health points or number of stars. Without it: the number of the kind in `Tuning.pickup`. */
  amount?: number;
}

export interface Pickup {
  kind: PickupKind;
  /** Health points or number of stars. */
  amount: number;
}

export const CPickup = defineComponent<Pickup>('pickup');
export const CTransform = defineComponent<Transform>('transform');
export const CHealth = defineComponent<Health>('health');
export const CPlayer = defineComponent<Player>('player');
export const CEnemy = defineComponent<Enemy>('enemy');
export const CVillager = defineComponent<Villager>('villager');
export const CProjectile = defineComponent<Projectile>('projectile');
export const CRenderable = defineComponent<Renderable>('renderable');
export const CProp = defineComponent<Prop>('prop');
export const CBreakable = defineComponent<Breakable>('breakable');
export const CGround = defineComponent<Ground>('ground');
export const CStairs = defineComponent<StairsShape>('stairs');

export const transform = (x: number, y: number, z: number, yaw = 0): Transform => ({
  x, y, z, yaw, pitch: 0, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2),
});
