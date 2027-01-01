import * as THREE from 'three/webgpu';
import { KATANA_IN_HAND } from './hand.ts';
import type { Hand } from './hand.ts';
import { createKatana } from './katana.ts';
import { nunchakuAtRest } from './nunchaku.ts';
import { bake } from './shapes.ts';

/**
 * Weapons of the enemies. All use the frame of the katana: the hand holds the part along +Z near the origin,
 * the working end goes along -Z. `hold()` puts a weapon into the grip of a `Hand`.
 */
export type WeaponKind = 'staff' | 'katana' | 'nunchaku' | 'sword' | 'hammer' | 'bow' | 'greatsword';

const materials = new Map<string, THREE.MeshStandardMaterial>();

function material(color: number, metalness = 0, roughness = 0.75): THREE.MeshStandardMaterial {
  const key = `${color}:${metalness}:${roughness}`;
  let m = materials.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, metalness, roughness });
    materials.set(key, m);
  }
  return m;
}

/** Cylinder along Z from `from` to `to`. */
function rod(radius: number, from: number, to: number, m: THREE.Material, radiusEnd = radius): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusEnd, radius, Math.abs(to - from), 12), m);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.z = (from + to) / 2;
  return mesh;
}

function box(size: [number, number, number], z: number, m: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), m);
  mesh.position.z = z;
  return mesh;
}

const HOLD_Z = 0.1;

function createStaff(): THREE.Group {
  const wood = material(0x6a4628, 0, 0.7);
  const iron = material(0x3a3a40, 0.7, 0.45);
  const group = new THREE.Group();
  group.add(rod(0.019, -1.15, 0.65, wood, 0.017));
  for (const z of [-1.15, -0.95, 0.62]) group.add(rod(0.0225, z, z + 0.05, iron));
  return group;
}

/** Short straight sword of the ninja. */
function createSword(): THREE.Group {
  const steel = material(0xc8ced8, 0.85, 0.25);
  const dark = material(0x16161a, 0.4, 0.6);
  const group = new THREE.Group();
  const blade = box([0.006, 0.034, 0.56], -0.3, steel);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.017, 0.07, 4), steel);
  tip.rotation.x = -Math.PI / 2;
  tip.scale.x = 0.2;
  tip.position.z = -0.615;
  group.add(blade, tip, box([0.07, 0.07, 0.008], 0, dark), rod(0.015, 0.004, 0.2, dark), rod(0.018, 0.2, 0.215, steel));
  return group;
}

/** Great curved sword of the boss: 1.75 m, dark steel with a bright edge, a gold guard and a long red grip. */
function createGreatsword(): THREE.Group {
  const steel = material(0x3b3f4a, 0.9, 0.3);
  const edge = material(0xdfe6f0, 0.9, 0.18);
  const gold = material(0xb98a34, 0.85, 0.35);
  const cord = material(0x6e1712, 0, 0.8);
  const group = new THREE.Group();
  // Outline in the plane of the blade: x = along the blade, y = from the back to the edge.
  const length = 1.3;
  const curve = (t: number): number => 0.13 * t * t;
  const strip = (from: number, to: number, thick: number, m: THREE.Material): THREE.Mesh => {
    const shape = new THREE.Shape();
    const steps = 14;
    const width = (t: number, k: number): number => curve(t) + k * 0.074 * (t > 0.88 ? Math.max(0, (1 - t) / 0.12) ** 0.6 : 1);
    for (let i = 0; i <= steps; i++) shape[i === 0 ? 'moveTo' : 'lineTo']((i / steps) * length, width(i / steps, from));
    for (let i = steps; i >= 0; i--) shape.lineTo((i / steps) * length, width(i / steps, to));
    const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
    // Shape x -> -Z, shape y -> +Y (the back of the sword is on the side of the curve).
    g.translate(0, -0.037, -thick / 2).rotateY(Math.PI / 2);
    return new THREE.Mesh(g, m);
  };
  group.add(strip(0.3, 1, 0.013, steel), strip(0, 0.32, 0.006, edge));
  const guard = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.014, 8), gold);
  guard.rotation.x = Math.PI / 2;
  group.add(guard, box([0.02, 0.09, 0.05], -0.025, gold), rod(0.02, 0.006, 0.42, cord), rod(0.025, 0.41, 0.45, gold));
  for (let z = 0.05; z < 0.4; z += 0.05) group.add(rod(0.0215, z, z + 0.012, material(0x1a1412, 0, 0.9)));
  group.scale.setScalar(1.15);
  return group;
}

