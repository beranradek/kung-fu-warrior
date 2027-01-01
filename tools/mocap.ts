/**
 * Motion capture for the characters of the game: reads a BVH file and fits its motion to a rig with `mixamorig:` bones.
 * Pure functions, no files. `tools/assets.ts` puts the result into the runtime models (`mocap` of an asset entry).
 *
 * The zero pose of a BVH file has no meaning (in the ACCAD files all bones point along X), so the two skeletons are compared
 * in a pose that they have in common: a person who stands (`calibration`) and the bind pose of the rig.
 */
import { Matrix4, Quaternion, Vector3 } from 'three';

export interface BvhJoint {
  name: string;
  parent: number;
  offset: Vector3;
  /** Channel names in the order of the values. */
  channels: string[];
  /** End of the last bone of a chain. */
  end?: Vector3;
}

export interface Bvh {
  joints: BvhJoint[];
  frameTime: number;
  frames: number[][];
}

export function parseBvh(text: string): Bvh {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const joints: BvhJoint[] = [];
  const stack: number[] = [];
  let inEnd = false;
  let i = 0;
  for (; i < lines.length && lines[i] !== 'MOTION'; i++) {
    const [word, ...rest] = lines[i]!.split(/\s+/);
    const joint = joints[stack.at(-1) ?? -1];
    if (word === 'ROOT' || word === 'JOINT') {
      joints.push({ name: rest[0]!, parent: stack.at(-1) ?? -1, offset: new Vector3(), channels: [] });
      stack.push(joints.length - 1);
    } else if (word === 'End') inEnd = true;
    else if (word === '}') {
      if (inEnd) inEnd = false;
      else stack.pop();
    } else if (word === 'OFFSET' && joint) {
      const offset = new Vector3(Number(rest[0]), Number(rest[1]), Number(rest[2]));
      if (inEnd) joint.end = offset;
      else joint.offset = offset;
    } else if (word === 'CHANNELS' && joint) joint.channels = rest.slice(1);
  }
  const count = Number(/Frames:\s*(\d+)/.exec(lines[i + 1] ?? '')?.[1]);
  const frameTime = Number(/Frame Time:\s*([\d.]+)/.exec(lines[i + 2] ?? '')?.[1]);
  const frames = lines.slice(i + 3, i + 3 + count).map((line) => line.split(/\s+/).map(Number));
  const width = joints.reduce((sum, joint) => sum + joint.channels.length, 0);
  if (!(frameTime > 0) || frames.length !== count || frames.some((f) => f.length !== width || f.some(Number.isNaN))) {
    throw new Error(`Not a complete BVH file: ${frames.length} of ${count} frames, ${width} channels`);
  }
  return { joints, frameTime, frames };
}

interface Pose {
  position: Map<string, Vector3>;
  rotation: Map<string, Quaternion>;
}

const AXES: Record<string, Vector3> = { X: new Vector3(1, 0, 0), Y: new Vector3(0, 1, 0), Z: new Vector3(0, 0, 1) };
const RAD = Math.PI / 180;

/** Place and rotation of all joints in world space. The end of a chain has the name `<joint>_End`. */
export function bvhPose(bvh: Bvh, frame: number): Pose {
  const values = bvh.frames[Math.min(bvh.frames.length - 1, Math.max(0, frame))]!;
  const pose: Pose = { position: new Map(), rotation: new Map() };
  let at = 0;
  for (const joint of bvh.joints) {
    const place = joint.offset.clone();
    const turn = new Quaternion();
    for (const channel of joint.channels) {
      const value = values[at++]!;
      const axis = channel[0]!;
      if (channel.endsWith('position')) place[axis.toLowerCase() as 'x' | 'y' | 'z'] = value;
      else turn.multiply(new Quaternion().setFromAxisAngle(AXES[axis]!, value * RAD));
    }
    const parent = bvh.joints[joint.parent]?.name;
    const parentTurn = parent === undefined ? new Quaternion() : pose.rotation.get(parent)!;
    const world = parentTurn.clone().multiply(turn);
    place.applyQuaternion(parentTurn);
    if (parent !== undefined) place.add(pose.position.get(parent)!);
    pose.position.set(joint.name, place);
    pose.rotation.set(joint.name, world);
    if (joint.end) pose.position.set(`${joint.name}_End`, joint.end.clone().applyQuaternion(world).add(place));
  }
  return pose;
}

export interface RigBone {
  name: string;
  /** Name of the parent bone in the list, or undefined for the first bone. */
  parent: string | undefined;
  /** Place and rotation in world space in the bind pose (metres, the character looks along +Z). */
  position: Vector3;
  rotation: Quaternion;
}

/** The rig of the game, parents before children. `space` is the frame that the values of the first bone are in. */
export interface Rig {
  bones: RigBone[];
  space: Matrix4;
}

