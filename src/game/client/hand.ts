import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { simplifyGeometry } from '../../engine/view/index.ts';
import { createSkin, fingerBones } from './organic.ts';
import type { SkinPart } from './organic.ts';
import type { Triple } from './shapes.ts';

/**
 * Hand with finger bones: one skinned surface (skin, nails, cloth wrap) over a wrist bone, three bones per finger
 * and three for the thumb. Frame of the right hand: wrist at the origin, fingers along -Z, back of the hand +Y,
 * thumb on -X. The left hand is the mirror image. A `HandPose` sets the joint angles; poses blend.
 * `Hand` works with each `HandModel`: the one made here in code is for the enemies, the hero has `heroHand.ts`.
 */

/**
 * Bend of the three joints of a finger toward the palm (radians, knuckle first) and its turn to the side. The fifth value tilts
 * the finger about the length of the hand: it brings bent fingers together, where a turn does little.
 */
export type FingerPose = [number, number, number, number, number?];

/** The shape of a hand (right or left) and the joints of its fingers. */
export interface HandModel {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** Index, middle, ring and little finger, thumb: first joint, its turn in a pose without angles, length of the first two bones. */
  chains: { base: THREE.Vector3; turn: THREE.Quaternion; lengths: [number, number] }[];
  /** Inverse bind matrices: wrist, three for each chain, then the arm. Without them the geometry is in the pose without angles. */
  inverses?: THREE.Matrix4[];
  /** Turn of the arm bone at rest, when `inverses` has this bone. */
  armRest?: THREE.Quaternion;
  /** Cloth of the forearm, moved by the last bone. `dir` is the way from the wrist to the elbow at rest. */
  arm?: { geometry: THREE.BufferGeometry; inverses: THREE.Matrix4[]; dir: THREE.Vector3 };
}

/** Joint angles of a hand. Thumb: per bone [bend to the palm, turn to the side, roll], from the base to the tip. */
export interface HandPose {
  /** Index, middle, ring and little finger. */
  fingers: [FingerPose, FingerPose, FingerPose, FingerPose];
  thumb: [Triple, Triple, Triple];
}

export const HAND_POSES = {
  /** Flat hand, fingers a little apart. */
  open: {
    fingers: [[0.08, 0.12, 0.08, 0.1], [0.06, 0.1, 0.08, 0.02], [0.08, 0.12, 0.08, -0.06], [0.12, 0.16, 0.1, -0.16]],
    thumb: [[0, 0.25, 0], [0.05, 0, 0], [0.05, 0, 0]],
  },
  /** Hand that hangs without work: fingers half bent, more to the little finger. */
  relaxed: {
    fingers: [[0.42, 0.62, 0.34, 0.03], [0.55, 0.74, 0.4, 0], [0.66, 0.82, 0.44, -0.02], [0.76, 0.86, 0.46, -0.05]],
    thumb: [[0.3, -0.25, 0.3], [0.25, 0, 0], [0.3, 0, 0]],
  },
  /** Closed around the grip of the katana. */
  grip: {
    fingers: [[1.02, 1.42, 0.92, 0.02], [1.08, 1.46, 0.95, 0], [1.12, 1.48, 0.95, -0.01], [1.18, 1.5, 0.95, -0.03]],
    thumb: [[0.5, 0.3, 0.55], [0.58, 0, 0], [0.5, 0, 0]],
  },
  /** A throwing star that lies on the fingers, with the thumb on it. */
  pinch: {
    fingers: [[0.16, 0.22, 0.16, 0.03], [0.2, 0.28, 0.2, 0], [0.34, 0.44, 0.3, -0.01], [0.46, 0.54, 0.34, -0.03]],
    thumb: [[0.52, -0.1, 0.3], [0.18, 0, 0], [0.22, 0, 0]],
  },
  /** Closed fist of an empty hand: the fingertips are in the palm, the thumb lies on the fingers. */
  fist: {
    fingers: [[1.45, 2.2, 1.2, 0.04], [1.46, 2.15, 1.2, 0], [1.48, 2.1, 1.1, 0], [1.5, 2.05, 1.05, 0]],
    thumb: [[0.62, 0.45, 0.8], [0.8, 0, 0], [0.45, 0, 0]],
  },
} satisfies Record<string, HandPose>;

const SKIN = 0xb98058;
const CLOTH = 0x8c1f1a;

