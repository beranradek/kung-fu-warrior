import { describe, expect, it } from 'vitest';
import { idleAction } from '../actions.ts';
import { botAction } from '../bot.ts';
import { CEnemy } from '../components.ts';
import { Game } from '../game.ts';
import type { LevelDef } from '../level.ts';
import { levels } from './index.ts';

/** Levels of the Tide Rock, in the order of the campaign. */
const ROCK = ['tidegate', 'street', 'stairs', 'cloister', 'ramparts'];

/** Walks through the approach points of the exit in their order. Gives the tick count, or -1 when the player is stuck. */
function walkToExit(game: Game, level: LevelDef, limit = 60 * 120): number {
  const exit = level.exit!;
  const points: [number, number][] = [...(exit.approach ?? []), [exit.zone.pos[0], exit.zone.pos[2]]];
  let index = 0;
  for (let tick = 0; tick < limit; tick++) {
    if (game.status === 'won') return tick;
    const s = game.summary().player;
    while (index < points.length - 1 && Math.hypot(points[index]![0] - s.x, points[index]![1] - s.z) < 0.7) index++;
    const [x, z] = points[index]!;
    game.step({ ...idleAction(Math.atan2(-(x - s.x), -(z - s.z))), moveZ: 1 });
  }
  return -1;
}

describe('Tide Rock levels', () => {
  for (const id of ROCK) {
    it(`${id}: the way from the start to the exit is open when the level is clear`, async () => {
      const level = levels[id]!;
      expect(level, id).toBeDefined();
      const game = await Game.create({ level: { ...level, enemies: [] } });
      for (let i = 0; i < 30; i++) game.step(idleAction(level.playerStart.yaw));
      const start = game.summary().player;
      expect(start.grounded).toBe(true);
      expect(Math.abs(start.y - level.playerStart.pos[1])).toBeLessThan(0.3);
      const ticks = walkToExit(game, level);
      expect(ticks, JSON.stringify(game.summary().player)).toBeGreaterThan(0);
    });

    it(`${id}: each enemy stands on the ground at its start`, async () => {
      const level = levels[id]!;
      const game = await Game.create({ level });
      // Far from the player the enemies do not move.
      game.teleportPlayer(level.bounds.max[0] - 1, level.bounds.max[1] - 2, level.bounds.max[2] - 1);
      for (let i = 0; i < 40; i++) game.step(idleAction());
      const enemies = game.summary().enemies;
      expect(enemies.length).toBeGreaterThan(5);
      let index = 0;
      for (const [, enemy] of game.world.each(CEnemy)) {
        const def = level.enemies[index]!;
        const e = enemies[index]!;
        expect(enemy.grounded, `${id} enemy ${index} (${def.kind}) at ${e.x},${e.y},${e.z}`).toBe(true);
        expect(Math.abs(e.y - def.pos[1]), `${id} enemy ${index} height`).toBeLessThan(0.6);
        index++;
      }
    });
  }

  // The bot fights on stairs and slopes, finds its way around corners and goes out through the exit.
  for (const id of ['stairs', 'ramparts']) {
    it(`${id}: the bot clears the level and goes through the exit`, async () => {
      const game = await Game.create({ level: levels[id]! });
      for (let i = 0; i < 60 * 90 && game.status === 'playing'; i++) game.step(botAction(game));
      expect(game.status, JSON.stringify(game.summary().player)).toBe('won');
    }, 30_000);
  }

  it('has all enemy kinds in each level and goes on from the shrine to the end', () => {
    for (const id of ROCK) {
      const kinds = new Set(levels[id]!.enemies.map((e) => e.kind));
      expect([...kinds].sort(), id).toEqual(expect.arrayContaining(['archer', 'brute', 'chainman', 'guard', 'ninja', 'swordsman']));
    }
    const order = ['shrine', ...ROCK];
    for (let i = 0; i < order.length - 1; i++) expect(levels[order[i]!]!.exit?.next).toBe(order[i + 1]);
    expect(levels.ramparts!.exit?.next).toBe('sakura');
    expect(levels.sakura!.exit).toBeUndefined();
  });
});
