import { Layer, yawTowards } from '../../engine/sim/index.ts';
import type { ActionFrame, Weapon } from './actions.ts';
import { idleAction } from './actions.ts';
import { CEnemy, CPickup, CPlayer, CTransform } from './components.ts';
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

/** Nearest weapon on the ground that the player does not have and can see. */
function weaponOnGround(game: Game, from: { x: number; y: number; z: number }): { x: number; y: number; z: number } | undefined {
  const { weapons } = game.world.need(game.player, CPlayer);
  for (const [id, { kind }] of game.world.each(CPickup)) {
    if (kind === 'health' || kind === 'potion' || kind === 'shurikens' || weapons.includes(kind)) continue;
    const t = game.world.need(id, CTransform);
    if (Math.abs(t.y - from.y) < SIGHT_HEIGHT && Math.hypot(t.x - from.x, t.z - from.z) < SIGHT && canSee(game, from, t)) return t;
  }
  return undefined;
}

/** An enemy farther than this, or much higher or lower, is not a target yet: the bot goes on along the way. */
const SIGHT = 13;
const SIGHT_HEIGHT = 2.6;

/**
 * Simple scripted player for smoke tests: goes to the nearest living enemy, throws shurikens from a distance and strikes in range
 * with the best weapon that it has, or with `prefer`. With bare hands it also kicks. With no enemy near it takes a weapon that lies
 * there and then follows the way to the exit of the level. It never blocks: a real player does better.
 * It reads the game state only, so the same game always gives the same actions.
 */
export function botAction(game: Game, prefer?: Weapon): ActionFrame {
  const t = game.world.need(game.player, CTransform);
  const p = game.world.need(game.player, CPlayer);
  const close = [prefer, 'katana', 'staff', 'nunchaku'].find((w) => w !== undefined && p.weapons.includes(w as Weapon)) as
    Exclude<Weapon, 'shuriken'> | undefined ?? 'fists';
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
  // A low gap ahead, or a roof just above the head: go through it in a crouch.
  const ahead = { x: -Math.sin(t.yaw), y: 0, z: -Math.cos(t.yaw) };
  const solid = (y: number, dir: { x: number; y: number; z: number }, reach: number): boolean =>
    game.physics.raycast({ x: t.x, y: t.y + y, z: t.z }, dir, reach, game.player, Layer.World) !== undefined;
  const crouch = p.grounded && (solid(0.9, { x: 0, y: 1, z: 0 }, 0.85) || (solid(1.45, ahead, 0.8) && !solid(0.5, ahead, 1.6)));
  if (!best) {
    if (!exit || game.status !== 'playing') return idleAction(t.yaw, t.pitch);
    // Walk the way to find the next enemy, or to go out when the level is clear. A jump now and then takes the bot over
    // a low thing in its way.
    // With the door shut and no enemy in view, the bot walks the way to and fro until it sees one. Each third turn it
    // goes straight to the nearest enemy: that finds an enemy that stands beside the way.
    const gift = weaponOnGround(game, t);
    if (gift) return { ...idleAction(yawTowards(t, gift), 0), moveZ: 1, weapon: close, jump: game.tick % 70 === 0 };
    const turn = nearest === undefined ? 0 : Math.floor(game.tick / 1200) % 4;
    const next: [number, number] = turn === 3 ? [nearest!.x, nearest!.z] : nextOnWay(game, t.x, t.z, turn === 1);
    // A solid thing ahead (the bot is off the way after a fight): step aside, to one side and then to the other.
    const aside = !crouch && solid(0.5, ahead, 0.75) ? (Math.floor(game.tick / 200) % 2 === 0 ? 1 : -1) : 0;
    return {
      ...idleAction(yawTowards(t, { x: next[0], y: t.y, z: next[1] }), 0), moveX: aside, moveZ: 1, weapon: close, crouch,
      jump: !crouch && game.tick % 70 === 0,
    };
  }
  const yaw = yawTowards(t, best);
  const pitch = Math.atan2(best.y + 1.1 - (t.y + eyeHeight(p.crouch)), Math.max(bestDist, 0.1));
  const inRange = bestDist < Tuning[close].range - 0.5 + bestRadius - 0.35;
  // Far from the enemy the bot holds the stars; near it draws the katana in time for the cut.
  const stars = bestDist > 4.5 && bestDist < 12 && p.shurikens > 0;
  // Bare hands: each third strike is a kick.
  const kick = close === 'fists' && inRange && !stars && (p.combo + p.kicks) % 3 === 2;
  // A post stands between: step round it.
  const shut = bestDist < 4 && !canSee(game, t, best);
  return {
    moveX: shut ? 1 : 0,
    moveZ: inRange ? 0 : 1,
    yaw,
    pitch,
    jump: dodge || (!inRange && game.tick % 70 === 0),
    crouch: false,
    block: false,
    stealth: false,
    attack: stars ? game.tick % 30 === 0 : inRange && !kick,
    kick,
    weapon: stars ? 'shuriken' : close,
  };
}
