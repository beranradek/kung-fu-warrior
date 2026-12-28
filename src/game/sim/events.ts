import type { Entity, Vec3 } from '../../engine/sim/index.ts';

/** Facts that happened in one tick. The view turns them into animation, effects and sound. */
export type GameEvent =
  | { type: 'melee-swing'; entity: Entity }
  | { type: 'shuriken-thrown'; entity: Entity; projectile: Entity }
  | { type: 'damage'; target: Entity; source: Entity; amount: number; point: Vec3 }
  | { type: 'died'; entity: Entity }
  | { type: 'impact'; point: Vec3; normal: Vec3 }
  | { type: 'enemy-state'; entity: Entity; state: string }
  | { type: 'jumped'; entity: Entity }
  | { type: 'out-of-bounds'; entity: Entity }
  | { type: 'game-over'; result: 'won' | 'dead' };
