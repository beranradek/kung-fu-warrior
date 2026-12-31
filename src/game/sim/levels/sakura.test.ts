import { describe, expect, it } from 'vitest';
import { Rng } from '../../../engine/sim/index.ts';
import { idleAction } from '../actions.ts';
import { CBreakable, CEnemy, CHealth, CPickup, CTransform } from '../components.ts';
import type { Drop, PickupKind } from '../components.ts';
import { Game } from '../game.ts';
import type { LevelDef } from '../level.ts';
import { applyDamage } from '../systems/damage.ts';
import { Tuning } from '../tuning.ts';
import { arena, levels } from './index.ts';
import { plantFaults } from './plantCheck.ts';
import { placesIn, placeScatter, placeTest } from './scatter.ts';

const level = levels.sakura!;
const boss = level.enemies.find((e) => e.kind === 'shogun')!;
const quiet: LevelDef = { ...level, enemies: [], villagers: [], pickups: [] };

const lying = (game: Game): { kind: PickupKind; amount: number; x: number; y: number; z: number }[] =>
  [...game.world.each(CPickup)].map(([e, p]) => ({ ...p, ...(({ x, y, z }) => ({ x, y, z }))(game.world.need(e, CTransform)) }));

/** Things that break and leave something. */
const full = (game: Game): { entity: number; drop: Drop; x: number; z: number }[] =>
  [...game.world.each(CBreakable)].filter(([, b]) => b.drop).map(([entity, b]) => {
    const { x, z } = game.world.need(entity, CTransform);
    return { entity, drop: b.drop!, x, z };
  });

/** Stands to the south of the thing, cuts one time and waits. */
function cut(game: Game, at: { x: number; z: number }): void {
  game.teleportPlayer(at.x, 0.1, at.z + 1.5);
  for (let i = 0; i < 30; i++) game.step({ ...idleAction(0, -0.5), attack: i === 5 });
}

describe('Chests of the boss level', () => {
  it('are four, in a circle around the boss', () => {
    const chests = level.breakables.filter((b) => b.material === 'potion-chest');
    expect(chests.length).toBe(4);
    const from = chests.map((c) => [c.pos[0] - boss.pos[0], c.pos[2] - boss.pos[2]] as const);
    for (const [x, z] of from) expect(Math.hypot(x, z)).toBeCloseTo(7, 1);
    expect(new Set(from.map(([x, z]) => `${Math.sign(x)} ${Math.sign(z)}`)).size).toBe(4);
  });

  it('stand in free space', () => {
    for (const c of level.breakables) {
      const free = placeTest({ ...level, breakables: level.breakables.filter((b) => b !== c) }, 0.6, 0.7);
      expect(free(c.pos[0], c.pos[2])).toBe(true);
    }
  });

  it('break with one cut and leave a potion of half of the health', async () => {
    const game = await Game.create({ level: { ...quiet, scatter: [] }, player: { hp: 20 } });
    for (const chest of full(game)) {
      cut(game, chest);
      expect(game.world.isAlive(chest.entity)).toBe(false);
    }
    const potions = lying(game);
    expect(potions.map((p) => [p.kind, p.amount])).toEqual(Array.from({ length: 4 }, () => ['potion', Tuning.player.hp / 2]));
    for (const p of potions) expect(Math.abs(p.y)).toBeLessThan(0.05);
    game.teleportPlayer(potions[0]!.x, 0.1, potions[0]!.z);
    game.step(idleAction());
    expect(game.summary().player.hp).toBe(70);
    expect(lying(game).length).toBe(3);
  });
});

