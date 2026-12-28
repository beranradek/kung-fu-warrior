import type { Entity, EventBuffer, PhysicsWorld, Rng, Vec3, World } from '../../engine/sim/index.ts';
import type { GameEvent } from './events.ts';
import type { ActionFrame } from './actions.ts';

export type GameStatus = 'playing' | 'won' | 'dead';

/** What a system can read and change. `Game` implements it. */
export interface GameContext {
  readonly world: World;
  readonly physics: PhysicsWorld;
  readonly rng: Rng;
  readonly events: EventBuffer<GameEvent>;
  readonly player: Entity;
  tick: number;
  status: GameStatus;
}

/** A system runs once per tick, in the order given in `game.ts`. */
export type System = (ctx: GameContext, action: ActionFrame) => void;

/** Shared temporary vectors. Systems run one after the other, so reuse is safe inside one function. */
export const scratch: { a: Vec3; b: Vec3; c: Vec3 } = {
  a: { x: 0, y: 0, z: 0 },
  b: { x: 0, y: 0, z: 0 },
  c: { x: 0, y: 0, z: 0 },
};
