import * as THREE from 'three/webgpu';
import type { RigBones } from './character.ts';
import { LimpBody } from './limpBody.ts';
import type { Cast, LimpHinge, LimpLink, LimpPoint } from './limpBody.ts';
import { aimBone, findBone } from './rig.ts';

/** Points of the body. The left side of each pair comes first. */
const P = {
  hipL: 0, hipR: 1, shoulderL: 2, shoulderR: 3, head: 4,
  kneeL: 5, kneeR: 6, footL: 7, footR: 8, elbowL: 9, elbowR: 10, handL: 11, handR: 12,
} as const;
/** Radius (metres for a person of 1.8 m) and `give` of each point. */
const SHAPE: [number, number][] = [
  [0.11, 0.4], [0.11, 0.4], [0.1, 0.4], [0.1, 0.4], [0.11, 0.7],
  [0.065, 0.8], [0.065, 0.8], [0.06, 1], [0.06, 1], [0.05, 1], [0.05, 1], [0.045, 1.2], [0.045, 1.2],
];
const PERSON = 1.8;
/** Part of the speed of the clip that the body keeps, and its limit (metres per second): a fade between two clips is no real speed. */
const CLIP_SPEED = 0.6;
const MAX_CLIP_SPEED = 1.3;

interface Place { x: number; y: number; z: number }
interface Limb { upper: THREE.Object3D; middle: THREE.Object3D; end: THREE.Object3D; at: number; to: number }

const X = new THREE.Vector3();
const Y = new THREE.Vector3();
const Z = new THREE.Vector3();
const _m = new THREE.Matrix4();

/** Turn of a part of the body: `left` and `right` are a pair of points, the up axis goes from the hips to the shoulders. */
function turnOf(points: readonly Place[], left: number, right: number, out: THREE.Quaternion): THREE.Quaternion {
  const [hl, hr, sl, sr] = [points[P.hipL]!, points[P.hipR]!, points[P.shoulderL]!, points[P.shoulderR]!];
  const l = points[left]!;
  const r = points[right]!;
  X.set(l.x - r.x, l.y - r.y, l.z - r.z).normalize();
  Y.set(sl.x + sr.x - hl.x - hr.x, sl.y + sr.y - hl.y - hr.y, sl.z + sr.z - hl.z - hr.z);
  Z.crossVectors(X, Y).normalize();
  Y.crossVectors(Z, X);
  return out.setFromRotationMatrix(_m.makeBasis(X, Y, Z));
}

/**
 * Lets a skinned person fall without muscles. Make it when the person dies, let the death clip play for a short time, then
 * call `release`: the body goes on with the speed of the clip and with a push. From then on `advance` writes the bones;
 * do not update the mixer any more.
 */
export class Ragdoll {
  private readonly root: THREE.Object3D;
  private readonly hips: THREE.Object3D;
  private readonly spine: THREE.Object3D[];
  private readonly neck: THREE.Object3D;
  private readonly crown: THREE.Object3D;
  private readonly limbs: Limb[];
  private readonly bones: { bone: THREE.Object3D; local: THREE.Quaternion; world: THREE.Quaternion }[] = [];
  private readonly meshes: THREE.SkinnedMesh[] = [];
  private readonly size: number;
  private readonly start: THREE.Vector3[];
  private body: LimpBody | undefined;
  private readonly hipTurn = new THREE.Quaternion();
  private readonly chestTurn = new THREE.Quaternion();
  private readonly hipOffset = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly q1 = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  private readonly q3 = new THREE.Quaternion();

