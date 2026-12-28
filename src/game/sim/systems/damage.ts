import type { Entity, Vec3 } from '../../../engine/sim/index.ts';
import { CEnemy, CHealth, CPlayer } from '../components.ts';
import type { EnemyState } from '../components.ts';
import type { GameContext } from '../context.ts';

export function setEnemyState(ctx: GameContext, entity: Entity, state: EnemyState): void {
  const enemy = ctx.world.need(entity, CEnemy);
  if (enemy.state === state) return;
  enemy.state = state;
  enemy.stateTicks = 0;
  ctx.events.push({ type: 'enemy-state', entity, state });
}

/** Applies damage and handles the result (stagger, death, game over). Does nothing for dead or absent targets. */
export function applyDamage(ctx: GameContext, target: Entity, source: Entity, amount: number, point: Vec3): void {
  const health = ctx.world.get(target, CHealth);
  if (!health || health.hp <= 0) return;
  health.hp = Math.max(0, health.hp - amount);
  ctx.events.push({ type: 'damage', target, source, amount, point: { x: point.x, y: point.y, z: point.z } });

  const isEnemy = ctx.world.has(target, CEnemy);
  if (health.hp > 0) {
    if (isEnemy) setEnemyState(ctx, target, 'stagger');
    return;
  }
  ctx.events.push({ type: 'died', entity: target });
  if (isEnemy) {
    setEnemyState(ctx, target, 'dead');
    // The body stays in the scene as a view-only corpse; it must not block movement or projectiles.
    ctx.physics.remove(target);
  } else if (ctx.world.has(target, CPlayer)) {
    ctx.status = 'dead';
    ctx.events.push({ type: 'game-over', result: 'dead' });
  }
}
