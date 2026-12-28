import { TICK_DT, yawTowards } from '../../../engine/sim/index.ts';
import type { Entity } from '../../../engine/sim/index.ts';
import { CEnemy, CHealth, CPlayer, CProjectile, CRenderable, CTransform, transform } from '../components.ts';
import type { Transform } from '../components.ts';
import { scratch } from '../context.ts';
import type { GameContext, System } from '../context.ts';
import { gradeAlong, slopeSpeed, updateGround, verticalStep } from '../ground.ts';
import { enemyKind, Tuning } from '../tuning.ts';
import { applyDamage, setEnemyState } from './damage.ts';

/**
 * Enemy state machine:
 * idle or patrol (walks its waypoints) -> chase (sees the player) -> windup (in range) -> recover -> chase.
 * Damage gives stagger; zero health gives dead. The numbers of each kind are in `EnemyKinds`.
 * An archer stops at its range and shoots when it sees the player.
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
    const kind = enemyKind(enemy.kind);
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
            speed = kind.patrolSpeed;
          }
        }
        break;
      }
      case 'chase':
        if (!playerAlive) {
          setEnemyState(ctx, entity, enemy.patrol.length > 0 ? 'patrol' : 'idle');
        } else {
          t.yaw = yawTowards(t, pt);
          // An archer needs a free line to the player; it goes nearer until it has one.
          const ready = dist <= kind.attackRange && (kind.arrowSpeed === undefined || canSee(ctx, entity, t, pt));
          if (ready) {
            enemy.attacks++;
            setEnemyState(ctx, entity, 'windup');
          } else {
            speed = kind.speed;
          }
        }
        break;
      case 'windup':
        t.yaw = yawTowards(t, pt);
        if (enemy.stateTicks >= kind.windup) {
          if (kind.arrowSpeed !== undefined) {
            if (playerAlive) shootArrow(ctx, entity, t, pt, kind.arrowSpeed, kind.damage, crouch);
          } else if (playerAlive && dist <= kind.hitRange && Math.abs(pt.y - t.y) < 1.5) {
            applyDamage(ctx, ctx.player, entity, kind.damage, { x: pt.x, y: pt.y + 1.3, z: pt.z });
          }
          setEnemyState(ctx, entity, 'recover');
        }
        break;
      case 'recover':
        if (enemy.stateTicks >= kind.recover) setEnemyState(ctx, entity, 'chase');
        break;
      case 'stagger':
        if (enemy.stateTicks >= kind.stagger) setEnemyState(ctx, entity, 'chase');
        break;
    }

    const ground = updateGround(ctx.world, ctx.physics, entity, t.x, t.y, t.z);
    if (speed > 0) speed *= slopeSpeed(gradeAlong(ground, -Math.sin(t.yaw), -Math.cos(t.yaw)));
    enemy.velY -= cfg.gravity * TICK_DT;
    const delta = scratch.a;
    delta.x = (-Math.sin(t.yaw) * speed + enemy.knockX) * TICK_DT;
    delta.y = verticalStep(ground, t.y, kind.radius, enemy.grounded, enemy.velY, TICK_DT);
    delta.z = (-Math.cos(t.yaw) * speed + enemy.knockZ) * TICK_DT;
    enemy.knockX = Math.abs(enemy.knockX) < 0.05 ? 0 : enemy.knockX * cfg.knockFade;
    enemy.knockZ = Math.abs(enemy.knockZ) < 0.05 ? 0 : enemy.knockZ * cfg.knockFade;
    enemy.grounded = ctx.physics.moveCharacter(entity, delta, t);
    if (enemy.grounded && enemy.velY < 0) enemy.velY = 0;
  }
};

/** Arrow from the bow of an enemy to the chest of the player. The aim goes up a little to make up for the fall. */
function shootArrow(
  ctx: GameContext, entity: Entity, from: Transform, target: Transform, speed: number, damage: number, crouch: number,
): void {
  const cfg = Tuning.arrow;
  const dx = target.x - from.x;
  const dz = target.z - from.z;
  const flat = Math.hypot(dx, dz) || 1;
  const sx = from.x + (dx / flat) * 0.6;
  const sy = from.y + 1.45;
  const sz = from.z + (dz / flat) * 0.6;
  const time = Math.max(0.05, (flat - 0.6) / speed);
  const vy = (target.y + 1.15 - 0.45 * crouch - sy) / time + 0.5 * cfg.gravity * time;
  const e = ctx.world.create();
  ctx.world.add(e, CTransform, transform(sx, sy, sz, from.yaw));
  ctx.world.add(e, CProjectile, {
    owner: entity, vx: (dx / flat) * speed, vy, vz: (dz / flat) * speed, ttl: cfg.ttl, damage, stuck: false, gravity: cfg.gravity,
  });
  ctx.world.add(e, CRenderable, { kind: 'arrow' });
  ctx.events.push({ type: 'arrow-shot', entity, projectile: e });
}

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
