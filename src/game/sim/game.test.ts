import { describe, expect, it } from 'vitest';
import { idleAction } from './actions.ts';
import type { ActionFrame } from './actions.ts';
import { botAction } from './bot.ts';
import { CEnemy, CHealth, CTransform } from './components.ts';
import { Game } from './game.ts';
import { arena, courtyard, levels } from './levels/index.ts';

function run(game: Game, ticks: number, action: (tick: number) => ActionFrame): void {
  for (let i = 0; i < ticks; i++) game.step(action(i));
}

describe('Game simulation', () => {
  it('gives the same state hash for the same seed and actions', async () => {
    const hashes: string[] = [];
    for (let n = 0; n < 2; n++) {
      const game = await Game.create({ level: courtyard, seed: 7 });
      run(game, 600, () => botAction(game));
      hashes.push(game.hash());
      game.dispose();
    }
    expect(hashes[0]).toBe(hashes[1]);
  });

  it('moves the player forward and keeps it on the ground', async () => {
    const game = await Game.create({ level: arena });
    run(game, 60, () => ({ ...idleAction(), moveZ: 1 }));
    const s = game.summary().player;
    expect(s.z).toBeLessThan(8 - 5);
    expect(s.z).toBeGreaterThan(8 - 7.5);
    expect(Math.abs(s.y)).toBeLessThan(0.05);
    expect(s.grounded).toBe(true);
  });

  it('lets the player jump and land', async () => {
    const game = await Game.create({ level: arena });
    run(game, 10, () => idleAction());
    game.step({ ...idleAction(), jump: true });
    run(game, 15, () => idleAction());
    expect(game.summary().player.y).toBeGreaterThan(0.8);
    run(game, 60, () => idleAction());
    expect(Math.abs(game.summary().player.y)).toBeLessThan(0.05);
  });

  it('kills an enemy with two katana hits', async () => {
    const game = await Game.create({ level: arena });
    const enemy = game.spawnEnemy('guard', 0, 0, 6.2);
    game.world.need(enemy, CEnemy).state = 'recover';
    game.step({ ...idleAction(), melee: true });
    run(game, 10, () => idleAction());
    expect(game.world.need(enemy, CHealth).hp).toBe(50);
    run(game, 30, () => idleAction());
    game.step({ ...idleAction(), melee: true });
    run(game, 10, () => idleAction());
    expect(game.world.need(enemy, CEnemy).state).toBe('dead');
    expect(game.status).toBe('won');
  });

  it('does not hit an enemy behind the player', async () => {
    const game = await Game.create({ level: arena });
    const enemy = game.spawnEnemy('guard', 0, 0, 9.5);
    game.step({ ...idleAction(), melee: true });
    run(game, 10, () => idleAction());
    expect(game.world.need(enemy, CHealth).hp).toBe(100);
  });

  it('damages an enemy with a shuriken and uses ammunition', async () => {
    const game = await Game.create({ level: arena });
    const enemy = game.spawnEnemy('guard', 0, 0, -2);
    game.step({ ...idleAction(0, -0.03), throwShuriken: true });
    expect(game.summary().projectiles).toBe(1);
    run(game, 30, () => idleAction(0, -0.03));
    expect(game.world.need(enemy, CHealth).hp).toBe(75);
    expect(game.summary().player.shurikens).toBe(19);
    expect(game.summary().projectiles).toBe(0);
  });

  it('sticks a shuriken in a wall', async () => {
    const game = await Game.create({ level: courtyard });
    game.step({ ...idleAction(Math.PI / 2, 0), throwShuriken: true });
    run(game, 90, () => idleAction(Math.PI / 2, 0));
    expect(game.summary().projectiles).toBe(1);
  });

  it('makes the enemy chase and attack the player', async () => {
    const game = await Game.create({ level: arena });
    const enemy = game.spawnEnemy('guard', 0, 0, 0, Math.PI);
    run(game, 30, () => idleAction());
    expect(game.world.need(enemy, CEnemy).state).toBe('chase');
    run(game, 240, () => idleAction());
    expect(game.world.need(enemy, CTransform).z).toBeGreaterThan(5);
    expect(game.summary().player.hp).toBeLessThan(100);
  });

  it('makes a patrolling enemy walk its waypoints until it sees the player', async () => {
    const game = await Game.create({ level: arena });
    // The enemy looks away from the player and a wall of distance keeps it out of sight range.
    const enemy = game.spawnEnemy('guard', 0, 0, -20, 0, [[6, -20], [6, -26]]);
    run(game, 480, () => idleAction());
    const e = game.world.need(enemy, CEnemy);
    expect(e.state).toBe('patrol');
    expect(e.patrolIndex).toBe(1);
    expect(game.world.need(enemy, CTransform).x).toBeGreaterThan(5);
    game.teleportPlayer(6, 0, -16);
    run(game, 30, () => idleAction());
    expect(game.world.need(enemy, CEnemy).state).not.toBe('patrol');
  });

  it('ends with status dead when the player has no health', async () => {
    const game = await Game.create({ level: arena });
    game.spawnEnemy('guard', 0, 0, 5);
    run(game, 60 * 20, () => idleAction());
    expect(game.status).toBe('dead');
  });

  it('bot clears the courtyard (smoke run)', async () => {
    const game = await Game.create({ level: courtyard, seed: 3 });
    let ticks = 0;
    while (game.status === 'playing' && ticks < 60 * 90) {
      game.step(botAction(game));
      ticks++;
    }
    expect(game.status).toBe('won');
  });

  it('puts the player back to the start when it leaves the level bounds', async () => {
    const game = await Game.create({ level: arena });
    game.teleportPlayer(0, 0, 100);
    game.step(idleAction());
    const p = game.summary().player;
    expect([p.x, p.z]).toEqual([0, 8]);
    expect(game.events.all.some((e) => e.type === 'out-of-bounds')).toBe(true);
  });
});

describe.each(Object.values(levels).filter((l) => l.blockers.length > 0))('Level $id is closed', (level) => {
  // Walk in 16 directions with jumps for 12 s each. The player must stay inside the bounds without the safety net.
  // 16 games of 720 ticks can take more than the default 5 s time limit on a loaded machine.
  it('keeps the player inside in all directions', async () => {
    for (let d = 0; d < 16; d++) {
      const game = await Game.create({ level });
      const yaw = (d / 16) * Math.PI * 2;
      for (let i = 0; i < 720; i++) {
        game.step({ ...idleAction(yaw), moveZ: 1, jump: i % 40 === 0 });
        expect(game.events.all.some((e) => e.type === 'out-of-bounds'), `direction ${d}, tick ${i}`).toBe(false);
      }
      const p = game.summary().player;
      expect(p.y).toBeGreaterThan(-0.5);
      game.dispose();
    }
  }, 60_000);
});
