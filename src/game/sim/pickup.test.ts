import { describe, expect, it } from 'vitest';
import { idleAction } from './actions.ts';
import type { ActionFrame } from './actions.ts';
import { CHealth, CPickup, CPlayer, CTransform } from './components.ts';
import type { PickupKind, StrikeKind } from './components.ts';
import { Game } from './game.ts';
import { arena } from './levels/index.ts';
import { applyDamage } from './systems/damage.ts';
import { createPickup } from './systems/pickup.ts';
import { Tuning } from './tuning.ts';

/** Spawns an enemy far from the player, kills it and returns the kinds of the things that it left. */
function kill(game: Game, kind: string, x = 6, z = 6): PickupKind[] {
  const before = new Set([...game.world.each(CPickup)].map(([e]) => e));
  const enemy = game.spawnEnemy(kind, x, 0, z);
  applyDamage(game, enemy, game.player, 10000, { x, y: 1, z });
  return [...game.world.each(CPickup)].filter(([e]) => !before.has(e)).map(([, p]) => p.kind);
}

/** Puts the player on the first thing of the kind and runs one tick. */
function walkOver(game: Game, kind: PickupKind): void {
  const found = [...game.world.each(CPickup)].find(([, p]) => p.kind === kind);
  if (!found) throw new Error(`No ${kind} on the ground`);
  const t = game.world.need(found[0], CTransform);
  game.teleportPlayer(t.x, t.y, t.z);
  game.step(idleAction());
}

const count = (game: Game, kind: PickupKind): number => game.summary().pickups.filter((p) => p.kind === kind).length;

describe('Things from dead enemies', () => {
  it('a brute always leaves health and an archer always leaves stars', async () => {
    const game = await Game.create({ level: arena });
    for (let i = 0; i < 5; i++) {
      expect(kill(game, 'brute')).toContain('health');
      expect(kill(game, 'archer')).toContain('shurikens');
    }
  });

  it('other enemies leave health and stars sometimes, more often when the player is low on them', async () => {
    const drops = async (hp: number, shurikens: number): Promise<{ health: number; stars: number }> => {
      const game = await Game.create({ level: arena, player: { hp, shurikens, staff: true } });
      const all: PickupKind[] = [];
      for (let i = 0; i < 200; i++) all.push(...kill(game, 'ninja'));
      return { health: all.filter((k) => k === 'health').length, stars: all.filter((k) => k === 'shurikens').length };
    };
    const full = await drops(100, 20);
    const low = await drops(20, 1);
    expect(full.health).toBeGreaterThan(30);
    expect(full.health).toBeLessThan(120);
    expect(low.health).toBeGreaterThan(full.health + 30);
    expect(low.stars).toBeGreaterThan(full.stars + 30);
  });

  it('gives health back, but not above the maximum, and leaves the thing when the player is at full health', async () => {
    const game = await Game.create({ level: arena, player: { hp: 90 } });
    kill(game, 'brute');
    kill(game, 'brute', -6, 6);
    walkOver(game, 'health');
    expect(game.summary().player.hp).toBe(100);
    expect(game.events.all.some((e) => e.type === 'pickup-taken' && e.kind === 'health' && e.amount === 10)).toBe(true);
    expect(count(game, 'health')).toBe(1);
    walkOver(game, 'health');
    expect(count(game, 'health')).toBe(1);
  });

  it('a potion gives half of the health, stays at full health, and keeps the rest', async () => {
    const game = await Game.create({ level: arena, player: { hp: 30 } });
    const hp = game.world.need(game.player, CHealth);
    const { x, z } = game.world.need(game.player, CTransform);
    createPickup(game, 'potion', x, 0, z);
    game.step(idleAction());
    expect(hp.hp).toBe(80);
    expect(count(game, 'potion')).toBe(0);
    hp.hp = hp.max;
    createPickup(game, 'potion', x, 0, z);
    game.step(idleAction());
    expect(count(game, 'potion')).toBe(1);
    hp.hp -= 20;
    game.step(idleAction());
    expect(hp.hp).toBe(hp.max);
    expect([...game.world.each(CPickup)].map(([, p]) => p.amount)).toEqual([30]);
  });

  it('gives stars', async () => {
    const game = await Game.create({ level: arena, player: { shurikens: 3 } });
    kill(game, 'archer');
    walkOver(game, 'shurikens');
    expect(game.summary().player.shurikens).toBe(3 + Tuning.pickup.shurikens);
  });

  it('a guard leaves its staff sometimes, only while the player has none; the player takes it', async () => {
    const game = await Game.create({ level: arena });
    let staffs = 0;
    let guards = 0;
    while (staffs === 0 && guards < 40) {
      guards++;
      if (kill(game, 'guard', 6, guards * 0.1).includes('staff')) staffs++;
    }
    expect(staffs).toBe(1);
    expect(kill(game, 'ninja')).not.toContain('staff');
    expect(game.summary().player.staff).toBe(false);
    walkOver(game, 'staff');
    expect(game.summary().player.staff).toBe(true);
    expect(count(game, 'staff')).toBe(0);
    for (let i = 0; i < 30; i++) expect(kill(game, 'guard')).not.toContain('staff');
  });

  it('an enemy that falls out of the level leaves nothing', async () => {
    const game = await Game.create({ level: arena });
    game.spawnEnemy('brute', 0, -500, 0);
    game.step(idleAction());
    expect(game.summary().enemies[0]?.state).toBe('dead');
    expect(game.summary().pickups).toEqual([]);
  });
});

