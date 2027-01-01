import { describe, expect, it } from 'vitest';
import { idleAction } from '../actions.ts';
import { botAction } from '../bot.ts';
import { Layer } from '../../../engine/sim/physics.ts';
import { CHealth, CPlayer } from '../components.ts';
import { Game } from '../game.ts';
import type { LevelDef } from '../level.ts';
import { EnemyKinds } from '../tuning.ts';
import { alley, arena, courtyard, levels, shrine } from './index.ts';

function walk(game: Game, ticks: number, extra: Partial<ReturnType<typeof idleAction>> = {}): void {
  for (let i = 0; i < ticks; i++) game.step({ ...idleAction(), moveZ: 1, ...extra });
}

/** Arena with a door 4 m in front of the player and one guard between the player and the door. */
const gated: LevelDef = {
  ...arena,
  id: 'gated',
  enemies: [{ kind: 'guard', pos: [0, 0, 6.4], yaw: 0 }],
  boxes: [...arena.boxes, { pos: [-16, 1.5, 4], size: [28, 3, 0.4], color: 0 }, { pos: [16, 1.5, 4], size: [28, 3, 0.4], color: 0 }],
  exit: { door: { pos: [0, 1.5, 4], size: [4, 3, 0.4], color: 0 }, zone: { pos: [0, 1, 2], size: [4, 2, 2] }, next: 'arena' },
};

describe('Level exit', () => {
  it('keeps the door shut while an enemy lives and ends the level in the zone behind it', async () => {
    const game = await Game.create({ level: gated });
    const enemy = [...game.world.each(CHealth)].map(([e]) => e).find((e) => e !== game.player)!;
    // The guard stands in the way; move it out of the way and try the door.
    game.world.need(enemy, CHealth).hp = 100;
    walk(game, 20);
    expect(game.exitOpen).toBe(false);
    expect(game.status).toBe('playing');

    let opened = false;
    for (let i = 0; i < 400 && !opened; i++) {
      game.step({ ...idleAction(), attack: true });
      opened = game.events.all.some((e) => e.type === 'exit-open');
    }
    expect(opened).toBe(true);
    expect(game.summary().exitOpen).toBe(true);
    // The level is clear, but it does not end before the player goes through the door.
    expect(game.status).toBe('playing');
    walk(game, 120);
    expect(game.status).toBe('won');
    expect(game.summary().player.z).toBeLessThan(3.2);
  });

  it('holds the player at the shut door', async () => {
    const game = await Game.create({ level: { ...gated, enemies: [{ kind: 'guard', pos: [20, 0, 20], yaw: 0 }] } });
    walk(game, 120);
    expect(game.summary().player.z).toBeGreaterThan(4.4);
    expect(game.status).toBe('playing');
  });

  it('carries health and shurikens to the next level', async () => {
    const game = await Game.create({ level: arena, player: { hp: 40, shurikens: 2 } });
    expect(game.summary().player.hp).toBe(40);
    expect(game.summary().player.shurikens).toBe(2);
    expect(game.world.need(game.player, CPlayer).weapon).toBe('katana');
  });

  it('links the campaign levels and uses known enemy kinds', () => {
    expect(courtyard.exit?.next).toBe('alley');
    expect(alley.exit?.next).toBe('shrine');
    expect(shrine.exit).toBeDefined();
    expect(shrine.exit?.next).toBe('tidegate');
    for (const level of Object.values(levels)) {
      if (level.exit?.next) expect(levels[level.exit.next]).toBeDefined();
      for (const e of level.enemies) expect(EnemyKinds[e.kind], `${level.id}: ${e.kind}`).toBeDefined();
    }
    const kinds = new Set([courtyard, alley, shrine].flatMap((l) => l.enemies.map((e) => e.kind)));
    expect([...kinds].sort()).toEqual(['archer', 'brawler', 'brute', 'chainman', 'guard', 'ninja', 'recruit', 'swordsman']);
  });
});

describe('Lantern market', () => {
  const empty: LevelDef = { ...alley, enemies: [] };

  it('stops a standing player at the collapsed house', async () => {
    const game = await Game.create({ level: empty });
    walk(game, 60 * 8);
    expect(game.summary().player.z).toBeGreaterThan(0.6);
  });

  it('lets a crouched player crawl below the beam and reach the exit', async () => {
    const game = await Game.create({ level: empty });
    walk(game, 60 * 4);
    walk(game, 60 * 3, { crouch: true });
    expect(game.summary().player.z).toBeLessThan(-1);
    walk(game, 60 * 6);
    expect(game.status).toBe('won');
  });

  it('keeps an enemy on its side of the collapsed house', async () => {
    const game = await Game.create({ level: { ...empty, exit: undefined } });
    game.spawnEnemy('ninja', 0, 0, -3);
    game.teleportPlayer(0, 0, 4);
    for (let i = 0; i < 60 * 5; i++) game.step(idleAction());
    expect(game.summary().enemies[0]!.z).toBeLessThan(-0.5);
    expect(game.summary().player.hp).toBe(100);
  });
});

