import { describe, expect, it } from 'vitest';
import { levels } from '../../sim/index.ts';
import { ambienceOf, bedsOf, indoors, seaLevel, waterPlaces } from './ambience.ts';
import { MADE_BEDS, SOUND_IDS } from './bank.ts';
import { RECORDINGS } from './recordings.ts';

const CAMPAIGN = ['courtyard', 'alley', 'shrine', 'tidegate', 'street', 'stairs', 'cloister', 'ramparts', 'sakura'];
const plan = (id: string): ReturnType<typeof ambienceOf> => ambienceOf(levels[id]!);
const beds = (id: string): string[] => plan(id).beds.map((b) => b.bed);

describe('Ambience', () => {
  it('is different in each level of the campaign', () => {
    const all = CAMPAIGN.map((id) => JSON.stringify(plan(id)));
    expect(new Set(all).size).toBe(CAMPAIGN.length);
    for (const id of CAMPAIGN) expect(plan(id).calls.length, id).toBeGreaterThan(0);
  });

  it('has only sounds that exist', () => {
    const known = new Set<string>([...MADE_BEDS, ...Object.keys(RECORDINGS.beds)]);
    for (const id of CAMPAIGN) {
      for (const bed of bedsOf(plan(id))) expect(known.has(bed), `${id}: ${bed}`).toBe(true);
      for (const { sound } of plan(id).calls) expect(SOUND_IDS).toContain(sound);
    }
  });

  it('follows the level: rain, petals, sea, fountains, ponds', () => {
    for (const id of CAMPAIGN) {
      const { environment, sea, fountains, ponds } = levels[id]!;
      expect(beds(id).includes('rain'), id).toBe(environment.rain > 0);
      expect(beds(id).includes('leaves'), id).toBe(environment.petals !== undefined);
      expect(beds(id).includes('sea-far'), id).toBe(sea !== undefined);
      const sources = plan(id).sources.map((s) => s.bed);
      expect(sources.filter((s) => s === 'fountain').length, id).toBe(fountains?.length ?? 0);
      expect(sources.filter((s) => s === 'stream').length, id).toBe(ponds?.length ?? 0);
    }
  });

  it('makes the sea louder near the water', () => {
    const water = [{ x: 0, y: 0, z: 0 }];
    const at = (x: number, y = 0): number => seaLevel({ x, y, z: 0 }, water);
    expect(at(5)).toBe(1);
    expect(at(40)).toBeLessThan(at(20));
    expect(at(20, 40)).toBeLessThan(at(20));
    expect(seaLevel({ x: 0, y: 0, z: 0 }, [])).toBe(0);
  });

  it('has the sea louder at the gate by the water than on the stairs of the rock', () => {
    const start = (id: string): number => {
      const level = levels[id]!;
      const [x, y, z] = level.playerStart.pos;
      return seaLevel({ x, y, z }, waterPlaces(level));
    };
    expect(start('tidegate')).toBeGreaterThan(start('stairs'));
  });

  it('is dull in a house, not under an arch or in the open', () => {
    expect(indoors(() => true)).toBe(1);
    expect(indoors((_, dy) => dy === 0)).toBe(0);
    // A roof with walls on two sides: an arch.
    expect(indoors((dx, dy) => dy === 1 || Math.abs(dx) > 0.99)).toBe(0);
  });
});