/** Knuckle position (x, z), lengths of the three bones and radius, index finger first. */
const FINGERS = [
  { x: -0.0345, z: -0.092, lengths: [0.04, 0.024, 0.021], radius: 0.0096 },
  { x: -0.0115, z: -0.098, lengths: [0.044, 0.027, 0.022], radius: 0.01 },
  { x: 0.0115, z: -0.093, lengths: [0.04, 0.025, 0.022], radius: 0.0094 },
  { x: 0.0335, z: -0.083, lengths: [0.031, 0.018, 0.019], radius: 0.0082 },
] as const;
const THUMB = {
  base: [-0.024, -0.007, -0.03] as Triple,
  direction: new THREE.Vector3(-0.6, -0.16, -0.78).normalize(),
  /** Direction out of the nail. */
  back: new THREE.Vector3(-0.62, 0.76, 0.2),
  lengths: [0.04, 0.03, 0.026],
  radius: 0.0116,
};
const TAPER = 0.93;
/** The cloth wrap covers the hand between these two positions along the fingers: from the knuckles over the wrist. */
const WRAP = { min: -0.081, max: 0.045, thickness: 0.0027 };

interface Chain {
  /** Joint positions in the rest pose and the end of the fingertip. */
  joints: THREE.Vector3[];
  axis: THREE.Vector3;
  radius: number;
  /** Half width of the zone where the skin goes from one bone to the next. */
  soft: number[];
}