/** Joints of a skeleton that the fit needs by name, and the joint of each bone of the rig. */
export interface Skeleton {
  bones: Record<string, { joint: string; along?: [string, string] }>;
  /** The calibration pose is not at its real height: the height of the hips is their distance to this joint. */
  ground?: string;
}

/**
 * Bone of the rig -> joint of the ACCAD skeleton. With `along` (child bone, child joint) the bone takes the direction of the
 * joint in the calibration pose: the arms of the rig are away from the body, the person has them down.
 */
const bonesOf = (spine: [string, string, string], handEnd: string): Skeleton['bones'] => ({
  Hips: { joint: 'Hips' },
  Spine: { joint: spine[0] },
  Spine1: { joint: spine[1] },
  Spine2: { joint: spine[2] },
  Neck: { joint: 'Neck' },
  Head: { joint: 'Head' },
  ...Object.fromEntries(['Left', 'Right'].flatMap((side) => [
    [`${side}Shoulder`, { joint: `${side}Shoulder` }],
    [`${side}Arm`, { joint: `${side}Arm`, along: [`${side}ForeArm`, `${side}ForeArm`] }],
    [`${side}ForeArm`, { joint: `${side}ForeArm`, along: [`${side}Hand`, `${side}Hand`] }],
    [`${side}Hand`, { joint: `${side}Hand`, along: [`${side}HandMiddle4`, `${side}${handEnd}`] }],
    [`${side}UpLeg`, { joint: `${side}UpLeg`, along: [`${side}Leg`, `${side}Leg`] }],
    [`${side}Leg`, { joint: `${side}Leg`, along: [`${side}Foot`, `${side}Foot`] }],
    [`${side}Foot`, { joint: `${side}Foot` }],
    [`${side}ToeBase`, { joint: `${side}ToeBase` }],
  ] as [string, { joint: string; along?: [string, string] }][])),
});
export const ACCAD_SKELETON: Skeleton = { bones: bonesOf(['ToSpine', 'Spine', 'Spine1'], 'Hand_End') };
/** CMU files (BVH of B. Hahne): the first picture of each file is the calibration pose, with the hips at height 0. */
export const CMU_SKELETON: Skeleton = { bones: bonesOf(['LowerBack', 'Spine', 'Spine1'], 'HandIndex1'), ground: 'LeftToeBase' };

const UP = new Vector3(0, 1, 0);

/** Turn about the up axis that makes a person look along +Z. The line between the two joints goes from right to left. */
function toFront(pose: Pose, right: string, left: string): Quaternion {
  const across = pose.position.get(left)!.clone().sub(pose.position.get(right)!);
  return new Quaternion().setFromAxisAngle(UP, Math.atan2(across.z, across.x));
}

export interface MotionOptions {
  /** Part of the file, in seconds. */
  from?: number;
  to?: number;
  /** The clip repeats: over this time (seconds) before its end the pose goes back to the first pose. */
  loop?: number;
  /** Joint that hits and the moment (seconds from the start of the clip): the strike goes along +Z. */
  aim?: { joint: string; time: number };
  /**
   * The body goes this far along +Z (metres) until the strike of `aim`, and comes back after it.
   * Negative: a long kick then ends at the target and not behind it.
   */
  shift?: number;
  /** Without `aim` the chest looks along +Z in the first pose; this turns the clip more (degrees, positive = to the left). */
  turn?: number;
  /** The clip ends at the place of the character, with the chest along +Z (a person who gets up). */
  toEnd?: boolean;
  /**
   * The whole body turns on the foot `joint` by `degrees` between the two times (seconds from the start of the clip).
   * At the time of `aim` the turn is zero.
   */
  spin?: { joint: string; from: number; to: number; degrees: number };
}

export interface Motion {
  times: number[];
  /** Rotation of each bone against its parent, one per time. */
  rotations: Map<string, Quaternion[]>;
  /** Place of the hips, one per time. The clip starts at the place of the character. */
  hips: Vector3[];
}

