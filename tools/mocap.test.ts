import { Matrix4, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { bvhPose, CMU_SKELETON, parseBvh, retarget } from './mocap.ts';
import type { Rig, RigBone } from './mocap.ts';

const OFFSETS: [string, string | undefined, number, number, number][] = [
  ['Hips', undefined, 0, 100, 0], ['ToSpine', 'Hips', 0, 5, 0], ['Spine', 'ToSpine', 0, 10, 0], ['Spine1', 'Spine', 0, 10, 0],
  ['Neck', 'Spine1', 0, 20, 0], ['Head', 'Neck', 0, 10, 0],
  ...(['Left', 'Right'] as const).flatMap((side): [string, string | undefined, number, number, number][] => {
    const x = side === 'Left' ? 1 : -1;
    return [
      [`${side}Shoulder`, 'Spine1', 5 * x, 15, 0], [`${side}Arm`, `${side}Shoulder`, 15 * x, 0, 0],
      [`${side}ForeArm`, `${side}Arm`, 0, -28, 0],
      [`${side}Hand`, `${side}ForeArm`, 0, -26, 0], [`${side}UpLeg`, 'Hips', 10 * x, 0, 0], [`${side}Leg`, `${side}UpLeg`, 0, -45, 0],
      [`${side}Foot`, `${side}Leg`, 0, -45, 0], [`${side}ToeBase`, `${side}Foot`, 0, -5, 12],
    ];
  }),
];

/** A person of 23 joints with the arms down. Each frame gives turns (Z, X, Y in degrees) of some joints and the place of the hips. */
function person(frames: { hips?: [number, number, number]; turns?: Record<string, [number, number, number]> }[]): string {
  const names: string[] = [];
  const write = (name: string): string => {
    names.push(name);
    const [, parent, x, y, z] = OFFSETS.find(([n]) => n === name)!;
    const children = OFFSETS.filter(([, p]) => p === name).map(([n]) => write(n));
    const channels = parent ? '3 Zrotation Xrotation Yrotation' : '6 Xposition Yposition Zposition Zrotation Xrotation Yrotation';
    const end = children.length === 0 ? 'End Site\n{\nOFFSET 0 -10 0\n}\n' : '';
    return `${parent ? 'JOINT' : 'ROOT'} ${name}\n{\nOFFSET ${x} ${y} ${z}\nCHANNELS ${channels}\n${children.join('')}${end}}\n`;
  };
  const tree = write('Hips');
  const rows = frames.map(({ hips = [0, 100, 0], turns = {} }) => [...hips, ...names.flatMap((n) => turns[n] ?? [0, 0, 0])].join(' '));
  return `HIERARCHY\r\n${tree}MOTION\nFrames: ${rows.length}\nFrame Time: 0.1\n${rows.join('\n')}\n`;
}

/** Rig of half the size with the arms straight out to the sides (a T pose) and the names of the game. */
function rig(space = new Matrix4()): Rig {
  const names: Record<string, string> = { ToSpine: 'Spine', Spine: 'Spine1', Spine1: 'Spine2' };
  const own = (name: string): string => names[name] ?? name;
  const bones: RigBone[] = [];
  const add = (name: string, parent: string | undefined, x: number, y: number, z: number): void => {
    const from = bones.find((b) => b.name === parent)?.position ?? new Vector3();
    bones.push({ name, parent, position: new Vector3(x, y, z).multiplyScalar(0.005).add(from), rotation: new Quaternion() });
  };
  for (const [name, parent, x, y, z] of OFFSETS) {
    const out = /ForeArm|Hand/.test(name) ? [(name.startsWith('Left') ? 1 : -1) * -y, 0, 0] as const : [x, y, z] as const;
    add(own(name), parent && own(parent), ...out);
    if (name.endsWith('Hand')) add(`${name}Middle4`, name, name.startsWith('Left') ? 10 : -10, 0, 0);
  }
  return { bones, space };
}

/** World places of the bones of the rig in one frame of a motion. */
function places(r: Rig, motion: ReturnType<typeof retarget>, frame: number): Map<string, Vector3> {
  const world = new Map<string, Matrix4>();
  for (const bone of r.bones) {
    const parent = bone.parent === undefined ? r.space : world.get(bone.parent)!;
    const from = r.bones.find((b) => b.name === bone.parent);
    const offset = from ? bone.position.clone().sub(from.position) : motion.hips[frame]!;
    const turn = motion.rotations.get(bone.name)?.[frame] ?? new Quaternion();
    world.set(bone.name, parent.clone().multiply(new Matrix4().compose(offset, turn, new Vector3(1, 1, 1))));
  }
  return new Map([...world].map(([name, m]) => [name, new Vector3().setFromMatrixPosition(m)]));
}

const standing = parseBvh(person([{}]));

describe('Motion capture', () => {
  it('reads the joints, the channels and the frames of a BVH file', () => {
    const bvh = parseBvh(person([{}, { hips: [5, 90, 0], turns: { LeftArm: [90, 0, 0] } }]));
    expect(bvh.joints.length).toBe(22);
    expect(bvh.frameTime).toBe(0.1);
    const pose = bvhPose(bvh, 1);
    expect(pose.position.get('LeftHand')!.x).toBeCloseTo(5 + 20 + 54);
    expect(() => parseBvh(person([{}]).replace('Frames: 1', 'Frames: 2'))).toThrow('Not a complete BVH file');
  });

  it('takes the arms of a T pose down when the person stands', () => {
    const r = rig();
    const at = places(r, retarget(parseBvh(person([{}, {}])), standing, r), 1);
    const hand = at.get('LeftHand')!.sub(at.get('LeftArm')!);
    expect(hand.x).toBeCloseTo(0);
    expect(hand.y).toBeCloseTo(-0.27);
  });

  it('gives the same pose in a rig whose armature has a turn', () => {
    const clip = parseBvh(person([{}, { turns: { RightUpLeg: [0, -90, 0], Hips: [0, 0, 30] } }]));
    const straight = rig();
    const turned = rig(new Matrix4().makeRotationX(Math.PI / 2));
    const a = places(straight, retarget(clip, standing, straight), 1);
    const b = places(turned, retarget(clip, standing, turned), 1);
    for (const [name, place] of a) expect(place.distanceTo(b.get(name)!), name).toBeLessThan(1e-6);
  });

  it('turns a strike to the front and scales the way of the hips', () => {
    const r = rig();
    // The person looks to the side (90 degrees) and kicks to the front; the hips go 20 units along the kick.
    const clip = parseBvh(person([
      { turns: { Hips: [0, 0, 90] } }, { hips: [20, 100, 0], turns: { Hips: [0, 0, 90], RightUpLeg: [0, -90, 0] } },
    ]));
    const motion = retarget(clip, standing, r, { aim: { joint: 'RightFoot', time: 0.1 } });
    const at = places(r, motion, 1);
    const foot = at.get('RightFoot')!.clone().sub(at.get('Hips')!);
    expect(foot.x).toBeCloseTo(0, 1);
    expect(foot.z).toBeGreaterThan(0.4);
    expect(Math.hypot(motion.hips[1]!.x, motion.hips[1]!.z)).toBeCloseTo(0.1);
  });

  it('ends a loop in its first pose', () => {
    const r = rig();
    const clip = parseBvh(person(Array.from({ length: 11 }, (_, i) => ({ hips: [i, 100, 0], turns: { Head: [0, i * 4, 0] } }))));
    const motion = retarget(clip, standing, r, { loop: 0.4 });
    expect(motion.hips.at(-1)!.distanceTo(motion.hips[0]!)).toBeCloseTo(0);
    expect(motion.rotations.get('Head')!.at(-1)!.angleTo(motion.rotations.get('Head')![0]!)).toBeCloseTo(0);
    expect(motion.rotations.get('Head')![6]!.angleTo(motion.rotations.get('Head')![0]!)).toBeGreaterThan(0.3);
  });

  it('ends at the place of the character when the person gets up', () => {
    const r = rig();
    const clip = parseBvh(person([
      { hips: [-80, 20, 30], turns: { Hips: [0, -90, 0] } }, { hips: [10, 100, 5], turns: { Hips: [0, 0, 60] } },
    ]));
    const at = places(r, retarget(clip, standing, r, { toEnd: true }), 1);
    const hips = at.get('Hips')!;
    const across = at.get('LeftArm')!.clone().sub(at.get('RightArm')!);
    expect([hips.x, hips.z].map((v) => Math.abs(v) < 1e-6)).toEqual([true, true]);
    expect(across.z).toBeCloseTo(0);
    expect(across.x).toBeGreaterThan(0);
  });

  it('turns the whole body on one foot, with no turn at the time of the strike', () => {
    const r = rig();
    const clip = parseBvh(person([{}, {}, {}, {}, {}]));
    const spin = { joint: 'RightFoot', from: 0, to: 0.4, degrees: -360 };
    const motion = retarget(clip, standing, r, { aim: { joint: 'LeftFoot', time: 0.2 }, spin });
    const still = retarget(clip, standing, r, { aim: { joint: 'LeftFoot', time: 0.2 } });
    const [start, strike] = [places(r, motion, 1), places(r, motion, 2)];
    expect(start.get('RightFoot')!.distanceTo(strike.get('RightFoot')!)).toBeCloseTo(0);
    expect(start.get('LeftFoot')!.distanceTo(strike.get('LeftFoot')!)).toBeGreaterThan(0.1);
    expect(strike.get('LeftHand')!.distanceTo(places(r, still, 2).get('LeftHand')!)).toBeCloseTo(0);
    // After the full turn the body is where it began.
    expect(places(r, motion, 4).get('LeftHand')!.distanceTo(places(r, motion, 0).get('LeftHand')!)).toBeCloseTo(0);
  });

  it('reads the CMU skeleton: other names, and a calibration pose with the hips at height 0', () => {
    const names: [RegExp, string][] = [[/ToSpine/g, 'LowerBack']];
    const cmu = (text: string): string => names.reduce((t, [from, to]) => t.replace(from, to), text)
      .replace(/(JOINT (Left|Right)Hand\n\{\nOFFSET [^\n]*\n[^\n]*\n)End Site\n\{\nOFFSET 0 -10 0\n\}\n/g,
        '$1JOINT $2HandIndex1\n{\nOFFSET 0 -10 0\nCHANNELS 3 Zrotation Xrotation Yrotation\nEnd Site\n{\nOFFSET 0 -2 0\n}\n}\n');
    // The two new joints take three numbers each; all joints stand still.
    const frame = (y: number): string => ['0', String(y), '0', ...Array.from({ length: 24 * 3 }, () => '0')].join(' ');
    const file = cmu(person([{}])).replace(/Frames: 1\nFrame Time: 0.1\n.*/s, `Frames: 2\nFrame Time: 0.1\n${frame(0)}\n${frame(95)}\n`);
    const r = rig();
    const clip = parseBvh(file);
    const at = places(r, retarget(clip, clip, r, {}, CMU_SKELETON), 1);
    // Calibration: 95 units from the hips to the toes. The rig stands with its hips at their own height.
    expect(at.get('Hips')!.y).toBeCloseTo(r.bones.find((b) => b.name === 'Hips')!.position.y);
  });
});