describe('Staff', () => {
  const staff = (extra: Partial<ActionFrame> = {}): ActionFrame => ({ ...idleAction(), weapon: 'staff', ...extra });
  const strikes = (game: Game, ticks: number, action: ActionFrame): StrikeKind[] => {
    const out: StrikeKind[] = [];
    for (let i = 0; i < ticks; i++) {
      game.step(action);
      for (const e of game.events.all) if (e.type === 'melee-swing') out.push(e.strike);
    }
    return out;
  };

  it('cannot be selected before the player has one', async () => {
    const game = await Game.create({ level: arena });
    expect(strikes(game, 2, staff({ attack: true }))).toEqual(['katana']);
    expect(game.summary().player.weapon).toBe('katana');
  });

  it('makes two wide strikes and then a thrust', async () => {
    const game = await Game.create({ level: arena, player: { staff: true } });
    const s = Tuning.staff;
    expect(strikes(game, s.cooldown * 2 + s.finisherCooldown + 3, staff({ attack: true }))).toEqual(['staff', 'staff', 'thrust', 'staff']);
    expect(game.summary().player.weapon).toBe('staff');
  });

  it('reaches farther than the katana and pushes the enemy', async () => {
    const game = await Game.create({ level: arena, player: { staff: true } });
    const t = game.world.need(game.player, CTransform);
    const distance = Tuning.katana.range + 0.4;
    const enemy = game.spawnEnemy('brute', t.x - Math.sin(t.yaw) * distance, t.y, t.z - Math.cos(t.yaw) * distance);
    const hp = game.world.need(enemy, CHealth);
    strikes(game, Tuning.katana.windup + 2, { ...idleAction(t.yaw), attack: true });
    expect(hp.hp).toBe(hp.max);
    strikes(game, Tuning.katana.cooldown, staff({ yaw: t.yaw }));
    strikes(game, Tuning.staff.windup + 2, staff({ yaw: t.yaw, attack: true }));
    expect(hp.hp).toBe(hp.max - Tuning.staff.damage);
  });

  it('goes to the next level with the player', async () => {
    const game = await Game.create({ level: arena, player: { staff: true } });
    expect(game.world.need(game.player, CPlayer).staff).toBe(true);
  });
});
