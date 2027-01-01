import { clamp, Layer, TICK_DT, wrapAngle, yawTowards } from '../../../engine/sim/index.ts';
import type { Entity } from '../../../engine/sim/index.ts';
import { CEnemy, CHealth, CPlayer, CProjectile, CRenderable, CTransform, transform } from '../components.ts';
import type { Enemy, Transform } from '../components.ts';
import { scratch } from '../context.ts';
import type { GameContext, System } from '../context.ts';
import { gradeAlong, slopeSpeed, updateGround, verticalStep } from '../ground.ts';
import { enemyKind, Tuning } from '../tuning.ts';
import type { AttackMove, EnemyKindDef } from '../tuning.ts';
import { hurtPlayer } from './block.ts';
import { breakAround, passBreakable } from './breakable.ts';
import { losePlayer, setEnemyState } from './damage.ts';

/** An enemy that gets up: the part of the time after which its body comes up, and its way out from below the player (metres per second). */
const RISE_FROM = 0.6;
const LEAVE_SPEED = 2.2;
const LEAVE_TICKS = 18;

/** Height of an enemy that gets up: it lies first, and its body comes up in the last part of the time. */
function risingHeight(height: number, ticks: number): number {
  const { lyingHeight, riseTicks } = Tuning.sweep;
  const up = clamp((ticks / riseTicks - RISE_FROM) / (1 - RISE_FROM), 0, 1);
  return lyingHeight + (height - lyingHeight) * up;
}

/** The player can stand on an enemy that lies. Before its body comes up it goes out from below the player; at a wall it tries each side. */
function leavePlayer(enemy: Enemy, t: Transform, player: Transform, radius: number): void {
  const [dx, dz] = [t.x - player.x, t.z - player.z];
  const dist = Math.hypot(dx, dz);
  if (dist > radius + Tuning.player.radius || Math.abs(player.y - t.y) > Tuning.player.height) return;
  const quarter = Math.floor(enemy.stateTicks / LEAVE_TICKS) * (Math.PI / 2);
  const angle = (dist > 0.05 ? Math.atan2(dx, dz) : t.yaw) + quarter;
  enemy.knockX = Math.sin(angle) * LEAVE_SPEED;
  enemy.knockZ = Math.cos(angle) * LEAVE_SPEED;
}

/**
 * Enemy state machine:
 * idle or patrol (walks its waypoints) -> chase (sees the player) -> windup (in range) -> recover -> chase.
 * Damage gives stagger; zero health gives dead. The numbers of each kind are in `EnemyKinds`.
 * Kinds with a `defence` go from chase or recover to guard when the player strikes (`systems/defence.ts`), then back to chase.
 * A sweep of the legs gives down, then rise, then chase (`Tuning.sweep`).
 * An archer stops at its range and shoots when it sees the player.
 * An enemy that knows the player loses them when they hide (`Player.stealth`): it goes to the last place that it knows and
 * looks around (search), then it is idle or walks its waypoints again.
 */