describe('Mountain shrine', () => {
  const empty: LevelDef = { ...shrine, enemies: [] };

  it('lets the player walk up the stairs to the shrine and end the level at the inner door', async () => {
    const game = await Game.create({ level: empty });
    walk(game, 60 * 5);
    const p = game.summary().player;
    expect(p.z).toBeLessThan(4);
    expect(p.y).toBeGreaterThan(1.95);
    // Around the altar, then to the door.
    for (const [x, z] of shrine.exit!.approach!.slice(2)) {
      for (let i = 0; i < 300; i++) {
        const s = game.summary().player;
        if (Math.hypot(x - s.x, z - s.z) < 0.4) break;
        game.step({ ...idleAction(Math.atan2(-(x - s.x), -(z - s.z))), moveZ: 1 });
      }
    }
    walk(game, 60 * 3);
    expect(game.status).toBe('won');
  });

  it('has a low gate that only a crouched player can pass', async () => {
    const game = await Game.create({ level: empty });
    game.teleportPlayer(-11.8, 2.1, -2);
    walk(game, 60 * 2);
    expect(game.summary().player.z).toBeGreaterThan(-5.6);
    walk(game, 60 * 2, { crouch: true });
    expect(game.summary().player.z).toBeLessThan(-6.4);
  });
});

describe('Enemies of a level', () => {
  // An enemy inside a house cannot die, so the door of the level never opens.
  it.each(Object.values(levels).map((level) => [level.id, level] as const))(
    '%s: each enemy starts and patrols in free space', async (_id, level) => {
      const game = await Game.create({ level });
      const inside: string[] = [];
      for (const enemy of level.enemies) {
        const [x, y, z] = enemy.pos;
        for (const [px, pz] of [[x, z], ...(enemy.patrol ?? [])]) {
          // A ray that starts in a solid thing hits it at distance 0.
          const hit = game.physics.raycast({ x: px!, y: y + 1, z: pz! }, { x: 0, y: 1, z: 0 }, 0.3, undefined, Layer.World);
          if (hit && hit.distance < 0.01) inside.push(`${enemy.kind} at ${px}, ${y}, ${pz}`);
        }
      }
      expect(inside).toEqual([]);
    },
  );
});

describe('Weapons of the campaign', () => {
  const last = (level: LevelDef, kind: string): boolean => level.enemies.filter((e) => e.kind === kind).every((e) => e.waits !== undefined);

  it('has no armed enemy in the first level before the swordsman at its end', () => {
    for (const e of courtyard.enemies) {
      if (e.waits === undefined) expect(['recruit', 'brawler'], e.kind).toContain(e.kind);
      else expect(e.kind).toBe('swordsman');
    }
    expect(courtyard.enemies.filter((e) => e.kind === 'swordsman').length).toBe(1);
  });

  it('brings the nunchaku only at the end of the second level and the staff only in the third', () => {
    expect(last(alley, 'chainman')).toBe(true);
    const before = (level: LevelDef, kind: string): boolean => level.enemies.every((e) => e.kind !== kind);
    expect(before(courtyard, 'chainman') && before(courtyard, 'guard') && before(alley, 'guard')).toBe(true);
    expect(shrine.enemies.some((e) => e.kind === 'guard')).toBe(true);
  });

  // The bot takes each weapon that it finds, so what it has at the end of a level must be what a direct start of the next one gives.
  it.each([['courtyard', 'alley'], ['alley', 'shrine'], ['shrine', 'tidegate']] as const)(
    '%s: the player has at its end what a direct start of %s gives', async (id, next) => {
      const game = await Game.create({ level: levels[id]!, seed: 3 });
      for (let i = 0; i < 60 * 90 && game.status === 'playing'; i++) game.step(botAction(game));
      expect(game.status).toBe('won');
      const direct = await Game.create({ level: levels[next]! });
      expect([...game.summary().player.weapons].sort()).toEqual([...direct.summary().player.weapons].sort());
    }, 30_000,
  );

  it('uses the weapons that come with the player, and all of them in a test ground', async () => {
    const carried = await Game.create({ level: shrine, player: { weapons: ['katana'] } });
    expect(carried.summary().player).toMatchObject({ weapons: ['fists', 'katana'], weapon: 'katana', shurikens: 0 });
    expect((await Game.create({ level: courtyard })).summary().player).toMatchObject({ weapons: ['fists'], weapon: 'fists' });
    expect((await Game.create({ level: arena })).summary().player.weapons.length).toBe(5);
  });
});
