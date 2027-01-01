import * as THREE from 'three/webgpu';

/**
 * Parts of wooden things and the way they break. Only data, no meshes: `woodwork.ts` shows the pieces. Each part has its length
 * along its own Y axis, its width along X and its thickness along Z.
 */
export type PartShape = 'plank' | 'rod' | 'stave' | 'hoop' | 'half' | 'soft';
/** A piece of a broken thing. `snapped` pieces have one rough end, `cut` pieces one clean end with light wood (up). */
export type PieceShape = PartShape | 'snapped' | 'snappedRod' | 'cut' | 'cutRod';

type V3 = [number, number, number];

export interface WoodPart {
  shape: PartShape;
  size: V3;
  at: V3;
  quat: THREE.Quaternion;
  color: number;
  /** Stone and iron: the strike hardly moves them. */
  heavy?: boolean;
}

export interface WoodPiece extends Omit<WoodPart, 'shape'> {
  shape: PieceShape;
}

/** Strike on a wooden thing, in the space of its parts. `force` 1 = one cut with the katana. */
export interface Strike {
  point: THREE.Vector3;
  by: 'blade' | 'blunt';
  force: number;
}

const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

/** Box with its centre at `at`. The turns go around X, then Y, then Z. */
export function boxPart(size: V3, at: V3, color: number, turn: V3 = [0, 0, 0]): WoodPart {
  const [thin, mid, long] = [0, 1, 2].sort((a, b) => size[a]! - size[b]! || a - b) as V3;
  const axis = (k: number): THREE.Vector3 => new THREE.Vector3().setComponent(k, 1);
  const [x, y] = [axis(mid), axis(long)];
  const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)));
  quat.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn, 'ZYX')));
  return { shape: 'plank', size: [size[mid]!, size[long]!, size[thin]!], at, quat, color };
}

const STAVE = 0x86664c;
const STAVE_DARK = 0x6c503a;
const BARREL_IRON = 0x76818e;
/** Radius of the barrel at the middle and at the ends, for a height of 1.05 m. */
const BARREL = { middle: 0.36, end: 0.29, height: 1.05, staves: 14 };

/** Bowed staves, four hoops, and two lids of five boards. */
function barrelParts(): WoodPart[] {
  const parts: WoodPart[] = [];
  const { middle, end, height, staves } = BARREL;
  const width = (2 * Math.PI * middle) / staves;
  for (let i = 0; i < staves; i++) {
    const a = (i / staves) * Math.PI * 2;
    const quat = new THREE.Quaternion().setFromAxisAngle(Y, a);
    parts.push({
      shape: 'stave', size: [width, height, 0.028], at: [Math.sin(a) * middle, height / 2, Math.cos(a) * middle], quat,
      color: i % 3 === 1 ? STAVE_DARK : STAVE,
    });
  }
  const flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  for (const [y, r] of [[0.07, end], [0.34, middle], [0.71, middle], [0.98, end]] as const) {
    parts.push({ shape: 'hoop', size: [r * 2 + 0.02, r * 2 + 0.02, 0.05], at: [0, y, 0], quat: flat.clone(), color: BARREL_IRON });
  }
  for (const y of [0.07, 0.97]) {
    for (let i = 0; i < 5; i++) {
      const z = (i - 2) * 0.108;
      parts.push(boxPart([2 * Math.sqrt(0.28 ** 2 - z * z), 0.024, 0.104], [0, y, z], STAVE_DARK));
    }
  }
  return parts;
}

/** Cube of 1 m: a frame of beams, boards between them, one cross beam on each side. */
function crateParts(): WoodPart[] {
  const [beam, board] = [0x4c3c2e, 0x80552f];
  const parts: WoodPart[] = [];
  const e = 0.455;
  for (const a of [-e, e]) {
    for (const b of [-e, e]) {
      parts.push(boxPart([0.09, 1, 0.09], [a, 0.5, b], beam));
      parts.push(boxPart([0.82, 0.09, 0.09], [0, 0.5 + a, b], beam), boxPart([0.09, 0.09, 0.82], [a, 0.5 + b, 0], beam));
    }
  }
  for (let i = 0; i < 4; i++) {
    const y = 0.5 + (i - 1.5) * 0.205;
    for (const side of [-0.43, 0.43]) {
      parts.push(boxPart([0.84, 0.195, 0.025], [0, y, side], board), boxPart([0.025, 0.195, 0.84], [side, y, 0], board));
    }
    parts.push(boxPart([0.84, 0.025, 0.195], [0, 0.05, y - 0.5], board));
  }
  for (const side of [-0.46, 0.46]) {
    parts.push(boxPart([0.09, 1.08, 0.04], [0, 0.5, side], beam, [0, 0, 0.78]),
      boxPart([0.04, 1.08, 0.09], [side, 0.5, 0], beam, [0.78, 0, 0]));
  }
  return parts;
}

