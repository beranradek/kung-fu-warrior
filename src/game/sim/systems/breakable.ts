import { Layer } from '../../../engine/sim/index.ts';
import type { Entity, Vec3 } from '../../../engine/sim/index.ts';
import { CBreakable, CProjectile, CRenderable, CTransform } from '../components.ts';
import type { Enemy, Transform } from '../components.ts';
import type { GameContext } from '../context.ts';
import { createPickup } from './pickup.ts';

/** An enemy touches a thing that is nearer than this, in metres. */
const TOUCH = 0.35;
/** Speed of the step to the side around a thing, in metres per second. */
const SIDE_SPEED = 2.5;
const DOWN: Vec3 = { x: 0, y: -1, z: 0 };

/** A strike on a breakable thing. Without `point` it hits the centre. */
export interface Blow {
  damage: number;
  dir: Vec3;
  by: 'blade' | 'blunt';
  point?: Vec3;
}

/** Damage to a wooden thing. At zero hit points it breaks and leaves what is in it (`BoxDef.drop`) on the ground. */
export function hitBreakable(ctx: GameContext, entity: Entity, { damage, dir, by, point }: Blow): void {
  const breakable = ctx.world.need(entity, CBreakable);
  const { x, y, z, yaw } = ctx.world.need(entity, CTransform);
  // Already broken in this tick: it leaves the world at the end of the tick.
  if (breakable.hp <= 0) return;
  breakable.hp -= damage;
  const broken = breakable.hp <= 0;
  const look = ctx.world.get(entity, CRenderable);
  const material = look?.kind === 'box' ? look.material : 'wood';
  const at = point ?? { x, y, z };
  ctx.events.push({
    type: 'prop-hit', entity, point: { ...at }, broken, centre: { x, y, z }, size: breakable.size, material,
    dir: { ...dir }, by, damage, left: Math.max(0, breakable.hp / breakable.maxHp),
  });
  if (!broken) return;
  ctx.world.destroy(entity);
  // Stars in the wood go with it, or they would hang in the air.
  const reach = Math.hypot(...breakable.size) / 2 + 0.1;
  for (const [star, projectile] of ctx.world.each(CProjectile)) {
    const s = ctx.world.need(star, CTransform);
    if (projectile.stuck && Math.hypot(s.x - x, s.y - y, s.z - z) < reach) ctx.world.destroy(star);
  }
  const { drop } = breakable;
  if (!drop) return;
  const floor = ctx.physics.raycast({ x, y, z }, DOWN, 4, entity, Layer.World);
  const e = createPickup(ctx, drop.kind, x, floor ? floor.point.y : y - breakable.size[1] / 2, z, yaw, drop.amount);
  ctx.events.push({ type: 'pickup-dropped', entity: e, from: entity, kind: drop.kind });
}

/**
 * A wooden thing is in the way of an enemy that walks to the player. A boss breaks it, another enemy goes around it: it gets a
 * push to the side on which it already is.
 */
export function passBreakable(ctx: GameContext, entity: Entity, enemy: Enemy, at: Transform, radius: number, strong: boolean): void {
  if (strong) {
    breakAround(ctx, at, radius + TOUCH);
    return;
  }
  for (const [thing, { hp, size }] of ctx.world.each(CBreakable)) {
    const t = ctx.world.need(thing, CTransform);
    const [dx, dz] = [t.x - at.x, t.z - at.z];
    if (hp <= 0 || Math.abs(t.y - at.y) > 2 || Math.hypot(dx, dz) > radius + TOUCH + Math.hypot(size[0], size[2]) / 2) continue;
    // To the right of the way of the enemy is (cos yaw, -sin yaw).
    const [rightX, rightZ] = [Math.cos(at.yaw), -Math.sin(at.yaw)];
    const offset = dx * rightX + dz * rightZ;
    const side = Math.abs(offset) < 0.02 ? (entity % 2 === 0 ? 1 : -1) : -Math.sign(offset);
    enemy.knockX = rightX * side * SIDE_SPEED;
    enemy.knockZ = rightZ * side * SIDE_SPEED;
    return;
  }
}

/** A strong enemy goes through wooden things: all of them with a side nearer than `reach` to the point break. */
export function breakAround(ctx: GameContext, at: Vec3, reach: number): void {
  for (const [entity, { maxHp, size }] of ctx.world.each(CBreakable)) {
    const t = ctx.world.need(entity, CTransform);
    if (Math.abs(t.y - at.y) > 2 || Math.hypot(t.x - at.x, t.z - at.z) > reach + Math.max(size[0], size[2]) / 2) continue;
    const [dx, dz] = [t.x - at.x, t.z - at.z];
    const flat = Math.hypot(dx, dz) || 1;
    hitBreakable(ctx, entity, { damage: maxHp, dir: { x: dx / flat, y: 0, z: dz / flat }, by: 'blunt' });
  }
}
