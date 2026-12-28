import * as THREE from 'three/webgpu';
import { bendChain, rotateWorld, solveTwoBone } from './rig.ts';

/** Bones of one leg. */
export interface LegBones {
  thigh: THREE.Object3D;
  shin: THREE.Object3D;
  foot: THREE.Object3D;
}

/** The visible ground below a point: its height and its slope (metres of height per metre along X and Z). */
export interface GroundSample {
  y: number;
  gx: number;
  gz: number;
}

/** Reads the visible ground below (x, z). Returns false when there is none. */
export type GroundProbe = (x: number, z: number, out: GroundSample) => boolean;

export interface FootingInput {
  /** Height of the level plane that the clip stands on: the feet of the character in the simulation. */
  base: number;
  probe: GroundProbe;
  /** 0 = the clip only (in the air, dead); 1 = feet on the ground. The change is smoothed. */
  weight: number;
  /** Lean of the back in radians: positive = forward (uphill), negative = back (downhill). The change is smoothed. */
  lean: number;
  dt: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Largest change of the height of a foot or of the hips, in metres. */
const MAX_OFFSET = 0.5;
/** Largest change of the height of the hips, and how far below that a foot can reach down. */
const MAX_PELVIS = 0.26;
const MAX_REACH = 0.14;
/** A foot that the clip holds below this height stands on the ground; above the second height it is in the air. */
const PLANT_LOW = 0.03;
const PLANT_HIGH = 0.16;
/** Room between a foot in the air and an edge below it (the front of a step). */
const CLEARANCE = 0.05;

/**
 * Puts the feet of a skinned character on uneven ground, on top of its clips: slopes and steps of stairs.
 * A clip is made for level ground. A foot that stands in the clip goes to the ground below it, a foot in the air only
 * goes up when the ground is in its way, the hips go down to the lower foot and the knees bend to fit. A foot on a slope
 * tilts with it, and the back leans into the hill. Call `apply` each frame after the mixer and with the root in its place.
 */
export class Footing {
  private readonly hips: THREE.Object3D;
  private readonly legs: LegBones[];
  private readonly spine: THREE.Object3D[];
  private readonly root: THREE.Object3D;
  /** Height of the foot bones above the ground in the rest pose. */
  private readonly ankle: number;
  private readonly offsets: number[];
  private readonly tilts: THREE.Quaternion[];
  private pelvis = 0;
  private weight = 0;
  private lean = 0;
  private started = false;
  private readonly sample: GroundSample = { y: 0, gx: 0, gz: 0 };
  private readonly footPos: THREE.Vector3[];
  private readonly footQuat: THREE.Quaternion[];
  private readonly v1 = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly q1 = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  private readonly m3 = new THREE.Matrix3();
  private readonly m4 = new THREE.Matrix4();

  /** `root` is the character in its rest pose, with its feet on the height of its own origin. */
  constructor(root: THREE.Object3D, hips: THREE.Object3D, legs: LegBones[], spine: THREE.Object3D[] = []) {
    this.root = root;
    this.hips = hips;
    this.legs = legs;
    this.spine = spine;
    root.updateMatrixWorld(true);
    const origin = root.getWorldPosition(new THREE.Vector3()).y;
    this.ankle = Math.min(...legs.map((leg) => leg.foot.getWorldPosition(this.v1).y)) - origin;
    this.offsets = legs.map(() => 0);
    this.tilts = legs.map(() => new THREE.Quaternion());
    this.footPos = legs.map(() => new THREE.Vector3());
    this.footQuat = legs.map(() => new THREE.Quaternion());
  }

  /** Change of the height of the hips in the last frame, in metres (negative = down). */
  get drop(): number {
    return this.pelvis * this.weight;
  }

  apply(input: FootingInput): void {
    const { base, probe, dt } = input;
    // The first frame takes the wanted values at once: a character does not sink into its place at the start.
    const rate = (perSecond: number): number => (this.started ? Math.min(1, dt * perSecond) : 1);
    this.weight += (input.weight - this.weight) * rate(8);
    this.lean += (input.lean - this.lean) * rate(5);
    if (this.spine.length > 0 && Math.abs(this.lean) > 1e-3) {
      this.right.set(1, 0, 0).applyQuaternion(this.root.getWorldQuaternion(this.q1));
      bendChain(this.spine, this.right, this.lean * this.weight);
    }
    if (this.weight < 0.005 && this.started) return;
    this.root.updateMatrixWorld(true);

    let lowest = Infinity;
    this.legs.forEach((leg, i) => {
      const pos = leg.foot.getWorldPosition(this.footPos[i]!);
      leg.foot.getWorldQuaternion(this.footQuat[i]!);
      const height = pos.y - base - this.ankle;
      let ground = 0;
      const tilt = this.q2.identity();
      if (probe(pos.x, pos.z, this.sample)) {
        ground = THREE.MathUtils.clamp(this.sample.y - base, -MAX_OFFSET, MAX_OFFSET);
        tilt.setFromUnitVectors(UP, this.v1.set(-this.sample.gx, 1, -this.sample.gz).normalize());
      }
      const planted = 1 - smoothstep(PLANT_LOW, PLANT_HIGH, height);
      const wanted = ground * planted + Math.max(0, ground + CLEARANCE - height) * (1 - planted);
      this.offsets[i]! += (wanted - this.offsets[i]!) * rate(22);
      this.tilts[i]!.slerp(this.q1.identity().slerp(tilt, planted), rate(14));
      if (planted > 0.5) lowest = Math.min(lowest, ground);
    });
    // The hips follow the lower foot that stands, so that its leg can reach the ground. On stairs the body goes up when the
    // lower foot leaves its step. With the two feet in the air the hips keep their height.
    if (lowest !== Infinity) this.pelvis += (THREE.MathUtils.clamp(lowest, -MAX_PELVIS, MAX_PELVIS) - this.pelvis) * rate(10);
    this.started = true;

    const parent = this.hips.parent!;
    parent.updateWorldMatrix(true, false);
    this.m3.setFromMatrix4(this.m4.copy(parent.matrixWorld).invert());
    this.hips.position.add(this.v1.set(0, this.pelvis * this.weight, 0).applyMatrix3(this.m3));
    this.hips.updateWorldMatrix(false, true);
    // A straight leg bends with the knee to the front.
    this.right.set(-1, 0, 0).applyQuaternion(this.root.getWorldQuaternion(this.q1));
    this.legs.forEach((leg, i) => {
      const target = this.footPos[i]!;
      // A foot that is far below the hips (a long step down a stair) comes to the ground when the body is there.
      target.y += THREE.MathUtils.clamp(this.offsets[i]!, this.pelvis - MAX_REACH, MAX_OFFSET) * this.weight;
      solveTwoBone(leg.thigh, leg.shin, leg.foot, target, this.right);
      leg.foot.parent!.getWorldQuaternion(this.q1);
      leg.foot.quaternion.copy(this.q1.invert().multiply(this.footQuat[i]!));
      rotateWorld(leg.foot, this.q2.identity().slerp(this.tilts[i]!, this.weight));
    });
  }
}
