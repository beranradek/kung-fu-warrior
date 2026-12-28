import { yawTowards } from '../../engine/sim/index.ts';
import type { ActionFrame } from './actions.ts';
import { idleAction } from './actions.ts';
import { CEnemy, CPlayer, CTransform } from './components.ts';
import type { Game } from './game.ts';
import { eyeHeight, Tuning } from './tuning.ts';

/**
 * Simple scripted player for smoke tests: goes to the nearest living enemy, throws shurikens on the way and uses the katana in range.
 * It reads the game state only, so the same game always gives the same actions.
 */
export function botAction(game: Game): ActionFrame {
  const t = game.world.need(game.player, CTransform);
  let best: { x: number; y: number; z: number } | undefined;
  let bestDist = Infinity;
  for (const [id, enemy] of game.world.each(CEnemy)) {
    if (enemy.state === 'dead') continue;
    const et = game.world.need(id, CTransform);
    const d = Math.hypot(et.x - t.x, et.z - t.z);
    if (d < bestDist) {
      bestDist = d;
      best = et;
    }
  }
  if (!best) return idleAction(t.yaw, t.pitch);
  const yaw = yawTowards(t, best);
  const pitch = Math.atan2(best.y + 1.1 - (t.y + eyeHeight(game.world.need(game.player, CPlayer).crouch)), Math.max(bestDist, 0.1));
  const inRange = bestDist < Tuning.katana.range - 0.5;
  return {
    moveX: 0,
    moveZ: inRange ? 0 : 1,
    yaw,
    pitch,
    jump: false,
    crouch: false,
    melee: inRange,
    throwShuriken: !inRange && bestDist < 12 && game.tick % 30 === 0,
  };
}
