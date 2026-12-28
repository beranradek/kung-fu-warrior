import { describe, expect, it } from 'vitest';
import { idleAction } from './actions.ts';
import { CEnemy, CGround, CTransform } from './components.ts';
import { Game } from './game.ts';
import { groundBelow } from './ground.ts';
import type { GroundHit } from './ground.ts';
import type { LevelDef } from './level.ts';
import { arena, hill } from './levels/index.ts';
import { stairsShape, stepHeight } from './stairs.ts';

const feet = (game: Game): { x: number; y: number; z: number } => game.world.need(game.player, CTransform);

async function walk(level: LevelDef, x: number, z: number, yaw: number, ticks: number): Promise<Game> {
  const game = await Game.create({ level });
  game.teleportPlayer(x, 0.05, z);
  for (let i = 0; i < ticks; i++) game.step({ ...idleAction(yaw), moveZ: 1 });
  return game;
}

describe('Slopes and stairs', () => {
  it('lets the player walk up a street and keeps the feet on it', async () => {
    const game = await walk(hill, 0, 7, 0, 170);
    expect(feet(game).z).toBeLessThan(-9);
    expect(feet(game).y).toBeCloseTo(2, 1);
    expect(game.summary().player.grounded).toBe(true);
  });

  it('makes the way up slower than level ground, and the way down a little slower', async () => {
    const flat = await walk(arena, 20, 7, 0, 60);
    const up = await walk(hill, 0, 3, 0, 60);
    const down = await Game.create({ level: hill });
    down.teleportPlayer(0, 2.05, -9);
    for (let i = 0; i < 20; i++) down.step(idleAction(Math.PI));
    const start = feet(down).z;
    for (let i = 0; i < 60; i++) down.step({ ...idleAction(Math.PI), moveZ: 1 });
    const flatMetres = 7 - feet(flat).z;
    const upMetres = 3 - feet(up).z;
    const downMetres = feet(down).z - start;
    expect(upMetres).toBeLessThan(flatMetres * 0.97);
    expect(upMetres).toBeGreaterThan(flatMetres * 0.8);
    // The walk on level ground loses no steps (full speed is 6.5 m in 60 ticks).
    expect(flatMetres).toBeGreaterThan(6.3);
    expect(downMetres).toBeGreaterThan(upMetres);
    expect(downMetres).toBeLessThan(flatMetres);
  });

  it('goes up a flight of stairs without bumps and comes to the upper floor', async () => {
    const game = await Game.create({ level: hill });
    game.teleportPlayer(10, 0.05, 2);
    let maxRise = 0;
    let onStairs = 0;
    let last = feet(game).y;
    for (let i = 0; i < 120; i++) {
      game.step({ ...idleAction(0), moveZ: 1 });
      maxRise = Math.max(maxRise, Math.abs(feet(game).y - last));
      last = feet(game).y;
      if (game.world.need(game.player, CGround).stairs) onStairs++;
    }
    expect(feet(game).y).toBeCloseTo(3, 1);
    expect(feet(game).z).toBeLessThan(-6);
    // 3 m of height over 5 m: the feet rise by about 6 cm per tick, with no jump from step to step.
    expect(maxRise).toBeLessThan(0.09);
    expect(onStairs).toBeGreaterThan(40);
  });

  it('does not let a player who stands on the stairs slide down', async () => {
    const game = await Game.create({ level: hill });
    game.teleportPlayer(10, 1.6, -2.5);
    for (let i = 0; i < 30; i++) game.step(idleAction());
    const before = { ...feet(game) };
    for (let i = 0; i < 120; i++) game.step(idleAction());
    expect(Math.hypot(feet(game).z - before.z, feet(game).y - before.y)).toBeLessThan(0.02);
  });

  it('gives the height of the step below a foot', async () => {
    const shape = stairsShape(hill.stairs![0]!);
    expect(shape.steps).toBe(18);
    expect(stepHeight(shape, 10, 0.5)).toBe(0);
    expect(stepHeight(shape, 10, -0.1)).toBeCloseTo(3 / 18);
    expect(stepHeight(shape, 10, -4.99)).toBeCloseTo(3);
    const game = await Game.create({ level: hill });
    const hit: GroundHit = { y: 0, stepY: 0, gx: 0, gz: 0, stairs: false };
    expect(groundBelow(game.world, game.physics, 10, 1.5, -2.5, hit)).toBe(true);
    expect(hit.stairs).toBe(true);
    expect(hit.gz).toBeCloseTo(-0.6, 1);
    expect(Math.abs(hit.stepY - hit.y)).toBeLessThan(shape.rise);
    expect(groundBelow(game.world, game.physics, 0, 1, -2, hit)).toBe(true);
    expect(hit.stairs).toBe(false);
    expect(hit.y).toBeCloseTo(1, 1);
  });

  it('lets an enemy follow the player up the stairs and down the street', async () => {
    const game = await Game.create({ level: hill });
    game.teleportPlayer(10, 3.05, -9);
    const up = game.spawnEnemy('guard', 10, 0, 4, 0);
    for (let i = 0; i < 400 && game.world.need(up, CEnemy).attacks === 0; i++) game.step(idleAction(Math.PI));
    expect(game.world.need(up, CEnemy).attacks).toBeGreaterThan(0);
    expect(game.world.need(up, CTransform).y).toBeGreaterThan(2.8);
  });
});