const triple = (v: THREE.Vector3): Triple => [v.x, v.y, v.z];
const smoothstep = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function thumbFrame(): THREE.Quaternion {
  const z = THUMB.direction.clone().negate();
  const y = THUMB.back.clone().addScaledVector(z, -THUMB.back.dot(z)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

function restChains(): Chain[] {
  const chains: Chain[] = FINGERS.map((f) => {
    const axis = new THREE.Vector3(0, 0, -1);
    const joints = [new THREE.Vector3(f.x, 0, f.z)];
    for (const length of f.lengths) joints.push(joints[joints.length - 1]!.clone().addScaledVector(axis, length));
    return { joints, axis, radius: f.radius, soft: [0.007, 0.0055, 0.005] };
  });
  const joints = [new THREE.Vector3(...THUMB.base)];
  for (const length of THUMB.lengths) joints.push(joints[joints.length - 1]!.clone().addScaledVector(THUMB.direction, length));
  chains.push({ joints, axis: THUMB.direction, radius: THUMB.radius, soft: [0.013, 0.006, 0.0055] });
  return chains;
}

/**
 * Skin and cloth of the right hand in the rest pose, with bone weights. Built one time.
 * The surface has small cells of one size; the simplifier then keeps triangles only where the hand has a shape.
 */
function buildGeometry(chains: Chain[], { cell, triangles, error }: Detail): THREE.BufferGeometry {
  const base: SkinPart = { bones: [], blobs: [] };
  const fingers: SkinPart[] = [];
  const flush: { at: Triple; radius: number }[] = [];
  const nails: NonNullable<Parameters<typeof createSkin>[0]['nails']> = [];
  const thumbBack = THUMB.back.clone().addScaledVector(THUMB.direction, -THUMB.back.dot(THUMB.direction)).normalize();
  chains.forEach((chain, i) => {
    const isThumb = i === 4;
    const [j0, j1, j2, end] = chain.joints as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const r = chain.radius;
    const tipRadius = r * TAPER ** 2 * 0.95;
    // The capsule ends in a half ball: stop the bone before the fingertip.
    const tip = end.clone().addScaledVector(chain.axis, -tipRadius);
    const part: SkinPart = { bones: fingerBones([triple(j0), triple(j1), triple(j2), triple(tip)], r, TAPER), blobs: [] };
    // Thick middle joint and soft pad of the fingertip.
    part.blobs!.push({ c: triple(j1), r: [r * 0.98, r * 1.05, r * 1.1] });
    fingers.push(part);
    const back = isThumb ? thumbBack : new THREE.Vector3(0, 1, 0);
    flush.push({ at: triple(j1.clone().addScaledVector(back, r)), radius: 0.008 });
    flush.push({ at: triple(j2.clone().addScaledVector(back, r * 0.9)), radius: 0.006 });
    flush.push({ at: triple(tip.clone().addScaledVector(back, -r)), radius: 0.011 });
    const nailLength = end.distanceTo(j2) * 0.6;
    nails.push({
      at: triple(end.clone().addScaledVector(chain.axis, -nailLength * 0.56).addScaledVector(back, tipRadius)),
      normal: triple(back), along: triple(chain.axis), length: nailLength, width: tipRadius * (isThumb ? 1.7 : 1.6),
    });
    if (isThumb) return;
    // Hand bone from the wrist to the knuckle, and the knuckle itself.
    base.bones!.push({ a: [j0.x * 0.62, -0.001, -0.014], b: [j0.x, -0.001, j0.z + 0.006], ra: 0.0125, rb: 0.0112 });
    base.blobs!.push({ c: [j0.x, 0.0015, j0.z + 0.003], r: [r * 1.14, r * 1.16, r * 1.3] });
    flush.push({ at: [j0.x, r, j0.z], radius: 0.01 });
  });
  // Palm, the mounds below the thumb and the little finger, the wrist.
  base.blobs!.push({ c: [0, -0.002, -0.052], r: [0.043, 0.0125, 0.044] });
  base.blobs!.push({ c: [-0.022, -0.009, -0.04], r: [0.018, 0.0135, 0.028] });
  base.blobs!.push({ c: [0.032, -0.006, -0.043], r: [0.0125, 0.012, 0.031] });
  base.blobs!.push({ c: [0, -0.001, 0.004], r: [0.0275, 0.021, 0.034] });

  const skin = createSkin({ base, fingers, blend: 0.008, cell, color: SKIN, flush, nails, shade: 0.6 });
  const wrap = { thickness: WRAP.thickness, axis: 2, min: WRAP.min, max: WRAP.max } as const;
  const cloth = createSkin({ fingers: [base], blend: 0.008, cell: cell + 0.0001, color: CLOTH, cloth: wrap, shade: 0.5 });
  const geometry = mergeGeometries([skin, cloth], false);
  const skinCount = skin.getAttribute('position').count;

  // Bone 0 is the wrist; then three bones for each finger and the thumb.
  const position = geometry.getAttribute('position');
  const indices = new Uint16Array(position.count * 4);
  const weights = new Float32Array(position.count * 4);
  const p = new THREE.Vector3();
  const d = new THREE.Vector3();
  for (let v = 0; v < position.count; v++) {
    p.fromBufferAttribute(position, v);
    let best = 0;
    let bestDistance = Infinity;
    chains.forEach((chain, i) => {
      const from = chain.joints[0]!;
      const length = chain.joints[3]!.distanceTo(from);
      const t = Math.min(length, Math.max(0, d.subVectors(p, from).dot(chain.axis)));
      const distance = d.addScaledVector(chain.axis, -t).length() - chain.radius;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = i;
      }
    });
    const chain = chains[best]!;
    // The cloth does not follow the thumb: the thumb comes out of the wrap.
    const near = best === 4 && v >= skinCount ? 0 : 1 - smoothstep(0.003, 0.009, bestDistance);
    const s = [0, 1, 2].map((k) => smoothstep(-chain.soft[k]!, chain.soft[k]!, d.subVectors(p, chain.joints[k]!).dot(chain.axis)));
    const first = near * s[0]!;
    const w = [1 - first, first * (1 - s[1]!), first * s[1]! * (1 - s[2]!), first * s[1]! * s[2]!];
    for (let k = 0; k < 4; k++) {
      indices[v * 4 + k] = k === 0 ? 0 : best * 3 + k;
      weights[v * 4 + k] = w[k]!;
    }
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  // 1 = cloth. It is only for the change of the colour, not for the GPU.
  geometry.setAttribute('cloth', new THREE.BufferAttribute(new Uint8Array(position.count).fill(1, skinCount), 1));
  const simple = simplifyGeometry(geometry, { triangles, error, keep: { normal: 0.01, color: 0.02, skinWeight: 0.01 } });
  simple.userData.cloth = simple.getAttribute('cloth').array;
  simple.deleteAttribute('cloth');
  geometry.dispose();
  return simple;
}

/** The same surface for the other hand. */
export function mirror(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const geometry = source.clone();
  for (const name of ['position', 'normal']) {
    const attribute = geometry.getAttribute(name);
    for (let i = 0; i < attribute.count; i++) attribute.setX(i, -attribute.getX(i));
  }
  const index = geometry.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, b);
  }
  return geometry;
}

