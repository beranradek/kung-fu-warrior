import type { Entity, Vec3 } from '../../engine/sim/index.ts';

/** Facts that happened in one tick. The view turns them into animation, effects and sound. */
export type GameEvent =
  | { type: 'melee-swing'; entity: Entity }
  | { type: 'shuriken-thrown'; entity: Entity; projectile: Entity }
  | { type: 'damage'; target: Entity; source: Entity; amount: number; point: Vec3 }
  | { type: 'died'; entity: Entity }
  | { type: 'impact'; point: Vec3; normal: Vec3 }
  /** The katana hit a breakable prop. `broken` = the prop is gone; `centre` and `size` describe it for the debris. */
  | { type: 'prop-hit'; entity: Entity; point: Vec3; broken: boolean; centre: Vec3; size: [number, number, number] }
  | { type: 'enemy-state'; entity: Entity; state: string }
  | { type: 'jumped'; entity: Entity }
  | { type: 'out-of-bounds'; entity: Entity }
  | { type: 'game-over'; result: 'won' | 'dead' };
