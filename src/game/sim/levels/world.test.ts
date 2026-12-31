import { describe, expect, it } from 'vitest';
import { Layer } from '../../../engine/sim/physics.ts';
import { idleAction } from '../actions.ts';
import { CBreakable, CTransform } from '../components.ts';
import { Game } from '../game.ts';
import type { LevelDef } from '../level.ts';
import { levels } from './index.ts';

const CAMPAIGN = ['courtyard', 'alley', 'shrine', 'tidegate', 'street', 'stairs', 'cloister', 'ramparts', 'sakura'];

const alone = (level: LevelDef): LevelDef => ({ ...level, enemies: [], villagers: [], props: [], exit: undefined });

/** Walks the player to a point; returns the distance that is left. */
function goTo(game: Game, x: number, z: number, ticks = 400): number {
  for (let i = 0; i < ticks; i++) {
    const p = game.summary().player;
    if (Math.hypot(x - p.x, z - p.z) < 0.3) break;
    game.step({ ...idleAction(Math.atan2(-(x - p.x), -(z - p.z))), moveZ: 1 });
  }
  const p = game.summary().player;
  return Math.hypot(x - p.x, z - p.z);
}

describe('Living world', () => {
  it.each(CAMPAIGN)('%s has peaceful people in free space, plants, statues and a sky', async (id) => {
    const level = levels[id]!;
    expect(level.villagers!.length).toBeGreaterThanOrEqual(2);
    expect(level.environment.heaven).toBeDefined();
    expect(level.models.filter((m) => /statue/.test(m.model)).length).toBeGreaterThanOrEqual(3);
    expect(level.models.filter((m) => /sakura|maple|green-tree|cedar|bush|azalea/.test(m.model)).length).toBeGreaterThan(10);
    const game = await Game.create({ level });
    const inside: string[] = [];
    for (const v of level.villagers!) {
      for (const [x, z] of [[v.pos[0], v.pos[2]], ...(v.patrol ?? [])] as [number, number][]) {
        const y = v.pos[1] + 1;
        for (const [dx, dz] of [[0.35, 0], [-0.35, 0], [0, 0.35], [0, -0.35]] as const) {
          const hit = game.physics.raycast({ x: x + dx, y, z: z + dz }, { x: 0, y: 1, z: 0 }, 0.3, undefined, Layer.World);
          if (hit && hit.distance < 0.01) inside.push(`${v.kind} at ${x}, ${z}`);
        }
      }
    }
    expect(inside).toEqual([]);
    // Nobody falls out of the level or dies by themselves.
    for (let i = 0; i < 120; i++) game.step(idleAction());
    expect(game.summary().villagers.filter((v) => v.state === 'dead')).toEqual([]);
  });
});

describe('Open houses of Grand Street', () => {
  const street = levels.street!;
  const tables = street.breakables.filter((b) => b.material === 'table');

  it('has three houses with furniture', () => {
    expect(tables.length).toBe(2);
    expect(street.breakables.filter((b) => b.material === 'bed').length).toBe(1);
    expect(new Set(street.breakables.map((b) => b.material)).size).toBeGreaterThanOrEqual(5);
  });

  it('lets the player go in through the door and break the furniture', async () => {
    const game = await Game.create({ level: alone(street) });
    const table = tables[0]!;
    // The front of the house looks along the yaw of its furniture; the door is 22 % of its length beside the middle.
    const out = { x: Math.sin(table.yaw!), z: Math.cos(table.yaw!) };
    const start = game.summary().player;
    expect(start.z).toBeGreaterThan(table.pos[2]);
    // Try the doorstep places along the front; one of them is the door.
    let entered = false;
    for (const along of [-1.7, -1.5, 1.5, 1.7]) {
      const x = table.pos[0] + out.x * 4.2 + out.z * along;
      const z = table.pos[2] + out.z * 4.2 - out.x * along;
      game.teleportPlayer(x, table.pos[1] + 0.6, z);
      goTo(game, table.pos[0] + out.x * 1.2 + out.z * along, table.pos[2] + out.z * 1.2 - out.x * along, 200);
      const p = game.summary().player;
      const across = (p.x - table.pos[0]) * out.x + (p.z - table.pos[2]) * out.z;
      if (across < 1.6) {
        entered = true;
        break;
      }
    }
    expect(entered).toBe(true);
    const count = (): number => [...game.world.each(CBreakable)].length;
    const before = count();
    goTo(game, table.pos[0] + out.x * 1.1, table.pos[2] + out.z * 1.1, 120);
    const p = game.summary().player;
    const yaw = Math.atan2(-(table.pos[0] - p.x), -(table.pos[2] - p.z));
    for (let i = 0; i < 240; i++) game.step({ ...idleAction(yaw, -0.5), attack: true });
    expect(count()).toBeLessThan(before);
  });
});

describe('Ponds', () => {
  it.each(['shrine', 'sakura'])('%s: the player can walk through the pond and out of it', async (id) => {
    const level = levels[id]!;
    const pond = level.ponds![0]!;
    const game = await Game.create({ level: alone(level) });
    const x = pond.pos[0] - pond.size[0] / 4;
    game.teleportPlayer(x, 0.1, pond.pos[2] + pond.size[1] / 2 + 0.7);
    for (let i = 0; i < 60; i++) game.step({ ...idleAction(), moveZ: 1 });
    expect(game.world.need(game.player, CTransform).y).toBeLessThan(-0.2);
    // Back out on the south side.
    for (let i = 0; i < 160; i++) game.step({ ...idleAction(Math.PI), moveZ: 1 });
    expect(game.world.need(game.player, CTransform).y).toBeGreaterThan(-0.05);
  });
});

describe('Sakura garden', () => {
  it('has a way from the gate over the bridge to the plaza of the boss', async () => {
    const level = levels.sakura!;
    expect(level.enemies.some((e) => e.kind === 'shogun')).toBe(true);
    const game = await Game.create({ level: alone(level) });
    let top = 0;
    for (const [x, z] of [[0, 36], [0, 28], [0, 20], [0, 14], [0, 0], [0, -14]] as const) {
      expect(goTo(game, x, z)).toBeLessThan(0.4);
      top = Math.max(top, game.summary().player.y);
    }
    expect(top).toBeGreaterThan(1);
  });
});