export const enemySystem: System = (ctx) => {
  const cfg = Tuning.enemy;
  const pt = ctx.world.need(ctx.player, CTransform);
  const playerAlive = ctx.status !== 'dead';
  const { crouch, stealth, grounded } = ctx.world.need(ctx.player, CPlayer);
  const hidden = stealth > 0;
  const sightRange = cfg.sightRange * (1 + (cfg.crouchSight - 1) * crouch);

  for (const [entity, enemy] of ctx.world.each(CEnemy)) {
    if (enemy.state === 'dead') continue;
    enemy.stateTicks++;
    if (enemy.steady > 0) enemy.steady--;
    const kind = enemyKind(enemy.kind);
    const t = ctx.world.need(entity, CTransform);
    const dist = Math.hypot(pt.x - t.x, pt.z - t.z);
    const rage = enemy.raged ? kind.rage : undefined;
    const time = rage?.time ?? 1;
    let speed = 0;

    // Whatever the enemy does with the player in mind ends when the player hides. A blow on the ground needs no target: it goes on.
    const attacks = enemy.state === 'windup' || enemy.state === 'recover';
    if (hidden && (enemy.state === 'chase' || (attacks && !kind.moves?.[enemy.move]?.ground))) losePlayer(ctx, entity, enemy);

    switch (enemy.state) {
      case 'idle':
      case 'patrol':
      case 'search': {
        // Time slicing: each enemy checks sight in a different tick.
        if (playerAlive && !hidden && (ctx.tick + entity) % cfg.sightPeriod === 0 && dist < sightOf(ctx, entity, enemy, sightRange)
          && canSee(ctx, entity, t, pt)) {
          setEnemyState(ctx, entity, 'chase');
          break;
        }
        if (enemy.state === 'search') {
          const dx = enemy.lastX - t.x;
          const dz = enemy.lastZ - t.z;
          if (enemy.stateTicks >= Tuning.stealth.searchTicks) setEnemyState(ctx, entity, enemy.patrol.length > 0 ? 'patrol' : 'idle');
          else if (Math.hypot(dx, dz) > 0.8) {
            t.yaw = Math.atan2(-dx, -dz);
            speed = kind.patrolSpeed * Tuning.stealth.searchSpeed;
          } else t.yaw += Math.sin(enemy.stateTicks * 0.05) * 0.03;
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
          // The fight is over: the enemy stays where it is.
          setEnemyState(ctx, entity, 'idle');
        } else {
          const move = nextMove(kind, enemy, dist);
          // An archer needs a free line to the player; it goes nearer until it has one. A post or a wall stops a close strike too.
          const ready = move >= 0 && (kind.arrowSpeed !== undefined ? canSee(ctx, entity, t, pt) : canStrike(ctx, entity, kind, t, pt));
          if (ready) {
            t.yaw = yawTowards(t, pt);
            enemy.attacks++;
            enemy.around = 0;
            enemy.tries = 0;
            enemy.move = move;
            setEnemyState(ctx, entity, 'windup');
          } else {
            speed = kind.speed * (rage?.speed ?? 1);
            // Near enough, but a thing stands between: round it. Each new try goes to the other side and farther.
            if (move >= 0 && kind.arrowSpeed === undefined && enemy.around === 0) enemy.around = AROUND_TICKS * ++enemy.tries;
            let turn = yawTowards(t, pt);
            if (enemy.around > 0) {
              enemy.around--;
              turn += enemy.tries % 2 === 0 ? -ROUND : ROUND;
            }
            const most = enemy.tries > 0 ? AROUND_TURN : Math.PI;
            t.yaw += Math.max(-most, Math.min(most, wrapAngle(turn - t.yaw)));
            // Not over an edge.
            if (enemy.around > 0 && !groundAhead(ctx, t)) {
              speed = 0;
              enemy.around = 0;
            }
          }
        }
        break;
      case 'windup': {
        const move = kind.moves?.[enemy.move];
        const windup = Math.round((move?.windup ?? kind.windup) * time);
        // In a charge the enemy runs straight ahead: the player can step aside.
        if (move?.lunge && enemy.stateTicks > windup - move.lunge.ticks) {
          speed = move.lunge.speed;
          breakAround(ctx, t, kind.radius + LUNGE_BREAK);
        } else if (!hidden) t.yaw = yawTowards(t, pt);
        if (enemy.stateTicks >= windup) {
          // First the state: a parry of the player changes it to a stagger.
          setEnemyState(ctx, entity, 'recover');
          if (kind.arrowSpeed !== undefined) {
            if (playerAlive) shootArrow(ctx, entity, t, pt, kind.arrowSpeed, kind.damage, crouch);
          } else if (move) {
            landMove(ctx, entity, t, pt, move, playerAlive && !(move.ground && !grounded));
          } else if (playerAlive && dist <= kind.hitRange && Math.abs(pt.y - t.y) < 1.5 && canStrike(ctx, entity, kind, t, pt)) {
            hurtPlayer(ctx, entity, kind.damage, { x: pt.x, y: pt.y + 1.3, z: pt.z }, 'strike');
          }
        }
        break;
      }
      case 'recover':
        if (enemy.stateTicks >= Math.round((kind.moves?.[enemy.move]?.recover ?? kind.recover) * time)) setEnemyState(ctx, entity, 'chase');
        break;
      case 'guard':
        if (hidden) losePlayer(ctx, entity, enemy);
        else if (enemy.stateTicks >= (kind.defence?.ticks ?? 0)) setEnemyState(ctx, entity, 'chase');
        else t.yaw = yawTowards(t, pt);
        break;
      case 'down':
        if (enemy.stateTicks >= Tuning.sweep.downTicks) setEnemyState(ctx, entity, 'rise');
        break;
      case 'rise':
        if (enemy.stateTicks < Tuning.sweep.riseTicks) {
          ctx.physics.setCharacterHeight(entity, risingHeight(kind.height, enemy.stateTicks));
          leavePlayer(enemy, t, pt, kind.radius);
          break;
        }
        ctx.physics.setCharacterHeight(entity, kind.height);
        enemy.steady = Tuning.sweep.steadyTicks;
        if (hidden) losePlayer(ctx, entity, enemy);
        else setEnemyState(ctx, entity, 'chase');
        break;
      case 'stagger':
        if (enemy.stateTicks < kind.stagger) break;
        if (hidden) losePlayer(ctx, entity, enemy);
        else setEnemyState(ctx, entity, 'chase');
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
    const [fromX, fromZ] = [t.x, t.z];
    enemy.grounded = ctx.physics.moveCharacter(entity, delta, t);
    // It walks, but it does not get on.
    if (enemy.state === 'chase' && speed > 0 && Math.hypot(t.x - fromX, t.z - fromZ) < speed * TICK_DT * 0.3) {
      passBreakable(ctx, entity, enemy, t, kind.radius, kind.moves !== undefined);
    }
    if (enemy.grounded && enemy.velY < 0) enemy.velY = 0;
  }
};

/** Sight range of an enemy. One that waits for the end of the other fights looks only at what is near. */
function sightOf(ctx: GameContext, entity: Entity, enemy: Enemy, range: number): number {
  if (enemy.waits === undefined) return range;
  for (const [other, { state }] of ctx.world.each(CEnemy)) if (other !== entity && state !== 'dead') return Math.min(range, enemy.waits);
  return range;
}

/** Index of the attack to start at this distance, or -1. The moves come in turn, so that the player sees all of them. */
function nextMove(kind: EnemyKindDef, enemy: Enemy, dist: number): number {
  const moves = kind.moves;
  if (!moves) return dist <= kind.attackRange ? 0 : -1;
  for (let i = 0; i < moves.length; i++) {
    const index = (enemy.attacks + i) % moves.length;
    if (dist >= moves[index]!.minRange && dist <= moves[index]!.range) return index;
  }
  return -1;
}

/** A charge breaks wooden things this near to the body, in metres. */
const LUNGE_BREAK = 0.35;
/** Part of the range of a blow on the ground in which wooden things break. */
const SLAM_BREAK = 0.6;
/** Cosine of half the angle in front of the enemy that a cut or a charge hits. */
const MOVE_ARC = Math.cos((60 * Math.PI) / 180);

function landMove(ctx: GameContext, entity: Entity, t: Transform, player: Transform, move: AttackMove, canHit: boolean): void {
  if (move.ground) {
    ctx.events.push({ type: 'slam', entity, point: { x: t.x, y: t.y, z: t.z }, radius: move.hitRange });
    breakAround(ctx, t, move.hitRange * SLAM_BREAK);
  }
  const dx = player.x - t.x;
  const dz = player.z - t.z;
  const dist = Math.hypot(dx, dz);
  if (!canHit || dist > move.hitRange || Math.abs(player.y - t.y) >= 1.5) return;
  const facing = dist < 0.5 ? 1 : (-Math.sin(t.yaw) * dx - Math.cos(t.yaw) * dz) / dist;
  if (!move.ground && facing < MOVE_ARC) return;
  hurtPlayer(ctx, entity, move.damage, { x: player.x, y: player.y + 1.3, z: player.z }, move.ground ? 'ground' : 'strike');
}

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

/** Turn of an enemy that walks round a thing between it and the player. */
const ROUND = (80 * Math.PI) / 180;
/** Time of the first try to walk round a thing. */
const AROUND_TICKS = 50;
/** Its largest turn in one tick on that way. */
const AROUND_TURN = 0.2;

/** True when there is ground half a metre in front of the enemy, not more than a step lower. */
function groundAhead(ctx: GameContext, t: Transform): boolean {
  const from = scratch.b;
  from.x = t.x - Math.sin(t.yaw) * 0.6;
  from.y = t.y + 0.6;
  from.z = t.z - Math.cos(t.yaw) * 0.6;
  const down = scratch.c;
  down.x = 0;
  down.y = -1;
  down.z = 0;
  return ctx.physics.raycast(from, down, 1.5, undefined, Layer.World) !== undefined;
}

/** True when nothing solid stands between the enemy and the player. Strikes of the player: same rule. A boss breaks through. */
function canStrike(ctx: GameContext, entity: Entity, kind: EnemyKindDef, from: Transform, to: Transform): boolean {
  if (kind.moves) return true;
  const eye = scratch.b;
  eye.x = from.x;
  eye.y = from.y + 1.5;
  eye.z = from.z;
  const dir = scratch.c;
  dir.x = to.x - eye.x;
  dir.y = to.y + 1 - eye.y;
  dir.z = to.z - eye.z;
  const len = Math.hypot(dir.x, dir.y, dir.z);
  dir.x /= len;
  dir.y /= len;
  dir.z /= len;
  return !ctx.physics.raycast(eye, dir, len, entity, Layer.World | Layer.Prop);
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
