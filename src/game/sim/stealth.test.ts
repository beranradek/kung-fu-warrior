import { describe, expect, it } from 'vitest';
import { idleAction } from './actions.ts';
import { CEnemy, CPlayer } from './components.ts';
import { Game } from './game.ts';
import { arena } from './levels/index.ts';
import { applyDamage } from './systems/damage.ts';
import { Tuning } from './tuning.ts';

const run = (game: Game, ticks: number, extra: Partial<ReturnType<typeof idleAction>> = {}): string[] => {
  const seen: string[] = [];
  for (let i = 0; i < ticks; i++) {
    game.step({ ...idleAction(), ...extra });
    for (const e of game.events.all) if (e.type === 'stealth') seen.push(`${e.state}@${game.tick}`);
  }
  return seen;
};

describe('Stealth', () => {
  it('lasts for its time and can be used again only after the cooldown', async () => {
    const game = await Game.create({ level: arena });
    const { duration, cooldown } = Tuning.stealth;
    expect(cooldown).toBe(5 * 60 * 60);
    // The key stays down for the whole time: no second use before the cooldown ends.
    expect(run(game, cooldown + 2, { stealth: true })).toEqual([
      'on@1', `off@${1 + duration}`, `ready@${1 + cooldown}`, `on@${1 + cooldown}`,
    ]);
  });

  it('gives the state for the HUD and starts with the cooldown of the level before', async () => {
    const game = await Game.create({ level: arena, player: { stealthCooldown: 600 } });
    run(game, 1, { stealth: true });
    expect(game.summary().player.stealth).toBe(0);
    expect(game.summary().player.stealthCooldown).toBe(599);
    run(game, 600, {});
    run(game, 1, { stealth: true });
    expect(game.summary().player.stealth).toBe(Tuning.stealth.duration);
  });

  it('stops enemies from finding a hidden player, and they find the player again after it', async () => {
    const game = await Game.create({ level: arena });
    run(game, 1, { stealth: true });
    const enemy = game.spawnEnemy('guard', 0, 0, 4, Math.PI);
    run(game, 300);
    expect(game.world.need(enemy, CEnemy).state).toBe('idle');
    expect(game.summary().player.hp).toBe(100);
    run(game, Tuning.stealth.duration - 300 + 30);
    expect(game.world.need(enemy, CEnemy).state).not.toBe('idle');
  });

  it('makes an enemy that attacks lose the player: it searches, then goes back to its work', async () => {
    const game = await Game.create({ level: arena });
    const enemy = game.spawnEnemy('guard', 0, 0, 2, Math.PI, [[0, 2], [3, 2]]);
    const state = (): string => game.world.need(enemy, CEnemy).state;
    for (let i = 0; i < 300 && state() !== 'windup'; i++) game.step(idleAction());
    expect(state()).toBe('windup');
    const hp = game.summary().player.hp;
    run(game, 1, { stealth: true });
    expect(state()).toBe('search');
    run(game, Tuning.stealth.searchTicks + 5);
    expect(state()).toBe('patrol');
    expect(game.summary().player.hp).toBe(hp);
  });

  it('does not end when the player strikes: a hit enemy does not find the player', async () => {
    const game = await Game.create({ level: arena });
    run(game, 1, { stealth: true });
    const enemy = game.spawnEnemy('brute', 0, 0, 6.4, Math.PI);
    run(game, 120, { attack: true });
    expect(game.world.need(enemy, CEnemy).hits).toBeGreaterThan(0);
    expect(['idle', 'stagger', 'search', 'dead']).toContain(game.world.need(enemy, CEnemy).state);
    expect(game.world.need(game.player, CPlayer).stealth).toBeGreaterThan(0);
    expect(game.summary().player.hp).toBe(100);
  });

  it('stops the shot of an archer, and a staggered enemy searches after its stagger', async () => {
    const game = await Game.create({ level: arena });
    const archer = game.world.need(game.spawnEnemy('archer', 0, 0, 0, Math.PI), CEnemy);
    for (let i = 0; i < 400 && archer.state !== 'windup'; i++) game.step(idleAction());
    expect(archer.state).toBe('windup');
    run(game, 1, { stealth: true });
    expect(archer.state).toBe('search');
    const guard = game.spawnEnemy('guard', 3, 0, 0);
    applyDamage(game, guard, game.player, 10, { x: 3, y: 1, z: 0 });
    expect(game.world.need(guard, CEnemy).state).toBe('stagger');
    run(game, 60);
    expect(game.world.need(guard, CEnemy).state).toBe('search');
    expect(game.summary().player.hp).toBe(100);
  });
});
