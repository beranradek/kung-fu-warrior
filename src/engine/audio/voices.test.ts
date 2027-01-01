import { describe, expect, it } from 'vitest';
import type { VoiceRequest } from './voices.ts';
import { VoiceTable } from './voices.ts';

const request = (key: string, o: Partial<VoiceRequest> = {}): VoiceRequest => ({ key, priority: 4, level: 1, max: 9, seconds: 1, ...o });

function table(limit: number): { play: (r: VoiceRequest, now?: number) => boolean; stopped: string[]; count: (now: number) => number } {
  const stopped: string[] = [];
  const voices = new VoiceTable<string>(limit, (v) => stopped.push(v));
  return { play: (r, now = 0) => voices.play(r, now, () => r.key), stopped, count: (now) => voices.count(now) };
}

describe('Voices', () => {
  it('are never more than the limit', () => {
    const t = table(3);
    for (const key of ['a', 'b', 'c', 'd', 'e']) t.play(request(key));
    expect(t.count(0)).toBe(3);
  });

  it('are free again when the sound is over', () => {
    const t = table(1);
    t.play(request('a', { priority: 9 }));
    expect(t.play(request('b'), 0.5)).toBe(false);
    expect(t.play(request('b'), 1.1)).toBe(true);
    expect(t.stopped).toEqual([]);
  });

  it('go from the least important sound to a more important one, not the other way', () => {
    const t = table(2);
    t.play(request('step', { priority: 1 }));
    t.play(request('hit', { priority: 7 }));
    expect(t.play(request('warning', { priority: 8 }))).toBe(true);
    expect(t.stopped).toEqual(['step']);
    expect(t.play(request('step', { priority: 1 }))).toBe(false);
  });

  it('stay with the louder one of two with the same priority', () => {
    const t = table(1);
    t.play(request('near', { level: 0.8 }));
    expect(t.play(request('far', { level: 0.1 }))).toBe(false);
    expect(t.play(request('nearer', { level: 0.9 }))).toBe(true);
  });

  it('of one sound are at most `max`: the oldest one stops', () => {
    const t = table(9);
    t.play(request('hit', { max: 2 }), 0);
    t.play(request('hit', { max: 2 }), 0.1);
    expect(t.play(request('hit', { max: 2 }), 0.2)).toBe(true);
    expect(t.stopped.length).toBe(1);
    expect(t.count(0.2)).toBe(2);
  });

  it('of a near sound do not stop for the same sound far away', () => {
    const t = table(9);
    t.play(request('hit', { max: 1, level: 1 }));
    expect(t.play(request('hit', { max: 1, level: 0.1 }))).toBe(false);
  });
});