describe('Barrels with stars', () => {
  it('leave ten stars; what the player cannot carry stays', async () => {
    const game = await Game.create({ level: quiet, player: { shurikens: Tuning.pickup.maxShurikens - 4 } });
    const barrel = full(game).find((b) => b.drop.kind === 'shurikens')!;
    cut(game, barrel);
    expect(lying(game).map((p) => [p.kind, p.amount])).toEqual([['shurikens', 10]]);
    const { x, z } = lying(game)[0]!;
    game.teleportPlayer(x, 0.1, z);
    game.step(idleAction());
    expect(game.summary().player.shurikens).toBe(Tuning.pickup.maxShurikens);
    expect(lying(game).map((p) => p.amount)).toEqual([6]);
  });

  it('stand at the same places for the same seed, and at other places for another seed', async () => {
    const places = async (seed: number): Promise<string> => {
      const game = await Game.create({ level, seed });
      const barrels = full(game).filter((b) => b.drop.kind === 'shurikens');
      expect(barrels.length).toBe(4);
      return barrels.map((b) => `${b.x} ${b.z}`).join(', ');
    };
    expect(await places(5)).toBe(await places(5));
    expect(new Set([await places(5), await places(6), await places(7)]).size).toBe(3);
  });

  it('are never in a plant, a building, a pond, a statue or a chest, and not at the start', () => {
    const [sx, , sz] = level.playerStart.pos;
    for (let seed = 1; seed <= 25; seed++) {
      const barrels = placeScatter(level, new Rng(seed));
      expect(plantFaults({ ...level, props: [...level.props, ...barrels] })).toEqual([]);
      for (const b of barrels) {
        expect(Math.hypot(b.pos[0] - sx, b.pos[2] - sz)).toBeGreaterThan(4);
        const others = [...level.props, ...level.breakables, ...barrels.filter((o) => o !== b)];
        for (const o of others) expect(Math.hypot(o.pos[0] - b.pos[0], o.pos[2] - b.pos[2])).toBeGreaterThan(0.85);
        const wet = level.ponds!.some(({ pos, size }) =>
          Math.abs(b.pos[0] - pos[0]) < size[0] / 2 + 0.5 && Math.abs(b.pos[2] - pos[2]) < size[1] / 2 + 0.5);
        expect(wet).toBe(false);
      }
    }
  });

  it('can be reached at each free place of their areas', () => {
    // Flood over the ground for the body of a person, from the path on each side of the pond. The path itself is proven by a walk.
    // Flowers and bushes do not stop a person; the trunks of the trees are blockers.
    const step = 0.25;
    const body = placeTest({ ...quiet, models: [], playerStart: { ...level.playerStart, pos: [0, 0, 1000] } }, Tuning.player.radius, 1.7);
    const key = (x: number, z: number): string => `${Math.round(x / step)} ${Math.round(z / step)}`;
    const reached = new Set<string>();
    const open: [number, number][] = [[0, 48], [0, 19], [0, 0]];
    while (open.length > 0) {
      const [x, z] = open.pop()!;
      if (reached.has(key(x, z)) || Math.abs(x) > 17 || z < -34 || z > 56 || !body(x, z)) continue;
      reached.add(key(x, z));
      open.push([x + step, z], [x - step, z], [x, z + step], [x, z - step]);
    }
    const free = placeTest(level, 0.51, 1.05);
    for (const { areas } of level.scatter!) {
      const places = placesIn(areas).filter(([x, z]) => free(x, z));
      expect(places.length).toBeGreaterThan(100);
      for (const [x, z] of places) {
        // A place beside the barrel from which a cut reaches it.
        const near = Array.from({ length: 16 }, (_, i) => (i / 16) * Math.PI * 2)
          .some((a) => reached.has(key(x + Math.cos(a) * 1.25, z + Math.sin(a) * 1.25)));
        expect(near, `${x}, ${z}`).toBe(true);
      }
    }
  });
});

