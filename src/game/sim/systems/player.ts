import type { Entity, RayHit, Vec3 } from '../../../engine/sim/index.ts';
import { clamp, Layer, lookDirection, TICK_DT } from '../../../engine/sim/index.ts';
import { CBreakable, CEnemy, CHealth, CPlayer, CProjectile, CProp, CRenderable, CTransform, CVillager, transform } from '../components.ts';
import type { Player, StrikeKind, Transform } from '../components.ts';
import { scratch } from '../context.ts';
import type { ActionFrame, Weapon } from '../actions.ts';
import type { GameContext, System } from '../context.ts';
import { gradeAlong, slopeSpeed, updateGround, verticalStep } from '../ground.ts';
import { enemyKind, eyeHeight, Tuning } from '../tuning.ts';
import { hurtPlayer } from './block.ts';
import { hitBreakable } from './breakable.ts';
import { applyDamage, isLow, sweepLegs } from './damage.ts';
import { activeGuard, raiseGuards, throughGuard } from './defence.ts';

const MAX_PITCH = Math.PI / 2 - 0.05;
/** An enemy on the ground this much higher or lower is out of reach (metres). */
const LYING_DROP = 0.9;
/** Direction of the end of the strike down from a jump. */
const PLUNGE_PITCH = -0.75;

