import { clamp, Layer, lookDirection, TICK_DT } from '../../../engine/sim/index.ts';
import { CBreakable, CEnemy, CHealth, CPlayer, CProjectile, CProp, CRenderable, CTransform, transform } from '../components.ts';
import type { Transform } from '../components.ts';
import { scratch } from '../context.ts';
import type { GameContext, System } from '../context.ts';
import { eyeHeight, Tuning } from '../tuning.ts';
import { applyDamage } from './damage.ts';

const MAX_PITCH = Math.PI / 2 - 0.05;

/** Walk, jump and gravity of the player through the kinematic character controller. */
export const playerMoveSystem: System = (ctx, action) => {
  const t = ctx.world.need(ctx.player, CTransform);
  const p = ctx.world.need(ctx.player, CPlayer);
  const alive = ctx.status !== 'dead';
  const cfg = Tuning.player;

  let wishX = 0;
  let wishZ = 0;
  if (alive) {
    t.yaw = action.yaw;
    t.pitch = clamp(action.pitch, -MAX_PITCH, MAX_PITCH);
    const sin = Math.sin(t.yaw);
    const cos = Math.cos(t.yaw);
    const mx = clamp(action.moveX, -1, 1);
    const mz = clamp(action.moveZ, -1, 1);
    // Forward is (-sin, -cos), right is (cos, -sin) - see lookDirection().
    wishX = -sin * mz + cos * mx;
    wishZ = -cos * mz - sin * mx;
    const len = Math.hypot(wishX, wishZ);
    if (len > 1) {
      wishX /= len;
      wishZ /= len;
    }
    if (p.grounded && action.jump && p.crouch === 0) {
      p.velY = cfg.jumpSpeed;
      ctx.events.push({ type: 'jumped', entity: ctx.player });
    }
  }
  p.velY -= cfg.gravity * TICK_DT;

  // Crouch: go down while the input is held; stand up only where there is room for the head.
  const crouchStep = 1 / cfg.crouchTicks;
  if (alive && action.crouch) p.crouch = Math.min(1, p.crouch + crouchStep);
  else if (p.crouch > 0 && hasHeadroom(ctx, t, p.crouch)) p.crouch = Math.max(0, p.crouch - crouchStep);
  ctx.physics.setCharacterHeight(ctx.player, cfg.height + (cfg.crouchHeight - cfg.height) * p.crouch);
  const speed = cfg.speed * (1 + (cfg.crouchSpeed - 1) * p.crouch);

  const delta = scratch.a;
  delta.x = wishX * speed * TICK_DT;
  delta.y = p.velY * TICK_DT;
  delta.z = wishZ * speed * TICK_DT;
  p.grounded = ctx.physics.moveCharacter(ctx.player, delta, t);
  if (p.grounded && p.velY < 0) p.velY = 0;
};

const UP = { x: 0, y: 1, z: 0 };

/** True if nothing solid is above the head of the crouched player up to the full standing height. */
function hasHeadroom(ctx: GameContext, feet: Transform, crouch: number): boolean {
  const cfg = Tuning.player;
  const height = cfg.height + (cfg.crouchHeight - cfg.height) * crouch;
  const reach = cfg.height - height + 0.08;
  const from = scratch.b;
  const r = cfg.radius * 0.7;
  // Centre and four points near the edge of the capsule.
  for (const [ox, oz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]] as const) {
    from.x = feet.x + ox;
    from.y = feet.y + height - 0.05;
    from.z = feet.z + oz;
    if (ctx.physics.raycast(from, UP, reach, ctx.player, Layer.World | Layer.Prop)) return false;
  }
  return true;
}

/** Katana: a swing starts on input and hits after a short wind-up. */
export const meleeSystem: System = (ctx, action) => {
  const p = ctx.world.need(ctx.player, CPlayer);
  const cfg = Tuning.katana;
  if (p.meleeCooldown > 0) p.meleeCooldown--;
  if (ctx.status === 'dead') return;

  if (action.melee && p.meleeCooldown === 0) {
    p.meleeCooldown = cfg.cooldown;
    p.meleeHitIn = cfg.windup;
    ctx.events.push({ type: 'melee-swing', entity: ctx.player });
  }
  if (p.meleeHitIn > 0 && --p.meleeHitIn === 0) {
    p.meleeHitIn = -1;
    resolveMeleeHit(ctx);
  }
};

