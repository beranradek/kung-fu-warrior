import { CPlayer } from '../components.ts';
import type { System } from '../context.ts';
import { Tuning } from '../tuning.ts';

/** The player blends with the background for some seconds. Enemies read `Player.stealth` (see `enemySystem`). */
export const stealthSystem: System = (ctx, action) => {
  const p = ctx.world.need(ctx.player, CPlayer);
  if (p.stealthCooldown > 0 && --p.stealthCooldown === 0) ctx.events.push({ type: 'stealth', state: 'ready' });
  if (p.stealth > 0 && --p.stealth === 0) ctx.events.push({ type: 'stealth', state: 'off' });
  if (!action.stealth || p.stealthCooldown > 0 || ctx.status !== 'playing') return;
  p.stealth = Tuning.stealth.duration;
  p.stealthCooldown = Tuning.stealth.cooldown;
  ctx.events.push({ type: 'stealth', state: 'on' });
};
