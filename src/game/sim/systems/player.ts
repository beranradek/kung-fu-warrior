import type { Entity, RayHit } from '../../../engine/sim/index.ts';
import { clamp, Layer, lookDirection, TICK_DT } from '../../../engine/sim/index.ts';
import { CBreakable, CEnemy, CHealth, CPlayer, CProjectile, CProp, CRenderable, CTransform, CVillager, transform } from '../components.ts';
import type { Player, StrikeKind, Transform } from '../components.ts';
import { scratch } from '../context.ts';
import type { GameContext, System } from '../context.ts';
import { gradeAlong, slopeSpeed, updateGround, verticalStep } from '../ground.ts';
import { enemyKind, eyeHeight, Tuning } from '../tuning.ts';
import { applyDamage } from './damage.ts';
import { activeGuard, raiseGuards, throughGuard } from './defence.ts';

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
  // A slope or stairs slow the player down, uphill more than downhill.
  const ground = updateGround(ctx.world, ctx.physics, ctx.player, t.x, t.y, t.z);
  const slope = p.grounded ? slopeSpeed(gradeAlong(ground, wishX, wishZ)) : 1;
  const speed = cfg.speed * (1 + (cfg.crouchSpeed - 1) * p.crouch) * slope;

  const delta = scratch.a;
  delta.x = wishX * speed * TICK_DT;
  delta.y = verticalStep(ground, t.y, cfg.radius, p.grounded, p.velY, TICK_DT);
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

interface StrikeDef {
  damage: number;
  range: number;
  halfAngleCos: number;
  windup: number;
  cooldown: number;
  pushImpulse: number;
  /** Speed that an enemy gets from the strike. */
  knock: number;
}

function strikeDef(kind: StrikeKind): StrikeDef {
  const { katana, fists, kick, nunchaku, staff } = Tuning;
  switch (kind) {
    case 'katana':
      return { ...katana, knock: 0 };
    case 'nunchaku':
      return nunchaku;
    case 'spin':
      return {
        ...nunchaku, damage: nunchaku.finisherDamage, knock: nunchaku.finisherKnock, windup: nunchaku.finisherWindup,
        cooldown: nunchaku.finisherCooldown, halfAngleCos: -1,
      };
    case 'staff':
      return staff;
    case 'thrust':
      return {
        ...staff, damage: staff.finisherDamage, knock: staff.finisherKnock, windup: staff.finisherWindup, cooldown: staff.finisherCooldown,
        range: staff.finisherRange, halfAngleCos: staff.finisherHalfAngleCos,
      };
    case 'elbow':
    case 'uppercut':
      return {
        ...fists, damage: fists.finisherDamage, knock: fists.finisherKnock, windup: fists.finisherWindup, cooldown: fists.finisherCooldown,
      };
    case 'palms':
      return { ...fists, knock: fists.pushKnock };
    case 'jab':
    case 'cross':
    case 'backfist':
    case 'hook':
      return { ...fists, knock: 0 };
    case 'flying':
      return { ...kick, damage: kick.damage * kick.flyingFactor };
    default:
      return kick;
  }
}

/** Rows of hand strikes, used in turn in a fight without a pause. The last strike of a row is its finisher. */
const HAND_ROWS: StrikeKind[][] = [['jab', 'cross', 'palms', 'elbow'], ['backfist', 'cross', 'hook', 'uppercut']];
const KICK_ROW: StrikeKind[] = ['front', 'roundhouse', 'side', 'crescent', 'axe', 'back'];

/** Place of the next strike in a row of `length` strikes. A pause longer than `pause` ticks starts the row again. */
function nextInRow(p: Player, length: number, pause: number): number {
  if (p.comboTicks > pause) p.combo = 0;
  p.combo++;
  p.comboTicks = 0;
  return (p.combo - 1) % length;
}

/**
 * Close attacks of the player with the selected weapon: hand strikes in a row with a finisher, katana cut, nunchaku strikes
 * with a spin, staff strikes with a thrust, and kicks (with each weapon). A strike hits after its wind-up.
 * With `shuriken` the attack is a throw (`throwSystem`).
 */
