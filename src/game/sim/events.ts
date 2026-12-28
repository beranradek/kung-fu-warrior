import type { Entity, Vec3 } from '../../engine/sim/index.ts';
import type { PickupKind, StrikeKind } from './components.ts';

/** Facts that happened in one tick. The view turns them into animation, effects and sound. */
export type GameEvent =
  | { type: 'melee-swing'; entity: Entity; strike: StrikeKind }
  | { type: 'shuriken-thrown'; entity: Entity; projectile: Entity }
  /** An enemy shot an arrow. */
  | { type: 'arrow-shot'; entity: Entity; projectile: Entity }
  /** All enemies are dead and the door to the next level opened. `centre` and `size` describe the door. */
  | { type: 'exit-open'; centre: Vec3; size: [number, number, number] }
  | { type: 'damage'; target: Entity; source: Entity; amount: number; point: Vec3 }
  | { type: 'died'; entity: Entity }
  | { type: 'impact'; point: Vec3; normal: Vec3 }
  /** The katana hit a breakable prop. `broken` = the prop is gone; `centre` and `size` describe it for the debris. */
  | { type: 'prop-hit'; entity: Entity; point: Vec3; broken: boolean; centre: Vec3; size: [number, number, number] }
  /** A dead enemy (`from`) left a thing on the ground. */
  | { type: 'pickup-dropped'; entity: Entity; from: Entity; kind: PickupKind }
  /** The player took a thing. `amount` is what the player got from it. */
  | { type: 'pickup-taken'; entity: Entity; kind: PickupKind; amount: number; point: Vec3 }
  | { type: 'enemy-state'; entity: Entity; state: string }
  | { type: 'jumped'; entity: Entity }
  | { type: 'out-of-bounds'; entity: Entity }
  | { type: 'game-over'; result: 'won' | 'dead' };
