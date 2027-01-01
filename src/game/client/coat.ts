import * as THREE from 'three/webgpu';
import { ClothChains, findBone } from '../../engine/view/index.ts';
import type { ClothBody, ClothFrame, ClothTie, LegBones } from '../../engine/view/index.ts';
import { addPoint } from './poseTrack.ts';
import type { PointSet } from './poseTrack.ts';

/** Chains of the coat and of the sash (`tools/hero_coat.py`), from the right front edge around the back to the left front edge. */
const CHAINS = ['FrontRight', 'SideRight', 'BackRight', 'BackLeft', 'SideLeft', 'FrontLeft', 'Tail'] as const;
/** Neighbours in one piece of cloth. The coat is open at the front; the sash hangs free. */
const TIES: readonly ClothTie[] = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]];
export const COAT_BONES = CHAINS.flatMap((name) => [`coat:${name}1`, `coat:${name}2`]);

/** Radius of the wide trousers at the hip, the knee and the ankle, and of the trunk (metres in the size of the model). */
const HIP = 0.14;
const KNEE = 0.166;
const CALF = 0.13;
const ANKLE = 0.11;
const TRUNK = 0.125;
/** Radius that the scabbard on the back keeps free of cloth (metres in the size of the model). */
const SCABBARD = 0.06;

interface Chain {
  upper: THREE.Object3D;
  lower: THREE.Object3D;
  /** In the frame of the hips, in the rest pose: place of the top, the middle and the end, and the turn of the two bones. */
  top: THREE.Vector3;
  middle: THREE.Vector3;
  end: THREE.Vector3;
  turns: [THREE.Quaternion, THREE.Quaternion];
  /** From the middle of the body to this chain, level (frame of the hips). */
  out: THREE.Vector3;
}

interface Limb { from: THREE.Object3D; to: THREE.Object3D; ra: number; rb: number; restTurn: THREE.Quaternion; body: ClothBody }

/** Moves the loose cloth of the hero below the belt. Create it in the rest pose; call `update` when the pose of the body is complete. */
export class Coat {
  private readonly hips: THREE.Object3D;
  private readonly chains: Chain[];
  private readonly limbs: Limb[];
  private readonly frame: ClothFrame;
  private readonly cloth: ClothChains;
  private readonly sword: ClothBody;
  /** What the cloth touches, without and with the sword on the back. The legs come last: they win. */
  private readonly bare: ClothBody[];
  private readonly armed: ClothBody[];
  /** Up in the rest pose, frame of the hips. */
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly q1 = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  private readonly q3 = new THREE.Quaternion();
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();

  constructor(root: THREE.Object3D, hips: THREE.Object3D, legs: readonly LegBones[], chest: THREE.Object3D) {
    this.hips = hips;
    root.updateMatrixWorld(true);
    const size = root.scale.x;
    const inverse = hips.matrixWorld.clone().invert();
    const hipsTurn = hips.getWorldQuaternion(new THREE.Quaternion()).invert();
    const place = (o: THREE.Object3D): THREE.Vector3 => o.getWorldPosition(new THREE.Vector3()).applyMatrix4(inverse);
    const turn = (o: THREE.Object3D): THREE.Quaternion => o.getWorldQuaternion(new THREE.Quaternion()).premultiply(hipsTurn);
    this.chains = CHAINS.map((name) => {
      const upper = findBone(root, `coat:${name}1`);
      const lower = findBone(root, `coat:${name}2`);
      const top = place(upper);
      const out = upper.getWorldPosition(new THREE.Vector3()).sub(hips.getWorldPosition(this.v1)).setY(0).normalize();
      return {
        upper, lower, top, middle: place(lower), end: place(findBone(root, `coat:${name}End`)), turns: [turn(upper), turn(lower)],
        out: out.applyQuaternion(hipsTurn),
      };
    });
    const limb = (from: THREE.Object3D, to: THREE.Object3D, ra: number, rb: number): Limb => ({
      from, to, ra, rb, restTurn: turn(from).invert(),
      body: {
        a: new THREE.Vector3(), b: new THREE.Vector3(), ra: ra * size, rb: rb * size, outside: CHAINS.map(() => new THREE.Vector3()),
      },
    });
    this.limbs = [
      limb(hips, chest, TRUNK, TRUNK),
      ...legs.flatMap(({ thigh, shin, foot }) => [limb(thigh, shin, HIP, KNEE), limb(shin, foot, CALF, ANKLE)]),
    ];
    const width = SCABBARD * size;
    this.sword = { a: new THREE.Vector3(), b: new THREE.Vector3(), ra: width, rb: width, outside: CHAINS.map(() => new THREE.Vector3()) };
    this.bare = this.limbs.map((l) => l.body);
    this.armed = [this.sword, ...this.bare];
    const places = (): THREE.Vector3[] => CHAINS.map(() => new THREE.Vector3());
    this.frame = {
      top: places(), middle: places(), end: places(), bodies: this.bare, ground: -Infinity, up: new THREE.Vector3(),
    };
    this.up.applyQuaternion(hipsTurn);
    this.read(-Infinity);
    this.cloth = new ClothChains(this.frame, TIES);
  }