/** Post with a head, a cross arm and two sticks, in a foot of stone. */
function dummyParts(): WoodPart[] {
  const [wood, dark, rope, stone] = [0x6e4a36, 0x56392a, 0xb89a68, 0x8a7268];
  const turn = (x: number, z: number): THREE.Quaternion => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, 0, z));
  return [
    { shape: 'rod', size: [0.15, 1.3, 0.15], at: [0, 0.8, 0], quat: turn(0, 0), color: wood },
    { shape: 'rod', size: [0.19, 0.3, 0.19], at: [0, 1.66, 0], quat: turn(0, 0), color: dark },
    { shape: 'rod', size: [0.07, 0.56, 0.07], at: [0, 1.42, 0], quat: turn(0, Math.PI / 2), color: dark },
    { shape: 'rod', size: [0.05, 0.4, 0.05], at: [0, 1.1, 0.14], quat: turn(Math.PI / 2, 0), color: dark },
    { shape: 'hoop', size: [0.2, 0.2, 0.03], at: [0, 1.05, 0], quat: turn(Math.PI / 2, 0), color: rope },
    { shape: 'hoop', size: [0.2, 0.2, 0.03], at: [0, 1.25, 0], quat: turn(Math.PI / 2, 0), color: rope },
    { ...boxPart([0.36, 0.14, 0.36], [0, 0.07, 0], stone), heavy: true },
  ];
}

const MADE: Record<string, () => WoodPart[]> = {
  barrel: barrelParts, 'star-barrel': barrelParts, crate: crateParts, 'training-dummy': dummyParts,
};
const known = new Map<string, WoodPart[]>();

/** Parts of the things that come from a model file. Furniture: `furnitureParts`. */
export function modelParts(material: string): readonly WoodPart[] | undefined {
  const parts = known.get(material) ?? MADE[material]?.();
  if (parts) known.set(material, parts);
  return parts;
}

/** Shorter parts stay in one piece. */
const SPLITS_FROM = 0.24;
/** Farther from the strike than this (force 1), a part stays in one piece. */
const SPLIT_REACH = 0.32;

/**
 * The pieces of a thing after the last strike. Near the strike a blade cuts the parts clean or splits them along the grain; a fist,
 * a foot or a staff snaps them with rough ends. The other parts come apart whole.
 */
export function breakUp(parts: readonly WoodPart[], strike: Strike, rand: () => number): WoodPiece[] {
  const out: WoodPiece[] = [];
  const centre = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const blade = strike.by === 'blade';
  const reach = SPLIT_REACH * Math.sqrt(strike.force);
  for (const part of parts) {
    const [width, length, thick] = part.size;
    const wood = part.shape === 'plank' || part.shape === 'rod' || part.shape === 'stave';
    if (!wood || part.heavy || length < SPLITS_FROM) {
      out.push({ ...part });
      continue;
    }
    centre.set(...part.at);
    axis.copy(Y).applyQuaternion(part.quat);
    const along = THREE.MathUtils.clamp(axis.dot(strike.point) - axis.dot(centre), -length / 2, length / 2);
    const gap = centre.addScaledVector(axis, along).distanceTo(strike.point) - width / 2;
    if (gap > reach && rand() > (blade ? 0.06 : 0.2) * strike.force) {
      out.push({ ...part });
      continue;
    }
    const piece = (shape: PieceShape, size: V3, x: number, y: number, over = false): WoodPiece => {
      const at = new THREE.Vector3(x, y, 0).applyQuaternion(part.quat).add(centre.set(...part.at));
      const quat = part.quat.clone();
      // The broken end is the upper one: the other half stands on its head.
      if (over) quat.multiply(new THREE.Quaternion().setFromAxisAngle(Z, Math.PI));
      return { shape, size, at: at.toArray(), quat, color: part.color };
    };
    const round = part.shape === 'rod';
    if (blade && !round && width > 0.09 && rand() < 0.45) {
      // Along the grain: two long strips.
      const first = width * (0.35 + rand() * 0.3);
      out.push(piece(part.shape, [first, length, thick], (first - width) / 2, 0));
      out.push(piece(part.shape, [width - first, length, thick], first / 2, 0));
      continue;
    }
    const at = THREE.MathUtils.clamp(along / length + (rand() - 0.5) * (blade ? 0.08 : 0.24), -0.32, 0.32);
    const [low, high] = [length * (0.5 + at), length * (0.5 - at)];
    const shape: PieceShape = blade ? (round ? 'cutRod' : 'cut') : round ? 'snappedRod' : 'snapped';
    out.push(piece(shape, [width, low, thick], 0, (low - length) / 2), piece(shape, [width, high, thick], 0, (length - high) / 2, true));
  }
  return out;
}
