import { Layer, yawTowards } from '../../engine/sim/index.ts';
import type { ActionFrame } from './actions.ts';
import { idleAction } from './actions.ts';
import { CEnemy, CPlayer, CTransform } from './components.ts';
import type { Game } from './game.ts';
import { enemyKind, eyeHeight, Tuning } from './tuning.ts';

/** Distance from the point (x, z) to the line part from `a` to `b`. */
function distanceToPart(x: number, z: number, a: readonly [number, number], b: readonly [number, number]): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z);
}

/**
 * Next point of the way to the exit: the way goes from the start of the level through the approach points, in their
 * order, to the exit zone. The bot is on the part of the way that is nearest to it and walks to the end of that part.
 */
function nextOnWay(game: Game, x: number, z: number, back = false): [number, number] {
  const exit = game.level.exit!;
  const start = game.level.playerStart.pos;
  const way: [number, number][] = [[start[0], start[2]], ...(exit.approach ?? []), [exit.zone.pos[0], exit.zone.pos[2]]];
  if (back) way.reverse();
  let best = 1;
  let bestDistance = Infinity;
  for (let i = 1; i < way.length; i++) {
    const d = distanceToPart(x, z, way[i - 1]!, way[i]!);
    // On equal distance (a corner) the later part wins, so that the bot goes on.
    if (d <= bestDistance + 0.05) {
      best = i;
      bestDistance = d;
    }
  }
  const at = way[best]!;
  return Math.hypot(at[0] - x, at[1] - z) < 0.7 && best + 1 < way.length ? way[best + 1]! : at;
}

const eye = { x: 0, y: 0, z: 0 };
const toEnemy = { x: 0, y: 0, z: 0 };

/** True when no wall is between the chest of the player and the chest of the enemy. */
function canSee(game: Game, from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }): boolean {
  eye.x = from.x;
  eye.y = from.y + 1.2;
  eye.z = from.z;
  // Chest to chest: the two points are at the same height above the feet.
  const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
  if (length < 0.5) return true;
  toEnemy.x = (to.x - from.x) / length;
  toEnemy.y = (to.y - from.y) / length;
  toEnemy.z = (to.z - from.z) / length;
  return game.physics.raycast(eye, toEnemy, length, undefined, Layer.World) === undefined;
}

/** An enemy farther than this, or much higher or lower, is not a target yet: the bot goes on along the way. */
const SIGHT = 13;
const SIGHT_HEIGHT = 2.6;

/**
 * Simple scripted player for smoke tests: goes to the nearest living enemy, throws shurikens from a distance and uses the
 * katana in range. With no enemy near it follows the way to the exit of the level.
 * It reads the game state only, so the same game always gives the same actions.
 */
export function botAction(game: Game): ActionFrame {
  const t = game.world.need(game.player, CTransform);
  const exit = game.level.exit;
  const way = exit?.approach !== undefined;
  let best: { x: number; y: number; z: number } | undefined;
  let bestDist = Infinity;
  let bestRadius = 0;
  let nearest: { x: number; y: number; z: number } | undefined;
  let nearestDist = Infinity;
  let dodge = false;
  for (const [id, enemy] of game.world.each(CEnemy)) {
    if (enemy.state === 'dead') continue;
    const et = game.world.need(id, CTransform);
    const d = Math.hypot(et.x - t.x, et.z - t.z);
    // A shock wave comes in some ticks: jump over it.
    const move = enemyKind(enemy.kind).moves?.[enemy.move];
    if (move?.ground && enemy.state === 'windup') {
      const left = move.windup * (enemy.raged ? (enemyKind(enemy.kind).rage?.time ?? 1) : 1) - enemy.stateTicks;
      dodge ||= left < 14 && left > 4;
    }
    if (d < nearestDist) {
      nearestDist = d;
      nearest = et;
    }
    // In a level with a way to its exit, a far enemy is behind a corner or on another floor: it is not a target yet.
    if (way && (d > SIGHT || Math.abs(et.y - t.y) > SIGHT_HEIGHT || !canSee(game, t, et))) continue;
    if (d < bestDist) {
      bestDist = d;
      best = et;
      bestRadius = enemyKind(enemy.kind).radius;
    }
  }
  if (!best) {
    if (!exit || game.status !== 'playing') return idleAction(t.yaw, t.pitch);
    // Walk the way to find the next enemy, or to go out when the level is clear. A jump now and then takes the bot over
    // a low thing in its way.
    // With the door shut and no enemy in view, the bot walks the way to and fro until it sees one. Each third turn it
    // goes straight to the nearest enemy: that finds an enemy that stands beside the way.
    const turn = nearest === undefined ? 0 : Math.floor(game.tick / 1200) % 4;
    const next: [number, number] = turn === 3 ? [nearest!.x, nearest!.z] : nextOnWay(game, t.x, t.z, turn === 1);
    return {
      ...idleAction(yawTowards(t, { x: next[0], y: t.y, z: next[1] }), 0), moveZ: 1, weapon: 'katana', jump: game.tick % 70 === 0,
    };
  }
  const yaw = yawTowards(t, best);
  const p = game.world.need(game.player, CPlayer);
  const pitch = Math.atan2(best.y + 1.1 - (t.y + eyeHeight(p.crouch)), Math.max(bestDist, 0.1));
  const inRange = bestDist < Tuning.katana.range - 0.5 + bestRadius - 0.35;
  // Far from the enemy the bot holds the stars; near it draws the katana in time for the cut.
  const stars = bestDist > 4.5 && bestDist < 12 && p.shurikens > 0;
  return {
    moveX: 0,
    moveZ: inRange ? 0 : 1,
    yaw,
    pitch,
    jump: dodge || (!inRange && game.tick % 70 === 0),
    crouch: false,
    block: false,
    stealth: false,
    attack: stars ? game.tick % 30 === 0 : inRange,
    kick: false,
    weapon: stars ? 'shuriken' : 'katana',
  };
}
