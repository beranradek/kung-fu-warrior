import * as THREE from 'three/webgpu';

/**
 * Tools for a skinned character that mix clips with procedural motion: clip layers per body part, root motion
 * clean-up, world-space bone turns and two-bone inverse kinematics. All bone turns are applied after the mixer.
 */

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _ab = new THREE.Vector3();
const _ac = new THREE.Vector3();
const _cb = new THREE.Vector3();
const _at = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _parent = new THREE.Quaternion();
const _m3 = new THREE.Matrix3();
const _m4 = new THREE.Matrix4();

export function findBone(root: THREE.Object3D, name: string): THREE.Object3D {
  const bone = root.getObjectByName(name) ?? root.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(name));
  if (!bone) throw new Error(`Bone "${name}" not found`);
  return bone;
}

/** Names of a bone and all bones below it. */
export function boneNamesBelow(bone: THREE.Object3D): Set<string> {
  const names = new Set<string>();
  bone.traverse((o) => names.add(o.name));
  return names;
}

/** Splits a clip in two: tracks of the given bones (`inside`) and all other tracks (`outside`). */
export function splitClip(
  clip: THREE.AnimationClip, bones: ReadonlySet<string>,
): { inside: THREE.AnimationClip; outside: THREE.AnimationClip } {
  const inside: THREE.KeyframeTrack[] = [];
  const outside: THREE.KeyframeTrack[] = [];
  for (const track of clip.tracks) {
    const bone = track.name.slice(0, track.name.lastIndexOf('.'));
    (bones.has(bone) ? inside : outside).push(track);
  }
  return {
    inside: new THREE.AnimationClip(`${clip.name}:inside`, clip.duration, inside),
    outside: new THREE.AnimationClip(`${clip.name}:outside`, clip.duration, outside),
  };
}

/**
 * How to change the path of the root bone of a clip:
 * - `centre`: keep the motion, put its mean horizontal position at the origin (clips that stay in place);
 * - `treadmill`: remove the constant travel from the first to the last key, then centre (walks that move forward);
 * - `start`: move the first key to the origin and keep the rest (lunges, falls).
 * `ground` also moves the root down by the height of the lowest foot, so that a jump stays on the ground:
 * the game moves the character up, the clip only gives the pose.
 * `face` turns the clip about the up axis so that the hips look forward on average (clips made at an angle).
 * With `anchor`, the average is over the half second after it.
 */
export interface RootMotionOptions {
  horizontal: 'centre' | 'treadmill' | 'start';
  /** With `start`: the moment (seconds) at which the root is over the origin, for a clip that is used from its middle. */
  anchor?: number;
  ground?: boolean;
  face?: boolean;
}

/**
 * Returns a copy of the clip with a cleaned root path. `root` is an instance of the character in its rest pose,
 * used to convert between the track space and the world and to measure the feet.
 */
export function cleanRootMotion(
  clip: THREE.AnimationClip, root: THREE.Object3D, rootBone: string, footBones: string[], options: RootMotionOptions,
): THREE.AnimationClip {
  const hips = findBone(root, rootBone);
  const out = clip.clone();
  const track = out.tracks.find((t) => t.name === `${hips.name}.position`);
  if (!track) return out;
  root.updateMatrixWorld(true);
  // Track values are in the space of the parent of the root bone.
  const toWorld = _m3.setFromMatrix4(hips.parent!.matrixWorld).clone();
  const toLocal = _m3.setFromMatrix4(_m4.copy(hips.parent!.matrixWorld).invert()).clone();
  const count = track.times.length;
  const points: THREE.Vector3[] = [];
  for (let i = 0; i < count; i++) points.push(new THREE.Vector3().fromArray(track.values, i * 3).applyMatrix3(toWorld));

  if (options.ground) {
    const feet = footBones.map((n) => findBone(root, n));
    const mixer = new THREE.AnimationMixer(root);
    const action = mixer.clipAction(clip);
    action.play();
    const lift: number[] = [];
    for (let i = 0; i < count; i++) {
      action.time = Math.min(track.times[i]!, clip.duration - 1e-4);
      mixer.update(0);
      root.updateMatrixWorld(true);
      lift.push(Math.min(...feet.map((f) => f.getWorldPosition(_a).y)));
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(root);
    const floor = Math.min(...lift);
    for (let i = 0; i < count; i++) points[i]!.y -= lift[i]! - floor;
  }

  const turnTrack = out.tracks.find((t) => t.name === `${hips.name}.quaternion`);
  if (options.face && turnTrack) {
    // Mean direction of the hips against the rest pose, measured in the world.
    const parentWorld = hips.parent!.getWorldQuaternion(new THREE.Quaternion());
    const restInverse = parentWorld.clone().multiply(hips.quaternion).invert();
    const forward = new THREE.Vector3();
    const sum = new THREE.Vector3();
    const key = new THREE.Quaternion();
    const keys = turnTrack.times.length;
    for (let i = 0; i < keys; i++) {
      // A clip that is used from its middle: only the part that plays counts.
      const time = turnTrack.times[i]!;
      if (options.anchor !== undefined && (time < options.anchor || time > options.anchor + 0.5)) continue;
      key.fromArray(turnTrack.values, i * 4).premultiply(parentWorld).multiply(restInverse);
      sum.add(forward.set(0, 0, 1).applyQuaternion(key).setY(0).normalize());
    }
    const back = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(sum.x, sum.z));
    const local = parentWorld.clone().invert().multiply(back).multiply(parentWorld);
    for (let i = 0; i < keys; i++) key.fromArray(turnTrack.values, i * 4).premultiply(local).toArray(turnTrack.values, i * 4);
    for (const p of points) p.applyQuaternion(back);
  }

  let anchorIndex = 0;
  if (options.anchor !== undefined) while (anchorIndex + 1 < count && track.times[anchorIndex + 1]! <= options.anchor) anchorIndex++;
  const first = points[options.horizontal === 'start' ? anchorIndex : 0]!.clone();
  const last = points[count - 1]!.clone();
  const span = track.times[count - 1]! - track.times[0]! || 1;
  for (let i = 0; i < count; i++) {
    const p = points[i]!;
    if (options.horizontal === 'treadmill') {
      const k = (track.times[i]! - track.times[0]!) / span;
      p.x -= (last.x - first.x) * k;
      p.z -= (last.z - first.z) * k;
    } else if (options.horizontal === 'start') {
      p.x -= first.x;
      p.z -= first.z;
    }
  }
  if (options.horizontal !== 'start') {
    let mx = 0;
    let mz = 0;
    for (const p of points) {
      mx += p.x / count;
      mz += p.z / count;
    }
    for (const p of points) {
      p.x -= mx;
      p.z -= mz;
    }
  }
  for (let i = 0; i < count; i++) points[i]!.applyMatrix3(toLocal).toArray(track.values, i * 3);
  return out;
}