/** War hammer of the brute: a long shaft and an iron head. */
function createHammer(): THREE.Group {
  const wood = material(0x4a3020, 0, 0.7);
  const iron = material(0x4a4a52, 0.75, 0.42);
  const group = new THREE.Group();
  group.add(rod(0.026, -0.95, 0.42, wood, 0.023));
  const head = box([0.14, 0.3, 0.16], -0.92, iron);
  group.add(head, box([0.17, 0.06, 0.19], -0.92, material(0x2a2a30, 0.7, 0.5)), rod(0.03, 0.4, 0.45, iron));
  for (const y of [-0.16, 0.16]) {
    const face = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.18), iron);
    face.position.set(0, y, -0.92);
    group.add(face);
  }
  return group;
}

/** Bow: the grip is at the hold point, the limbs go along Z, the string is on the +Y side (to the archer). */
function createBow(): THREE.Group {
  const wood = material(0x5a3a1e, 0, 0.6);
  const group = new THREE.Group();
  const half = 0.62;
  const depth = 0.2;
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= 12; i++) {
    const u = (i / 12) * 2 - 1;
    points.push(new THREE.Vector3(0, depth * u * u, HOLD_Z + u * half));
  }
  const limbs = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 24, 0.013, 8), wood);
  const grip = rod(0.018, HOLD_Z - 0.07, HOLD_Z + 0.07, material(0x2a1a12, 0, 0.9));
  const cord = rod(0.0025, HOLD_Z - half, HOLD_Z + half, material(0xd8d0b8, 0, 0.9));
  cord.position.y = depth;
  group.add(limbs, grip, cord);
  return group;
}

const MAKERS: Record<WeaponKind, () => THREE.Group> = {
  staff: createStaff, katana: () => createKatana().group, nunchaku: nunchakuAtRest,
  sword: createSword, hammer: createHammer, bow: createBow,
  greatsword: createGreatsword,
};

const templates = new Map<WeaponKind, THREE.Group>();

/** A weapon model. The katana and the nunchaku are made in parts that are baked already. All weapons of a kind share their geometry. */
export function createWeapon(kind: WeaponKind): THREE.Group {
  let template = templates.get(kind);
  if (!template) {
    template = MAKERS[kind]();
    template.traverse((o) => (o.castShadow = true));
    if (kind !== 'katana' && kind !== 'nunchaku') bake(template);
    templates.set(kind, template);
  }
  return template.clone();
}

/** Middle of the closed fist in the frame of the right hand: the weapon turns around this point. */
const FIST_CENTRE = new THREE.Vector3(0, -0.029, -0.074);
const PALM_NORMAL = new THREE.Vector3(0, 1, 0);

/**
 * Puts a weapon into the grip of a hand. For the left hand the grip is the mirror image.
 * `turn` turns the weapon in the fist around the palm normal (radians). 0 is the grip of a sword: the working end
 * comes out at the thumb, across the forearm. About 1.5 is the grip of a spear at rest: the long end goes up along
 * the arm, so that a staff stands when the arm hangs.
 */
export function hold(hand: Hand, side: 1 | -1, weapon: THREE.Object3D, turn = 0): void {
  const rotation = new THREE.Quaternion().setFromAxisAngle(PALM_NORMAL, turn);
  const p = KATANA_IN_HAND.position.clone().sub(FIST_CENTRE).applyQuaternion(rotation).add(FIST_CENTRE);
  const q = rotation.multiply(KATANA_IN_HAND.quaternion);
  weapon.position.set(p.x * side, p.y, p.z);
  if (side > 0) weapon.quaternion.copy(q);
  else weapon.quaternion.set(q.x, -q.y, -q.z, q.w);
  hand.root.add(weapon);
}

/** Arrow in flight: the point looks along -Z. */
export function createArrow(): THREE.Group {
  const group = new THREE.Group();
  group.add(rod(0.007, -0.38, 0.38, material(0x8a6a3a, 0, 0.7)));
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.07, 6), material(0x9aa0aa, 0.8, 0.35));
  head.rotation.x = -Math.PI / 2;
  head.position.z = -0.41;
  group.add(head);
  for (let i = 0; i < 3; i++) {
    const feather = new THREE.Mesh(new THREE.BoxGeometry(0.002, 0.03, 0.1), material(0xe8e0d0, 0, 0.9));
    feather.position.set(0, 0.018, 0.31);
    const holder = new THREE.Group();
    holder.rotation.z = (i / 3) * Math.PI * 2;
    holder.add(feather);
    group.add(holder);
  }
  group.traverse((o) => (o.castShadow = true));
  return group;
}
