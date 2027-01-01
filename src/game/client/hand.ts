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
 */

/** Bend of the three joints of a finger toward the palm (radians, knuckle first) and its turn to the side. */
export type FingerPose = [number, number, number, number];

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
  /** Loose fist of an empty hand in a guard. */
  fist: {
    fingers: [[1.2, 1.55, 1.05, 0.02], [1.24, 1.58, 1.08, 0], [1.28, 1.6, 1.08, -0.01], [1.32, 1.6, 1.05, -0.03]],
    thumb: [[0.5, 0.2, 0.55], [0.6, 0, 0], [0.6, 0, 0]],
  },
} satisfies Record<string, HandPose>;

export type HandPoseName = keyof typeof HAND_POSES;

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
const WRAP = { min: -0.081, max: 0.045, thickness: 0.002 };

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
 * Skin and cloth of the right hand in the rest pose, with bone weights. Built one time for each `HandDetail`.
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

function mirror(source: THREE.BufferGeometry): THREE.BufferGeometry {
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
/** `high` is for the hands of the player, close to the camera. `low` is for other characters: less than the body of its owner has. */
export type HandDetail = 'high' | 'low';
interface Detail {
  /** Size of a surface cell before the simplifier (metres), wanted number of triangles and largest error (metres). */
  cell: number;
  triangles: number;
  error: number;
}
const DETAILS: Record<HandDetail, Detail> = {
  high: { cell: 0.0014, triangles: 16000, error: 0.0004 },
  low: { cell: 0.0025, triangles: 2400, error: 0.0008 },
};
const geometryCache = new Map<string, THREE.BufferGeometry>();

const clothCache = new Map<string, THREE.BufferGeometry>();

/** Geometry of a hand. `cloth` gives the wrap a different colour; the positions and weights are shared data. */
function handGeometry(side: 1 | -1, cloth?: number, detail: HandDetail = 'high'): THREE.BufferGeometry {
  chainsCache ??= restChains();
  const right = `1:${detail}`;
  const own = `${side}:${detail}`;
  if (!geometryCache.has(right)) geometryCache.set(right, buildGeometry(chainsCache, DETAILS[detail]));
  if (!geometryCache.has(own)) geometryCache.set(own, mirror(geometryCache.get(right)!));
  const base = geometryCache.get(own)!;
  if (cloth === undefined || cloth === CLOTH) return base;
  const key = `${own}:${cloth}`;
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

let sharedMaterial: THREE.MeshStandardMaterial | undefined;

export class Hand {
  /** Origin = the wrist. */
  readonly root = new THREE.Group();
  readonly mesh: THREE.SkinnedMesh;
  private readonly side: 1 | -1;
  private readonly fingerBones: THREE.Bone[][] = [];
  private readonly thumbBones: THREE.Bone[] = [];
  /** All bones that `pose` turns, the tip of the index finger is the third one. */
  readonly fingers: THREE.Bone[] = [];
  private readonly thumbRest: THREE.Quaternion;
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly qa = new THREE.Quaternion();
  private readonly qb = new THREE.Quaternion();

  /**
   * `side`: 1 = right hand, -1 = left hand. `tint` multiplies the colour, to match the skin of a character.
   * `cloth` is the colour of the wrap around the palm (the default is red).
   */
  constructor(side: 1 | -1, tint?: THREE.Color, cloth?: number, detail: HandDetail = 'high') {
    this.side = side;
    const geometry = handGeometry(side, cloth, detail);
    const chains = chainsCache!;
    sharedMaterial ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.64 });
    const material = tint === undefined
      ? sharedMaterial
      : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.64, color: tint });
    this.mesh = new THREE.SkinnedMesh(geometry, material);
    // Bounds for all poses of the fingers: a little more than the open hand.
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    this.mesh.boundingSphere = geometry.boundingSphere!.clone();
    this.mesh.boundingSphere.radius *= 1.3;
    const wrist = new THREE.Bone();
    const bones = [wrist];
    this.thumbRest = this.mirrored(thumbFrame());
    chains.forEach((chain, i) => {
      const list: THREE.Bone[] = [];
      let parent = wrist;
      for (let k = 0; k < 3; k++) {
        const bone = new THREE.Bone();
        bone.name = `${side > 0 ? 'Right' : 'Left'}Finger${i}-${k}`;
        this.fingers.push(bone);
        if (k === 0) bone.position.copy(chain.joints[0]!).setX(chain.joints[0]!.x * side);
        else bone.position.set(0, 0, -chain.joints[k]!.distanceTo(chain.joints[k - 1]!));
        parent.add(bone);
        parent = bone;
        list.push(bone);
        bones.push(bone);
      }
      if (i === 4) {
        list[0]!.quaternion.copy(this.thumbRest);
        this.thumbBones.push(...list);
      } else {
        this.fingerBones.push(list);
      }
    });
    this.mesh.add(wrist);
    this.root.add(this.mesh);
    this.root.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(bones));
    this.pose(HAND_POSES.relaxed);
  }

  /** Sets the joint angles: pose `a`, or the blend from `a` to `b` by `k` (0..1). */
  pose(a: HandPose, b: HandPose = a, k = 0): void {
    for (let i = 0; i < 4; i++) {
      const fa = a.fingers[i]!;
      const fb = b.fingers[i]!;
      const bones = this.fingerBones[i]!;
      for (let j = 0; j < 3; j++) {
        this.joint(this.qa, fa[j]!, j === 0 ? fa[3] : 0, 0);
        if (k > 0) this.qa.slerp(this.joint(this.qb, fb[j]!, j === 0 ? fb[3] : 0, 0), k);
        bones[j]!.quaternion.copy(this.qa);
      }
    }
    for (let j = 0; j < 3; j++) {
      this.joint(this.qa, ...a.thumb[j]!);
      if (k > 0) this.qa.slerp(this.joint(this.qb, ...b.thumb[j]!), k);
      if (j === 0) this.thumbBones[0]!.quaternion.copy(this.thumbRest).multiply(this.qa);
      else this.thumbBones[j]!.quaternion.copy(this.qa);
    }
  }

  private joint(out: THREE.Quaternion, bend: number, turn: number, roll: number): THREE.Quaternion {
    return this.mirrored(out.setFromEuler(this.euler.set(-bend, turn, roll)));
  }

  /** A rotation of the right hand, as the left hand does it. */
  private mirrored(q: THREE.Quaternion): THREE.Quaternion {
    if (this.side < 0) q.set(q.x, -q.y, -q.z, q.w);
    return q;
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