export const meleeSystem: System = (ctx, action) => {
  const p = ctx.world.need(ctx.player, CPlayer);
  if (p.meleeCooldown > 0) p.meleeCooldown--;
  if (p.comboTicks < 10000) p.comboTicks++;
  if (ctx.status === 'dead') return;
  // The staff can be selected only after the player took one; without it the weapon stays as it is.
  const wanted = action.weapon === 'staff' && !p.staff ? p.weapon : action.weapon;
  if (p.weapon !== wanted) {
    // A new weapon starts a new row of strikes.
    p.weapon = wanted;
    p.combo = 0;
  }
  const attack = action.attack && p.weapon !== 'shuriken';

  if (p.meleeCooldown === 0 && (action.kick || attack)) {
    let kind: StrikeKind = 'katana';
    if (action.kick) {
      kind = !p.grounded ? 'flying' : p.crouch > 0.5 ? 'sweep' : KICK_ROW[p.kicks % KICK_ROW.length]!;
      p.kicks++;
    } else if (p.weapon === 'fists') {
      const strikes = HAND_ROWS.flat();
      kind = strikes[nextInRow(p, strikes.length, Tuning.fists.comboTicks)]!;
    } else if (p.weapon === 'nunchaku') {
      const place = nextInRow(p, Tuning.nunchaku.finisher, Tuning.nunchaku.comboTicks);
      kind = place === Tuning.nunchaku.finisher - 1 ? 'spin' : 'nunchaku';
    } else if (p.weapon === 'staff') {
      const place = nextInRow(p, Tuning.staff.finisher, Tuning.staff.comboTicks);
      kind = place === Tuning.staff.finisher - 1 ? 'thrust' : 'staff';
    }
    const def = strikeDef(kind);
    p.strike = kind;
    p.meleeCooldown = def.cooldown;
    p.meleeHitIn = def.windup;
    ctx.events.push({ type: 'melee-swing', entity: ctx.player, strike: kind });
    raiseGuards(ctx, kind, def.range);
  }
  if (p.meleeHitIn > 0 && --p.meleeHitIn === 0) {
    p.meleeHitIn = -1;
    resolveStrike(ctx, p.strike);
  }
};

interface StrikeTarget {
  entity: Entity;
  /** The component that takes the push. */
  body: { knockX: number; knockZ: number };
  radius: number;
  height: number;
  /** How much of a push moves the target. */
  knock: number;
}

/** All living characters that a strike of the player can hit: enemies, and villagers (which costs points). */
function strikeTargets(ctx: GameContext): StrikeTarget[] {
  const out: StrikeTarget[] = [];
  for (const [entity, enemy] of ctx.world.each(CEnemy)) {
    if (enemy.state === 'dead') continue;
    const { radius, height, knock } = enemyKind(enemy.kind);
    out.push({ entity, body: enemy, radius, height, knock });
  }
  for (const [entity, villager] of ctx.world.each(CVillager)) {
    if (villager.state === 'dead') continue;
    const { radius, height } = Tuning.villager;
    out.push({ entity, body: villager, radius, height, knock: 1 });
  }
  return out;
}

function resolveStrike(ctx: GameContext, kind: StrikeKind): void {
  const cfg = strikeDef(kind);
  const blade = kind === 'katana';
  const t = ctx.world.need(ctx.player, CTransform);
  const eye = scratch.a;
  eye.x = t.x;
  eye.y = t.y + eyeHeight(ctx.world.need(ctx.player, CPlayer).crouch);
  eye.z = t.z;
  // A sweep goes flat along the ground, where the player looks or not.
  const dir = lookDirection(t.yaw, kind === 'sweep' ? 0 : t.pitch, scratch.b);
  const to = scratch.c;

  for (const target of strikeTargets(ctx)) {
    const { entity, body, radius, height } = target;
    const et = ctx.world.need(entity, CTransform);
    to.x = et.x - eye.x;
    to.y = kind === 'sweep' ? 0 : et.y + height * 0.6 - eye.y;
    // A tall enemy is hit where the strike comes, not only in the middle of its body.
    if (kind !== 'sweep' && height > Tuning.player.height) to.y = Math.min(to.y, 0.2);
    to.z = et.z - eye.z;
    const dist = Math.hypot(to.x, to.y, to.z);
    // The range is to the surface of the body, so a wide enemy is not harder to reach.
    if (dist > cfg.range + radius - 0.35 || dist < 1e-4) continue;
    to.x /= dist;
    to.y /= dist;
    to.z /= dist;
    if (to.x * dir.x + to.y * dir.y + to.z * dir.z < cfg.halfAngleCos) continue;
    // Walls and crates between the strike and the target stop the hit.
    const block = ctx.physics.raycast(eye, to, dist, ctx.player, Layer.World | Layer.Prop);
    if (block) continue;
    const point = { x: et.x, y: et.y + (kind === 'sweep' ? 0.4 : 1.2), z: et.z };
    const through = throughGuard(ctx, entity, kind);
    const guard = activeGuard(ctx.world.get(entity, CEnemy));
    if (guard && through < 1) ctx.events.push({ type: 'blocked', entity, point, act: guard.act });
    if (through === 0) continue;
    if (cfg.knock > 0 && through === 1) {
      const flat = Math.hypot(to.x, to.z) || 1;
      body.knockX = (to.x / flat) * cfg.knock * target.knock;
      body.knockZ = (to.z / flat) * cfg.knock * target.knock;
    }
    applyDamage(ctx, entity, ctx.player, Math.round(cfg.damage * through), point, through < 1);
  }

  // Wooden props in the arc of the strike take damage and break at zero hit points.
  for (const [entity, breakable] of ctx.world.each(CBreakable)) {
    const bt = ctx.world.need(entity, CTransform);
    to.x = bt.x - eye.x;
    to.y = kind === 'sweep' ? 0 : bt.y - eye.y;
    to.z = bt.z - eye.z;
    const dist = Math.hypot(to.x, to.y, to.z);
    // The range is to the surface of the prop, not to its centre.
    const reach = cfg.range + Math.max(breakable.size[0], breakable.size[2]) * 0.5;
    if (dist > reach || dist < 1e-4) continue;
    to.x /= dist;
    to.y /= dist;
    to.z /= dist;
    if (to.x * dir.x + to.y * dir.y + to.z * dir.z < cfg.halfAngleCos) continue;
    to.y = (bt.y - eye.y) / dist;
    const first = ctx.physics.raycast(eye, to, dist, ctx.player, Layer.World | Layer.Prop);
    if (first && first.entity !== entity) continue;
    breakable.hp -= cfg.damage;
    const broken = breakable.hp <= 0;
    const point = first ? first.point : { x: bt.x, y: bt.y, z: bt.z };
    const look = ctx.world.get(entity, CRenderable);
    const material = look?.kind === 'box' ? look.material : 'wood';
    ctx.events.push({ type: 'prop-hit', entity, point, broken, centre: { x: bt.x, y: bt.y, z: bt.z }, size: breakable.size, material });
    if (broken) ctx.world.destroy(entity);
  }

  const hit = ctx.physics.raycast(eye, dir, cfg.range, ctx.player, Layer.World | Layer.Prop);
  if (!hit) return;
  // A breakable prop has its own event (`prop-hit`).
  if (!ctx.world.has(hit.entity, CBreakable)) pushImpact(ctx, hit, blade ? 'blade' : 'blunt');
  if (ctx.world.get(hit.entity, CProp)?.dynamic) {
    ctx.physics.applyImpulse(hit.entity, { x: dir.x * cfg.pushImpulse, y: cfg.pushImpulse * 0.3, z: dir.z * cfg.pushImpulse }, hit.point);
  }
}

