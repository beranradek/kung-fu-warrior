import { describe, expect, it } from 'vitest';
import { idleAction } from './actions.ts';
import { CEnemy, CHealth, CTransform } from './components.ts';
import { Game } from './game.ts';
import { arena } from './levels/index.ts';
import { applyDamage } from './systems/damage.ts';
import { EnemyKinds } from './tuning.ts';

const point = { x: 0, y: 1, z: 0 };
const shogun = EnemyKinds.shogun!;
const moveIndex = (id: string): number => shogun.moves!.findIndex((m) => m.id === id);

/** Boss at 2 m that starts the given move next. Runs to the end of the wind-up; `jumpAt` = ticks before the hit. */
async function strike(id: string, jumpAt = 0): Promise<Game> {
  const game = await Game.create({ level: arena });
  for (let i = 0; i < 20; i++) game.step(idleAction());
  const boss = game.spawnEnemy('shogun', 0, 0, 5.8, Math.PI);
  const enemy = game.world.need(boss, CEnemy);
  enemy.attacks = moveIndex(id);
  for (let i = 0; i < 200 && enemy.state !== 'windup'; i++) game.step(idleAction());
  expect(shogun.moves![enemy.move]!.id).toBe(id);
  const windup = shogun.moves![enemy.move]!.windup;
  while (enemy.state === 'windup') game.step({ ...idleAction(), jump: jumpAt > 0 && windup - enemy.stateTicks === jumpAt });
  return game;
}

describe('Boss', () => {
  it('hits with the slam, but not a player who jumps in time', async () => {
    expect((await strike('slam')).summary().player.hp).toBeLessThan(100);
    const jumped = await strike('slam', 12);
    expect(jumped.summary().player.hp).toBe(100);
    expect(jumped.events.all.some((e) => e.type === 'slam')).toBe(true);
  });

  it('hits with the cut also a player who jumps', async () => {
    expect((await strike('cut', 12)).summary().player.hp).toBeLessThan(100);
  });

  it('charges straight ahead, so a step to the side avoids it', async () => {
    const charge = async (side: number, z = 0): Promise<number> => {
      const game = await Game.create({ level: arena });
      const boss = game.spawnEnemy('shogun', 0, 0, z, Math.PI);
      const enemy = game.world.need(boss, CEnemy);
      enemy.attacks = moveIndex('charge');
      const { windup, lunge } = shogun.moves![moveIndex('charge')]!;
      for (let i = 0; i < 400 && enemy.state !== 'recover'; i++) {
        const runs = enemy.state === 'windup' && enemy.stateTicks >= windup - lunge!.ticks;
        game.step({ ...idleAction(), moveX: runs ? side : 0 });
      }
      expect(shogun.moves![enemy.move]!.id).toBe('charge');
      return game.summary().player.hp;
    };
    expect(await charge(0)).toBeLessThan(100);
    expect(await charge(1)).toBe(100);
    // Also from far away, where the charge starts at the end of its range.
    expect(await charge(0, -6)).toBeLessThan(100);
  });

  it('gets faster below half of its health, once', async () => {
    const game = await Game.create({ level: arena });
    const boss = game.spawnEnemy('shogun', 0, 0, -20);
    const rages = (): number => game.events.all.filter((e) => e.type === 'rage').length;
    applyDamage(game, boss, game.player, 400, point);
    expect(rages()).toBe(0);
    applyDamage(game, boss, game.player, 200, point);
    applyDamage(game, boss, game.player, 100, point);
    expect(rages()).toBe(1);
    expect(game.world.need(boss, CEnemy).raged).toBe(true);
    // No light hit stops the boss.
    expect(game.world.need(boss, CEnemy).state).not.toBe('stagger');
  });

  it('shows its name and health when it knows the player, and takes half the damage of a star', async () => {
    const game = await Game.create({ level: arena });
    const boss = game.spawnEnemy('shogun', 0, 0, -4, Math.PI);
    for (let i = 0; i < 60; i++) game.step(idleAction());
    expect(game.summary().boss).toEqual({ name: 'THE BLACK SHOGUN', hp: 1000, max: 1000 });
    const t = game.world.need(boss, CTransform);
    const p = game.summary().player;
    const yaw = Math.atan2(-(t.x - p.x), -(t.z - p.z));
    for (let i = 0; i < 40 && game.world.need(boss, CHealth).hp === 1000; i++) {
      game.step({ ...idleAction(yaw), weapon: 'shuriken', attack: true });
    }
    const lost = 1000 - game.world.need(boss, CHealth).hp;
    expect(lost).toBeGreaterThan(0);
    expect(lost).toBeLessThan(30);
  });

  it('comes when it is hit from far away', async () => {
    for (const kind of ['shogun', 'brute']) {
      const game = await Game.create({ level: arena });
      const enemy = game.spawnEnemy(kind, 0, 0, -20);
      applyDamage(game, enemy, game.player, 5, point);
      expect(game.world.need(enemy, CEnemy).state).toBe('chase');
    }
  });

  it('answers the hits of a hidden player with slams, and does not find the player', async () => {
    const game = await Game.create({ level: arena });
    for (let i = 0; i < 20; i++) game.step(idleAction());
    game.step({ ...idleAction(), stealth: true });
    const boss = game.spawnEnemy('shogun', 0, 0, 6, Math.PI);
    const enemy = game.world.need(boss, CEnemy);
    const slams: number[] = [];
    for (let i = 0; i < 600 && game.status === 'playing'; i++) {
      game.step({ ...idleAction(), attack: true });
      if (game.events.all.some((e) => e.type === 'slam')) slams.push(i);
      if (enemy.state === 'windup') expect(shogun.moves![enemy.move]!.id).toBe('slam');
    }
    // A player who stands still next to the boss and cuts does not win.
    expect(slams.length).toBeGreaterThan(1);
    expect(game.world.need(boss, CHealth).hp).toBeGreaterThan(0);
    expect(game.status).toBe('dead');
  });

  it('stops a charge at once when the player hides', async () => {
    const game = await Game.create({ level: arena });
    const enemy = game.world.need(game.spawnEnemy('shogun', 0, 0, 0, Math.PI), CEnemy);
    enemy.attacks = moveIndex('charge');
    for (let i = 0; i < 400 && enemy.state !== 'windup'; i++) game.step(idleAction());
    game.step({ ...idleAction(), stealth: true });
    expect(enemy.state).toBe('search');
  });
});