function resolveMeleeHit(ctx: GameContext): void {
  const cfg = Tuning.katana;
  const t = ctx.world.need(ctx.player, CTransform);
  const eye = scratch.a;
  eye.x = t.x;
  eye.y = t.y + eyeHeight(ctx.world.need(ctx.player, CPlayer).crouch);
  eye.z = t.z;
  const dir = lookDirection(t.yaw, t.pitch, scratch.b);
  const to = scratch.c;

  for (const [entity, enemy] of ctx.world.each(CEnemy)) {
    if (enemy.state === 'dead') continue;
    const et = ctx.world.need(entity, CTransform);
    to.x = et.x - eye.x;
    to.y = et.y + Tuning.enemy.height * 0.6 - eye.y;
    to.z = et.z - eye.z;
    const dist = Math.hypot(to.x, to.y, to.z);
    if (dist > cfg.range || dist < 1e-4) continue;
    to.x /= dist;
    to.y /= dist;
    to.z /= dist;
    if (to.x * dir.x + to.y * dir.y + to.z * dir.z < cfg.halfAngleCos) continue;
    // Walls and crates between the blade and the target stop the hit.
    const block = ctx.physics.raycast(eye, to, dist, ctx.player, Layer.World | Layer.Prop);
    if (block) continue;
    applyDamage(ctx, entity, ctx.player, cfg.damage, { x: et.x, y: et.y + 1.2, z: et.z });
  }

  // Wooden props in the arc of the blade take damage and break at zero hit points.
  for (const [entity, breakable] of ctx.world.each(CBreakable)) {
    const bt = ctx.world.need(entity, CTransform);
    to.x = bt.x - eye.x;
    to.y = bt.y - eye.y;
    to.z = bt.z - eye.z;
    const dist = Math.hypot(to.x, to.y, to.z);
    // The range is to the surface of the prop, not to its centre.
    const reach = cfg.range + Math.max(breakable.size[0], breakable.size[2]) * 0.5;
    if (dist > reach || dist < 1e-4) continue;
    to.x /= dist;
    to.y /= dist;
    to.z /= dist;
    if (to.x * dir.x + to.y * dir.y + to.z * dir.z < cfg.halfAngleCos) continue;
    const first = ctx.physics.raycast(eye, to, dist, ctx.player, Layer.World | Layer.Prop);
    if (first && first.entity !== entity) continue;
    breakable.hp -= cfg.damage;
    const broken = breakable.hp <= 0;
    const point = first ? first.point : { x: bt.x, y: bt.y, z: bt.z };
    ctx.events.push({ type: 'prop-hit', entity, point, broken, centre: { x: bt.x, y: bt.y, z: bt.z }, size: breakable.size });
    if (broken) ctx.world.destroy(entity);
  }

  const hit = ctx.physics.raycast(eye, dir, cfg.range, ctx.player, Layer.World | Layer.Prop);
  if (!hit) return;
  // Wood gives splinters (event `prop-hit`), not sparks.
  if (!ctx.world.has(hit.entity, CBreakable)) ctx.events.push({ type: 'impact', point: hit.point, normal: hit.normal });
  if (ctx.world.get(hit.entity, CProp)?.dynamic) {
    ctx.physics.applyImpulse(hit.entity, { x: dir.x * cfg.pushImpulse, y: cfg.pushImpulse * 0.3, z: dir.z * cfg.pushImpulse }, hit.point);
  }
}

/** Shuriken throw: makes a projectile entity at the eye position. */
export const throwSystem: System = (ctx, action) => {
  const p = ctx.world.need(ctx.player, CPlayer);
  const cfg = Tuning.shuriken;
  if (p.throwCooldown > 0) p.throwCooldown--;
  if (ctx.status === 'dead' || !action.throwShuriken || p.throwCooldown > 0 || p.shurikens <= 0) return;

  p.throwCooldown = cfg.cooldown;
  p.shurikens--;
  const t = ctx.world.need(ctx.player, CTransform);
  const dir = lookDirection(t.yaw, t.pitch, scratch.a);
  const e = ctx.world.create();
  ctx.world.add(e, CTransform, transform(t.x + dir.x * 0.4, t.y + eyeHeight(p.crouch) - 0.1 + dir.y * 0.4, t.z + dir.z * 0.4, t.yaw));
  ctx.world.add(e, CProjectile, {
    owner: ctx.player, vx: dir.x * cfg.speed, vy: dir.y * cfg.speed, vz: dir.z * cfg.speed, ttl: cfg.ttl, damage: cfg.damage, stuck: false,
  });
  ctx.world.add(e, CRenderable, { kind: 'shuriken' });
  ctx.events.push({ type: 'shuriken-thrown', entity: ctx.player, projectile: e });
};

/** Moves projectiles with a swept ray, so that fast projectiles do not go through thin walls. */
export const projectileSystem: System = (ctx) => {
  const cfg = Tuning.shuriken;
  const dir = scratch.b;
  for (const [entity, proj] of ctx.world.each(CProjectile)) {
    if (--proj.ttl <= 0) {
      ctx.world.destroy(entity);
      continue;
    }
    if (proj.stuck) continue;
    const t = ctx.world.need(entity, CTransform);
    proj.vy -= cfg.gravity * TICK_DT;
    const speed = Math.hypot(proj.vx, proj.vy, proj.vz);
    const stepLen = speed * TICK_DT;
    dir.x = proj.vx / speed;
    dir.y = proj.vy / speed;
    dir.z = proj.vz / speed;
    const hit = ctx.physics.raycast(t, dir, stepLen, proj.owner);
    if (!hit) {
      t.x += dir.x * stepLen;
      t.y += dir.y * stepLen;
      t.z += dir.z * stepLen;
      continue;
    }
    t.x = hit.point.x;
    t.y = hit.point.y;
    t.z = hit.point.z;
    ctx.events.push({ type: 'impact', point: hit.point, normal: hit.normal });
    if (ctx.world.has(hit.entity, CHealth)) {
      applyDamage(ctx, hit.entity, proj.owner, proj.damage, hit.point);
      ctx.world.destroy(entity);
    } else if (ctx.world.get(hit.entity, CProp)?.dynamic) {
      const push = cfg.pushImpulse;
      ctx.physics.applyImpulse(hit.entity, { x: dir.x * push, y: dir.y * push, z: dir.z * push }, hit.point);
      ctx.world.destroy(entity);
    } else {
      proj.stuck = true;
      proj.ttl = cfg.stuckTtl;
    }
  }
};
