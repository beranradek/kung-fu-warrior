import type { Entity } from '../../../engine/sim/index.ts';
import { CEnemy, CHealth, CPickup, CPlayer, CRenderable, CTransform, transform } from '../components.ts';
import type { PickupKind } from '../components.ts';
import type { GameContext, System } from '../context.ts';
import { Tuning } from '../tuning.ts';

/** Distance of a dropped thing from the place of the enemy, in metres. */
const DROP_DISTANCE = 0.55;

function usualAmount(kind: PickupKind): number {
  const cfg = Tuning.pickup;
  return { health: cfg.health, potion: Math.round(Tuning.player.hp * cfg.potion), shurikens: cfg.shurikens, staff: 1 }[kind];
}

/** Puts a thing on the ground. */
export function createPickup(
  ctx: Pick<GameContext, 'world'>, kind: PickupKind, x: number, y: number, z: number, yaw = 0, amount = usualAmount(kind),
): Entity {
  const e = ctx.world.create();
  ctx.world.add(e, CTransform, transform(x, y, z, yaw));
  ctx.world.add(e, CPickup, { kind, amount });
  ctx.world.add(e, CRenderable, { kind: 'pickup', pickup: kind });
  return e;
}

/**
 * A dead enemy leaves things on the ground: health, throwing stars, and a guard sometimes its staff.
 * An enemy with a `drop` always leaves that in place of the health. A brute always leaves health and an archer always leaves
 * stars. The chance is higher when the player is low on them.
 */
export function dropLoot(ctx: GameContext, enemy: Entity): void {
  const cfg = Tuning.pickup;
  const { kind, drop: own } = ctx.world.need(enemy, CEnemy);
  const player = ctx.world.need(ctx.player, CPlayer);
  const hp = ctx.world.need(ctx.player, CHealth).hp;
  // The three rolls are always made, so that the row of random numbers does not depend on the state of the player.
  const rolls = [ctx.rng.next(), ctx.rng.next(), ctx.rng.next()];
  const drops: PickupKind[] = [];
  if (kind === 'guard' && !player.staff && rolls[0]! < cfg.staffChance) drops.push('staff');
  if (own) drops.push(own);
  else if (kind === 'brute' || rolls[1]! < (hp <= cfg.lowHp ? cfg.healthChanceLow : cfg.healthChance)) drops.push('health');
  const starChance = player.shurikens <= cfg.lowShurikens ? cfg.shurikenChanceLow : cfg.shurikenChance;
  if (kind === 'archer' || rolls[2]! < starChance) drops.push('shurikens');

  const t = ctx.world.need(enemy, CTransform);
  const start = ctx.rng.range(0, Math.PI * 2);
  drops.forEach((drop, i) => {
    // The staff stays where the guard fell; the other things lie around it.
    const angle = start + i * 2.1;
    const d = drop === 'staff' ? 0 : DROP_DISTANCE;
    const e = createPickup(ctx, drop, t.x + Math.sin(angle) * d, t.y, t.z + Math.cos(angle) * d, angle);
    ctx.events.push({ type: 'pickup-dropped', entity: e, from: enemy, kind: drop });
  });
}

/**
 * The player takes a thing when they walk over it and can use it. A thing that is of no use now stays on the ground, and so
 * does the rest of a potion or of a heap of stars.
 */
export const pickupSystem: System = (ctx) => {
  if (ctx.status === 'dead') return;
  const cfg = Tuning.pickup;
  const t = ctx.world.need(ctx.player, CTransform);
  const player = ctx.world.need(ctx.player, CPlayer);
  const health = ctx.world.need(ctx.player, CHealth);
  for (const [entity, pickup] of ctx.world.each(CPickup)) {
    const pt = ctx.world.need(entity, CTransform);
    if (Math.hypot(pt.x - t.x, pt.z - t.z) > cfg.radius || Math.abs(pt.y - t.y) > cfg.height) continue;
    let amount = 0;
    if (pickup.kind === 'health' || pickup.kind === 'potion') {
      amount = Math.min(pickup.amount, health.max - health.hp);
      health.hp += amount;
    } else if (pickup.kind === 'shurikens') {
      amount = Math.min(pickup.amount, cfg.maxShurikens - player.shurikens);
      player.shurikens += amount;
    } else if (!player.staff) {
      amount = 1;
      player.staff = true;
    }
    if (amount <= 0) continue;
    ctx.events.push({ type: 'pickup-taken', entity, kind: pickup.kind, amount, point: { x: pt.x, y: pt.y, z: pt.z } });
    pickup.amount -= amount;
    if (pickup.kind === 'health' || pickup.amount <= 0) ctx.world.destroy(entity);
  }
};