describe('Ninjas in front of the boss', () => {
  const kill = (game: Game, entity: number): void => applyDamage(game, entity, game.player, 10000, { x: 0, y: 1, z: 0 });
  const ninjas = (game: Game): number[] => [...game.world.each(CEnemy)].filter(([, e]) => e.drop === 'potion').map(([e]) => e);

  it('are three, each leaves a potion', async () => {
    const game = await Game.create({ level });
    expect(ninjas(game).length).toBe(3);
    for (const n of ninjas(game)) {
      expect(game.world.need(n, CEnemy).kind).toBe('ninja');
      kill(game, n);
    }
    expect(lying(game).filter((p) => p.kind === 'potion').length).toBe(3);
  });

  it('come before the boss: it waits for their end, for a near player or for a hit', async () => {
    const start = async (): Promise<{ game: Game; state: () => string; shogun: number }> => {
      const game = await Game.create({ level: { ...level, villagers: [], scatter: [] } });
      const shogun = [...game.world.each(CEnemy)].find(([, e]) => e.kind === 'shogun')![0];
      // The others must not come to the player here.
      for (const [e, enemy] of game.world.each(CEnemy)) if (e !== shogun && enemy.drop === undefined) kill(game, e);
      game.world.need(game.player, CHealth).hp = 100000;
      return { game, shogun, state: () => game.world.need(shogun, CEnemy).state };
    };
    const run = (game: Game, ticks: number): void => {
      for (let i = 0; i < ticks; i++) game.step(idleAction());
    };
    const others = await start();
    others.game.teleportPlayer(0, 0.1, -3);
    run(others.game, 60);
    expect(others.state()).toBe('idle');
    for (const n of ninjas(others.game)) kill(others.game, n);
    run(others.game, 12);
    expect(others.state()).not.toBe('idle');

    const near = await start();
    near.game.teleportPlayer(0, 0.1, boss.pos[2] + 5);
    run(near.game, 12);
    expect(near.state()).not.toBe('idle');

    const hit = await start();
    hit.game.teleportPlayer(0, 0.1, -3);
    applyDamage(hit.game, hit.shogun, hit.game.player, 5, { x: 0, y: 1, z: 0 });
    expect(hit.state()).toBe('chase');
  });
});

describe('The boss and wooden things', () => {
  const [chest] = level.breakables;
  const oneChest = (z: number): LevelDef => ({ ...arena, breakables: [{ ...chest!, pos: [0, 0.36, z], yaw: 0 }] });

  it.each([['charge', 2, 0.6, 4], ['blow on the ground', 1, 5, 4]] as const)('breaks a chest with its %s; the potion stays',
    async (_name, move, z, chestZ) => {
      const game = await Game.create({ level: oneChest(chestZ) });
      const shogun = game.spawnEnemy('shogun', 0, 0, z, Math.PI);
      const enemy = game.world.need(shogun, CEnemy);
      enemy.attacks = move;
      while (enemy.state !== 'windup') game.step(idleAction());
      expect(enemy.move).toBe(move);
      while (enemy.state === 'windup') game.step(idleAction());
      expect(full(game)).toEqual([]);
      expect(lying(game).map((p) => p.kind)).toEqual(['potion']);
    });

  it('are no wall for the boss: it goes through a chest on its way to a far player', async () => {
    const game = await Game.create({ level: { ...quiet, scatter: [], enemies: [boss] } });
    game.teleportPlayer(10.6, 0.1, -3.4);
    const shogun = [...game.world.each(CEnemy)][0]![0];
    for (let i = 0; i < 420; i++) game.step(idleAction());
    const t = game.world.need(shogun, CTransform);
    expect(Math.hypot(t.x - 10.6, t.z + 3.4)).toBeLessThan(8.5);
  });

  it('are no wall for a ninja: it goes around a chest', async () => {
    const game = await Game.create({ level: oneChest(4) });
    const ninja = game.spawnEnemy('ninja', 0, 0, 0, Math.PI);
    for (let i = 0; i < 200; i++) game.step(idleAction());
    const [t, p] = [game.world.need(ninja, CTransform), game.summary().player];
    expect(Math.hypot(t.x - p.x, t.z - p.z)).toBeLessThan(2.2);
    expect(full(game).length).toBe(1);
  });
});
