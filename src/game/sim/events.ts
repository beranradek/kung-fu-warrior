import type { Entity, Vec3 } from '../../engine/sim/index.ts';
import type { Weapon } from './actions.ts';
import type { EnemyState, PickupKind, StrikeKind } from './components.ts';
import type { Guard } from './tuning.ts';
import type { ScoreReason } from './score.ts';

/** Facts that happened in one tick. The view turns them into animation, effects and sound. */
export type GameEvent =
  | { type: 'melee-swing'; entity: Entity; strike: StrikeKind; weapon: Weapon }
  | { type: 'shuriken-thrown'; entity: Entity; projectile: Entity }
  /** An enemy shot an arrow. */
  | { type: 'arrow-shot'; entity: Entity; projectile: Entity }
  /** All enemies are dead and the door to the next level opened. `centre` and `size` describe the door. */
  | { type: 'exit-open'; centre: Vec3; size: [number, number, number] }
  /** `thrown`: a star or an arrow, not a strike. */
  | { type: 'damage'; target: Entity; source: Entity; amount: number; point: Vec3; blocked: boolean; thrown: boolean }
  /** The guard of an enemy stopped a strike of the player. */
  | { type: 'blocked'; entity: Entity; point: Vec3; act: Guard['act'] }
  /** The player stopped a strike or an arrow of `source`. `parry`: at the right moment, so nothing got through. */
  | { type: 'player-blocked'; source: Entity; point: Vec3; parry: boolean; weapon: Weapon }
  | { type: 'died'; entity: Entity }
  /**
   * A strike or a projectile hit something hard: `blade` = the katana, `point` = a star or an arrow, `blunt` = a hand, a foot or a
   * stick. `material` is known for boxes only. `fixed`: the thing does not move or break, so a mark on it can stay.
   */
  | { type: 'impact'; point: Vec3; normal: Vec3; by: 'blade' | 'point' | 'blunt'; material?: string; fixed: boolean }
  /**
   * A strike on a breakable thing. `broken` = the thing is gone; `centre` and `size` describe it for the debris. `dir` is the
   * direction of the strike, `damage` its force, `left` the part of the hit points that remains (0..1).
   */
  | {
    type: 'prop-hit'; entity: Entity; point: Vec3; broken: boolean; centre: Vec3; size: [number, number, number]; material: string;
    dir: Vec3; by: 'blade' | 'blunt'; damage: number; left: number;
  }
  /** A dead enemy (`from`) left a thing on the ground. */
  | { type: 'pickup-dropped'; entity: Entity; from: Entity; kind: PickupKind }
  /** The player took a thing. `amount` is what the player got from it. */
  | { type: 'pickup-taken'; entity: Entity; kind: PickupKind; amount: number; point: Vec3 }
  /** The points of the player changed. `hits` is the number of hits that a killed enemy took. */
  | { type: 'score'; amount: number; reason: ScoreReason; hits: number }
  /** The player hid (`on`), became visible again, or can hide again (`ready`). */
  | { type: 'stealth'; state: 'on' | 'off' | 'ready' }
  /** A strike on the ground made a shock wave. */
  | { type: 'slam'; entity: Entity; point: Vec3; radius: number }
  /** An enemy with `rage` fell below its limit. */
  | { type: 'rage'; entity: Entity }
  | { type: 'villager-state'; entity: Entity; state: string }
  | { type: 'enemy-state'; entity: Entity; state: EnemyState }
  | { type: 'jumped'; entity: Entity }
  | { type: 'out-of-bounds'; entity: Entity }
  | { type: 'game-over'; result: 'won' | 'dead' };
