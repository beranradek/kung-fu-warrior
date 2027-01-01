import * as THREE from 'three/webgpu';
import { findBone, Ragdoll } from '../../engine/view/index.ts';
import type { Animator, Cast, CharacterTemplate, ClipName, RigBones } from '../../engine/view/index.ts';
import { TICK_DT } from '../../engine/sim/index.ts';
import { Tuning } from '../sim/index.ts';

/** Speed of the feet away from the sweep, and upward (metres per second). The chest goes the other way by `REST` of it. */
const FEET_SPEED = 2.6;
const FEET_LIFT = 0.9;
const REST = -0.5;
const ANKLE = 0.15;
/** Time from the pose on the ground into the clip (seconds). */
const INTO_CLIP = 0.38;
/** Front of the body up or down by this part: it lies on the back or on the belly, else on the side. */
const FLAT = 0.6;
/** Parts of the time of the get-up in which the body moves to the place of the enemy in the game, and turns to its direction. */
const MOVE: [number, number] = [0.12, 0.85];
const TURN: [number, number] = [0.4, 1];

/** First pose of a get-up clip, in the frame of the character: direction from the hips to the neck, and place of the hips. */
interface FirstPose { axis: number; x: number; z: number; /** The side that is down: 1 = left. */ side: 1 | -1 }
const firstPoses = new WeakMap<THREE.AnimationClip, FirstPose>();

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const ramp = (u: number, [from, to]: [number, number]): number => {
  const k = clamp01((u - from) / (to - from));
  return k * k * (3 - 2 * k);
};

/** How a body lies, from four places of it in the world. */
interface Lie { axis: number; x: number; z: number; front: number; side: 1 | -1 }

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _hips = new THREE.Vector3();
const _up = new THREE.Vector3();

function lieOf(root: THREE.Object3D, rig: RigBones): Lie {
  root.updateMatrixWorld(true);
  const at = (name: string, out: THREE.Vector3): THREE.Vector3 => findBone(root, name).getWorldPosition(out);
  at(rig.hips, _hips);
  at(rig.neck, _up).sub(_hips).normalize();
  // From the right hip to the left one.
  const across = at(rig.legs[0]![0], _a).sub(at(rig.legs[1]![0], _b)).normalize();
  const front = across.x * _up.z * -1 + across.z * _up.x;
  return { axis: Math.atan2(_up.x, _up.z), x: _hips.x, z: _hips.z, front, side: across.y < 0 ? 1 : -1 };
}

function firstPoseOf(template: CharacterTemplate, clip: THREE.AnimationClip, start: number, rig: RigBones): FirstPose {
  let pose = firstPoses.get(clip);
  if (!pose) {
    const probe = template.instantiate();
    const mixer = new THREE.AnimationMixer(probe);
    mixer.clipAction(clip).play();
    mixer.setTime(start);
    pose = lieOf(probe, rig);
    mixer.stopAllAction();
    mixer.uncacheRoot(probe);
    firstPoses.set(clip, pose);
  }
  return pose;
}

/**
 * An enemy whose legs a sweep took away: a fall without muscles, a time on the ground, then a clip that gets up from the pose in
 * which the body really lies. The simulation knows only the two states `down` and `rise` and their times.
 */
export class Knockdown {
  readonly ragdoll: Ragdoll;
  private readonly root: THREE.Object3D;
  private readonly animator: Animator;
  private readonly template: CharacterTemplate;
  private readonly rig: RigBones;
  private landed = false;
  /** Seconds of the get-up, -1 before it. */
  private time = -1;
  /** Place and turn of the body against the enemy of the simulation at the start of the get-up. */
  private x = 0;
  private y = 0;
  private z = 0;
  private yaw = 0;

