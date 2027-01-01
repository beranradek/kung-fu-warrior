import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { approach, closeLoop, PoseBlend, SteadySlerp } from './poseBlend.ts';

const UP = new THREE.Vector3(0, 1, 0);
const turned = (angle: number): THREE.Quaternion => new THREE.Quaternion().setFromAxisAngle(UP, angle);

describe('PoseBlend', () => {
  const DT = 1 / 240;

  /** Shows `pose(t)` for some time; gives the largest turn between two pictures. */
  function play(blend: PoseBlend, o: THREE.Object3D, seconds: number, pose: (t: number) => number): number {
    let largest = 0;
    const before = o.quaternion.clone();
    for (let t = DT; t <= seconds; t += DT) {
      blend.restore();
      o.quaternion.copy(turned(pose(t)));
      blend.apply(DT);
      largest = Math.max(largest, before.angleTo(o.quaternion));
      before.copy(o.quaternion);
    }
    return largest;
  }

  it('goes to a new motion without a jump and reaches it in time', () => {
    const o = new THREE.Object3D();
    const blend = new PoseBlend([o]);
    play(blend, o, 0.1, () => 0);
    blend.start(0.1);
    expect(play(blend, o, 0.12, () => 2)).toBeLessThan(0.13);
    expect(o.quaternion.angleTo(turned(2))).toBeCloseTo(0);
  });

  it('does not jump when the motion changes again in the middle of a change', () => {
    const o = new THREE.Object3D();
    const blend = new PoseBlend([o]);
    play(blend, o, 0.1, () => 0);
    blend.start(0.1);
    play(blend, o, 0.05, () => 2);
    blend.start(0.1);
    expect(play(blend, o, 0.12, () => -1)).toBeLessThan(0.16);
    expect(o.quaternion.angleTo(turned(-1))).toBeCloseTo(0);
  });

  it('takes the new pose at once after a reset', () => {
    const o = new THREE.Object3D();
    const blend = new PoseBlend([o]);
    play(blend, o, 0.1, () => 0);
    blend.reset();
    blend.start(0.1);
    play(blend, o, DT, () => 2);
    expect(o.quaternion.angleTo(turned(2))).toBeCloseTo(0);
  });

  it('gives the pose without the blend back', () => {
    const o = new THREE.Object3D();
    const blend = new PoseBlend([o]);
    play(blend, o, 0.1, () => 0);
    blend.start(0.1);
    play(blend, o, 0.03, () => 2);
    blend.restore();
    expect(o.quaternion.angleTo(turned(2))).toBeCloseTo(0);
  });
});

describe('SteadySlerp', () => {
  it('keeps its side when the two rotations get more than half a turn apart', () => {
    const mix = new SteadySlerp();
    const out = new THREE.Quaternion();
    const last = new THREE.Quaternion();
    let largest = 0;
    for (let i = 0; i <= 100; i++) {
      mix.mix(turned(0), turned(2.6 + i * 0.01), 0.5, out);
      if (i > 0) largest = Math.max(largest, last.angleTo(out));
      last.copy(out);
    }
    expect(largest).toBeLessThan(0.01);
  });

  it('gives the two ends exactly', () => {
    const mix = new SteadySlerp();
    const out = new THREE.Quaternion();
    mix.mix(turned(0.3), turned(1.2), 0, out);
    expect(out.angleTo(turned(0.3))).toBeCloseTo(0);
    mix.mix(turned(0.3), turned(1.2), 1, out);
    expect(out.angleTo(turned(1.2))).toBeCloseTo(0);
  });
});

describe('closeLoop', () => {
  it('ends a loop at its first pose and keeps the start and the source', () => {
    const q = [0, 0.4, 0.8, 0.6].flatMap((a) => turned(a).toArray());
    const clip = new THREE.AnimationClip('walk', 3, [
      new THREE.VectorKeyframeTrack('Hips.position', [0, 1, 2, 3], [0, 1, 0, 0, 1.2, 0, 0, 1.1, 0, 0.3, 1.3, 0]),
      new THREE.QuaternionKeyframeTrack('Hips.quaternion', [0, 1, 2, 3], q),
    ]);
    const [place, turn] = closeLoop(clip).tracks;
    expect([...place!.values.slice(9)].map((v) => Math.round(v * 1e5) / 1e5)).toEqual([0, 1, 0]);
    expect(place!.values[4]).toBeCloseTo(1.2);
    expect(new THREE.Quaternion().fromArray(turn!.values, 12).angleTo(turned(0))).toBeCloseTo(0, 3);
    expect(new THREE.Quaternion().fromArray(turn!.values, 4).angleTo(turned(0.4))).toBeCloseTo(0, 3);
    expect(clip.tracks[0]!.values[9]).toBeCloseTo(0.3);
  });
});

it('approach gives the same motion at each frame rate', () => {
  const run = (dt: number): number => {
    let v = 0;
    for (let i = 0; i < Math.round(0.2 / dt); i++) v += (1 - v) * approach(dt, 12);
    return v;
  };
  expect(run(1 / 20)).toBeCloseTo(run(1 / 120), 5);
});