/** Turns a bone by a rotation given in world space. Bones below it follow. */
export function rotateWorld(bone: THREE.Object3D, turn: THREE.Quaternion): void {
  bone.parent!.getWorldQuaternion(_parent);
  // local' = parent^-1 * turn * parent * local
  _q.copy(_parent).invert().multiply(turn).multiply(_parent).multiply(bone.quaternion);
  bone.quaternion.copy(_q);
}

const _turn = new THREE.Quaternion();
const _identity = new THREE.Quaternion();

/** Turns a chain of bones about a world axis. Each bone takes the same share, so the chain bends as a curve. */
export function bendChain(bones: THREE.Object3D[], axis: THREE.Vector3, angle: number): void {
  if (Math.abs(angle) < 1e-4) return;
  _turn.setFromAxisAngle(axis, angle / bones.length);
  for (const bone of bones) rotateWorld(bone, _turn);
}

/**
 * Turns a bone so that the line from it to `child` points along `direction` (world space, unit length).
 * `weight` 0 keeps the pose of the clip, 1 gives the full turn.
 */
export function aimBone(bone: THREE.Object3D, child: THREE.Object3D, direction: THREE.Vector3, weight: number): void {
  if (weight <= 0) return;
  bone.getWorldPosition(_a);
  child.getWorldPosition(_b);
  _ab.subVectors(_b, _a).normalize();
  _turn.setFromUnitVectors(_ab, direction);
  if (weight < 1) _turn.copy(_identity.identity().slerp(_turn, weight));
  rotateWorld(bone, _turn);
}

const angle = (u: THREE.Vector3, v: THREE.Vector3): number =>
  Math.acos(THREE.MathUtils.clamp(u.dot(v) / (u.length() * v.length() || 1), -1, 1));

/** Sine of the bend below which the fallback axis decides about the bend plane. */
const STRAIGHT = 0.04;

/**
 * Two-bone inverse kinematics in world space (leg: thigh, shin, foot). It puts `end` on `target` and keeps the
 * bend plane of the clip. `fallbackAxis` is the bend axis for a straight limb. With `soft`, the limb slows down in this last part of
 * its length and never gets straight; `end` then stays a little short of a far `target`.
 */
export function solveTwoBone(
  upper: THREE.Object3D, lower: THREE.Object3D, end: THREE.Object3D, target: THREE.Vector3, fallbackAxis: THREE.Vector3,
  soft = 0,
): void {
  upper.getWorldPosition(_a);
  lower.getWorldPosition(_b);
  end.getWorldPosition(_c);
  _ab.subVectors(_b, _a);
  _ac.subVectors(_c, _a);
  _cb.subVectors(_b, _c);
  _at.subVectors(target, _a);
  const lab = _ab.length();
  const lcb = _cb.length();
  const full = (lab + lcb) * 0.999;
  let lat = THREE.MathUtils.clamp(_at.length(), 0.01, full);
  if (soft > 0 && _at.length() > full * (1 - soft)) lat = full * (1 - soft * Math.exp((1 - soft - _at.length() / full) / soft));
  // Interior angles now and wanted: at the root joint (between the limb and the line to the end) and at the middle joint.
  const rootNow = angle(_ac, _ab);
  const midNow = angle(_ab.clone().negate(), _cb.clone().negate());
  const rootWanted = Math.acos(THREE.MathUtils.clamp((lcb * lcb - lab * lab - lat * lat) / (-2 * lab * lat), -1, 1));
  const midWanted = Math.acos(THREE.MathUtils.clamp((lat * lat - lab * lab - lcb * lcb) / (-2 * lab * lcb), -1, 1));
  // An almost straight limb has no clear bend plane, and a small change of the clip would turn it to the other side.
  _axis.crossVectors(_ac, _ab).divideScalar(_ac.length() * lab || 1).addScaledVector(fallbackAxis, STRAIGHT).normalize();
  // Middle joint first (a child), then the root joint, which carries the child with it.
  rotateWorld(lower, _turn.setFromAxisAngle(_axis, midWanted - midNow));
  rotateWorld(upper, _turn.setFromAxisAngle(_axis, rootWanted - rootNow));
  // Swing the whole limb so that the end goes to the target.
  end.getWorldPosition(_c);
  _ac.subVectors(_c, _a).normalize();
  _at.normalize();
  rotateWorld(upper, _turn.setFromUnitVectors(_ac, _at));
}