  reset(): void {
    this.cloth.reset();
  }

  /** `ground`: height of the ground below the character. `scabbard`: upper and lower end of the sword on the back, if it is there. */
  update(dt: number, ground: number, scabbard?: readonly [THREE.Vector3, THREE.Vector3]): void {
    this.read(ground);
    this.frame.bodies = scabbard ? this.armed : this.bare;
    if (scabbard) {
      [this.sword.a, this.sword.b] = scabbard;
      // The coat is between the sword and the legs.
      const trunk = this.limbs[0]!.body;
      this.sword.outside.forEach((side, i) => (side as THREE.Vector3).copy(trunk.outside[i] as THREE.Vector3).negate());
    }
    this.cloth.advance(dt, this.frame);
    const hips = this.hips.getWorldQuaternion(this.q1);
    const points = this.cloth.points;
    this.chains.forEach(({ upper, lower, turns, top, middle, end }, i) => {
      const from = this.frame.top[i] as THREE.Vector3;
      const [mid, tip] = [points[2 * i]!.now, points[2 * i + 1]!.now];
      const first = this.aim(hips, turns[0], this.v1.copy(middle).sub(top), this.v2.set(mid.x, mid.y, mid.z).sub(from), this.q2);
      upper.quaternion.copy(this.q3.copy(hips).invert()).multiply(first);
      const inverse = first.invert();
      this.v2.set(tip.x - mid.x, tip.y - mid.y, tip.z - mid.z);
      const second = this.aim(hips, turns[1], this.v1.copy(end).sub(middle), this.v2, this.q3);
      lower.quaternion.copy(inverse).multiply(second);
      upper.updateMatrixWorld(true);
    });
  }

  /** Ends of the chains, for the check of smooth motion. */
  points(out: PointSet, space: THREE.Object3D): void {
    this.chains.forEach(({ lower }, i) => addPoint(out, `hero:coat-${CHAINS[i]}-end`, lower.children[0]!, space));
  }

  /** World turn of a bone whose direction in the rest pose (`rest`, frame of the hips) now is `now`: the short way, no twist. */
  private aim(
    hips: THREE.Quaternion, turn: THREE.Quaternion, rest: THREE.Vector3, now: THREE.Vector3, out: THREE.Quaternion,
  ): THREE.Quaternion {
    return out.setFromUnitVectors(rest.normalize().applyQuaternion(hips), now.normalize()).multiply(hips).multiply(turn);
  }

  private read(ground: number): void {
    const { hips, frame } = this;
    hips.updateWorldMatrix(true, false);
    const turn = hips.getWorldQuaternion(this.q1);
    this.chains.forEach(({ top, middle, end }, i) => {
      (frame.top[i] as THREE.Vector3).copy(top).applyMatrix4(hips.matrixWorld);
      (frame.middle[i] as THREE.Vector3).copy(middle).applyMatrix4(hips.matrixWorld);
      (frame.end[i] as THREE.Vector3).copy(end).applyMatrix4(hips.matrixWorld);
    });
    for (const { from, to, restTurn, body } of this.limbs) {
      from.getWorldPosition(body.a as THREE.Vector3);
      to.getWorldPosition(body.b as THREE.Vector3);
      // The front of a raised thigh is its upper side: the cloth keeps its side of the limb.
      const now = from === hips ? this.q2.copy(turn) : from.getWorldQuaternion(this.q2).multiply(restTurn);
      this.chains.forEach(({ out }, i) => (body.outside[i] as THREE.Vector3).copy(out).applyQuaternion(now));
    }
    (frame.up as THREE.Vector3).copy(this.up).applyQuaternion(turn);
    frame.ground = ground;
  }
}
