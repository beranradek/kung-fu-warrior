import { Layer } from '../../../engine/sim/index.ts';
import type { Entity } from '../../../engine/sim/index.ts';
import { CEnemy, CPlayer, CTransform } from '../components.ts';
import type { StrikeKind } from '../components.ts';
import type { GameContext } from '../context.ts';
import { enemyKind, eyeHeight, Tuning } from '../tuning.ts';
import { setEnemyState } from './damage.ts';

/**
 * Enemies that defend themselves. The guard goes up when a strike of the player starts, so the player sees it before the
 * strike lands. It stops only the strikes in `EnemyDefence.stops`: a kick or a heavy weapon gets through a block.
 */
export function raiseGuards(ctx: GameContext, strike: StrikeKind, range: number): void {
  const player = ctx.world.need(ctx.player, CPlayer);
  if (player.stealth > 0) return;
  const cfg = Tuning.enemy;
  const pt = ctx.world.need(ctx.player, CTransform);
  for (const [entity, enemy] of ctx.world.each(CEnemy)) {
    const kind = enemyKind(enemy.kind);
    const defence = kind.defence;
    if (!defence || !defence.stops.includes(strike)) continue;
    // An enemy that a hit stops has no time for a guard. An attack that only starts gives way to it.
    const free = enemy.state === 'chase' || enemy.state === 'recover' || (enemy.state === 'windup' && enemy.stateTicks < kind.windup / 2);
    if (!free) continue;
    const t = ctx.world.need(entity, CTransform);
    const dx = t.x - pt.x;
    const dz = t.z - pt.z;
    const dist = Math.hypot(dx, dz);
    if (dist > range + kind.radius + cfg.guardMargin || Math.abs(t.y - pt.y) > 1.5) continue;
    if (dist > 0.01 && (-Math.sin(pt.yaw) * dx - Math.cos(pt.yaw) * dz) / dist < cfg.guardArc) continue;
    // A strike at a wall is no danger for an enemy behind it.
    const eye = { x: pt.x, y: pt.y + eyeHeight(player.crouch), z: pt.z };
    const dy = t.y + kind.height * 0.6 - eye.y;
    const way = Math.hypot(dx, dy, dz) || 1;
    const to = { x: dx / way, y: dy / way, z: dz / way };
    if (ctx.physics.raycast(eye, to, way, ctx.player, Layer.World | Layer.Prop)) continue;
    enemy.threats++;
    if (enemy.threats < defence.first || (enemy.threats - defence.first) % defence.every !== 0) continue;
    if (defence.act === 'dodge') {
      // A quick step to the left side of the enemy.
      enemy.knockX = -Math.cos(t.yaw) * cfg.dodgeSpeed;
      enemy.knockZ = Math.sin(t.yaw) * cfg.dodgeSpeed;
    }
    setEnemyState(ctx, entity, 'guard');
  }
}

/** Part of the damage of a strike that gets through: 1 = the enemy has no guard against it, 0 = it misses. */
export function throughGuard(ctx: GameContext, target: Entity, strike: StrikeKind): number {
  const enemy = ctx.world.get(target, CEnemy);
  const defence = enemy?.state === 'guard' ? enemyKind(enemy.kind).defence : undefined;
  return defence?.stops.includes(strike) ? defence.through : 1;
}