let chainsCache: Chain[] | undefined;
interface Detail {
  /** Size of a surface cell before the simplifier (metres), wanted number of triangles and largest error (metres). */
  cell: number;
  triangles: number;
  error: number;
}
/** The enemies are not near the camera: a hand has less triangles than the body of its owner. */
const DETAIL: Detail = { cell: 0.0025, triangles: 2400, error: 0.0008 };
const geometryCache = new Map<1 | -1, THREE.BufferGeometry>();

const clothCache = new Map<string, THREE.BufferGeometry>();

/** Geometry of a hand. `cloth` gives the wrap a different colour; the positions and weights are shared data. */
function handGeometry(side: 1 | -1, cloth?: number): THREE.BufferGeometry {
  chainsCache ??= restChains();
  if (!geometryCache.has(1)) geometryCache.set(1, buildGeometry(chainsCache, DETAIL));
  if (!geometryCache.has(side)) geometryCache.set(side, mirror(geometryCache.get(1)!));
  const base = geometryCache.get(side)!;
  if (cloth === undefined || cloth === CLOTH) return base;
  const key = `${side}:${cloth}`;
  let geometry = clothCache.get(key);
  if (!geometry) {
    geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(base.attributes)) geometry.setAttribute(name, attribute);
    geometry.setIndex(base.getIndex());
    // The vertex colours hold the shading of the cloth: keep it and change the hue.
    const from = new THREE.Color(CLOTH);
    const to = new THREE.Color(cloth);
    const color = base.getAttribute('color').clone();
    const isCloth = base.userData.cloth as Uint8Array;
    for (let v = 0; v < color.count; v++) {
      if (isCloth[v] === 0) continue;
      color.setXYZ(v, (color.getX(v) / from.r) * to.r, (color.getY(v) / from.g) * to.g, (color.getZ(v) / from.b) * to.b);
    }
    geometry.setAttribute('color', color);
    clothCache.set(key, geometry);
  }
  return geometry;
}

const FORWARD = new THREE.Vector3(0, 0, 1);

let sharedMaterial: THREE.MeshStandardMaterial | undefined;

/** A rotation of the right hand, as the left hand does it. */
export function mirrorTurn(q: THREE.Quaternion, side: 1 | -1): THREE.Quaternion {
  return side < 0 ? q.set(q.x, -q.y, -q.z, q.w) : q;
}

/**
 * The hand made in code. `tint` multiplies the colour, to match the skin of a character.
 * `cloth` is the colour of the wrap around the palm (the default is red).
 */
export function codeHand(side: 1 | -1, tint?: THREE.Color, cloth?: number): HandModel {
  const geometry = handGeometry(side, cloth);
  sharedMaterial ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.64 });
  const material = tint === undefined
    ? sharedMaterial
    : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.64, color: tint });
  const chains = chainsCache!.map(({ joints }, i) => ({
    base: joints[0]!.clone().setX(joints[0]!.x * side),
    turn: i === 4 ? mirrorTurn(thumbFrame(), side) : new THREE.Quaternion(),
    lengths: [joints[1]!.distanceTo(joints[0]!), joints[2]!.distanceTo(joints[1]!)] as [number, number],
  }));
  return { geometry, material, chains };
}

/** Bounds for all poses of the fingers and all directions of the forearm. */
const BOUNDS = new THREE.Sphere(new THREE.Vector3(), 0.3);

export class Hand {
  /** Origin = the wrist. */
  readonly root = new THREE.Group();
  readonly mesh: THREE.SkinnedMesh;
  private readonly side: 1 | -1;
  private readonly model: HandModel;
  /** All bones that `pose` turns, three for each chain; the tip of the index finger is the third one. */
  readonly fingers: THREE.Bone[] = [];
  private readonly arm = new THREE.Bone();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly qa = new THREE.Quaternion();
  private readonly qb = new THREE.Quaternion();
  private readonly tilt = new THREE.Quaternion();
  private readonly dir = new THREE.Vector3();