  /** Reads the first poses of the get-up clips, so that the first fall in a fight does not wait for it. */
  static prepare(template: CharacterTemplate, rig: RigBones): void {
    for (const name of ['upBack', 'upFront', 'upSide'] as const) {
      const clip = template.clips[name];
      if (clip) firstPoseOf(template, clip, template.def.tuning?.[name]?.start ?? 0, rig);
    }
  }

  /** (`dx`, `dz`) is the direction in which the feet go. */
  constructor(animator: Animator, template: CharacterTemplate, rig: RigBones, height: number, dx: number, dz: number) {
    this.root = animator.root;
    this.animator = animator;
    this.template = template;
    this.rig = rig;
    this.ragdoll = new Ragdoll(this.root, rig, height);
    const push = new THREE.Vector3(dx * FEET_SPEED, FEET_LIFT, dz * FEET_SPEED);
    this.ragdoll.release(1, push, this.root.position.y + ANKLE, REST);
  }

  /** True while the body has no muscles: no clip may move it, and its root stays where it is. */
  get limp(): boolean {
    return this.time < 0;
  }

  /** True when the body is on the ground after the fall. */
  get lies(): boolean {
    return this.landed;
  }

  /** True one time, when the hips come to the ground. */
  landsNow(floor: number): boolean {
    if (this.landed || this.ragdoll.centre(_a).y > floor + 0.4) return false;
    this.landed = true;
    return true;
  }

  advance(dt: number, cast: Cast): void {
    if (this.limp) this.ragdoll.advance(dt, cast);
    else this.time += dt;
  }

  /** The enemy gets up. (`x`, `y`, `z`, `yaw`) is its place in the simulation; `yaw` is the turn of the model. */
  rise(x: number, y: number, z: number, yaw: number): void {
    if (!this.limp) return;
    this.time = 0;
    const lie = lieOf(this.root, this.rig);
    const clip = this.pick(lie);
    const { start = 0 } = this.template.def.tuning?.[clip] ?? {};
    const first = firstPoseOf(this.template, this.template.clips[clip]!, start, this.rig);
    // The root goes to where the first pose of the clip lies as the body does; the body itself stays.
    const hips = findBone(this.root, this.rig.hips);
    const place = hips.getWorldPosition(new THREE.Vector3());
    const turn = hips.getWorldQuaternion(new THREE.Quaternion());
    const rootYaw = lie.axis - first.axis;
    const [sin, cos] = [Math.sin(rootYaw), Math.cos(rootYaw)];
    this.root.quaternion.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rootYaw);
    this.root.position.x = lie.x - (first.x * cos + first.z * sin);
    this.root.position.z = lie.z - (first.z * cos - first.x * sin);
    this.root.updateMatrixWorld(true);
    hips.position.copy(hips.parent!.worldToLocal(place));
    hips.quaternion.copy(hips.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(turn));
    this.x = this.root.position.x - x;
    this.y = this.root.position.y - y;
    this.z = this.root.position.z - z;
    this.yaw = Math.atan2(Math.sin(rootYaw - yaw), Math.cos(rootYaw - yaw));
    this.animator.playFromPose(clip, INTO_CLIP);
  }

  /** The clip that starts as the body lies. There is one clip for the side; on the other side the nearest of the two others fits. */
  private pick({ front, side }: Lie): ClipName {
    if (Math.abs(front) < FLAT) {
      const clip = this.template.clips.upSide!;
      if (firstPoseOf(this.template, clip, this.template.def.tuning?.upSide?.start ?? 0, this.rig).side === side) return 'upSide';
    }
    return front > 0 ? 'upBack' : 'upFront';
  }

  /** Moves the root from the place of the enemy in the simulation (already set) to the place of the body. */
  place(): void {
    const u = this.time / (Tuning.sweep.riseTicks * TICK_DT);
    const away = 1 - ramp(u, MOVE);
    this.root.position.x += this.x * away;
    this.root.position.y += this.y * away;
    this.root.position.z += this.z * away;
    this.root.rotateY(this.yaw * (1 - ramp(u, TURN)));
  }
}
