import { TICK_DT, yawTowards } from '../../../engine/sim/index.ts';
import type { Entity } from '../../../engine/sim/index.ts';
import { CEnemy, CHealth, CPlayer, CTransform } from '../components.ts';
import type { Transform } from '../components.ts';
import { scratch } from '../context.ts';
import type { GameContext, System } from '../context.ts';
import { Tuning } from '../tuning.ts';
import { applyDamage, setEnemyState } from './damage.ts';

/**
 * Enemy state machine:
 * idle or patrol (walks its waypoints) -> chase (sees the player) -> windup (in range) -> recover -> chase.
 * Damage gives stagger; zero health gives dead.
 */
export const enemySystem: System = (ctx) => {
  const cfg = Tuning.enemy;
  const pt = ctx.world.need(ctx.player, CTransform);
  const playerAlive = ctx.status !== 'dead';
  const crouch = ctx.world.need(ctx.player, CPlayer).crouch;
  const sightRange = cfg.sightRange * (1 + (cfg.crouchSight - 1) * crouch);

  for (const [entity, enemy] of ctx.world.each(CEnemy)) {
    if (enemy.state === 'dead') continue;
    enemy.stateTicks++;
    const t = ctx.world.need(entity, CTransform);
    const dist = Math.hypot(pt.x - t.x, pt.z - t.z);
    let speed = 0;

    switch (enemy.state) {
      case 'idle':
      case 'patrol': {
        // Time slicing: each enemy checks sight in a different tick.
        if (playerAlive && (ctx.tick + entity) % cfg.sightPeriod === 0 && dist < sightRange && canSee(ctx, entity, t, pt)) {
          setEnemyState(ctx, entity, 'chase');
          break;
        }
        const target = enemy.patrol[enemy.patrolIndex];
        if (enemy.state === 'patrol' && target) {
          const dx = target[0] - t.x;
          const dz = target[1] - t.z;
          if (Math.hypot(dx, dz) < 0.4) enemy.patrolIndex = (enemy.patrolIndex + 1) % enemy.patrol.length;
          else {
            t.yaw = Math.atan2(-dx, -dz);
            speed = cfg.patrolSpeed;
          }
        }
        break;
      }
      case 'chase':
        if (!playerAlive) {
          setEnemyState(ctx, entity, enemy.patrol.length > 0 ? 'patrol' : 'idle');
        } else {
          t.yaw = yawTowards(t, pt);
          if (dist <= cfg.attackRange) setEnemyState(ctx, entity, 'windup');
          else speed = cfg.speed;
        }
        break;
      case 'windup':
        t.yaw = yawTowards(t, pt);
        if (enemy.stateTicks >= cfg.windup) {
          if (playerAlive && dist <= cfg.hitRange && Math.abs(pt.y - t.y) < 1.5) {
            applyDamage(ctx, ctx.player, entity, cfg.damage, { x: pt.x, y: pt.y + 1.3, z: pt.z });
          }
          setEnemyState(ctx, entity, 'recover');
        }
        break;
      case 'recover':
        if (enemy.stateTicks >= cfg.recover) setEnemyState(ctx, entity, 'chase');
        break;
      case 'stagger':
        if (enemy.stateTicks >= cfg.stagger) setEnemyState(ctx, entity, 'chase');
        break;
    }

    enemy.velY -= cfg.gravity * TICK_DT;
    const delta = scratch.a;
    delta.x = -Math.sin(t.yaw) * speed * TICK_DT;
    delta.y = enemy.velY * TICK_DT;
    delta.z = -Math.cos(t.yaw) * speed * TICK_DT;
    if (ctx.physics.moveCharacter(entity, delta, t) && enemy.velY < 0) enemy.velY = 0;
  }
};

function canSee(ctx: GameContext, entity: Entity, from: Transform, to: Transform): boolean {
  const eye = scratch.b;
  eye.x = from.x;
  eye.y = from.y + 1.6;
  eye.z = from.z;
  const dir = scratch.c;
  dir.x = to.x - eye.x;
  dir.y = to.y + 1.2 - eye.y;
  dir.z = to.z - eye.z;
  const len = Math.hypot(dir.x, dir.y, dir.z);
  if (len < 1e-4) return true;
  dir.x /= len;
  dir.y /= len;
  dir.z /= len;
  const hit = ctx.physics.raycast(eye, dir, len + 0.5, entity);
  return hit !== undefined && hit.entity === ctx.player;
}

/** True when the level had enemies and all of them are dead. */
export function allEnemiesDead(ctx: GameContext): boolean {
  let total = 0;
  for (const [entity] of ctx.world.each(CEnemy)) {
    total++;
    if ((ctx.world.get(entity, CHealth)?.hp ?? 0) > 0) return false;
  }
  return total > 0;
}
