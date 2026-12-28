import { defineComponent } from '../../engine/sim/index.ts';
import type { Entity } from '../../engine/sim/index.ts';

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
  throwCooldown: number;
  shurikens: number;
  /** 0 = stands, 1 = full crouch. It changes over some ticks; the collider height and the eye height follow it. */
  crouch: number;
}

export type EnemyState = 'idle' | 'patrol' | 'chase' | 'windup' | 'recover' | 'stagger' | 'dead';

export interface Enemy {
  kind: string;
  state: EnemyState;
  /** Ticks spent in the current state. */
  stateTicks: number;
  velY: number;
  /** Waypoints (x, z) that the enemy walks between while it has not seen the player. Empty = stands still. */
  patrol: [number, number][];
  patrolIndex: number;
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
}

/** What the view draws for the entity. The simulation does not use it. */
export type Renderable =
  | { kind: 'box'; sx: number; sy: number; sz: number; color: number; material: string }
  | { kind: 'character'; character: string }
  | { kind: 'shuriken' };

export interface Prop {
  dynamic: boolean;
}

/** A prop that the katana can break (wooden barrel, crate, training post). At zero `hp` the entity is removed. */
export interface Breakable {
  hp: number;
  /** Full size of the box, for the debris of the view. */
  size: [number, number, number];
}

export const CTransform = defineComponent<Transform>('transform');
export const CHealth = defineComponent<Health>('health');
export const CPlayer = defineComponent<Player>('player');
export const CEnemy = defineComponent<Enemy>('enemy');
export const CProjectile = defineComponent<Projectile>('projectile');
export const CRenderable = defineComponent<Renderable>('renderable');
export const CProp = defineComponent<Prop>('prop');
export const CBreakable = defineComponent<Breakable>('breakable');

export const transform = (x: number, y: number, z: number, yaw = 0): Transform => ({
  x, y, z, yaw, pitch: 0, qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2),
});
