import type { Entity, Vec3 } from '../../../engine/sim/index.ts';
import { CEnemy, CHealth, CPlayer, CTransform, CVillager } from '../components.ts';
import type { Enemy, EnemyState } from '../components.ts';
import type { GameContext } from '../context.ts';
import { enemyKind, Tuning } from '../tuning.ts';
import { scoreKill, scoreVillager } from '../score.ts';
import { dropLoot } from './pickup.ts';
import { setVillagerState } from './villager.ts';

export function setEnemyState(ctx: GameContext, entity: Entity, state: EnemyState): void {
  const enemy = ctx.world.need(entity, CEnemy);
  if (enemy.state === state) return;
  enemy.state = state;
  enemy.stateTicks = 0;
  ctx.events.push({ type: 'enemy-state', entity, state });
}

/** True for an enemy on the ground or on its way up: it has no guard, and a hit does not change what it does. */
export const isLow = (enemy: Enemy): boolean => enemy.state === 'down' || enemy.state === 'rise';

/** A sweep takes the legs of an enemy away, if its kind can fall. It is alive. */
export function sweepLegs(ctx: GameContext, entity: Entity): void {
  const enemy = ctx.world.get(entity, CEnemy);
  if (!enemy || isLow(enemy)) return;
  const { swept } = enemyKind(enemy.kind);
  if (swept === 'stands') return;
  if (swept === 'staggers' || enemy.steady > 0) {
    setEnemyState(ctx, entity, 'stagger');
    return;
  }
  setEnemyState(ctx, entity, 'down');
  ctx.physics.setCharacterHeight(entity, Tuning.sweep.lyingHeight);
}

/** The enemy does not see the player any more. It keeps the place where the player is at this moment. */
export function losePlayer(ctx: GameContext, entity: Entity, enemy: Enemy): void {
  const { x, z } = ctx.world.need(ctx.player, CTransform);
  enemy.lastX = x;
  enemy.lastZ = z;
  setEnemyState(ctx, entity, 'search');
}

/** An enemy that does not know the player feels a hit that does not stop it. */
function feelHit(ctx: GameContext, entity: Entity, enemy: Enemy): void {
  if (enemy.state !== 'idle' && enemy.state !== 'patrol' && enemy.state !== 'search') return;
  if (ctx.world.need(ctx.player, CPlayer).stealth === 0) {
    setEnemyState(ctx, entity, 'chase');
    return;
  }
  // The player is hidden. A boss hits the ground around itself: this needs no target. Others look where the hit came from.
  const slam = enemyKind(enemy.kind).moves?.findIndex((m) => m.ground) ?? -1;
  if (slam < 0) {
    losePlayer(ctx, entity, enemy);
    return;
  }
  enemy.move = slam;
  setEnemyState(ctx, entity, 'windup');
}

/**
 * Applies damage and handles the result (stagger, death, game over). Does nothing for dead or absent targets.
 * `blocked`: the guard of the target took the strike. It does not stop the target and does not count as a hit for the score.
 * `thrown`: it was a star or an arrow.
 */
export function applyDamage(
  ctx: GameContext, target: Entity, source: Entity, amount: number, point: Vec3, blocked = false, thrown = false,
): void {
  const health = ctx.world.get(target, CHealth);
  if (!health || health.hp <= 0) return;
  health.hp = Math.max(0, health.hp - amount);
  ctx.events.push({ type: 'damage', target, source, amount, point: { x: point.x, y: point.y, z: point.z }, blocked, thrown });

  const enemy = ctx.world.get(target, CEnemy);
  const byPlayer = source === ctx.player;
  if (enemy && byPlayer && !blocked) enemy.hits++;
  if (ctx.world.has(target, CVillager)) {
    if (byPlayer) scoreVillager(ctx, health.hp <= 0);
    setVillagerState(ctx, target, health.hp > 0 ? 'hurt' : 'dead');
  }
  if (health.hp > 0) {
    if (!enemy || blocked) return;
    const kind = enemyKind(enemy.kind);
    if (kind.rage && !enemy.raged && health.hp < health.max * kind.rage.below) {
      enemy.raged = true;
      ctx.events.push({ type: 'rage', entity: target });
    }
    if (isLow(enemy)) return;
    // A strong enemy takes a light hit without a stop.
    if (amount >= kind.staggerFrom) setEnemyState(ctx, target, 'stagger');
    else if (byPlayer) feelHit(ctx, target, enemy);
    return;
  }
  ctx.events.push({ type: 'died', entity: target });
  if (enemy) {
    if (byPlayer) scoreKill(ctx, target);
    setEnemyState(ctx, target, 'dead');
    // The body stays in the scene as a view-only corpse; it must not block movement or projectiles.
    ctx.physics.remove(target);
    // An enemy that fell out of the level (it is its own source) leaves nothing.
    if (source !== target) dropLoot(ctx, target);
  } else if (ctx.world.has(target, CVillager)) {
    ctx.physics.remove(target);
  } else if (ctx.world.has(target, CPlayer)) {
    ctx.status = 'dead';
    ctx.events.push({ type: 'game-over', result: 'dead' });
  }
}
