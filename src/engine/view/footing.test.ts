import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { Footing } from './footing.ts';
import type { GroundProbe } from './footing.ts';

/** A body with two straight legs of 0.9 m: hips at 1 m, feet 0.1 m above the ground, 0.2 m to the left and to the right. */
function body(): { root: THREE.Object3D; hips: THREE.Object3D; feet: THREE.Object3D[]; footing: Footing } {
  const root = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = 1;
  root.add(hips);
  const legs = [-0.2, 0.2].map((x) => {
    const thigh = new THREE.Group();
    thigh.position.x = x;
    const shin = new THREE.Group();
    // A small bend to the front, as in a clip: the knee has a side to bend to.
    shin.position.set(0, -0.45, 0.02);
    const foot = new THREE.Group();
    foot.position.set(0, -0.45, -0.02);
    hips.add(thigh.add(shin.add(foot)));
    return { thigh, shin, foot };
  });
  return { root, hips, feet: legs.map((l) => l.foot), footing: new Footing(root, hips, legs) };
}

const height = (o: THREE.Object3D): number => o.getWorldPosition(new THREE.Vector3()).y;
/** A step of 0.2 m: the ground is higher at the right side (x > 0). */
const step: GroundProbe = (x, _z, out) => {
  out.y = x > 0 ? 0.2 : 0;
  out.gx = 0;
  out.gz = 0;
  return true;
};

describe('Footing', () => {
  it('leaves a character on level ground as it is', () => {
    const b = body();
    b.footing.apply({ base: 0, probe: (_x, _z, out) => ((out.y = 0), (out.gx = 0), (out.gz = 0), true), weight: 1, lean: 0, dt: 1 / 60 });
    b.root.updateMatrixWorld(true);
    expect(height(b.hips)).toBeCloseTo(1, 3);
    expect(height(b.feet[0]!)).toBeCloseTo(0.1, 3);
  });

  it('puts one foot on a step and bends its knee; the hips stay over the lower foot', () => {
    const b = body();
    b.footing.apply({ base: 0, probe: step, weight: 1, lean: 0, dt: 1 / 60 });
    b.root.updateMatrixWorld(true);
    expect(height(b.feet[0]!)).toBeCloseTo(0.1, 2);
    expect(height(b.feet[1]!)).toBeCloseTo(0.3, 2);
    expect(height(b.hips)).toBeCloseTo(1, 2);
  });

  it('lowers the hips when the two feet stand lower, and does nothing with weight 0', () => {
    const low: GroundProbe = (_x, _z, out) => ((out.y = -0.15), (out.gx = 0), (out.gz = 0), true);
    const b = body();
    b.footing.apply({ base: 0, probe: low, weight: 1, lean: 0, dt: 1 / 60 });
    b.root.updateMatrixWorld(true);
    expect(height(b.hips)).toBeCloseTo(0.85, 2);
    expect(height(b.feet[0]!)).toBeCloseTo(-0.05, 2);

    const air = body();
    air.footing.apply({ base: 0, probe: low, weight: 0, lean: 0, dt: 1 / 60 });
    air.root.updateMatrixWorld(true);
    expect(height(air.hips)).toBeCloseTo(1, 3);
  });
});
