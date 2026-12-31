import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import type { Lamp } from '../../engine/view/index.ts';
import { LanternShadows, pickLamps } from './lanternShadows.ts';

const lampAt = (x: number): Lamp =>
  ({ position: new THREE.Vector3(x, 1, 0), color: new THREE.Color(1, 1, 1), intensity: 5, range: 10, decay: 2 });
const OPTIONS = { count: 1, size: 64, every: 2, soft: false };

describe('Lantern shadows', () => {
  it('gives the shadows to the nearest lanterns', () => {
    expect(pickLamps([9, 2, 5, 1], [-1, -1])).toEqual([3, 1]);
    expect(pickLamps([9], [-1, -1])).toEqual([0, -1]);
    expect(pickLamps([], [-1])).toEqual([-1]);
  });

  it('keeps a lantern until a different one is clearly nearer', () => {
    expect(pickLamps([5, 4], [0])).toEqual([0]);
    expect(pickLamps([5, 3], [0])).toEqual([1]);
    // The other shadow does not move.
    expect(pickLamps([9, 2, 3], [0, 1])).toEqual([2, 1]);
  });

  it('fades out at the old lantern before it goes to the new one, and in again there', () => {
    const view = new LanternShadows([lampAt(0), lampAt(20)], OPTIONS);
    const [shadow] = view.shadows;
    const walk = (x: number, seconds: number): void => {
      for (let t = 0; t < seconds; t += 0.05) view.update(new THREE.Vector3(x, 0, 0), 0.05);
    };
    walk(1, 1);
    expect([shadow!.lamp, shadow!.weight, shadow!.carrier.position.x]).toEqual([0, 1, 0]);
    walk(19, 0.2);
    expect(shadow!.lamp).toBe(0);
    expect(shadow!.weight).toBeLessThan(1);
    walk(19, 1);
    expect([shadow!.lamp, shadow!.weight, shadow!.carrier.position.x]).toEqual([1, 1, 20]);
  });

  it('draws the maps in turns, one in each `every` frames', () => {
    const view = new LanternShadows([lampAt(0), lampAt(3), lampAt(6)], { ...OPTIONS, count: 2 });
    const focus = new THREE.Vector3();
    for (let i = 0; i < 40; i++) view.update(focus, 0.05);
    const drawn = [0, 0];
    for (let i = 0; i < 40; i++) {
      for (const s of view.shadows) s.carrier.shadow.needsUpdate = false;
      view.update(focus, 0.05);
      view.shadows.forEach((s, k) => (drawn[k]! += s.carrier.shadow.needsUpdate ? 1 : 0));
    }
    expect(drawn).toEqual([10, 10]);
  });
});