  /** `height` is the height of the person in metres. */
  constructor(root: THREE.Object3D, rig: RigBones, height: number) {
    this.root = root;
    this.size = height / PERSON;
    const bone = (name: string): THREE.Object3D => findBone(root, name);
    this.hips = bone(rig.hips);
    this.spine = rig.spine.map(bone);
    this.neck = bone(rig.neck);
    this.crown = bone(rig.crown);
    const [legL, legR] = rig.legs.map((leg) => leg.map(bone));
    const [armL, armR] = rig.arms.map((arm) => arm.map(bone));
    const limb = (b: THREE.Object3D[], at: number, to: number): Limb => ({ upper: b[0]!, middle: b[1]!, end: b[2]!, at, to });
    this.limbs = [
      limb(legL!, P.kneeL, P.footL), limb(legR!, P.kneeR, P.footR), limb(armL!, P.elbowL, P.handL), limb(armR!, P.elbowR, P.handR),
    ];
    root.traverse((o) => {
      // The body only: the hands with fingers are meshes with their own small space.
      const mesh = o as THREE.SkinnedMesh;
      if (mesh.isSkinnedMesh && mesh.skeleton.bones.includes(this.hips as THREE.Bone)) this.meshes.push(mesh);
    });
    this.start = this.places();
  }

  get released(): boolean {
    return this.body !== undefined;
  }

  get resting(): boolean {
    return this.body?.resting ?? false;
  }

  /** Middle of the hips in the world. */
  centre(out: THREE.Vector3): THREE.Vector3 {
    return this.hips.getWorldPosition(out);
  }

  /** Places of the points in the world, in the order of `P`. */
  private places(): THREE.Vector3[] {
    this.root.updateMatrixWorld(true);
    const at = (o: THREE.Object3D): THREE.Vector3 => o.getWorldPosition(new THREE.Vector3());
    const [legL, legR, armL, armR] = this.limbs as [Limb, Limb, Limb, Limb];
    return [
      at(legL.upper), at(legR.upper), at(armL.upper), at(armR.upper), at(this.neck).lerp(at(this.crown), 0.65),
      at(legL.middle), at(legR.middle), at(legL.end), at(legR.end), at(armL.middle), at(armR.middle), at(armL.end), at(armR.end),
    ];
  }

