import type { Entity } from '../../../engine/sim/index.ts';
import { CEnemy, CHealth, CPickup, CPlayer, CRenderable, CTransform, transform } from '../components.ts';
import type { PickupKind } from '../components.ts';
import type { GameContext, System } from '../context.ts';
import { enemyKind, Tuning } from '../tuning.ts';

/** Distance of a dropped thing from the place of the enemy, in metres. */
const DROP_DISTANCE = 0.55;
const WEAPON_DISTANCE = 0.45;

function usualAmount(kind: PickupKind): number {
  const cfg = Tuning.pickup;
  if (kind === 'health') return cfg.health;
  if (kind === 'potion') return Math.round(Tuning.player.hp * cfg.potion);
  return kind === 'shurikens' ? cfg.shurikens : 1;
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
 * A dead enemy leaves things on the ground: its weapon (`EnemyKindDef.leaves`) for a player who does not have it, health, and
 * throwing stars if it carries them. A weapon that the player has is only for the eye: it lies beside the body and then goes away.
 * An enemy with a `drop` always leaves that, in place of the random thing. A brute always leaves health and an archer always leaves
 * stars. The chance is higher when the player is low on them.
 */
export function dropLoot(ctx: GameContext, enemy: Entity): void {
  const cfg = Tuning.pickup;
  const { kind: id, drop: own } = ctx.world.need(enemy, CEnemy);
  const kind = enemyKind(id);
  const player = ctx.world.need(ctx.player, CPlayer);
  const hp = ctx.world.need(ctx.player, CHealth).hp;
  // The two rolls are always made, so that the row of random numbers does not depend on the state of the player.
  const rolls = [ctx.rng.next(), ctx.rng.next()];
  const drops: PickupKind[] = [];
  const { leaves } = kind;
  // One of a kind on the ground is enough.
  if (leaves && !player.weapons.includes(leaves) && ![...ctx.world.each(CPickup)].some(([, p]) => p.kind === leaves)) drops.push(leaves);
  if (own) drops.push(own);
  else if (id === 'brute' || rolls[0]! < (hp <= cfg.lowHp ? cfg.healthChanceLow : cfg.healthChance)) drops.push('health');
  const starChance = player.shurikens <= cfg.lowShurikens ? cfg.shurikenChanceLow : cfg.shurikenChance;
  if (own !== 'shurikens' && (kind.arrowSpeed !== undefined || (kind.stars && rolls[1]! < starChance))) drops.push('shurikens');

  const t = ctx.world.need(enemy, CTransform);
  const start = ctx.rng.range(0, Math.PI * 2);
  drops.forEach((drop, i) => {
    // The weapon falls to the side of the hand that held it, not below the body; the other things lie around.
    const angle = drop === leaves ? t.yaw + Math.PI / 2 : start + i * 2.1;
    const d = drop === leaves ? WEAPON_DISTANCE : DROP_DISTANCE;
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
      if (amount > 0 && !player.weapons.includes('shuriken')) player.weapons.push('shuriken');
    } else if (!player.weapons.includes(pickup.kind)) {
      amount = 1;
      player.weapons.push(pickup.kind);
    }
    if (amount <= 0) continue;
    ctx.events.push({ type: 'pickup-taken', entity, kind: pickup.kind, amount, point: { x: pt.x, y: pt.y, z: pt.z } });
    pickup.amount -= amount;
    if (pickup.kind === 'health' || pickup.amount <= 0) ctx.world.destroy(entity);
  }
};