function pushImpact(ctx: GameContext, hit: RayHit, by: 'blade' | 'point' | 'blunt'): void {
  const look = ctx.world.get(hit.entity, CRenderable);
  const material = look?.kind === 'box' ? look.material : undefined;
  const fixed = !ctx.world.has(hit.entity, CBreakable) && !ctx.world.get(hit.entity, CProp)?.dynamic;
  ctx.events.push({ type: 'impact', point: hit.point, normal: hit.normal, by, material, fixed });
}

/** Shuriken throw: the attack with the weapon `shuriken` makes a projectile entity at the eye position. */
export const throwSystem: System = (ctx, action) => {
  const p = ctx.world.need(ctx.player, CPlayer);
  const cfg = Tuning.shuriken;
  if (p.throwCooldown > 0) p.throwCooldown--;
  if (ctx.status === 'dead' || !action.attack || action.weapon !== 'shuriken' || p.throwCooldown > 0 || p.shurikens <= 0) return;

  p.throwCooldown = cfg.cooldown;
  p.shurikens--;
  const t = ctx.world.need(ctx.player, CTransform);
  const dir = lookDirection(t.yaw, t.pitch, scratch.a);
  const e = ctx.world.create();
  ctx.world.add(e, CTransform, transform(t.x + dir.x * 0.4, t.y + eyeHeight(p.crouch) - 0.1 + dir.y * 0.4, t.z + dir.z * 0.4, t.yaw));
  ctx.world.add(e, CProjectile, {
    owner: ctx.player, vx: dir.x * cfg.speed, vy: dir.y * cfg.speed, vz: dir.z * cfg.speed, ttl: cfg.ttl, damage: cfg.damage, stuck: false,
    gravity: cfg.gravity,
  });
  ctx.world.add(e, CRenderable, { kind: 'shuriken' });
  ctx.events.push({ type: 'shuriken-thrown', entity: ctx.player, projectile: e });
};

/** Moves projectiles with a swept ray, so that fast projectiles do not go through thin walls. */
export const projectileSystem: System = (ctx) => {
  const dir = scratch.b;
  for (const [entity, proj] of ctx.world.each(CProjectile)) {
    if (--proj.ttl <= 0) {
      ctx.world.destroy(entity);
      continue;
    }
    if (proj.stuck) continue;
    const t = ctx.world.need(entity, CTransform);
    proj.vy -= proj.gravity * TICK_DT;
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
    // A person bleeds (event `damage`).
    if (!ctx.world.has(hit.entity, CHealth)) pushImpact(ctx, hit, 'point');
    if (ctx.world.has(hit.entity, CHealth)) {
      // An arrow of an enemy hurts the player only, not another enemy or a villager.
      const friendly = proj.owner !== ctx.player && hit.entity !== ctx.player;
      const struck = ctx.world.get(hit.entity, CEnemy);
      const armour = struck ? (enemyKind(struck.kind).starDamage ?? 1) : 1;
      if (!friendly) applyDamage(ctx, hit.entity, proj.owner, proj.damage * armour, hit.point);
      ctx.world.destroy(entity);
    } else if (ctx.world.get(hit.entity, CProp)?.dynamic) {
      const push = Tuning.shuriken.pushImpulse;
      ctx.physics.applyImpulse(hit.entity, { x: dir.x * push, y: dir.y * push, z: dir.z * push }, hit.point);
      ctx.world.destroy(entity);
    } else {
      proj.stuck = true;
      proj.ttl = Tuning.shuriken.stuckTtl;
    }
  }
};
