import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { Animator, loadCharacter } from './character.ts';
import type { CharacterTemplate, ClipName } from './character.ts';

const DT = 1 / 240;

/** One bone that each clip moves along x: a still pose, a far still pose, and a walk whose last pose is not its first one. */
function template(): CharacterTemplate {
  const clip = (name: string, from: number, to: number): THREE.AnimationClip => (
    new THREE.AnimationClip(name, 1, [new THREE.VectorKeyframeTrack('bone.position', [0, 1], [from, 0, 0, to, 0, 0])])
  );
  return {
    def: { id: 'test', source: 'procedural' } as CharacterTemplate['def'],
    clips: { idle: clip('idle', 0, 0), attack: clip('attack', 1, 2), walk: clip('walk', 0, 0.5) },
    instantiate: () => {
      const root = new THREE.Object3D();
      const bone = new THREE.Bone();
      bone.name = 'bone';
      root.add(bone);
      return root;
    },
  };
}

describe('Animator', () => {
  it('changes its clip without a jump, also in the middle of a change and for a clip that starts again', () => {
    const animator = new Animator(template());
    const bone = animator.root.getObjectByName('bone')!;
    const play: Record<number, ClipName> = { 0: 'idle', 60: 'attack', 75: 'walk', 90: 'attack', 110: 'attack', 125: 'idle', 700: 'walk' };
    let last = 0;
    let largest = 0;
    for (let i = 0; i < 1000; i++) {
      const name = play[i];
      if (name) animator.play(name, 0.1, true);
      animator.update(DT);
      largest = Math.max(largest, Math.abs(bone.position.x - last));
      last = bone.position.x;
    }
    expect(largest).toBeGreaterThan(0.01);
    expect(largest).toBeLessThan(0.15);
  });

  it('does not change the clips of the template: others clean the root motion of the raw clips', async () => {
    const t = template();
    const before = [...t.clips.walk!.tracks[0]!.values];
    new Animator(t);
    expect([...t.clips.walk!.tracks[0]!.values]).toEqual(before);
    expect((await loadCharacter({ id: 'd', source: 'procedural', palette: {} } as never)).clips.walk).toBeDefined();
  });
});