/** Walk, jump and gravity of the player through the kinematic character controller. */
export const playerMoveSystem: System = (ctx, action) => {
  const t = ctx.world.need(ctx.player, CTransform);
  const p = ctx.world.need(ctx.player, CPlayer);
  const alive = ctx.status !== 'dead';
  const cfg = Tuning.player;
  // A sweep holds the player on the ground.
  const sweeps = p.strike === 'sweep' && p.meleeCooldown > 0;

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
    if (p.grounded && action.jump && p.crouch === 0 && !sweeps) {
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
  p.air = p.grounded ? 0 : p.air + 1;
  const held = sweeps ? Tuning.sweep.speed : p.block > 0 ? Tuning.block.speed : 1;
  const speed = held * cfg.speed * (1 + (cfg.crouchSpeed - 1) * p.crouch) * slope;

  const delta = scratch.a;
  delta.x = wishX * speed * TICK_DT;
  delta.y = verticalStep(ground, t.y, cfg.radius, p.grounded, p.velY, TICK_DT);
  delta.z = wishZ * speed * TICK_DT;
  const { x, z } = t;
  const way = Math.hypot(delta.x, delta.z);
  p.grounded = ctx.physics.moveCharacter(ctx.player, delta, t);
  // A run into a wall or into an enemy is no run.
  const runs = alive && p.block === 0 && p.air < Tuning.plunge.air && p.crouch < 0.5 && action.moveZ > Tuning.dash.speed
    && Math.hypot(t.x - x, t.z - z) > way * 0.6;
  p.run = runs ? p.run + 1 : 0;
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

function strikeDef(kind: StrikeKind, weapon: Weapon): StrikeDef {
  const { katana, fists, kick, nunchaku, staff, dash, plunge } = Tuning;
  switch (kind) {
    case 'katana':
      return katana;
    case 'cleave':
      return Tuning.cleave;
    case 'dash': {
      const own = weapon === 'staff' ? staff : katana;
      return { ...dash, damage: weapon === 'staff' ? dash.staffDamage : dash.damage, range: own.range + dash.extraRange };
    }
    case 'plunge': {
      const own = weapon === 'staff' || weapon === 'nunchaku' ? weapon : 'katana';
      return { ...plunge, damage: plunge.damage[own], range: Tuning[own].range + plunge.extraRange };
    }
    case 'whirl':
      return { ...staff, ...Tuning.whirl, halfAngleCos: -1 };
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
    case 'sweep':
      return Tuning.sweep;
    case 'flying':
      return { ...kick, damage: kick.damage * kick.flyingFactor };
    default:
      return kick;
  }
}

/** Ticks from the start of a strike to the moment when it hits. */
export const strikeWindup = (kind: StrikeKind, weapon: Weapon): number => strikeDef(kind, weapon).windup;

/** Rows of hand strikes, used in turn in a fight without a pause. The last strike of a row is its finisher. */
const HAND_ROWS: StrikeKind[][] = [['jab', 'cross', 'palms', 'elbow'], ['backfist', 'cross', 'hook', 'uppercut']];
const CUT_ROW: StrikeKind[] = ['katana', 'katana', 'katana', 'cleave'];
const NUNCHAKU_ROW: StrikeKind[] = ['nunchaku', 'nunchaku', 'nunchaku', 'spin'];
const STAFF_ROW: StrikeKind[] = ['staff', 'staff', 'thrust', 'staff', 'staff', 'whirl'];
const KICK_ROW: StrikeKind[] = ['front', 'roundhouse', 'side', 'crescent', 'axe', 'back'];

/** Next strike of a row. A pause longer than `pause` ticks starts the row again. */
function nextInRow(p: Player, row: readonly StrikeKind[], pause: number): StrikeKind {
  if (p.comboTicks > pause) p.combo = 0;
  p.combo++;
  p.comboTicks = 0;
  return row[(p.combo - 1) % row.length]!;
}

/** The strike of the selected weapon: a strike down from a jump, a far strike out of a run, or the next one of the row. */
function weaponStrike(p: Player, action: ActionFrame): StrikeKind {
  if (p.weapon === 'fists') return nextInRow(p, HAND_ROWS.flat(), Tuning.fists.comboTicks);
  if (p.air >= Tuning.plunge.air) {
    p.combo = 0;
    return 'plunge';
  }
  if (p.weapon === 'nunchaku') return nextInRow(p, NUNCHAKU_ROW, Tuning.nunchaku.comboTicks);
  const pause = p.weapon === 'staff' ? Tuning.staff.comboTicks : Tuning.katana.comboTicks;
  if (p.comboTicks > pause && p.run >= Tuning.dash.run && action.moveZ > Tuning.dash.speed) {
    p.combo = 0;
    p.comboTicks = 0;
    return 'dash';
  }
  return nextInRow(p, p.weapon === 'staff' ? STAFF_ROW : CUT_ROW, pause);
}

/**
 * Close attacks of the player with the selected weapon (`weaponStrike`), and kicks (with each weapon). A strike hits after
 * its wind-up. While the block is up there is no attack.
 * With `shuriken` the attack is a throw (`throwSystem`).
 */
export const meleeSystem: System = (ctx, action) => {
  const p = ctx.world.need(ctx.player, CPlayer);
  if (p.meleeCooldown > 0) p.meleeCooldown--;
  if (p.comboTicks < 10000) p.comboTicks++;
  if (ctx.status === 'dead') return;
  // A weapon that the player does not have: the one in the hands stays.
  const wanted = p.weapons.includes(action.weapon) ? action.weapon : p.weapon;
  if (p.weapon !== wanted) {
    // A new weapon starts a new row of strikes.
    p.weapon = wanted;
    p.combo = 0;
  }
  const attack = action.attack && p.weapon !== 'shuriken';

  if (p.meleeCooldown === 0 && p.block === 0 && (action.kick || attack)) {
    let kind: StrikeKind;
    if (action.kick) {
      kind = !p.grounded ? 'flying' : p.crouch > 0.5 ? 'sweep' : lyingInReach(ctx) ? 'axe' : KICK_ROW[p.kicks % KICK_ROW.length]!;
      p.kicks++;
    } else {
      kind = weaponStrike(p, action);
    }
    const def = strikeDef(kind, p.weapon);
    p.strike = kind;
    p.strikeWeapon = p.weapon;
    p.meleeCooldown = def.cooldown;
    p.meleeHitIn = def.windup;
    ctx.events.push({ type: 'melee-swing', entity: ctx.player, strike: kind, weapon: p.weapon });
    raiseGuards(ctx, kind, def.range);
  }
  if (p.meleeHitIn > 0 && --p.meleeHitIn === 0) {
    p.meleeHitIn = -1;
    const hit = resolveStrike(ctx, p.strike, p.strikeWeapon);
    if (!hit && p.strike === 'sweep') p.meleeCooldown += Tuning.sweep.missTicks;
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
  /** It lies on the ground. Only the direction over the ground counts, where the player looks or not. */
  lies: boolean;
}

/** All living characters that a strike of the player can hit: enemies, and villagers (which costs points). */
function strikeTargets(ctx: GameContext): StrikeTarget[] {
  const out: StrikeTarget[] = [];
  for (const [entity, enemy] of ctx.world.each(CEnemy)) {
    if (enemy.state === 'dead') continue;
    const { radius, height, knock } = enemyKind(enemy.kind);
    const lies = isLow(enemy);
    out.push({ entity, body: enemy, radius, height: lies ? Tuning.sweep.lyingHeight : height, knock, lies });
  }
  for (const [entity, villager] of ctx.world.each(CVillager)) {
    if (villager.state === 'dead') continue;
    const { radius, height } = Tuning.villager;
    out.push({ entity, body: villager, radius, height, knock: 1, lies: false });
  }
  return out;
}

/** True when a kick would reach an enemy on the ground: the kick then comes from above. */
function lyingInReach(ctx: GameContext): boolean {
  const t = ctx.world.need(ctx.player, CTransform);
  return strikeTargets(ctx).some(({ entity, lies, radius }) => {
    if (!lies) return false;
    const et = ctx.world.need(entity, CTransform);
    const [dx, dz] = [et.x - t.x, et.z - t.z];
    const dist = Math.hypot(dx, dz) || 1e-4;
    if (Math.abs(et.y - t.y) > LYING_DROP || dist > Tuning.kick.range + radius - 0.35) return false;
    if ((-Math.sin(t.yaw) * dx - Math.cos(t.yaw) * dz) / dist < Tuning.kick.halfAngleCos) return false;
    const knee = { x: t.x, y: t.y + 0.5, z: t.z };
    return !ctx.physics.raycast(knee, { x: dx / dist, y: 0, z: dz / dist }, dist, ctx.player, Layer.World | Layer.Prop);
  });
}

/** Returns true when the strike landed on a person. */
function resolveStrike(ctx: GameContext, kind: StrikeKind, weapon: Weapon): boolean {
  let landed = false;
  const cfg = strikeDef(kind, weapon);
  const blade = kind === 'katana' || kind === 'cleave' || (weapon === 'katana' && (kind === 'dash' || kind === 'plunge'));
  // A strike down from a jump finds its target below: only the direction over the ground counts.
  const down = kind === 'plunge';
  const t = ctx.world.need(ctx.player, CTransform);
  const eye = scratch.a;
  eye.x = t.x;
  eye.y = t.y + eyeHeight(ctx.world.need(ctx.player, CPlayer).crouch);
  eye.z = t.z;
  // A sweep goes flat along the ground, where the player looks or not.
  const dir = lookDirection(t.yaw, kind === 'sweep' || down ? 0 : t.pitch, scratch.b);
  const level = lookDirection(t.yaw, 0, { x: 0, y: 0, z: 0 });
  const to = scratch.c;

  for (const target of strikeTargets(ctx)) {
    const { entity, body, radius, height, lies } = target;
    const et = ctx.world.need(entity, CTransform);
    to.x = et.x - eye.x;
    to.y = kind === 'sweep' ? 0 : et.y + height * 0.6 - eye.y;
    // A tall enemy is hit where the strike comes, not only in the middle of its body.
    if (kind !== 'sweep' && height > Tuning.player.height) to.y = Math.min(to.y, 0.2);
    to.z = et.z - eye.z;
    const dist = Math.hypot(to.x, to.y, to.z);
    const flat = Math.hypot(to.x, to.z);
    if (down && Math.abs(to.y) > Tuning.plunge.drop) continue;
    // Not on another floor: a sweep and a strike at a lying enemy count only the way over the ground.
    if ((lies || kind === 'sweep') && Math.abs(et.y - t.y) > LYING_DROP) continue;
    // The range is to the surface of the body, so a wide enemy is not harder to reach.
    if ((down || lies ? flat : dist) > cfg.range + radius - 0.35 || dist < 1e-4) continue;
    to.x /= dist;
    to.y /= dist;
    to.z /= dist;
    if (facingOf(to, lies ? level : dir, down || lies) < cfg.halfAngleCos) continue;
    // Walls and crates between the strike and the target stop the hit.
    const block = ctx.physics.raycast(eye, to, dist, ctx.player, Layer.World | Layer.Prop);
    if (block) continue;
    const point = { x: et.x, y: et.y + (kind === 'sweep' || lies ? 0.4 : 1.2), z: et.z };
    const through = throughGuard(ctx, entity, kind);
    const guard = activeGuard(ctx.world.get(entity, CEnemy));
    if (guard && through < 1) ctx.events.push({ type: 'blocked', entity, point, act: guard.act });
    if (through === 0) continue;
    landed = true;
    if (cfg.knock > 0 && through === 1) {
      const push = (cfg.knock * target.knock) / (Math.hypot(to.x, to.z) || 1);
      body.knockX = to.x * push;
      body.knockZ = to.z * push;
    }
    applyDamage(ctx, entity, ctx.player, Math.round(cfg.damage * through), point, through < 1);
    if (kind === 'sweep' && (ctx.world.get(entity, CHealth)?.hp ?? 0) > 0) sweepLegs(ctx, entity);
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
    const flat = Math.hypot(to.x, to.z);
    if (down && Math.abs(to.y) > Tuning.plunge.drop) continue;
    if (kind === 'sweep' && Math.abs(bt.y - breakable.size[1] / 2 - t.y) > LYING_DROP) continue;
    if ((down ? flat : dist) > reach || dist < 1e-4) continue;
    to.x /= dist;
    to.y /= dist;
    to.z /= dist;
    if (facingOf(to, dir, down) < cfg.halfAngleCos) continue;
    to.y = (bt.y - eye.y) / dist;
    const first = ctx.physics.raycast(eye, to, dist, ctx.player, Layer.World | Layer.Prop);
    if (first && first.entity !== entity) continue;
    const way = down ? { x: dir.x * 0.4, y: -1, z: dir.z * 0.4 } : dir;
    hitBreakable(ctx, entity, { damage: cfg.damage, dir: way, by: blade ? 'blade' : 'blunt', point: first?.point });
  }

  // The strike down from a jump ends on low things and on the ground.
  if (down) lookDirection(t.yaw, PLUNGE_PITCH, dir);
  const hit = ctx.physics.raycast(eye, dir, cfg.range, ctx.player, Layer.World | Layer.Prop);
  if (!hit) return landed;
  // A breakable prop has its own event (`prop-hit`).
  if (!ctx.world.has(hit.entity, CBreakable)) pushImpact(ctx, hit, blade ? 'blade' : 'blunt');
  if (ctx.world.get(hit.entity, CProp)?.dynamic) {
    ctx.physics.applyImpulse(hit.entity, { x: dir.x * cfg.pushImpulse, y: cfg.pushImpulse * 0.3, z: dir.z * cfg.pushImpulse }, hit.point);
  }
  return landed;
}

/** Cosine of the angle between a target and the strike; `down` counts only the direction over the ground. */
function facingOf(to: Vec3, dir: Vec3, down: boolean): number {
  const dot = to.x * dir.x + to.z * dir.z;
  if (!down) return dot + to.y * dir.y;
  const flat = Math.hypot(to.x, to.z);
  return flat < 0.05 ? 1 : dot / flat;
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
  if (ctx.status === 'dead' || !action.attack || p.block > 0) return;
  if (action.weapon !== 'shuriken' || p.throwCooldown > 0 || p.shurikens <= 0) return;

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
      if (hit.entity === ctx.player) hurtPlayer(ctx, proj.owner, proj.damage, hit.point, 'arrow');
      else if (!friendly) applyDamage(ctx, hit.entity, proj.owner, proj.damage * armour, hit.point, false, true);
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