  /**
   * The muscles let go. `seconds` is the time since the constructor call, `push` a speed (metres per second) from the
   * strike, and `height` where it hit: the parts of the body near this height take more of the push. `rest` is the part of the push
   * that all other parts take; a negative one sends them the other way, as in a sweep of the legs.
   */
  release(seconds: number, push: THREE.Vector3, height: number, rest = 0.55): void {
    const now = this.places();
    const points = now.map((p, i): LimpPoint => {
      const [radius, give] = SHAPE[i]!;
      const v = p.clone().sub(this.start[i]!).multiplyScalar(CLIP_SPEED / Math.max(seconds, 1 / 60)).clampLength(0, MAX_CLIP_SPEED);
      v.addScaledVector(push, this.shareOf(p.y, height, rest));
      return { x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, radius: radius * this.size, give };
    });
    const distance = (a: number, b: number): number => now[a]!.distanceTo(now[b]!);
    const links: LimpLink[] = [];
    const fixed = (a: number, b: number): void => void links.push({ a, b, min: distance(a, b), max: distance(a, b) });
    /** Range as parts of the length of the limb between the two points. */
    const range = (a: number, b: number, min: number, max: number): void => void links.push({ a, b, min, max });
    const s = this.size;
    // The trunk is stiff, the head moves on the neck.
    for (const [a, b] of [[0, 1], [2, 3], [0, 2], [1, 3], [0, 3], [1, 2]] as const) fixed(a, b);
    fixed(P.shoulderL, P.head);
    fixed(P.shoulderR, P.head);
    const trunk = (distance(0, 2) + distance(1, 3)) / 2;
    // The chin does not go into the chest, and the head not into the back.
    const neck = (distance(P.shoulderL, P.head) ** 2 - (distance(P.shoulderL, P.shoulderR) / 2) ** 2) ** 0.5 || 0;
    for (const hip of [P.hipL, P.hipR]) range(hip, P.head, (trunk + neck) * 0.92, Infinity);
    for (const [hip, knee, foot, other] of [
      [P.hipL, P.kneeL, P.footL, P.hipR], [P.hipR, P.kneeR, P.footR, P.hipL],
    ] as const) {
      fixed(hip, knee);
      fixed(knee, foot);
      const leg = distance(hip, knee) + distance(knee, foot);
      range(hip, foot, leg * 0.5, leg);
      // The thigh does not go into the belly, and not far across the other leg.
      range(knee, hip === P.hipL ? P.shoulderL : P.shoulderR, trunk * 0.75, Infinity);
      range(knee, other, distance(hip, knee) * 0.85, Infinity);
    }
    range(P.kneeL, P.kneeR, 0.14 * s, 0.75 * s);
    range(P.footL, P.footR, 0.12 * s, 1.1 * s);
    for (const [shoulder, elbow, hand, other, hip] of [
      [P.shoulderL, P.elbowL, P.handL, P.shoulderR, P.hipL], [P.shoulderR, P.elbowR, P.handR, P.shoulderL, P.hipR],
    ] as const) {
      fixed(shoulder, elbow);
      fixed(elbow, hand);
      const arm = distance(shoulder, elbow) + distance(elbow, hand);
      range(shoulder, hand, arm * 0.4, arm);
      range(elbow, other, distance(P.shoulderL, P.shoulderR) * 0.9, Infinity);
      range(hand, hip, 0.17 * s, Infinity);
      range(hand, P.head, 0.2 * s, Infinity);
    }
    const hinge = (root: number, middle: number, end: number, side: 1 | -1): LimpHinge =>
      ({ root, middle, end, side, across: [P.hipR, P.hipL], up: [P.hipL, P.shoulderL] });
    this.body = new LimpBody(points, links, [
      hinge(P.hipL, P.kneeL, P.footL, 1), hinge(P.hipR, P.kneeR, P.footR, 1),
    ]);
    // The pose of this moment: later each bone turns from it.
    turnOf(points, P.hipL, P.hipR, this.hipTurn).invert();
    turnOf(points, P.shoulderL, P.shoulderR, this.chestTurn).invert();
    this.hips.getWorldPosition(this.hipOffset).sub(this.v.addVectors(now[0]!, now[1]!).multiplyScalar(0.5));
    for (const bone of [this.hips, ...this.spine, this.neck, ...this.limbs.flatMap((l) => [l.upper, l.middle])]) {
      this.bones.push({ bone, local: bone.quaternion.clone(), world: bone.getWorldQuaternion(new THREE.Quaternion()) });
    }
  }

  /** Part of a push at `height` that a point at the height `y` takes. */
  private shareOf(y: number, height: number, rest: number): number {
    return rest + (1.35 - rest) * Math.exp(-(((y - height) / (0.4 * this.size)) ** 2));
  }

  /** A strike on a body that already lies. */
  push(speed: THREE.Vector3, height: number): void {
    if (!this.body) return;
    for (const p of this.body.points) {
      const k = this.shareOf(p.y, height, 0.55);
      p.vx += speed.x * k;
      p.vy += speed.y * k;
      p.vz += speed.z * k;
    }
    this.body.wake();
  }

  advance(dt: number, cast: Cast): void {
    if (!this.body || this.body.resting) return;
    this.body.advance(dt, cast);
    this.write(this.body.seen());
  }

