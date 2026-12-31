import { Layer } from '../../../engine/sim/index.ts';
import type { Entity } from '../../../engine/sim/index.ts';
import { CEnemy, CPlayer, CTransform } from '../components.ts';
import type { Enemy, StrikeKind } from '../components.ts';
import type { GameContext } from '../context.ts';
import { enemyKind, eyeHeight, Tuning } from '../tuning.ts';
import type { Guard } from '../tuning.ts';
import { setEnemyState } from './damage.ts';

/**
 * Enemies that defend themselves. The guard goes up when a strike of the player starts, so the player sees it before the
 * strike lands. It stops only the strikes in `Guard.stops`: a heavy weapon gets through a block.
 */
export function raiseGuards(ctx: GameContext, strike: StrikeKind, range: number): void {
  const player = ctx.world.need(ctx.player, CPlayer);
  if (player.stealth > 0) return;
  const cfg = Tuning.enemy;
  const pt = ctx.world.need(ctx.player, CTransform);
  for (const [entity, enemy] of ctx.world.each(CEnemy)) {
    const kind = enemyKind(enemy.kind);
    const defence = kind.defence;
    const index = defence?.guards.findIndex((g) => g.stops.includes(strike)) ?? -1;
    if (!defence || index < 0) continue;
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
    enemy.guard = index;
    enemy.guards++;
    if (defence.guards[index]!.act === 'dodge') {
      // A quick step to the left side of the enemy, the next one to the right side.
      const side = enemy.guards % 2 === 1 ? 1 : -1;
      enemy.knockX = -Math.cos(t.yaw) * cfg.dodgeSpeed * side;
      enemy.knockZ = Math.sin(t.yaw) * cfg.dodgeSpeed * side;
    }
    setEnemyState(ctx, entity, 'guard');
  }
}

/** Part of the damage of a strike that gets through: 1 = the enemy has no guard against it, 0 = it misses. */
export function throughGuard(ctx: GameContext, target: Entity, strike: StrikeKind): number {
  const enemy = ctx.world.get(target, CEnemy);
  const guard = activeGuard(enemy);
  return guard?.stops.includes(strike) ? guard.through : 1;
}

/** The guard that the enemy holds up now. */
export function activeGuard(enemy: Enemy | undefined): Guard | undefined {
  return enemy?.state === 'guard' ? enemyKind(enemy.kind).defence?.guards[enemy.guard] : undefined;
}