  /** `side`: 1 = right hand, -1 = left hand; the model must be for the same side. */
  constructor(side: 1 | -1, model: HandModel) {
    this.side = side;
    this.model = model;
    const { geometry, chains, inverses, armRest } = model;
    this.mesh = new THREE.SkinnedMesh(geometry, model.material);
    this.mesh.boundingSphere = BOUNDS.clone();
    const wrist = new THREE.Bone();
    const bones = [wrist];
    chains.forEach((chain, i) => {
      let parent = wrist;
      for (let k = 0; k < 3; k++) {
        const bone = new THREE.Bone();
        bone.name = `${side > 0 ? 'Right' : 'Left'}Finger${i}-${k}`;
        if (k === 0) bone.position.copy(chain.base);
        else bone.position.set(0, 0, -chain.lengths[k - 1]!);
        if (k === 0) bone.quaternion.copy(chain.turn);
        parent.add(bone);
        parent = bone;
        this.fingers.push(bone);
        bones.push(bone);
      }
    });
    if (armRest) {
      // The skin of the wrist has weight on this bone too, also when the forearm is not shown.
      this.arm.quaternion.copy(armRest);
      wrist.add(this.arm);
      bones.push(this.arm);
    }
    this.mesh.add(wrist);
    this.root.add(this.mesh);
    this.root.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(bones, inverses), this.mesh.matrixWorld);
    if (model.arm) {
      const wrap = new THREE.SkinnedMesh(model.arm.geometry, model.material);
      wrap.boundingSphere = BOUNDS.clone();
      wrap.bind(new THREE.Skeleton(bones, model.arm.inverses), this.mesh.matrixWorld);
      this.root.add(wrap);
    }
  }

  /** Turns the cloth of the forearm to the elbow. `elbow` is a direction in the frame of the hand. */
  aimArm(elbow: THREE.Vector3): void {
    const { arm, armRest } = this.model;
    if (arm && armRest) this.arm.quaternion.setFromUnitVectors(arm.dir, this.dir.copy(elbow).normalize()).multiply(armRest);
  }

  /** Sets the joint angles: pose `a`, or the blend from `a` to `b` by `k` (0..1). */
  pose(a: HandPose, b: HandPose = a, k = 0): void {
    this.model.chains.forEach((chain, i) => {
      for (let j = 0; j < 3; j++) {
        this.joint(this.qa, a, i, j);
        if (k > 0) this.qa.slerp(this.joint(this.qb, b, i, j), k);
        const bone = this.fingers[i * 3 + j]!;
        if (j === 0) bone.quaternion.copy(chain.turn).multiply(this.qa);
        else bone.quaternion.copy(this.qa);
      }
    });
  }

  private joint(out: THREE.Quaternion, { fingers, thumb }: HandPose, chain: number, j: number): THREE.Quaternion {
    const finger = fingers[chain];
    if (finger) this.euler.set(-finger[j]!, j === 0 ? finger[3] : 0, 0);
    else this.euler.set(-thumb[j]![0], thumb[j]![1], thumb[j]![2]);
    out.setFromEuler(this.euler);
    if (j === 0 && finger?.[4]) out.premultiply(this.tilt.setFromAxisAngle(FORWARD, finger[4]));
    return mirrorTurn(out, this.side);
  }
}

/**
 * Where the katana is in the frame of the right hand that grips it (`HAND_POSES.grip`): the grip lies across the
 * palm, the guard on the side of the thumb, the cutting edge on the side of the knuckles.
 */
/** Angle between the grip of the katana and the line of the knuckles: the grip lies across the palm to the heel. */
const GRIP_SLANT = 0.5;
const GRIP_AXIS = new THREE.Vector3(Math.cos(GRIP_SLANT), 0, Math.sin(GRIP_SLANT));
export const KATANA_IN_HAND = {
  // The guard is this far along the grip from the middle of the palm, on the side of the thumb.
  position: new THREE.Vector3(0, -0.029, -0.074).addScaledVector(GRIP_AXIS, -0.07),
  quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -GRIP_SLANT).multiply(
    new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)),
    ),
  ),
};
/** The same grip for the left hand: the mirror image. */
export const KATANA_IN_LEFT_HAND = {
  position: new THREE.Vector3(-KATANA_IN_HAND.position.x, KATANA_IN_HAND.position.y, KATANA_IN_HAND.position.z),
  quaternion: new THREE.Quaternion(
    KATANA_IN_HAND.quaternion.x, -KATANA_IN_HAND.quaternion.y, -KATANA_IN_HAND.quaternion.z, KATANA_IN_HAND.quaternion.w,
  ),
};

/** Where a throwing star is in the frame of the left hand that holds it (`HAND_POSES.pinch`). */
export const STAR_IN_HAND = {
  position: new THREE.Vector3(0.018, -0.031, -0.12),
  quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.08, -0.4, 0)),
};
