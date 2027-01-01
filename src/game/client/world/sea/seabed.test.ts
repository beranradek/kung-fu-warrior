import { describe, expect, it } from 'vitest';
import { levels } from '../../../sim/index.ts';
import type { SeaDef } from '../../../sim/index.ts';
import { depthAt, depthMap, ISLANDS, islandHeight, MAX_DEPTH, seabedHeight, WATER } from './seabed.ts';

const def: SeaDef = { y: 0, flats: 230 };

describe('ground of the bay', () => {
  it('is level and dry below the walls of the rock', () => {
    for (let a = 0; a < 6.28; a += 0.3) {
      expect(Math.abs(seabedHeight(def, Math.cos(a) * 15, Math.sin(a) * 15))).toBeLessThan(0.05);
    }
  });

  it('has water below the bridge and deep water outside of the flats', () => {
    expect(depthAt(def, 0, 42)).toBeGreaterThan(0.5);
    expect(depthAt(def, 0, -350)).toBeGreaterThan(MAX_DEPTH / 2);
  });

  it('has islands above the water, each with water around it', () => {
    for (const island of ISLANDS) {
      expect(islandHeight(island, island.x, island.z)).toBeGreaterThan(WATER + 1);
      expect(islandHeight(island, island.x + island.r * 2, island.z)).toBeLessThan(WATER);
    }
  });

  it('gives a depth map with 0 on dry ground', () => {
    const size = 16;
    const map = depthMap(def, size);
    expect(map).toHaveLength(size * size);
    expect(Math.max(...map)).toBe(255);
    expect(map[(size / 2) * size + size / 2]).toBeLessThan(120);
  });

  it('is in each level from which the player sees the sea', () => {
    for (const name of ['tidegate', 'street', 'stairs', 'cloister', 'ramparts'] as const) expect(levels[name]?.sea, name).toBeDefined();
  });
});
