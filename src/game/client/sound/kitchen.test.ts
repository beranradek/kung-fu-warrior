import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decibels, loudness, peak, seeded } from '../../../engine/audio/dsp.ts';
import { MADE_BEDS, SOUND_IDS, soundDef } from './bank.ts';
import { cook, cookBed } from './kitchen.ts';
import { RECIPES, WHOOSH_PEAK } from './recipes.ts';
import { RECORDINGS } from './recordings.ts';

/** Half of the rate of the game: the same sounds in half of the time. */
const RATE = 24000;
const last = Object.values(RECORDINGS.clips).flat().reduce((a, b) => Math.max(a, b[0] + b[1]), 0);
/** In place of the recordings: noise. Node cannot decode them; `npm run game -- sounds` checks the real ones. */
const rand = seeded(1);
const sheet = { samples: Float32Array.from({ length: Math.ceil(last * RATE) + 1 }, () => rand() * 0.6 - 0.3), rate: RATE };

describe('Finished sounds', () => {
  it.each(SOUND_IDS)('%s is not silent and does not clip', (id) => {
    const x = cook(id, 0, sheet, RATE);
    expect(x.every(Number.isFinite)).toBe(true);
    expect(peak(x)).toBeLessThanOrEqual(0.9);
    expect(loudness([x], RATE)).toBeGreaterThan(-45);
    // No click at the start and the end.
    expect(Math.max(Math.abs(x[0]!), Math.abs(x.at(-1)!))).toBeLessThan(0.02);
  });

  it('have their variants different', () => {
    for (const id of ['swing-blade', 'step-stone', 'hit-blade'] as const) {
      expect(cook(id, 0, sheet, RATE)).not.toEqual(cook(id, 1, sheet, RATE));
    }
  });

  it('have a place in the volume plan: a step is quieter than a hit, and the warning of the boss is the loudest of the three', () => {
    const loud = (id: 'step-stone' | 'hit-blade' | 'boss-warning'): number => soundDef(id).loud;
    expect(loud('step-stone')).toBeLessThan(loud('hit-blade'));
    expect(loud('hit-blade')).toBeLessThan(loud('boss-warning'));
  });

  it('of a strike are loudest at the moment of the hit', () => {
    for (const name of ['air-blade', 'air-staff', 'air-hand', 'air-kick'] as const) {
      const x = RECIPES[name](RATE, 1)[0]!;
      const part = Math.round(0.02 * RATE);
      let best = 0;
      let at = 0;
      for (let i = 0; i + part <= x.length; i += part) {
        const sum = x.subarray(i, i + part).reduce((a, v) => a + v * v, 0);
        if (sum > best) [best, at] = [sum, (i + part / 2) / RATE];
      }
      expect(Math.abs(at - WHOOSH_PEAK), name).toBeLessThan(0.05);
    }
  });
});

describe('Beds', () => {
  it.each(MADE_BEDS)('%s joins without a step', (id) => {
    for (const x of cookBed(id, RATE)) {
      let step = 0;
      for (let i = 1; i < x.length; i++) step = Math.max(step, Math.abs(x[i]! - x[i - 1]!));
      expect(Math.abs(x[0]! - x.at(-1)!)).toBeLessThanOrEqual(step);
      expect(decibels(peak(x))).toBeLessThan(-0.5);
    }
  });
});

describe('Recordings', () => {
  const files = [RECORDINGS.url, ...Object.values(RECORDINGS.beds).map((b) => b.url)];

  it.each(files)('%s is there, and its address changes with the file', (url) => {
    const [path, version] = url.split('?v=');
    const file = `public${path}`;
    expect(existsSync(file)).toBe(true);
    expect(createHash('sha256').update(readFileSync(file)).digest('hex').startsWith(version!)).toBe(true);
  });

  it('are small', () => {
    expect(files.reduce((n, url) => n + statSync(`public${url.split('?')[0]}`).size, 0)).toBeLessThan(3e6);
  });

  it('are all used', () => {
    const used = new Set(SOUND_IDS.flatMap((id) => soundDef(id).parts.flatMap((p) => ('clip' in p ? [p.clip] : []))));
    expect(Object.keys(RECORDINGS.clips).filter((c) => !used.has(c as never))).toEqual([]);
  });

  it('have a source with a public domain licence', () => {
    const sources = JSON.parse(readFileSync('assets/raw-sources.json', 'utf8')) as Record<string, { url: string; license: string }>;
    const sounds = Object.entries(sources);
    expect(sounds.length).toBeGreaterThan(40);
    for (const [file, { url, license }] of sounds) {
      expect(license, file).toMatch(/CC0/);
      expect(url, file).toMatch(/^https:\/\//);
    }
  });
});
