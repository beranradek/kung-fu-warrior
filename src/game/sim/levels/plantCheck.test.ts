import { describe, expect, it } from 'vitest';
import type { LevelDef, ModelDef } from '../level.ts';
import { plantRow } from './garden.ts';
import { arena, getLevel } from './index.ts';
import { PLANT_SHAPES, plantFaults } from './plantCheck.ts';

const LEVELS = ['courtyard', 'alley', 'shrine', 'tidegate', 'street', 'stairs', 'cloister', 'ramparts', 'sakura'];
const withPlant = (model: ModelDef, rest: Partial<LevelDef> = {}): LevelDef => ({ ...arena, ...rest, models: [model] });
const hits = (level: LevelDef): string[] => plantFaults(level).map((f) => f.hits);

describe('plants', () => {
  it.each(LEVELS)('go through nothing in the level %s', (id) => {
    const level = getLevel(id);
    expect(level.models.some((m) => m.model in PLANT_SHAPES)).toBe(true);
    expect(plantFaults(level).map((f) => `${f.model} at ${f.pos.map((v) => v.toFixed(1)).join(', ')}: ${f.hits} ${f.depth.toFixed(2)} m`))
      .toEqual([]);
  });

  it('finds a crown in the wall and the roof of a house, but not beside or below it', () => {
    const house: Partial<LevelDef> = {
      boxes: [
        { pos: [7.5, 3, 0], size: [3, 6, 12], color: 0, material: 'plaster' },
        { pos: [7.5, 6.15, 0], size: [4.6, 0.3, 12.4], color: 0, material: 'roof', yaw: Math.PI },
      ],
    };
    const tree = (x: number): ModelDef => ({ model: 'sakura', pos: [x, 0, 0], height: 8.5 });
    expect(hits(withPlant(tree(10.4), house))).toEqual(['box plaster', 'box roof']);
    expect(hits(withPlant(tree(17.5), house))).toEqual([]);
  });

  it('follows a turned box', () => {
    const wall = (yaw: number): Partial<LevelDef> => ({ boxes: [{ pos: [0, 1, 0], size: [8, 2, 0.4], color: 0, material: 'stone', yaw }] });
    const bush: ModelDef = { model: 'bush', pos: [0, 0, 2.5], height: 0.9 };
    expect(hits(withPlant(bush, wall(0)))).toEqual([]);
    expect(hits(withPlant(bush, wall(Math.PI / 2)))).toEqual(['box stone']);
  });

  it('follows a sloped box, also far from the middle of the crown', () => {
    const roof = (slope: { pitch?: number; roll?: number }): Partial<LevelDef> => ({
      boxes: [{ pos: [0, 5, 0], size: [8, 0.2, 8], color: 0, material: 'slate', ...slope }],
    });
    const tree = (x: number, z: number): ModelDef => ({ model: 'green-tree', pos: [x, 0, z], height: 7 });
    for (const s of [-1, 1]) {
      expect(hits(withPlant(tree(0, 5 * s), roof({ pitch: 0.7 })))).toEqual(['box slate']);
      expect(hits(withPlant(tree(5 * s, 0), roof({ roll: 0.7 })))).toEqual(['box slate']);
      expect(hits(withPlant(tree(0, 9 * s), roof({ pitch: 0.7 })))).toEqual([]);
    }
  });

  it('finds a crown in a small statue and a bush in a lantern, but not a tree in its own trunk', () => {
    const thing = (width: number): Partial<LevelDef> => ({ blockers: [{ pos: [0, 0.9, 0], size: [width, 1.8, width] }] });
    expect(hits(withPlant({ model: 'maple', pos: [1, 0, 0], height: 3.2 }, thing(0.5)))).toEqual(['statue or rock']);
    expect(hits(withPlant({ model: 'bush', pos: [0, 0, 0], height: 1 }, thing(0.7)))).toEqual(['statue or rock']);
    expect(hits(withPlant({ model: 'maple', pos: [0, 0, 0], height: 5 }, thing(0.5)))).toEqual([]);
  });

  it('finds plants in a pond, in the fountain, in a door and on the way', () => {
    const fern = (x: number, z: number): ModelDef => ({ model: 'fern', pos: [x, 0, z], height: 0.6 });
    const level: Partial<LevelDef> = {
      ponds: [{ pos: [5, 0, 5], size: [4, 4], depth: 0.3, koi: 0, lilies: 0 }],
      fountains: [{ pos: [-6, 0, 0], height: 3 }],
      exit: { door: { pos: [0, 1.5, -10], size: [2, 3, 0.2], color: 0 }, zone: { pos: [0, 1, -11], size: [2, 2, 1] } },
    };
    expect(hits(withPlant(fern(5, 5), level))).toEqual(['pond']);
    expect(hits(withPlant(fern(-6, 0), level))).toEqual(['fountain']);
    expect(hits(withPlant(fern(0.2, 0), level))).toEqual(['way of the player']);
    expect(hits(withPlant(fern(1, -10), level))).toContain('exit door');
    expect(hits(withPlant(fern(3, 0), level))).toEqual([]);
  });

  it('keeps the wide kinds of a row inside the given reach', () => {
    for (const m of plantRow(['fern', 'flowers', 'bush'], [0, 0], [9, 0], 0, 9, 1.2, 0.1, 0.5)) {
      expect(m.height * Math.max(...PLANT_SHAPES[m.model as 'fern'])).toBeLessThanOrEqual(0.5001);
    }
  });
});
