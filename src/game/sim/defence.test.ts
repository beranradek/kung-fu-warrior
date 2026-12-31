import { describe, expect, it } from 'vitest';
import { idleAction } from './actions.ts';
import type { ActionFrame } from './actions.ts';
import { CEnemy, CHealth, CPlayer, CTransform } from './components.ts';
import type { Enemy } from './components.ts';
import { Game } from './game.ts';
import { arena } from './levels/index.ts';
import { EnemyKinds, Tuning } from './tuning.ts';

interface Fight { game: Game; enemy: Enemy; hp: () => number; x: () => number; run: (ticks: number, action?: Partial<ActionFrame>) => void }

/** An enemy that recovers from an attack, 1.4 m in front of the player. `threats` = strikes that it met before. */
async function fight(kind: string, threats: number): Promise<Fight> {
  const game = await Game.create({ level: arena });
  for (let i = 0; i < 15; i++) game.step(idleAction());
  const p = game.world.need(game.player, CTransform);
  const id = game.spawnEnemy(kind, p.x, p.y, p.z - 1.4, Math.PI);
  const enemy = game.world.need(id, CEnemy);
  enemy.state = 'recover';
  enemy.threats = threats;
  const run = (ticks: number, action: Partial<ActionFrame> = {}): void => {
    for (let i = 0; i < ticks; i++) game.step({ ...idleAction(), weapon: 'fists', ...action });
  };
  return { game, enemy, hp: () => game.world.need(id, CHealth).hp, x: () => game.world.need(id, CTransform).x, run };
}

const brawler = EnemyKinds.brawler!;
const ninja = EnemyKinds.ninja!;

describe('Enemy defence', () => {
  it('blocks a hand strike: little damage, no stop, no hit for the score', async () => {
    const f = await fight('brawler', brawler.defence!.first - 1);
    f.run(1, { attack: true });
    expect(f.enemy.state).toBe('guard');
    f.run(Tuning.fists.windup);
    expect(f.hp()).toBe(brawler.hp - Math.round(Tuning.fists.damage * brawler.defence!.guards[0]!.through));
    expect(f.enemy.state).toBe('guard');
    expect(f.enemy.hits).toBe(0);
    f.run(brawler.defence!.ticks);
    expect(f.enemy.state).not.toBe('guard');
  });

  it('does not block each strike', async () => {
    const f = await fight('brawler', 0);
    f.run(Tuning.fists.windup + 1, { attack: true });
    expect(f.enemy.state).toBe('stagger');
    expect(f.hp()).toBe(brawler.hp - Tuning.fists.damage);
  });

  it('blocks a front kick low, with more damage than a hand strike', async () => {
    const f = await fight('brawler', brawler.defence!.first - 1);
    f.run(Tuning.kick.windup + 1, { kick: true });
    const low = brawler.defence!.guards.find((g) => g.act === 'blockLow')!;
    expect(brawler.defence!.guards[f.enemy.guard]).toBe(low);
    expect(f.hp()).toBe(brawler.hp - Math.round(Tuning.kick.damage * low.through));
    expect(f.enemy.state).toBe('guard');
  });

  it('does not stop a roundhouse kick with the guard of a brawler', async () => {
    const f = await fight('brawler', brawler.defence!.first - 1);
    f.game.world.need(f.game.player, CPlayer).kicks = 1;
    f.run(1, { kick: true });
    f.enemy.state = 'guard';
    f.run(Tuning.kick.windup);
    expect(f.hp()).toBe(brawler.hp - Tuning.kick.damage);
    expect(f.enemy.state).toBe('stagger');
  });

  it('lets a ninja step aside from a cut, but not from the spin of the nunchaku', async () => {
    const f = await fight('ninja', ninja.defence!.first - 1);
    const from = f.x();
    f.run(Tuning.katana.windup + 1, { weapon: 'katana', attack: true });
    expect(f.hp()).toBe(ninja.hp);
    expect(Math.abs(f.x() - from)).toBeGreaterThan(0.2);
    expect(f.enemy.hits).toBe(0);
    expect(ninja.defence!.guards.flatMap((g) => g.stops)).not.toContain('spin');
  });

  it('lets a ninja step to the other side the next time', async () => {
    const f = await fight('ninja', 0);
    const step = (): number => {
      const from = f.x();
      f.enemy.state = 'recover';
      f.run(6, { attack: true });
      return Math.sign(f.x() - from);
    };
    const first = step();
    f.run(60);
    f.enemy.threats = 0;
    f.game.world.need(f.game.player, CPlayer).combo = 0;
    expect(first).not.toBe(0);
    expect(step()).toBe(-first);
  });

  it('lets a ninja duck below a roundhouse kick, at its place', async () => {
    const f = await fight('ninja', 0);
    const from = f.x();
    f.game.world.need(f.game.player, CPlayer).kicks = 1;
    f.run(Tuning.kick.windup + 1, { kick: true });
    expect(ninja.defence!.guards[f.enemy.guard]!.act).toBe('duck');
    expect(f.hp()).toBe(ninja.hp);
    expect(f.x()).toBeCloseTo(from);
  });

  it('has each strike in one guard of a kind only', () => {
    for (const kind of Object.values(EnemyKinds)) {
      const stops = kind.defence?.guards.flatMap((g) => g.stops) ?? [];
      expect(new Set(stops).size).toBe(stops.length);
    }
  });

  it('does not raise a guard behind the player, in an attack, or against a hidden player', async () => {
    const behind = await fight('brawler', 1);
    behind.run(1, { attack: true, yaw: Math.PI });
    expect(behind.enemy.threats).toBe(1);
    const busy = await fight('brawler', 1);
    busy.enemy.state = 'windup';
    busy.enemy.stateTicks = brawler.windup / 2;
    busy.run(1, { attack: true });
    expect(busy.enemy.threats).toBe(1);
    const hidden = await fight('brawler', 1);
    hidden.game.world.need(hidden.game.player, CPlayer).stealth = 100;
    hidden.run(1, { attack: true });
    expect(hidden.enemy.threats).toBe(1);
  });

  it('lets a fresh ninja dodge the first cut of the katana, and not all of them', async () => {
    const f = await fight('ninja', 0);
    let dodges = 0;
    let before = '';
    for (let i = 0; i < 300 && f.enemy.state !== 'dead'; i++) {
      f.run(1, { weapon: 'katana', attack: true });
      if (f.enemy.state === 'guard' && before !== 'guard') dodges++;
      before = f.enemy.state;
    }
    expect(dodges).toBeGreaterThan(0);
    expect(f.enemy.hits).toBeGreaterThan(0);
  });

  it('does not raise a guard behind a wall', async () => {
    const f = await fight('brawler', brawler.defence!.first - 1);
    const p = f.game.world.need(f.game.player, CTransform);
    f.game.physics.addStaticBox(f.game.world.create(), { x: p.x, y: p.y + 1, z: p.z - 0.7 }, { x: 2, y: 2, z: 0.1 });
    f.run(2);
    f.enemy.state = 'recover';
    f.run(1, { attack: true });
    expect(f.enemy.threats).toBe(brawler.defence!.first - 1);
  });
});
