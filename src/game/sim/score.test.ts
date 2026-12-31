import { describe, expect, it } from 'vitest';
import { idleAction } from './actions.ts';
import { CHealth, CPlayer, CVillager } from './components.ts';
import { Game } from './game.ts';
import { arena } from './levels/index.ts';
import { killPoints } from './score.ts';
import { applyDamage } from './systems/damage.ts';
import { EnemyKinds, Tuning } from './tuning.ts';

const point = { x: 0, y: 1, z: 0 };
const score = (game: Game): number => game.world.need(game.player, CPlayer).score;

describe('Score', () => {
  it('gives more points for fewer hits, and more points for a stronger enemy', () => {
    const guard = EnemyKinds.guard!;
    const points = [1, 2, 3, 5, 10].map((hits) => killPoints(guard, hits));
    for (let i = 1; i < points.length; i++) expect(points[i]!).toBeLessThan(points[i - 1]!);
    // The least that a kill gives is more than the base points.
    expect(points.at(-1)!).toBeGreaterThan(guard.points);
    expect(killPoints(EnemyKinds.brute!, 5)).toBeGreaterThan(killPoints(guard, 2));
    for (const value of points) expect(value % Tuning.score.step).toBe(0);
  });

  it('counts the hits of the player and gives the points at the kill', async () => {
    const game = await Game.create({ level: arena });
    const enemy = game.spawnEnemy('guard', 0, 0, -5);
    applyDamage(game, enemy, game.player, 40, point);
    applyDamage(game, enemy, game.player, 40, point);
    expect(score(game)).toBe(0);
    applyDamage(game, enemy, game.player, 40, point);
    expect(score(game)).toBe(killPoints(EnemyKinds.guard!, 3));
    expect(game.events.all.filter((e) => e.type === 'score')).toHaveLength(1);
  });

  it('gives no points for an enemy that the player did not kill', async () => {
    const game = await Game.create({ level: arena });
    const enemy = game.spawnEnemy('guard', 0, 0, -5);
    applyDamage(game, enemy, enemy, 1000, point);
    expect(score(game)).toBe(0);
  });

  it('takes points for a hurt villager and more for a dead one, also below zero', async () => {
    const game = await Game.create({ level: arena });
    const villager = game.spawnVillager('villager-elder', 0, 0, -5);
    applyDamage(game, villager, game.player, 25, point);
    expect(score(game)).toBe(-Tuning.score.villagerHurt);
    applyDamage(game, villager, game.player, 100, point);
    expect(score(game)).toBe(-2 * Tuning.score.villagerHurt - Tuning.score.villagerKilled);
    // A dead villager costs nothing more.
    applyDamage(game, villager, game.player, 100, point);
    expect(score(game)).toBe(-2 * Tuning.score.villagerHurt - Tuning.score.villagerKilled);
  });

  it('starts with the points of the level before', async () => {
    const game = await Game.create({ level: arena, player: { score: -250 } });
    expect(game.summary().player.score).toBe(-250);
  });
});

describe('Villagers', () => {
  it('get hurt by the katana, which costs points', async () => {
    const game = await Game.create({ level: arena });
    const villager = game.spawnVillager('villager-woman', 0, 0, 6.6);
    for (let i = 0; i < 40; i++) game.step({ ...idleAction(), attack: true });
    expect(game.world.need(villager, CHealth).hp).toBeLessThan(Tuning.villager.hp);
    expect(score(game)).toBeLessThan(0);
  });

  it('run away from a fight near them, and calm down again', async () => {
    const game = await Game.create({ level: arena });
    const villager = game.spawnVillager('villager-worker', 0, 0, 3);
    const enemy = game.spawnEnemy('guard', 0.8, 0, 6.5);
    for (let i = 0; i < 30; i++) game.step(idleAction());
    const before = game.summary().villagers[0]!;
    applyDamage(game, enemy, game.player, 500, { x: 0.8, y: 1, z: 6.5 });
    // The event of a hit is seen in the tick of the hit: strike in the next tick.
    for (let i = 0; i < 60; i++) game.step({ ...idleAction(), attack: i < 30 });
    const states = new Set<string>();
    for (let i = 0; i < Tuning.villager.fleeTicks + Tuning.villager.cowerTicks + 60; i++) {
      states.add(game.world.need(villager, CVillager).state);
      game.step(idleAction());
    }
    expect([...states]).toEqual(expect.arrayContaining(['idle']));
    const p = game.summary().player;
    const after = game.summary().villagers[0]!;
    expect(Math.hypot(after.x - p.x, after.z - p.z)).toBeGreaterThanOrEqual(Math.hypot(before.x - p.x, before.z - p.z) - 0.1);
  });

  it('flee when the player strikes right beside them', async () => {
    const game = await Game.create({ level: arena });
    const villager = game.spawnVillager('villager-worker', 2, 0, 7);
    let fled = false;
    for (let i = 0; i < 60 && !fled; i++) {
      game.step({ ...idleAction(), attack: true });
      fled = game.world.need(villager, CVillager).state === 'flee';
    }
    expect(fled).toBe(true);
    const start = game.summary().villagers[0]!;
    for (let i = 0; i < 60; i++) game.step(idleAction());
    const end = game.summary().villagers[0]!;
    expect(Math.hypot(end.x - start.x, end.z - start.z)).toBeGreaterThan(2);
  });

  it('do not attack, do not hold the end of the level and give way to the player', async () => {
    const game = await Game.create({ level: arena });
    game.spawnVillager('villager-elder', 0, 0, 6);
    for (let i = 0; i < 180; i++) game.step({ ...idleAction(), moveZ: 1 });
    expect(game.summary().player.hp).toBe(100);
    expect(game.summary().player.z).toBeLessThan(3);
    const enemy = game.spawnEnemy('guard', 0, 0, -20);
    applyDamage(game, enemy, game.player, 1000, point);
    game.step(idleAction());
    expect(game.status).toBe('won');
  });

  it('are not hit by the arrows of enemies', async () => {
    const game = await Game.create({ level: arena });
    const villager = game.spawnVillager('villager-elder', 0, 0, 2);
    game.spawnEnemy('archer', 0, 0, -4);
    for (let i = 0; i < 400; i++) game.step(idleAction());
    expect(game.world.need(villager, CHealth).hp).toBe(Tuning.villager.hp);
  });
});
