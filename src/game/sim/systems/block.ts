import type { Entity, Vec3 } from '../../../engine/sim/index.ts';
import { CEnemy, CPlayer, CTransform } from '../components.ts';
import type { GameContext, System } from '../context.ts';
import { enemyKind, Tuning } from '../tuning.ts';
import { applyDamage, setEnemyState } from './damage.ts';

/**
 * Block of the player: it is up while the input is held, and it can end the way back of a strike that already hit.
 * `Player.block` counts the ticks. A block that goes up again too soon is no parry.
 */
export const blockSystem: System = (ctx, action) => {
  const p = ctx.world.need(ctx.player, CPlayer);
  const cfg = Tuning.block;
  if (p.parryRest > 0) p.parryRest--;
  if (ctx.status === 'dead' || !action.block || p.meleeHitIn > 0) {
    if (p.block > 0) p.parryRest = cfg.parryRest;
    p.block = 0;
    return;
  }
  // Without a parry the count starts after the ticks in which a parry is possible.
  if (p.block === 0 && p.parryRest > 0) p.block = cfg.parryTicks;
  p.block++;
};

/** How an attack comes: a blow, an arrow, or a shock wave on the ground, which no block stops. */
export type Blow = 'strike' | 'arrow' | 'ground';

/** An enemy hits the player. A block to the side of the attack takes a part of the damage or, at the right moment, all of it. */
export function hurtPlayer(ctx: GameContext, source: Entity, amount: number, point: Vec3, blow: Blow): void {
  const p = ctx.world.need(ctx.player, CPlayer);
  const cfg = Tuning.block;
  const stops = p.block > 0 && blow !== 'ground' && (blow !== 'arrow' || cfg.arrows.includes(p.weapon)) && inFront(ctx, source);
  if (!stops) {
    applyDamage(ctx, ctx.player, source, amount, point, false, blow === 'arrow');
    return;
  }
  const parry = p.block <= cfg.parryTicks;
  ctx.events.push({ type: 'player-blocked', source, point, parry, weapon: p.weapon });
  if (!parry) {
    const through = amount >= cfg.heavyFrom ? Math.max(cfg.through[p.weapon], cfg.heavyThrough) : cfg.through[p.weapon];
    applyDamage(ctx, ctx.player, source, Math.round(amount * through), point, true, blow === 'arrow');
    return;
  }
  // A parry throws the attacker off balance, but not a heavy one, and not an archer far away.
  const enemy = ctx.world.get(source, CEnemy);
  if (!enemy || enemy.state === 'dead' || blow !== 'strike') return;
  const kind = enemyKind(enemy.kind);
  if (kind.staggerFrom > 1) return;
  setEnemyState(ctx, source, 'stagger');
  // The stagger comes on top of the time that the enemy needs after an attack: a parry gives more time than a plain block.
  enemy.stateTicks = -kind.recover;
}

function inFront(ctx: GameContext, source: Entity): boolean {
  const t = ctx.world.need(ctx.player, CTransform);
  const from = ctx.world.get(source, CTransform);
  if (!from) return false;
  const dx = from.x - t.x;
  const dz = from.z - t.z;
  const dist = Math.hypot(dx, dz);
  return dist < 0.01 || (-Math.sin(t.yaw) * dx - Math.cos(t.yaw) * dz) / dist >= Tuning.block.arc;
}
