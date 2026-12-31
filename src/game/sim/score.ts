import type { Entity } from '../../engine/sim/index.ts';
import { CEnemy, CPlayer } from './components.ts';
import type { GameContext } from './context.ts';
import { enemyKind, Tuning } from './tuning.ts';
import type { EnemyKindDef } from './tuning.ts';

export type ScoreReason = 'kill' | 'villager-hurt' | 'villager-killed';

/**
 * Points for a dead enemy: the base points and a bonus that gets smaller with each hit. The bonus is as large as the base
 * when the enemy fell in as many hits as the katana needs, larger for fewer hits and smaller for more.
 */
export function killPoints(kind: EnemyKindDef, hits: number): number {
  if (hits <= 0) return 0;
  const par = Math.ceil(kind.hp / Tuning.katana.damage);
  const step = Tuning.score.step;
  return Math.round((kind.points * (1 + par / hits)) / step) * step;
}

function addScore(ctx: GameContext, amount: number, reason: ScoreReason, hits = 0): void {
  ctx.world.need(ctx.player, CPlayer).score += amount;
  ctx.events.push({ type: 'score', amount, reason, hits });
}

/** The player killed an enemy. */
export function scoreKill(ctx: GameContext, target: Entity): void {
  const enemy = ctx.world.need(target, CEnemy);
  addScore(ctx, killPoints(enemyKind(enemy.kind), enemy.hits), 'kill', enemy.hits);
}

/** The player hit a villager. A kill costs the points of the hit and of the kill. */
export function scoreVillager(ctx: GameContext, killed: boolean): void {
  addScore(ctx, -Tuning.score.villagerHurt, 'villager-hurt');
  if (killed) addScore(ctx, -Tuning.score.villagerKilled, 'villager-killed');
}