  /** Puts the bones on the points. */
  private write(points: readonly Place[]): void {
    const { q1, q2, q3, v } = this;
    for (const { bone, local } of this.bones) bone.quaternion.copy(local);
    const hipTurn = turnOf(points, P.hipL, P.hipR, q1).multiply(this.hipTurn);
    const chestTurn = turnOf(points, P.shoulderL, P.shoulderR, q2).multiply(this.chestTurn);
    const a = points[P.hipL]!;
    const b = points[P.hipR]!;
    v.copy(this.hipOffset).applyQuaternion(hipTurn);
    v.set(v.x + (a.x + b.x) / 2, v.y + (a.y + b.y) / 2, v.z + (a.z + b.z) / 2);
    this.hips.position.copy(this.hips.parent!.worldToLocal(v));
    this.turnTo(this.hips, hipTurn, this.bones[0]!.world);
    this.spine.forEach((bone, i) =>
      this.turnTo(bone, q3.slerpQuaternions(hipTurn, chestTurn, (i + 1) / this.spine.length), this.bones[i + 1]!.world));
    this.root.updateMatrixWorld(true);
    this.aim(this.neck, this.crown, points[P.head]!);
    for (const { upper, middle, end, at, to } of this.limbs) {
      this.aim(upper, middle, points[at]!);
      this.aim(middle, end, points[to]!);
    }
    this.root.updateMatrixWorld(true);
    // The body can go away from its place: the space for the test of the view goes with it.
    for (const mesh of this.meshes) {
      if (mesh.boundingSphere) mesh.worldToLocal(this.hips.getWorldPosition(mesh.boundingSphere.center));
    }
  }

  private turnTo(bone: THREE.Object3D, turn: THREE.Quaternion, world: THREE.Quaternion): void {
    bone.parent!.getWorldQuaternion(bone.quaternion).invert().multiply(turn).multiply(world);
    bone.updateMatrixWorld(true);
  }

  private aim(bone: THREE.Object3D, child: THREE.Object3D, to: { x: number; y: number; z: number }): void {
    const from = bone.getWorldPosition(Y);
    const direction = X.set(to.x - from.x, to.y - from.y, to.z - from.z).normalize();
    aimBone(bone, child, direction, 1);
    bone.updateMatrixWorld(true);
  }
}

/** A thing in the form of a rod (staff, sword, bow) that falls out of a hand and comes to rest on the ground. */
export class LooseRod {
  private readonly object: THREE.Object3D;
  private readonly body: LimpBody;
  private readonly axis: THREE.Vector3;
  private readonly turn: THREE.Quaternion;
  /** Way from the first end to the origin of the object at the start, in the world. */
  private readonly offset: THREE.Vector3;
  private readonly v = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();

  /** Moves the object from its parent to `scene`. `velocity` is its speed at this moment. */
  constructor(object: THREE.Object3D, scene: THREE.Object3D, velocity: THREE.Vector3) {
    this.object = object;
    const box = new THREE.Box3();
    object.updateWorldMatrix(true, true);
    const inverse = object.matrixWorld.clone().invert();
    object.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.computeBoundingBox();
      box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld.clone().premultiply(inverse)));
    });
    scene.attach(object);
    const size = box.getSize(new THREE.Vector3());
    const middle = box.getCenter(new THREE.Vector3());
    const long = size.x > size.y && size.x > size.z ? 'x' : size.y > size.z ? 'y' : 'z';
    const a = middle.clone();
    const b = middle.clone();
    a[long] = box.min[long];
    b[long] = box.max[long];
    object.localToWorld(a);
    object.localToWorld(b);
    this.offset = object.position.clone().sub(a);
    this.axis = b.clone().sub(a).normalize();
    this.turn = object.quaternion.clone();
    const length = a.distanceTo(b);
    // The end that is farther from the hand falls first.
    const point = (p: THREE.Vector3, k: number): LimpPoint => ({
      x: p.x, y: p.y, z: p.z, vx: velocity.x * k, vy: velocity.y, vz: velocity.z * k, radius: 0.025, give: 1,
    });
    this.body = new LimpBody([point(a, 0.7), point(b, 1.3)], [{ a: 0, b: 1, min: length, max: length }]);
  }

  get resting(): boolean {
    return this.body.resting;
  }

  advance(dt: number, cast: Cast): void {
    if (this.resting) return;
    this.body.advance(dt, cast);
    const [a, b] = this.body.seen() as [Place, Place];
    this.q.setFromUnitVectors(this.axis, this.v.set(b.x - a.x, b.y - a.y, b.z - a.z).normalize());
    this.object.position.copy(this.offset).applyQuaternion(this.q).add(this.v.set(a.x, a.y, a.z));
    this.object.quaternion.copy(this.q).multiply(this.turn);
  }
}