/** Fits a part of a BVH file to the rig. */
export function retarget(bvh: Bvh, calibration: Bvh, rig: Rig, options: MotionOptions = {}, skeleton = ACCAD_SKELETON): Motion {
  const standing = bvhPose(calibration, 0);
  const front = toFront(standing, 'RightUpLeg', 'LeftUpLeg');
  const bind = new Map(rig.bones.map((bone) => [bone.name, bone]));
  const direction = (from: Vector3, to: Vector3): Vector3 => to.clone().sub(from).normalize();

  // For each bone: rotation in the calibration pose of the person, moved into the frame of the rig.
  const start = new Map<string, Quaternion>();
  for (const [name, { along }] of Object.entries(skeleton.bones)) {
    const bone = bind.get(name);
    if (!bone) throw new Error(`The rig has no bone "${name}"`);
    const rest = bone.rotation.clone();
    if (along) {
      const own = direction(bone.position, bind.get(along[0])!.position);
      const { joint } = skeleton.bones[name]!;
      const wanted = direction(standing.position.get(joint)!, standing.position.get(along[1])!).applyQuaternion(front);
      rest.premultiply(new Quaternion().setFromUnitVectors(own, wanted));
    }
    start.set(name, rest);
  }

  const first = Math.round((options.from ?? 0) / bvh.frameTime);
  const last = Math.min(bvh.frames.length - 1, options.to === undefined ? Infinity : Math.round(options.to / bvh.frameTime));
  if (last <= first) throw new Error('The part of the clip is empty');
  const firstPose = bvhPose(bvh, first);
  // The clip is at the place of the character in this pose.
  const anchor = options.toEnd ? bvhPose(bvh, last) : firstPose;
  const turn = toFront(anchor, 'RightArm', 'LeftArm');
  if (options.aim) {
    const pose = bvhPose(bvh, first + Math.round(options.aim.time / bvh.frameTime));
    const way = pose.position.get(options.aim.joint)!.clone().sub(pose.position.get('Hips')!);
    turn.setFromAxisAngle(UP, -Math.atan2(way.x, way.z));
  } else turn.premultiply(new Quaternion().setFromAxisAngle(UP, (options.turn ?? 0) * RAD));

  const hipsRest = bind.get('Hips')!.position;
  const hipsHeight = standing.position.get('Hips')!.y - (skeleton.ground ? standing.position.get(skeleton.ground)!.y : 0);
  const scale = hipsRest.y / hipsHeight;
  const toSpace = rig.space.clone().invert();
  const spaceTurn = new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(rig.space));
  const motion: Motion = { times: [], rotations: new Map(), hips: [] };
  const spinAt = (time: number): number => {
    const { from, to, degrees } = options.spin!;
    return Math.min(1, Math.max(0, (time - from) / (to - from))) * degrees * RAD;
  };
  for (let frame = first; frame <= last; frame++) {
    const pose = bvhPose(bvh, frame);
    const spin = new Quaternion();
    if (options.spin) {
      const angle = spinAt((frame - first) * bvh.frameTime) - spinAt(options.aim?.time ?? 0);
      spin.setFromAxisAngle(UP, angle);
    }
    motion.times.push((frame - first) * bvh.frameTime);
    const world = new Map<string, Quaternion>();
    for (const bone of rig.bones) {
      const parent = bone.parent === undefined ? spaceTurn : world.get(bone.parent)!;
      const source = skeleton.bones[bone.name];
      if (!source) {
        // A bone without a joint (ends of chains) keeps its bind pose against its parent.
        const own = bone.parent === undefined ? new Quaternion() : bind.get(bone.parent)!.rotation;
        world.set(bone.name, parent.clone().multiply(own.clone().invert()).multiply(bone.rotation));
        continue;
      }
      // Turn of the joint since the calibration pose, seen in the world of the clip.
      const change = pose.rotation.get(source.joint)!.clone().multiply(standing.rotation.get(source.joint)!.clone().invert());
      const q = spin.clone().multiply(turn).multiply(change).multiply(front.clone().invert()).multiply(start.get(bone.name)!).normalize();
      world.set(bone.name, q);
      const local = parent.clone().invert().multiply(q).normalize();
      const track = motion.rotations.get(bone.name) ?? [];
      const before = track.at(-1);
      if (before && before.dot(local) < 0) local.set(-local.x, -local.y, -local.z, -local.w);
      track.push(local);
      motion.rotations.set(bone.name, track);
    }
    const place = (joint: string): Vector3 =>
      pose.position.get(joint)!.clone().sub(anchor.position.get('Hips')!).applyQuaternion(turn).multiplyScalar(scale);
    const way = place('Hips');
    if (options.spin) {
      const foot = place(options.spin.joint);
      way.sub(foot).applyQuaternion(spin).add(foot);
    }
    if (options.aim && options.shift) {
      const time = (frame - first) * bvh.frameTime;
      const strike = options.aim.time;
      const end = (last - first) * bvh.frameTime;
      const k = time < strike ? time / strike : (end - time) / (end - strike);
      way.z += options.shift * k * k * (3 - 2 * k);
    }
    const height = (pose.position.get('Hips')!.y - hipsHeight) * scale;
    motion.hips.push(new Vector3(hipsRest.x + way.x, hipsRest.y + height, hipsRest.z + way.z).applyMatrix4(toSpace));
  }
  if (options.loop) closeLoop(motion, options.loop);
  return motion;
}

/** Blends the end of the clip into its first pose, so that it repeats without a jump. */
function closeLoop(motion: Motion, seconds: number): void {
  const end = motion.times.at(-1)!;
  motion.times.forEach((time, i) => {
    const k = Math.min(1, Math.max(0, 1 - (end - time) / seconds));
    const weight = k * k * (3 - 2 * k);
    if (weight === 0) return;
    for (const track of motion.rotations.values()) track[i]!.slerp(track[0]!, weight);
    motion.hips[i]!.lerp(motion.hips[0]!, weight);
  });
}
