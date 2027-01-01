import { describe, expect, it } from 'vitest';
import { idleAction } from './actions.ts';
import type { ActionFrame } from './actions.ts';
import { CEnemy, CHealth, CPlayer, CTransform } from './components.ts';
import { Game } from './game.ts';
import { arena } from './levels/index.ts';
import { EnemyKinds, Tuning } from './tuning.ts';

const S = Tuning.sweep;
const act = (extra: Partial<ActionFrame> = {}): ActionFrame => ({ ...idleAction(), weapon: 'fists', ...extra });
const run = (game: Game, ticks: number, action: ActionFrame): void => {
  for (let i = 0; i < ticks; i++) game.step(action);
};

/** The player (at z = 8) crouches and sweeps the legs of an enemy `distance` metres in front. The sweep has just hit. */
async function swept(kind: string, distance = 1.5): Promise<{ game: Game; enemy: number; state: () => string; hp: () => number }> {
  const game = await Game.create({ level: arena });
  run(game, 12, act({ crouch: true }));
  const enemy = game.spawnEnemy(kind, 0, 0, 8 - distance);
  run(game, S.windup, act({ crouch: true, kick: true }));
  return {
    game, enemy,
    state: () => game.world.need(enemy, CEnemy).state, hp: () => game.world.need(enemy, CHealth).hp,
  };
}

describe('Leg sweep', () => {
  it('throws an enemy down; it lies, gets up and fights on', async () => {
    const { game, state, hp } = await swept('guard');
    expect(state()).toBe('down');
    expect(hp()).toBe(EnemyKinds.guard!.hp - S.damage);
    run(game, S.downTicks - 2, act());
    expect(state()).toBe('down');
    run(game, 1, act());
    expect(state()).toBe('rise');
    run(game, S.riseTicks, act());
    expect(state()).toBe('chase');
  });

  it.each(['recruit', 'swordsman', 'chainman', 'ninja', 'brawler', 'archer'])('takes the legs of a %s away', async (kind) => {
    expect((await swept(kind)).state()).toBe('down');
  });

  it('only staggers a brute and does not move the boss', async () => {
    expect((await swept('brute')).state()).toBe('stagger');
    expect((await swept('shogun')).state()).not.toMatch(/down|stagger/);
  });

  it('hits an enemy on the ground with each strike, but does not keep it there', async () => {
    const { game, state, hp } = await swept('brawler', 1.2);
    const before = hp();
    run(game, S.cooldown, act());
    run(game, 6, act({ attack: true }));
    expect(hp()).toBe(before - Tuning.fists.damage);
    expect(state()).toBe('down');
    run(game, S.downTicks + S.riseTicks - S.cooldown - 6, act());
    expect(state()).toBe('chase');
  });

  it('kicks an enemy on the ground from above', async () => {
    const { game } = await swept('guard');
    run(game, S.cooldown, act());
    const kinds: string[] = [];
    for (let i = 0; i < 2; i++) {
      game.step(act({ kick: true }));
      for (const e of game.events.all) if (e.type === 'melee-swing') kinds.push(e.strike);
    }
    expect(kinds).toEqual(['axe']);
  });

  it('only staggers an enemy that got up a moment ago', async () => {
    const { game, enemy, state } = await swept('guard');
    run(game, S.downTicks + S.riseTicks - 1, act({ crouch: true }));
    expect(state()).toBe('chase');
    const t = game.world.need(enemy, CTransform);
    expect(Math.hypot(t.x, t.z - 8)).toBeLessThan(S.range);
    run(game, S.windup + 1, act({ crouch: true, kick: true }));
    expect(state()).toBe('stagger');
  });

  it('kills an enemy with little health: it does not get up', async () => {
    const game = await Game.create({ level: arena });
    run(game, 12, act({ crouch: true }));
    const enemy = game.spawnEnemy('guard', 0, 0, 6.5);
    game.world.need(enemy, CHealth).hp = S.damage;
    run(game, S.windup, act({ crouch: true, kick: true }));
    expect(game.world.need(enemy, CEnemy).state).toBe('dead');
  });

  it('costs more time when it hits nobody, and the player is slow in it', async () => {
    const hit = await swept('guard');
    const miss = await Game.create({ level: arena });
    run(miss, 12, act({ crouch: true }));
    run(miss, S.windup, act({ crouch: true, kick: true }));
    const rest = (game: Game): number => game.world.need(game.player, CPlayer).meleeCooldown;
    expect(rest(miss)).toBe(rest(hit.game) + S.missTicks);
    const z = miss.world.need(miss.player, CTransform).z;
    run(miss, 20, act({ moveZ: 1 }));
    expect(z - miss.world.need(miss.player, CTransform).z).toBeLessThan((Tuning.player.speed * S.speed * 20) / 60 + 0.05);
  });

  it('does not reach an enemy on another floor', async () => {
    const game = await Game.create({ level: arena });
    run(game, 12, act({ crouch: true }));
    const enemy = game.spawnEnemy('guard', 0, 4, 6.8);
    run(game, 2, act({ crouch: true, kick: true }));
    const e = game.world.need(enemy, CTransform);
    for (let i = 0; i < S.windup; i++) {
      e.y = 4;
      game.step(act({ crouch: true }));
    }
    expect(game.world.need(enemy, CHealth).hp).toBe(EnemyKinds.guard!.hp);
  });

  it.each([10, 14, 18, 22, 26])('leaves a player free who jumped on the lying enemy (%i ticks forward)', async (ticks) => {
    const { game, enemy } = await swept('guard');
    run(game, S.cooldown - S.windup, act());
    run(game, ticks, act({ jump: true, moveZ: 1 }));
    run(game, S.downTicks + S.riseTicks - (S.cooldown - S.windup) - ticks + 2, act());
    expect(game.world.need(enemy, CEnemy).state).not.toMatch(/down|rise/);
    const [p, e] = [game.world.need(game.player, CTransform), game.world.need(enemy, CTransform)];
    expect(Math.hypot(p.x - e.x, p.z - e.z)).toBeGreaterThan(Tuning.player.radius + EnemyKinds.guard!.radius - 0.02);
    expect(p.y).toBeLessThan(0.1);
  });
});
