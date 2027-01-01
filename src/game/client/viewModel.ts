import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { approach, keepOutOfSurfaceBuffers, PoseBlend, SteadySlerp } from '../../engine/view/index.ts';
import type { PlayerMotion } from './playerMotion.ts';
import { Hand, KATANA_IN_HAND, KATANA_IN_LEFT_HAND, STAR_IN_HAND } from './hand.ts';
import { HERO_POSES, heroHand, heroHold } from './heroHand.ts';
import { bake, ball, mesh } from './shapes.ts';
import type { Triple } from './shapes.ts';
import { getTexture } from './textures.ts';
import type { StrikeKind, Weapon } from '../sim/index.ts';
import { Nunchaku, OTHER_STICK } from './nunchaku.ts';
import { NunchakuHands } from './nunchakuHands.ts';
import type { HandSide } from './nunchakuHands.ts';
import { addPoint } from './poseTrack.ts';
import type { PointSet } from './poseTrack.ts';
import { isCut, isKick, STRIKE_SECONDS, strikeBlend } from './strikes.ts';
import { createWeapon } from './weapons.ts';

/** Speed of the change into a block and out of it, per second, and the time of the shake when a strike lands on it. */
const BLOCK_RATE = 14;
const JOLT_SECONDS = 0.22;
/** Parts of the swing as a fraction of its time: raise, cut, hold, then return. The simulation hits in the middle of the cut. */
export const U_RAISE = 0.16;
export const U_CUT = 0.4;
export const U_HOLD = 0.56;
const THROW_SECONDS = 0.36;
/** Time of the change into a throw, and into the hold of the other hand when the nunchaku goes to it. */
const THROW_BLEND = 0.05;
const PASS_BLEND = 0.1;
/** Speed of the change between hands at rest and hands at work, per second (sway of the hands). */
const BUSY_RATE = 14;
const BLOOD_SECONDS = 7;
const TRAIL_SAMPLES = 12;
const TRAIL_STEP_SECONDS = 0.007;
const BLADE_LENGTH = 0.72;
/** Point near the end of a weapon in its frame, for `trackPoses`. */
export const WEAPON_TIP: Triple = [0, 0, -0.7];
/** Size of the star in the hand relative to the flying star (the flying one is larger, so that the player can see it). */
const HAND_STAR_SCALE = 0.6;

const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
const SLEEVE = 0x1d2433;

/** Position (x, y, z) and Euler rotation (x, y, z) of the left hand in camera space. */
type Pose = [number, number, number, number, number, number];

/** Place of the katana in camera space (x = right, y = up, z = to the player). */
export interface Grip {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
}

/** Katana with the guard at `hand`, the blade along `blade` and the cutting edge toward `edge`. */
function gripAt(hand: Triple, blade: Triple, edge: Triple): Grip {
  const z = new THREE.Vector3(...blade).normalize().negate();
  const e = new THREE.Vector3(...edge);
  const y = e.addScaledVector(z, -e.dot(z)).normalize().negate();
  const x = new THREE.Vector3().crossVectors(y, z);
  return { pos: new THREE.Vector3(...hand), quat: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)) };
}

/** A cut from one place of the katana to the next. The edge leads: it looks along the path of the blade. */
function cut(hand: Triple, blade: Triple, handEnd: Triple, bladeEnd: Triple, edge?: Triple): { wind: Grip; end: Grip } {
  const lead: Triple = edge ?? [bladeEnd[0] - blade[0], bladeEnd[1] - blade[1], bladeEnd[2] - blade[2]];
  return { wind: gripAt(hand, blade, lead), end: gripAt(handEnd, bladeEnd, lead) };
}

// Right hand at rest: low on the right, the blade points up, forward and to the centre.
const RIGHT_REST = gripAt([0.2, -0.17, -0.4], [-0.3, 0.52, -0.8], [0.1, -0.8, -0.55]);
/**
 * The cuts, used one after the other. Each starts near the end of the one before, so a row of attacks flows.
 * The outside view (`HeroView`) has a body motion for each of them, in the same order.
 */
const CUTS: { wind: Grip; end: Grip }[] = [
  // Down from the right shoulder to the left hip.
  cut([0.27, -0.05, -0.36], [0.35, 0.85, 0.35], [-0.12, -0.27, -0.5], [-0.75, -0.45, -0.5]),
  // Flat backhand from the left to the right.
  cut([-0.06, -0.2, -0.42], [-0.9, 0.12, 0.05], [0.32, -0.17, -0.44], [0.85, 0.04, -0.5]),
  // Flat from the right to the left.
  cut([0.32, -0.15, -0.4], [0.9, 0.15, 0.12], [-0.1, -0.21, -0.48], [-0.85, 0, -0.45]),
  // Up from the left hip to the right shoulder.
  cut([-0.08, -0.3, -0.44], [-0.6, -0.7, -0.3], [0.3, -0.02, -0.42], [0.55, 0.75, -0.2]),
  // Straight down from above the head.
  cut([0.14, 0.02, -0.36], [0.1, 0.9, 0.4], [0.08, -0.3, -0.5], [-0.05, -0.45, -0.9]),
];
/** Heavy cut in two hands, from far above the head down to the knees. */
const CLEAVE = cut([0.07, 0.1, -0.34], [0.05, 0.75, 0.65], [0.03, -0.36, -0.52], [-0.05, -0.62, -0.78]);
/** Stab out of a run: the blade goes back beside the hip, then straight to the target. */
const DASH = cut([0.26, -0.22, -0.16], [-0.1, 0.06, -1], [0.1, -0.15, -0.66], [-0.08, 0.05, -1], [0.1, -0.8, -0.55]);
/** Strike down from a jump, from above the right shoulder. */
const PLUNGE = cut([0.22, 0.08, -0.32], [0.3, 0.85, 0.45], [0.02, -0.36, -0.5], [-0.3, -0.75, -0.6]);
/** Block: the weapon is across the way of the strike, in front of the face. `HeroView` uses the same place. */
export const KATANA_BLOCK = gripAt([0.24, -0.17, -0.44], [-0.92, 0.38, -0.12], [0, 0.35, -0.9]);
export const STAFF_BLOCK = gripAt([0.27, -0.17, -0.42], [-0.9, 0.42, -0.12], [0.1, -0.6, -0.75]);
/** Place of the left hand on the grip of the katana, behind the right hand. */
export const KATANA_HANDS = 0.115;
/** Number of different cuts. */
export const CUT_COUNT = CUTS.length;
/**
 * Nunchaku. The frame is the frame of the katana: the chain end of the held stick looks where the blade looks.
 * At rest the stick leans forward, so that the free stick hangs in front of the hand.
 */
const NUNCHAKU_REST = gripAt([0.21, -0.2, -0.42], [-0.18, 0.62, -0.75], [0.1, -0.75, -0.6]);
/** Strikes of the nunchaku, used one after the other: the hand goes on the path of a katana cut, the free stick follows it. */
const NUNCHAKU_STRIKES = [CUTS[0]!, CUTS[1]!, CUTS[4]!, CUTS[3]!];
export const NUNCHAKU_STRIKE_COUNT = NUNCHAKU_STRIKES.length;
/** Parts of a nunchaku strike as fractions of its time. The simulation hits in the middle of the strike. */
const N_RAISE = 0.12;
const N_STRIKE = 0.38;
const N_HOLD = 0.52;
/**
 * Spin: the hand is in front of the chest, the held stick points up and its chain end goes `SPIN_TURNS` times around
 * a circle (a turn of the wrist). `SPIN_LEAN` is the sine of the angle of the stick against the vertical.
 */
const SPIN = gripAt([0.1, -0.2, -0.52], [0, 1, 0], [0, 0, -1]);
const SPIN_LEAN = 0.72;
const SPIN_TURNS = 1.5;
const SPIN_FROM = 0.12;
const SPIN_TO = 0.72;
/**
 * Staff, in two hands. The frame is the frame of the katana in the right hand (the rear hand): the long end of the staff
 * looks where the blade looks. The left hand holds the staff `STAFF_HANDS` metres nearer to that end.
 */
const STAFF_REST = gripAt([0.25, -0.31, -0.3], [-0.42, 0.42, -0.8], [0.1, -0.8, -0.55]);
export const STAFF_HANDS = 0.42;
/** Wide strikes of the staff, used in turn: down from the right shoulder, flat from the left to the right, up from the left hip. */
const STAFF_STRIKES = [
  cut([0.3, -0.1, -0.3], [0.45, 0.85, -0.15], [0.06, -0.3, -0.4], [-0.8, -0.3, -0.55]),
  cut([0.02, -0.26, -0.3], [-0.9, 0.2, -0.25], [0.28, -0.24, -0.4], [0.75, 0.02, -0.65]),
  // Up from the left hip.
  cut([0.05, -0.38, -0.32], [-0.6, -0.55, -0.55], [0.27, -0.1, -0.4], [0.3, 0.7, -0.6]),
];
/** Thrust: the staff goes back along its line, then out to the target. */
const STAFF_THRUST = cut([0.27, -0.2, -0.1], [-0.14, 0.04, -1], [0.17, -0.17, -0.62], [-0.1, 0.02, -1], [0.1, -0.8, -0.55]);
/** Strikes of the staff out of a run and from a jump. */
const STAFF_DASH = cut([0.27, -0.2, -0.04], [-0.14, 0.04, -1], [0.14, -0.15, -0.7], [-0.1, 0.02, -1], [0.1, -0.8, -0.55]);
const STAFF_PLUNGE = cut([0.26, 0.0, -0.26], [0.1, 0.95, 0.1], [0.1, -0.36, -0.4], [-0.15, -0.5, -0.8]);
/** Full turn: the staff goes flat around the player, in the right hand only. */
const WHIRL_HAND: Triple = [0.12, -0.34, -0.48];
const WHIRL_TURNS = 1.75;
const WHIRL_RISE = 0.1;
/** Parts of a staff strike as fractions of its time. The simulation hits at the end of the strike part. */
const S_RAISE = 0.16;
const S_STRIKE = 0.36;
const S_HOLD = 0.5;
// Left hand: thumb up, palm to the centre, a star between thumb and fingers. Cocked across the body, then flicked out.
const LEFT_REST: Pose = [-0.23, -0.25, -0.42, 0.55, -0.35, 2.35];
const LEFT_EMPTY: Pose = [-0.27, -0.27, -0.4, 0.75, -0.35, 1.6];
/** Left hand when the right hand has a weapon: open and low, ready for balance. */
const LEFT_FREE: Pose = [-0.27, -0.3, -0.4, 0.85, -0.3, 1.45];
/**
 * Nunchaku in two hands: the sticks in one line in front of the chest, the chain tight between them.
 * This is the frame of the stick in the right hand; `otherStick()` gives the frame of the stick in the left hand.
 */
export const NUNCHAKU_BOTH = gripAt([0.2, -0.18, -0.5], [-1, 0.1, 0.05], [0, 0.6, -0.8]);
const LEFT_COCKED: Pose = [-0.02, -0.2, -0.34, 0.35, -1, 1.9];
const LEFT_OUT: Pose = [-0.2, -0.16, -0.62, 0.15, 0.25, 0.7];

/**
 * Bare hands. All poses are for the left hand (wrist at the place, fingers along -Z before the rotation); the right
 * hand uses the mirror image. The fist is upright (thumb on top), as in the chain punches of southern kung fu.
 */
const GUARD_LEAD: Pose = [-0.17, -0.21, -0.47, 0.95, -0.15, 1.45];
const GUARD_REAR: Pose = [-0.21, -0.25, -0.4, 1.0, -0.2, 1.5];
const PUNCH_OUT: Pose = [-0.035, -0.1, -0.84, 0.1, 0.1, 1.5];
const BACKFIST_WIND: Pose = [0.02, -0.14, -0.36, 0.5, -1.0, 1.4];
const BACKFIST_OUT: Pose = [-0.1, -0.06, -0.72, 0.75, 0.5, 1.75];
/** Hook: the fist goes out to the side, then across the front with the elbow high and the palm down. */
const HOOK_WIND: Pose = [-0.36, -0.16, -0.44, 0.4, -0.35, 1.2];
const HOOK_OUT: Pose = [0.05, -0.08, -0.6, 0.1, -1.15, 0.35];
/** Uppercut: the fist goes down, then up in front of the face with the palm to the player. */
const UPPERCUT_WIND: Pose = [-0.2, -0.42, -0.34, 0.5, -0.1, 2.4];
const UPPERCUT_OUT: Pose = [-0.03, 0.03, -0.6, 1.45, 0, 3.0];
const PALM_WIND: Pose = [-0.16, -0.22, -0.36, 1.15, 0, 0.5];
const PALM_OUT: Pose = [-0.115, -0.1, -0.74, 1.32, 0, 0.22];
/** Block with the forearms: the fists are up in front of the face, one nearer than the other. */
const BLOCK_LEAD: Pose = [-0.09, -0.07, -0.44, 1.35, -0.35, 1.5];
const BLOCK_REAR: Pose = [-0.07, -0.13, -0.36, 1.3, -0.3, 1.5];
const ELBOW_WIND: Pose = [-0.34, -0.2, -0.3, 0.55, -0.4, 1.1];
const ELBOW_END: Pose = [0.07, -0.13, -0.36, 0.15, -1.45, 0.2];
/** In a kick the arms open for balance. */
const KICK_LEAD: Pose = [-0.3, -0.24, -0.44, 0.8, 0.1, 1.5];
const KICK_REAR: Pose = [-0.34, -0.3, -0.34, 0.7, 0.2, 1.5];
/**
 * Time to put a weapon away and to draw the next one, in seconds. The arms go down below the view and come back: a turn about the
 * shoulders (radians) and a drop (metres). The tip of the staff must be out of the picture when the weapon changes.
 */
const SWAP_SECONDS = 0.36;
const SWAP_TURN = 1.15;
const SWAP_DROP = 0.12;
/** From this part of the way down on, nothing of the hands is in the picture. */
const SWAP_HIDDEN = 0.97;
/** Time of the change from a strike into a block that stops it. */
const STOP_BLEND = 0.1;
/** Direction from the wrist to the elbow in camera space, for a hand at rest and for the elbow strike. */
const ELBOW_REST: Triple = [0.3, -0.62, 0.72];
const ELBOW_STRIKE: Triple = [0.85, -0.05, -0.35];

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
const clamp01 = (v: number): number => clamp(v, 0, 1);
const smooth = (v: number): number => v * v * (3 - 2 * v);
const easeOut = (v: number): number => 1 - (1 - v) * (1 - v);

function mix(a: Pose, b: Pose, k: number, out: Pose): void {
  for (let i = 0; i < 6; i++) out[i] = a[i]! + (b[i]! - a[i]!) * k;
}

/** Pose of the right hand that is the mirror image of a left-hand pose. */
function mirrorPose(p: Pose, out: Pose): Pose {
  out[0] = -p[0];
  out[1] = p[1];
  out[2] = p[2];
  out[3] = p[3];
  out[4] = -p[4];
  out[5] = -p[5];
  return out;
}

const mixQuat = new THREE.Quaternion();

/** `out` can be one of the two grips. */
function mixGrip(a: Grip, b: Grip, k: number, out: Grip): void {
  out.pos.lerpVectors(a.pos, b.pos, k);
  // `slerpQuaternions` gives a wrong result when the target is also its second quaternion.
  out.quat.copy(mixQuat.slerpQuaternions(a.quat, b.quat, k));
}

/** Moves the grip `b` back on the way to `a`: at `k` = 1 it stays. Both can move while `k` changes (`SteadySlerp`). */
function joinGrip(a: Grip, b: Grip, k: number, turn: SteadySlerp): void {
  b.pos.lerpVectors(a.pos, b.pos, k);
  turn.mix(a.quat, b.quat, k, b.quat);
}

const newGrip = (): Grip => ({ pos: RIGHT_REST.pos.clone(), quat: RIGHT_REST.quat.clone() });

/** Changes a grip into its mirror image: the same grip for the other hand. */
function mirrorGrip(g: Grip): Grip {
  g.pos.x = -g.pos.x;
  g.quat.set(g.quat.x, -g.quat.y, -g.quat.z, g.quat.w);
  return g;
}

/** Frame of the second stick of the nunchaku for a hold in two hands, from the frame of the first stick. */
function otherStick(g: Grip, out: Grip): Grip {
  out.pos.copy(OTHER_STICK.position).applyQuaternion(g.quat).add(g.pos);
  out.quat.copy(g.quat).multiply(OTHER_STICK.quaternion);
  return out;
}

/** Weapon frame of a left hand with the wrist in `pose`. */
function gripOfLeftHand(pose: Pose): Grip {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pose[3], pose[4], pose[5]));
  const pos = KATANA_IN_LEFT_HAND.position.clone().applyQuaternion(q).add(new THREE.Vector3(pose[0], pose[1], pose[2]));
  return { pos, quat: q.multiply(KATANA_IN_LEFT_HAND.quaternion) };
}

/** Weapon frames of the hand that does not hold the nunchaku, and of the two-hand hold seen from the left hand. */
const NUNCHAKU_FREE_LEFT = gripOfLeftHand(LEFT_FREE);
const NUNCHAKU_FREE_RIGHT = mirrorGrip(gripOfLeftHand(LEFT_FREE));
const NUNCHAKU_BOTH_LEFT = otherStick(NUNCHAKU_BOTH, newGrip());
const WRIST_IN_LEFT_GRIP = KATANA_IN_LEFT_HAND.quaternion.clone().invert();

/**
 * Four-point throwing star: sharpened edges (wide bevel), centre hole and a raised ring on both faces.
 * Shared by the hand model and by flying projectiles. Lies in the XZ plane.
 */
export function createShurikenGeometry(radius = 0.1): THREE.BufferGeometry {
  const bevelSize = radius * 0.09;
  const outer = radius - bevelSize;
  const shape = new THREE.Shape();
  const points = 4;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : outer * 0.3;
    const a = (i / (points * 2)) * Math.PI * 2;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();
  const hole = new THREE.Path();
  hole.absarc(0, 0, radius * 0.1, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const half = radius * 0.012;
  const bevelThickness = radius * 0.028;
  const star = new THREE.ExtrudeGeometry(shape, { depth: half * 2, bevelEnabled: true, bevelSize, bevelThickness, bevelSegments: 1 });
  star.translate(0, 0, -half);
  const parts: THREE.BufferGeometry[] = [star];
  for (const side of [-1, 1]) {
    const ring = new THREE.TorusGeometry(radius * 0.17, radius * 0.03, 6, 20).toNonIndexed();
    ring.scale(1, 1, 0.6);
    ring.translate(0, 0, side * (half + bevelThickness));
    parts.push(ring);
  }
  const g = mergeGeometries(parts, false);
  g.rotateX(Math.PI / 2);
  return g;
}

/**
 * Curved single-edge blade as a lofted cross-section: flat spine, ridge line, temper line (hamon) and edge.
 * Length goes along -Z, the cutting edge looks down (-Y). Vertex colours make the polished and the frosted steel;
 * UV: u = length, v = position around the cross-section (used by the blood layer).
 */
function createBladeGeometry(): THREE.BufferGeometry {
  const stations = 56;
  const ring = 7;
  const tipStart = 0.93;
  const rows: { p: Triple; c: number }[][] = [];
  for (let i = 0; i <= stations; i++) {
    const t = i / stations;
    const centre = 0.034 * t * t;
    const height = 0.032 - 0.007 * t;
    const s = t <= tipStart ? 0 : (t - tipStart) / (1 - tipStart);
    // In the tip the edge curves up to the spine and the blade gets thin.
    const thin = 1 - s * s;
    const top = centre + height / 2;
    const lift = (y: number): number => y + (top - y) * s * s;
    const ridge = lift(centre + height * 0.16);
    const edge = lift(centre - height / 2);
    const wave = 0.5 + 0.2 * Math.sin(t * 38) + 0.1 * Math.sin(t * 91 + 1);
    const hamon = edge + (ridge - edge) * (0.3 + 0.22 * wave);
    const z = -t * BLADE_LENGTH;
    rows.push([
      { p: [-0.0011 * thin, top, z], c: 0.62 },
      { p: [0.0011 * thin, top, z], c: 0.62 },
      { p: [0.0034 * thin, ridge, z], c: 0.7 },
      { p: [0.0022 * thin, hamon, z], c: 0.55 },
      { p: [0, edge, z], c: 1 },
      { p: [-0.0022 * thin, hamon, z], c: 0.55 },
      { p: [-0.0034 * thin, ridge, z], c: 0.7 },
    ]);
  }
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const push = (i: number, j: number): void => {
    const v = rows[i]![j % ring]!;
    positions.push(...v.p);
    // The hamon line itself is dark only on its polished side; the edge side of it is frosted white.
    colors.push(v.c, v.c, v.c * 1.02);
    uvs.push(i / stations, j / ring);
  };
  for (let i = 0; i < stations; i++) {
    for (let j = 0; j < ring; j++) {
      push(i, j); push(i + 1, j); push(i + 1, j + 1);
      push(i, j); push(i + 1, j + 1); push(i, j + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

/** Alpha map of blood on the blade: streaks along the length and drops, most of it near the edge and the tip. */
function createBladeBloodTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, w, h);
  let s = 77;
  const rand = (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  g.fillStyle = '#fff';
  for (let i = 0; i < 26; i++) {
    const x = w * (0.22 + rand() * 0.78);
    const y = rand() * h;
    const len = 6 + rand() * 40;
    g.globalAlpha = 0.6 + rand() * 0.4;
    g.fillRect(x - len, y, len, 2 + rand() * 3.5);
    g.beginPath();
    g.arc(x, y + 2, 2.5 + rand() * 3, 0, Math.PI * 2);
    g.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  return texture;
}

/** Sleeve of the forearm. The wrist is the origin and the elbow is along -Y; the cloth between the two belongs to the hand. */
function createSleeve(material: THREE.Material): THREE.Group {
  const arm = new THREE.Group();
  arm.add(mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.54, 16), material, 0, -0.4, 0));
  const cuff = mesh(new THREE.TorusGeometry(0.05, 0.007, 6, 18), material, 0, -0.134, 0);
  cuff.rotation.x = Math.PI / 2;
  arm.add(cuff);
  bake(arm);
  return arm;
}

/** Katana model with its blood layer. The guard is at the origin, the blade goes along -Z, the grip along +Z. */
export interface Katana {
  group: THREE.Group;
  bloodMesh: THREE.Mesh;
  bloodMaterial: THREE.MeshStandardMaterial;
}

export function createKatana(): Katana {
  const steel = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.85, roughness: 0.2, side: THREE.DoubleSide });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc19a45, metalness: 0.85, roughness: 0.32 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x2a2a30, metalness: 0.7, roughness: 0.5 });
  const wrapTexture = getTexture('wrap')!.clone();
  wrapTexture.repeat.set(1, 7);
  wrapTexture.needsUpdate = true;
  const grip = new THREE.MeshStandardMaterial({
    color: 0x9c2a22, map: wrapTexture, bumpMap: wrapTexture, bumpScale: 1.5, roughness: 0.85,
  });
  // Katana: the guard is at the origin, the blade goes along -Z, the grip along +Z.
  const fittings = new THREE.Group();
  // Blade collar (habaki) and the two washers at the guard.
  fittings.add(mesh(new THREE.BoxGeometry(0.0105, 0.035, 0.03), brass, 0, 0.0005, -0.02));
  for (const z of [-0.0055, 0.0055]) {
    const washer = mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.0018, 20), brass, 0, 0, z);
    washer.rotation.x = Math.PI / 2;
    washer.scale.set(0.8, 1, 1.25);
    fittings.add(washer);
  }
  // Guard (tsuba): iron disc with two openings and a brass rim.
  const disc = new THREE.Shape();
  disc.absarc(0, 0, 0.041, 0, Math.PI * 2, false);
  for (const side of [-1, 1]) {
    const opening = new THREE.Path();
    opening.absellipse(side * 0.024, 0, 0.007, 0.012, 0, Math.PI * 2, true);
    disc.holes.push(opening);
  }
  const tsubaGeometry = new THREE.ExtrudeGeometry(disc, {
    depth: 0.004, bevelEnabled: true, bevelSize: 0.0015, bevelThickness: 0.0015, bevelSegments: 1, curveSegments: 24,
  });
  tsubaGeometry.translate(0, 0, -0.002);
  fittings.add(mesh(tsubaGeometry, iron));
  fittings.add(mesh(new THREE.TorusGeometry(0.0425, 0.003, 6, 28), brass));
  // Grip: collar, wrapped core, side ornaments, pommel cap with the cord knot.
  const oval = (m: THREE.Mesh): THREE.Mesh => {
    m.rotation.x = Math.PI / 2;
    m.scale.set(0.8, 1, 1.25);
    return m;
  };
  fittings.add(oval(mesh(new THREE.CylinderGeometry(0.0185, 0.0185, 0.014, 16), brass, 0, 0, 0.014)));
  fittings.add(oval(mesh(new THREE.CylinderGeometry(0.0165, 0.0178, 0.232, 16), grip, 0, 0, 0.137)));
  for (const side of [-1, 1]) {
    fittings.add(ball(brass, [side * 0.0138, 0.002, 0.1 + side * 0.03], 0.006, [0.5, 1, 2.6]));
  }
  fittings.add(oval(mesh(new THREE.CylinderGeometry(0.019, 0.0175, 0.02, 16), brass, 0, 0, 0.262)));
  fittings.add(ball(grip, [0, 0, 0.275], 0.007, [1, 1.4, 0.8]));
  bake(fittings);

  const bladeGeometry = createBladeGeometry();
  const blade = mesh(bladeGeometry, steel, 0, 0, -0.03);
  const bloodMaterial = new THREE.MeshStandardMaterial({
    color: 0xa3110d, roughness: 0.3, alphaMap: createBladeBloodTexture(), transparent: true, opacity: 0, depthWrite: false,
    side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const bloodMesh = mesh(bladeGeometry, bloodMaterial, 0, 0, -0.03);
  bloodMesh.scale.set(1.3, 1, 1);
  bloodMesh.visible = false;
  const group = new THREE.Group();
  group.add(fittings, blade, bloodMesh);
  return { group, bloodMesh, bloodMaterial };
}

/**
 * First-person hands of the player with the selected weapon: bare fists, katana or nunchaku in the right hand,
 * the staff in two hands, or throwing stars in the left hand.
 * It is a child of the camera. All motion here is view-only; the simulation decides hits.
 */
export class ViewModel {
  readonly root = new THREE.Group();
  private readonly right = new THREE.Group();
  private readonly left = new THREE.Group();
  private readonly star: THREE.Mesh;
  private readonly rightHand = new Hand(1, heroHand(1, true));
  private readonly leftHand = new Hand(-1, heroHand(-1, true));
  private readonly rightSleeve: THREE.Group;
  private readonly leftSleeve: THREE.Group;
  /** Place of the right wrist in the frame of the katana. */
  private readonly wristAtKatana = new THREE.Vector3();
  private readonly bladeBlood: THREE.MeshStandardMaterial;
  private readonly bloodMesh: THREE.Mesh;
  private readonly trail: THREE.Mesh;
  private readonly trailPositions: THREE.BufferAttribute;
  private readonly trailColors: THREE.BufferAttribute;
  private readonly scratchQuat = new THREE.Quaternion();
  private readonly scratchDir = new THREE.Vector3();
  private readonly scratchEuler = new THREE.Euler();
  private readonly scratchMatrix = new THREE.Matrix4();
  private readonly rightPose = newGrip();
  private readonly leftPose: Pose = [...LEFT_REST];
  /** Smooth change of the two hands into each new motion. */
  private readonly blend: PoseBlend;
  /** The hold in two hands: way of the weapon hand and of the other hand. */
  private readonly whirlTurn = new SteadySlerp();
  private readonly ownTurn = new SteadySlerp();
  private readonly otherTurn = new SteadySlerp();
  private newStrikeBlend = 0;
  /** 0..1: how much the hands sway with the body; less in a strike and in a block. */
  private sway = 1;
  private readonly leftBase: Pose = [...LEFT_REST];
  private readonly samplePose = newGrip();
  private swingTime = -1;
  private strike: StrikeKind = 'katana';
  private strikeTime = -1;
  /** The weapon that the player wants, the one that the hands show, and the progress of the change (-1 = none). */
  private weapon: Weapon = 'katana';
  private shown: Weapon = 'katana';
  private swapTime = -1;
  private readonly katana: THREE.Group;
  private readonly nunchaku = new Nunchaku();
  private readonly gravity = new THREE.Vector3();
  /** View time since the last `update()`, for the swing of the free stick. */
  private pending = 0;
  private nunchakuStrike = NUNCHAKU_STRIKE_COUNT - 1;
  private readonly staff = createWeapon('staff');
  private staffStrike = STAFF_STRIKES.length - 1;
  /** Which hand holds the nunchaku, and the hand that the stick is in now (it follows at the next frame). */
  private readonly hands = new NunchakuHands();
  private heldSide: HandSide = 1;
  /** Weapon frame of the left hand (a child of `left`). */
  private readonly leftGrip = new THREE.Group();
  /** Frames of the stick in the hand that holds the nunchaku, in the other hand and in the left hand. */
  private readonly ownGrip = newGrip();
  private readonly otherGrip = newGrip();
  private readonly bothGrip = newGrip();
  private readonly leftStick = newGrip();
  private readonly addRight: Pose = [0, 0, 0, 0, 0, 0];
  private readonly addLeft: Pose = [0, 0, 0, 0, 0, 0];
  private readonly fistRight: Pose = [...GUARD_REAR];
  private readonly fistLeft: Pose = [...GUARD_LEAD];
  private readonly scratchPose: Pose = [0, 0, 0, 0, 0, 0];
  private readonly spinGrip = newGrip();
  private readonly elbowDir = new THREE.Vector3();
  private elbowLead = 0;
  private palmsOpen = 0;
  private cut = CUT_COUNT - 1;
  /** 1 = the block is up. `jolt` is the time since a strike landed on it (-1 = none). */
  private blockBlend = 0;
  private blocking = false;
  private jolt = -1;
  /** 1 = the hand has no star (loose fist, lower). */
  private empty = 0;
  private throwTime = -1;
  private ammo = 1;
  private blood = 0;
  private readonly motion: PlayerMotion;

  constructor(shurikenGeometry: THREE.BufferGeometry, shurikenMaterial: THREE.Material, motion: PlayerMotion) {
    this.motion = motion;
    const sleeve = new THREE.MeshStandardMaterial({ color: SLEEVE, roughness: 0.95 });

    const katana = createKatana();
    this.katana = katana.group;
    this.bladeBlood = katana.bloodMaterial;
    this.bloodMesh = katana.bloodMesh;

    // `right` is the frame of the katana. The hand that grips it and the forearm from its wrist go with it.
    const wrist = new THREE.Matrix4().compose(KATANA_IN_HAND.position, KATANA_IN_HAND.quaternion, ONE).invert();
    wrist.decompose(this.rightHand.root.position, this.rightHand.root.quaternion, this.rightHand.root.scale);
    this.wristAtKatana.copy(this.rightHand.root.position);
    this.rightSleeve = createSleeve(sleeve);
    this.staff.visible = false;
    this.right.add(katana.group, this.nunchaku.held, this.staff, this.rightHand.root, this.rightSleeve);

    // `left` is the frame of the left hand: wrist at the origin, fingers along -Z.
    this.star = mesh(shurikenGeometry, shurikenMaterial);
    this.star.position.copy(STAR_IN_HAND.position);
    this.star.quaternion.copy(STAR_IN_HAND.quaternion);
    this.star.scale.setScalar(HAND_STAR_SCALE);
    this.leftSleeve = createSleeve(sleeve);
    this.leftGrip.position.copy(KATANA_IN_LEFT_HAND.position);
    this.leftGrip.quaternion.copy(KATANA_IN_LEFT_HAND.quaternion);
    this.left.add(this.leftHand.root, this.star, this.leftSleeve, this.leftGrip);

    // Light streak behind the blade during the cut.
    const trailGeometry = new THREE.BufferGeometry();
    this.trailPositions = new THREE.BufferAttribute(new Float32Array(TRAIL_SAMPLES * 2 * 3), 3);
    this.trailColors = new THREE.BufferAttribute(new Float32Array(TRAIL_SAMPLES * 2 * 3), 3);
    trailGeometry.setAttribute('position', this.trailPositions);
    trailGeometry.setAttribute('color', this.trailColors);
    const index: number[] = [];
    for (let i = 0; i + 1 < TRAIL_SAMPLES; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    trailGeometry.setIndex(index);
    const trailMaterial = new THREE.MeshBasicNodeMaterial({
      color: 0xd6e4ff, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
      side: THREE.DoubleSide, fog: false,
    });
    keepOutOfSurfaceBuffers(trailMaterial);
    this.trail = new THREE.Mesh(trailGeometry, trailMaterial);
    this.trail.frustumCulled = false;
    this.trail.visible = false;

    this.root.add(this.right, this.left, this.trail, this.nunchaku.loose);
    this.blend = new PoseBlend([this.right, this.left, ...this.rightHand.fingers, ...this.leftHand.fingers]);
    this.nunchaku.setVisible(false);
    this.root.traverse((o) => {
      o.castShadow = false;
      o.receiveShadow = false;
    });
  }

  /** A strike started in the simulation. */
  swing(strike: StrikeKind, weapon: Weapon): void {
    this.strike = strike;
    this.strikeTime = 0;
    this.newStrikeBlend = strikeBlend(strike, weapon);
    this.blend.start(this.newStrikeBlend);
    this.whirlTurn.release();
    if (strike === 'nunchaku') this.nunchakuStrike = (this.nunchakuStrike + 1) % NUNCHAKU_STRIKE_COUNT;
    if (strike === 'nunchaku' || strike === 'spin') this.hands.strike();
    if (strike === 'staff') this.staffStrike = (this.staffStrike + 1) % STAFF_STRIKES.length;
    if (strike === 'katana') this.cut = (this.cut + 1) % CUT_COUNT;
    this.swingTime = isCut(strike, weapon) ? 0 : -1;
  }

  /** The player holds the block up. */
  setBlock(on: boolean): void {
    if (on && !this.blocking && this.strikeTime >= 0) {
      // The block ends the strike.
      this.strikeTime = -1;
      this.swingTime = -1;
      this.blend.start(STOP_BLEND);
    }
    this.blocking = on;
  }

  /** A strike landed on the block. */
  joltBlock(): void {
    this.jolt = 0;
  }

  /** 0..1: how much the block is up. */
  get block(): number {
    return smooth(this.blockBlend);
  }

  /** Change of the weapon: how far the hands are on their way down, 0..1. */
  private swapWay(): number {
    return this.swapTime >= 0 ? Math.sin(Math.PI * clamp01(this.swapTime / SWAP_SECONDS)) : 0;
  }

  private poleStrike(): boolean {
    const s = this.strike;
    return s === 'staff' || s === 'thrust' || s === 'whirl' || (this.shown === 'staff' && (s === 'dash' || s === 'plunge'));
  }

  /** The weapon of the player in the simulation. For a change the hands go down out of the view and come back. */
  setWeapon(weapon: Weapon, instant = false): void {
    if (weapon === this.weapon) return;
    this.weapon = weapon;
    if (instant) {
      this.shown = weapon;
      this.swapTime = -1;
    } else if (this.swapTime < 0) {
      this.swapTime = 0;
    }
  }

  /** The strike that runs or ran last. */
  get strikeKind(): StrikeKind {
    return this.strike;
  }

  /** Time of the running strike in seconds, or -1. */
  get strikeSeconds(): number {
    return this.strikeTime;
  }

  /** Time of the change into the strike that runs, in seconds. */
  get strikeBlend(): number {
    return this.newStrikeBlend;
  }

  /** The weapon that the hands show now. */
  get shownWeapon(): Weapon {
    return this.shown;
  }

  throwStar(): void {
    this.throwTime = 0;
    this.blend.start(THROW_BLEND);
  }

  /** Fraction 0..1 of the running swing, or -1. The body model of the outside view plays the same attack. */
  get swingProgress(): number {
    return this.swingTime >= 0 ? this.swingTime / STRIKE_SECONDS[this.strike] : -1;
  }

  /** Which of the katana cuts or of the nunchaku strikes runs or ran last. */
  get cutIndex(): number {
    return this.shown === 'nunchaku' ? this.nunchakuStrike : this.shown === 'staff' ? this.staffStrike : this.cut;
  }

  /** The hand that holds the nunchaku (1 = right, -1 = left). */
  get nunchakuHolder(): HandSide {
    return this.hands.holder;
  }

  /** 0..1: how much the other hand is on the weapon too (see `AttackState.both`). */
  get bothHands(): number {
    if (this.shown === 'nunchaku') return Math.max(this.hands.both, this.block);
    if (this.shown === 'staff') return 1 - this.whirl();
    if (this.shown !== 'katana') return 0;
    const u = this.swingProgress;
    const strike = u < 0 || this.strike !== 'cleave' ? 0 : smooth(clamp01(u / 0.12)) * (1 - smooth(clamp01((u - 0.6) / 0.3)));
    return Math.max(this.block, strike);
  }

  /** 0..1: the left hand lets go of the staff for the full turn. */
  private whirl(): number {
    const u = this.strike === 'whirl' && this.strikeTime >= 0 ? this.strikeTime / STRIKE_SECONDS.whirl : -1;
    return u < 0 ? 0 : smooth(clamp01(u / 0.14)) * (1 - smooth(clamp01((u - 0.72) / 0.22))) * (1 - this.block);
  }

  /** Fraction 0..1 of the running throw, or -1. */
  get throwProgress(): number {
    return this.throwTime >= 0 ? this.throwTime / THROW_SECONDS : -1;
  }

  /** True while the blade moves through the cut. A hit in this time puts blood on the blade. */
  get cutting(): boolean {
    return this.swingTime >= 0 && this.swingTime < STRIKE_SECONDS[this.strike] * U_HOLD;
  }

  /** The blade hit a body: blood stays on it for some seconds, then the rain washes it off. */
  bloody(): void {
    this.blood = 1;
  }

  /** `ammo` is the number of stars that remain. */
  advance(dt: number, ammo: number): void {
    if (this.swingTime >= 0 && (this.swingTime += dt) > STRIKE_SECONDS[this.strike]) this.swingTime = -1;
    if (this.strikeTime >= 0 && (this.strikeTime += dt) > STRIKE_SECONDS[this.strike]) this.strikeTime = -1;
    this.sway += ((this.strikeTime >= 0 ? 0.3 : 1 - 0.6 * this.block) - this.sway) * approach(dt, BUSY_RATE);
    this.blockBlend = clamp01(this.blockBlend + (this.blocking ? dt : -dt * 0.6) * BLOCK_RATE);
    if (this.jolt >= 0 && (this.jolt += dt) > JOLT_SECONDS) this.jolt = -1;
    if (this.shown === 'nunchaku') this.hands.advance(dt, this.stickTime() < 0 ? -1 : this.stickTime() / STRIKE_SECONDS[this.strike]);
    else this.hands.reset();
    if (this.swapTime >= 0) {
      const before = this.swapTime;
      this.swapTime += dt;
      // The hands are below the view at the middle of the change: this is the moment to change what they hold.
      if (before < SWAP_SECONDS / 2 && this.swapTime >= SWAP_SECONDS / 2) {
        this.shown = this.weapon;
        // With long pictures the middle must still be one of them.
        this.swapTime = SWAP_SECONDS / 2;
      }
      if (this.swapTime > SWAP_SECONDS) this.swapTime = this.shown === this.weapon ? -1 : 0;
    }
    this.pending += dt;
    if (this.throwTime >= 0 && (this.throwTime += dt) > THROW_SECONDS) this.throwTime = -1;
    this.ammo = ammo;
    this.empty += ((ammo <= 0 && this.throwTime < 0 ? 1 : 0) - this.empty) * Math.min(1, dt * 7);
    this.blood = Math.max(0, this.blood - dt / BLOOD_SECONDS);
  }

  /** Writes the current pose. Call one time per rendered frame. */
  update(): void {
    const m = this.motion;
    // Walk: the hands swing a little with the steps, against each other.
    const bobX = Math.cos(m.stridePhase) * 0.012 * m.stride;
    const bobY = Math.sin(m.stridePhase * 2) * 0.01 * m.stride;
    // Inertia: the hands lag behind a turn of the view, lean into a side step, sink on a landing and float up in a fall.
    const lagX = clamp(-m.turnYaw * 0.006, -0.035, 0.035) - m.strafe * 0.012;
    const lagY = clamp(m.turnPitch * 0.005, -0.03, 0.03) + m.landing * 0.55 + m.float;
    const lagZ = m.forward * 0.012 * m.stride;
    const roll = -m.strafe * 0.07 + clamp(-m.turnYaw * 0.012, -0.08, 0.08);
    const breath = m.breathWave;
    const busy = this.sway;

    const shown = this.shown;
    // The right hand is a fist when it holds nothing; the left hand is a fist only in the bare-hand guard.
    const fists = shown === 'fists' || shown === 'shuriken';
    const sticks = shown === 'nunchaku';
    const pole = shown === 'staff';
    // Change of the weapon: the two hands go down out of the view and come back.
    const swap = this.swapWay();
    this.root.rotation.x = -SWAP_TURN * swap;
    this.root.position.y = -SWAP_DROP * swap;
    this.katana.visible = shown === 'katana';
    if (!sticks) this.holdSticks(1);
    this.staff.visible = pole;
    this.nunchaku.setVisible(sticks);
    this.fistPoses();
    const block = this.block;
    // A strike on the block pushes the hands to the face.
    const jolt = this.jolt >= 0 ? Math.sin(Math.PI * (this.jolt / JOLT_SECONDS) ** 0.6) * block : 0;
    const both = this.bothHands;

    const r = this.rightPose;
    if (fists) {
      this.gripOfHand(this.fistRight, r);
    } else if (sticks) {
      this.sticksPose(r, this.leftStick);
    } else if (pole) {
      const t = this.poleStrike() ? this.strikeTime : -1;
      this.staffPose(t, r);
      if (block > 0) mixGrip(r, STAFF_BLOCK, block, r);
      // The left hand is on the staff, nearer to its long end.
      this.holdBeside(r, -STAFF_HANDS, both);
    } else {
      this.swingPose(this.swingTime, r);
      if (block > 0) mixGrip(r, KATANA_BLOCK, block, r);
      this.holdBeside(r, KATANA_HANDS, both);
    }
    // The nunchaku can be in the left hand; in a change of hands the two hands hold it.
    const leftHolds = sticks && this.hands.holder < 0;
    const hold = heroHold(shown);
    this.makeRoom(hold.room);
    if (fists) this.rightHand.pose(HERO_POSES.fist, HERO_POSES.open, this.palmsOpen);
    else if (leftHolds) this.rightHand.pose(HERO_POSES.relaxed, hold.pose, both);
    else this.rightHand.pose(hold.pose);
    // Small motion on top of the poses: position and angles for the right hand and for the left hand.
    // In a crouch the hands come in and the blade turns flat, ready for a low cut.
    const low = m.crouch * busy;
    const leftBreath = Math.sin(m.breath - 0.7);
    const ar = this.addRight;
    const al = this.addLeft;
    ar.splice(
      0, 6, bobX + lagX * busy - 0.02 * low, bobY + lagY + breath * 0.0035 + 0.015 * low - 0.02 * jolt, lagZ + 0.07 * jolt,
      (clamp(m.turnPitch * 0.014, -0.08, 0.08) + breath * 0.012 + m.landing * 0.6) * busy,
      clamp(-m.turnYaw * 0.02, -0.12, 0.12) * busy, roll * busy - 0.22 * low,
    );
    // The left hand moves against the right hand when the player walks.
    al.splice(
      0, 6, -bobX + lagX * 1.25, -bobY + lagY * 1.2 + leftBreath * 0.004 - 0.02 * jolt, -lagZ + 0.07 * jolt,
      clamp(m.turnPitch * 0.016, -0.1, 0.1) + leftBreath * 0.014 + m.landing * 0.7,
      clamp(-m.turnYaw * 0.024, -0.14, 0.14), roll * 1.2 + 0.15 * m.crouch,
    );
    // Two hands on the sticks or on the staff move as one.
    const joined = both;
    if (joined > 0) {
      if (leftHolds) mix(ar, al, joined, ar);
      else mix(al, ar, joined, al);
    }
    this.right.position.set(r.pos.x + ar[0], r.pos.y + ar[1], r.pos.z + ar[2]);
    this.right.quaternion.setFromEuler(this.scratchEuler.set(ar[3], ar[4], ar[5])).multiply(r.quat);
    this.bladeBlood.opacity = Math.min(1, this.blood * 1.6);
    this.bloodMesh.visible = this.blood > 0.01;
    this.updateTrail();

    const l = this.leftPose;
    const u = this.throwTime >= 0 ? this.throwTime / THROW_SECONDS : -1;
    // Bare hands: the left hand is the lead fist. With a weapon in the right hand it is free. The stars are in the left hand.
    const stars = shown === 'shuriken' || u >= 0;
    const leftFist = shown === 'fists' && u < 0;
    if (leftFist) l.splice(0, 6, ...this.fistLeft);
    else if (stars) this.throwPose(u, l);
    else l.splice(0, 6, ...LEFT_FREE);
    if (shown === 'shuriken' && u < 0 && block > 0) mix(l, BLOCK_LEAD, block, l);
    const onStick = !fists && u < 0;
    if (onStick) {
      // The left hand goes with its weapon frame: free, on the free stick, or with the nunchaku.
      const g = this.leftStick;
      this.scratchQuat.copy(g.quat).multiply(WRIST_IN_LEFT_GRIP);
      this.scratchDir.copy(KATANA_IN_LEFT_HAND.position).applyQuaternion(this.scratchQuat);
      const wrist = this.scratchDir.negate().add(g.pos);
      this.left.position.set(wrist.x + al[0], wrist.y + al[1], wrist.z + al[2]);
      this.left.quaternion.setFromEuler(this.scratchEuler.set(al[3], al[4], al[5])).multiply(this.scratchQuat);
    } else {
      this.left.position.set(l[0] + al[0], l[1] + al[1], l[2] + al[2]);
      this.left.rotation.set(l[3] + al[3], l[4] + al[4], l[5] + al[5]);
    }
    // Fingers open at the release and close again on the next star. Without a star the hand is a loose fist.
    const open = u < 0 ? 0 : smooth(clamp01((u - 0.18) / 0.14)) * (1 - smooth(clamp01((u - 0.7) / 0.2)));
    if (u >= 0) this.leftHand.pose(HERO_POSES.pinch, HERO_POSES.open, open);
    else if (leftHolds) this.leftHand.pose(hold.pose);
    else if (onStick) this.leftHand.pose(HERO_POSES.relaxed, hold.pose, both);
    else if (leftFist) this.leftHand.pose(HERO_POSES.fist, HERO_POSES.open, this.palmsOpen);
    else if (!stars) this.leftHand.pose(HERO_POSES.relaxed);
    else this.leftHand.pose(HERO_POSES.pinch, HERO_POSES.fist, smooth(clamp01(this.empty)));
    this.star.visible = (u >= 0 && u < 0.2) || (shown === 'shuriken' && this.ammo > 0 && (u < 0 || u > 0.78));
    this.blend.apply(this.pending);
    // The forearm always goes from the wrist toward the player's right elbow (down, right, back in camera space),
    // whatever the weapon rotation is. This keeps the arm believable during the swing.
    this.elbowDir.set(...ELBOW_REST).lerp(this.scratchDir.set(...ELBOW_STRIKE), fists ? this.elbowLead : 0);
    this.aimForearm(this.rightSleeve, this.rightHand, this.right, this.elbowDir);
    this.aimForearm(this.leftSleeve, this.leftHand, this.left, this.elbowDir.set(-ELBOW_REST[0], ELBOW_REST[1], ELBOW_REST[2]));
    if (sticks) {
      this.root.getWorldQuaternion(this.scratchQuat).invert();
      this.nunchaku.step(
        this.pending, this.gravity.set(0, -1, 0).applyQuaternion(this.scratchQuat), leftHolds ? this.right : this.leftGrip, both,
      );
    }
    this.pending = 0;
  }

  /** Places of the hands and of the weapon tip in camera space (`trackPoses`). */
  points(out: PointSet): void {
    // Below the picture the hands take the other weapon.
    if (this.swapWay() > SWAP_HIDDEN) return;
    this.root.updateWorldMatrix(true, true);
    const space = this.root.parent ?? this.root;
    addPoint(out, 'first:right-finger', this.rightHand.fingers[2]!, space);
    addPoint(out, 'first:left-finger', this.leftHand.fingers[2]!, space);
    for (const [name, hand] of [['right', this.right], ['left', this.left]] as const) {
      addPoint(out, `first:${name}`, hand, space);
      addPoint(out, `first:${name}-side`, hand, space, [0.12, 0, 0]);
      addPoint(out, `first:${name}-front`, hand, space, [0, 0, -0.12]);
    }
    if (this.shown === 'katana' || this.shown === 'staff') addPoint(out, `first:${this.shown}-tip`, this.right, space, WEAPON_TIP);
  }

  /** Frame of the left hand on the weapon that the right hand holds in `r`, `along` metres behind it. `weight` 0 = the hand is free. */
  private holdBeside(r: Grip, along: number, weight: number): void {
    const l = this.leftStick;
    l.pos.set(0, 0, along).applyQuaternion(r.quat).add(r.pos);
    l.quat.copy(r.quat);
    joinGrip(NUNCHAKU_FREE_LEFT, l, weight, this.otherTurn);
  }

  /** Time of the nunchaku strike that runs, in seconds, or -1. */
  private stickTime(): number {
    const s = this.strike;
    return s === 'nunchaku' || s === 'spin' || (s === 'plunge' && this.shown === 'nunchaku') ? this.strikeTime : -1;
  }

  /** Puts the held stick into the hand that holds the nunchaku now. */
  private holdSticks(side: HandSide): void {
    if (side === this.heldSide) return;
    this.heldSide = side;
    (side > 0 ? this.right : this.leftGrip).add(this.nunchaku.held);
    // The two hands hold the sticks at this moment: the stick of the other hand becomes the held one.
    this.nunchaku.flip();
    this.blend.start(PASS_BLEND);
  }

  /**
   * Weapon frames of the two hands with the nunchaku: the hand that holds it does the strikes (the left hand does the
   * mirror image), the other hand is free. In a change of hands the two hands hold the sticks in one line.
   */
  private sticksPose(right: Grip, left: Grip): void {
    const side = this.hands.holder;
    this.holdSticks(side);
    const own = this.ownGrip;
    const other = this.otherGrip;
    this.nunchakuPose(this.stickTime(), own);
    if (side < 0) mirrorGrip(own);
    const both = this.bothHands;
    this.bothGrip.pos.copy(side > 0 ? NUNCHAKU_BOTH.pos : NUNCHAKU_BOTH_LEFT.pos);
    this.bothGrip.quat.copy(side > 0 ? NUNCHAKU_BOTH.quat : NUNCHAKU_BOTH_LEFT.quat);
    joinGrip(own, this.bothGrip, both, this.ownTurn);
    own.pos.copy(this.bothGrip.pos);
    own.quat.copy(this.bothGrip.quat);
    // Block: the tight chain is in front of the face.
    own.pos.y += 0.09 * this.block;
    otherStick(own, other);
    joinGrip(side > 0 ? NUNCHAKU_FREE_LEFT : NUNCHAKU_FREE_RIGHT, other, both, this.otherTurn);
    const [r, l] = side > 0 ? [own, other] : [other, own];
    mixGrip(r, r, 0, right);
    mixGrip(l, l, 0, left);
  }

  /**
   * Poses of the two bare hands for the running strike: guard, then out to the target at the hit moment, a short
   * hold, then back to the guard. The lead hand is the left one.
   */
  private fistPoses(): void {
    const right = this.scratchPose;
    const left = this.fistLeft;
    left.splice(0, 6, ...GUARD_LEAD);
    right.splice(0, 6, ...GUARD_REAR);
    this.elbowLead = 0;
    this.palmsOpen = 0;
    const strike = this.strike;
    const weapon = isCut(strike, this.shown) || this.poleStrike() || this.stickTime() >= 0;
    const t = weapon ? -1 : this.strikeTime;
    if (t >= 0) {
      const u = t / STRIKE_SECONDS[strike];
      // Out and back: 0 at the guard, 1 at the target.
      const out = (start: number, hit: number, hold: number): number =>
        u < start ? 0 : u < hit ? easeOut((u - start) / (hit - start)) : u < hold ? 1 : 1 - smooth(clamp01((u - hold) / (1 - hold)));
      if (strike === 'jab') {
        mix(GUARD_LEAD, PUNCH_OUT, out(0, 0.32, 0.5), left);
      } else if (strike === 'backfist') {
        // The fist comes from the other shoulder and whips out with its back to the target.
        const wind = smooth(clamp01(u / 0.14)) * (1 - smooth(clamp01((u - 0.14) / 0.12)));
        mix(GUARD_LEAD, BACKFIST_WIND, wind, left);
        const k = out(0.12, 0.3, 0.5);
        if (k > 0) mix(left, BACKFIST_OUT, k, left);
      } else if (strike === 'cross') {
        mix(GUARD_REAR, PUNCH_OUT, out(0, 0.32, 0.5), right);
        // The lead hand comes back to cover the chin.
        mix(GUARD_LEAD, GUARD_REAR, out(0, 0.3, 0.6) * 0.6, left);
      } else if (strike === 'palms') {
        const k = out(0.1, 0.3, 0.55);
        const wind = smooth(clamp01(u / 0.1)) * (1 - k);
        mix(GUARD_LEAD, PALM_WIND, wind, left);
        mix(GUARD_REAR, PALM_WIND, wind, right);
        if (k > 0) {
          // Out from the wind-up, back to the guard.
          mix(u < 0.55 ? PALM_WIND : GUARD_LEAD, PALM_OUT, k, left);
          mix(u < 0.55 ? PALM_WIND : GUARD_REAR, PALM_OUT, k, right);
        }
        this.palmsOpen = smooth(clamp01(u / 0.12)) * (1 - smooth(clamp01((u - 0.7) / 0.3)));
      } else if (strike === 'elbow') {
        const k = out(0.16, 0.36, 0.62);
        const wind = smooth(clamp01(u / 0.16)) * (1 - smooth(clamp01((u - 0.16) / 0.2)));
        mix(GUARD_REAR, ELBOW_WIND, wind, right);
        if (k > 0) mix(right, ELBOW_END, k, right);
        this.elbowLead = k;
        mix(GUARD_LEAD, GUARD_REAR, k * 0.8, left);
      } else if (strike === 'hook') {
        const wind = smooth(clamp01(u / 0.14)) * (1 - smooth(clamp01((u - 0.14) / 0.12)));
        mix(GUARD_LEAD, HOOK_WIND, wind, left);
        const k = out(0.1, 0.3, 0.5);
        if (k > 0) mix(left, HOOK_OUT, k, left);
      } else if (strike === 'uppercut') {
        const wind = smooth(clamp01(u / 0.16)) * (1 - smooth(clamp01((u - 0.16) / 0.2)));
        mix(GUARD_REAR, UPPERCUT_WIND, wind, right);
        const k = out(0.16, 0.36, 0.58);
        if (k > 0) mix(right, UPPERCUT_OUT, k, right);
        mix(GUARD_LEAD, GUARD_REAR, k * 0.8, left);
      } else if (isKick(strike)) {
        const k = out(0, 0.3, 0.6);
        mix(GUARD_LEAD, KICK_LEAD, k, left);
        mix(GUARD_REAR, KICK_REAR, k, right);
      }
    }
    if (this.blockBlend > 0) {
      mix(left, BLOCK_LEAD, this.block, left);
      mix(right, BLOCK_REAR, this.block, right);
    }
    mirrorPose(right, this.fistRight);
  }

  /** Place of the katana frame for a right hand with the wrist in `pose` (the hand is a child of that frame). */
  private gripOfHand(pose: Pose, out: Grip): void {
    this.scratchQuat.setFromEuler(this.scratchEuler.set(pose[3], pose[4], pose[5]));
    out.pos.copy(KATANA_IN_HAND.position).applyQuaternion(this.scratchQuat);
    out.pos.x += pose[0];
    out.pos.y += pose[1];
    out.pos.z += pose[2];
    out.quat.copy(this.scratchQuat).multiply(KATANA_IN_HAND.quaternion);
  }

  /** Pose of the right hand at `time` seconds into the swing (negative = rest). */
  private swingPose(time: number, out: Grip): void {
    if (time < 0) {
      mixGrip(RIGHT_REST, RIGHT_REST, 0, out);
      return;
    }
    const u = time / STRIKE_SECONDS[this.strike];
    const { wind, end } = this.strike === 'cleave' ? CLEAVE : this.strike === 'dash' ? DASH
      : this.strike === 'plunge' ? PLUNGE : CUTS[this.cut]!;
    if (u < U_RAISE) mixGrip(RIGHT_REST, wind, smooth(u / U_RAISE), out);
    else if (u < U_CUT) mixGrip(wind, end, smooth((u - U_RAISE) / (U_CUT - U_RAISE)), out);
    else if (u < U_HOLD) mixGrip(end, end, 0, out);
    else mixGrip(end, RIGHT_REST, smooth(clamp01((u - U_HOLD) / (1 - U_HOLD))), out);
  }

  /** Pose of the right hand with the staff at `time` seconds into the strike that runs (negative = rest). */
  private staffPose(time: number, out: Grip): void {
    const rest = STAFF_REST;
    if (time < 0) {
      mixGrip(rest, rest, 0, out);
      return;
    }
    const u = time / STRIKE_SECONDS[this.strike];
    if (this.strike === 'whirl') {
      const angle = 0.4 + smooth(clamp01((u - 0.08) / 0.68)) * WHIRL_TURNS * Math.PI * 2;
      const spin = this.spinGrip;
      // A turn about the up axis, with the long end a little up.
      spin.quat.setFromEuler(this.scratchEuler.set(WHIRL_RISE, angle - Math.PI / 2, 0, 'YXZ'));
      this.scratchEuler.order = 'XYZ';
      spin.pos.set(...WHIRL_HAND);
      joinGrip(rest, spin, this.whirl(), this.whirlTurn);
      out.pos.copy(spin.pos);
      out.quat.copy(spin.quat);
      return;
    }
    const { wind, end } = this.strike === 'thrust' ? STAFF_THRUST : this.strike === 'dash' ? STAFF_DASH
      : this.strike === 'plunge' ? STAFF_PLUNGE : STAFF_STRIKES[this.staffStrike]!;
    if (u < S_RAISE) mixGrip(rest, wind, smooth(u / S_RAISE), out);
    else if (u < S_STRIKE) mixGrip(wind, end, smooth((u - S_RAISE) / (S_STRIKE - S_RAISE)), out);
    else if (u < S_HOLD) mixGrip(end, end, 0, out);
    else mixGrip(end, rest, smooth(clamp01((u - S_HOLD) / (1 - S_HOLD))), out);
  }

  /** Pose of the hand with the nunchaku at `time` seconds into the strike that runs (negative = rest). */
  private nunchakuPose(time: number, out: Grip): void {
    const rest = NUNCHAKU_REST;
    if (time < 0) {
      mixGrip(rest, rest, 0, out);
      return;
    }
    const u = time / STRIKE_SECONDS[this.strike];
    if (this.strike === 'spin') {
      // The chain end of the held stick goes around above the hand; the free stick flies out on its circle.
      const k = clamp01((u - SPIN_FROM) / (SPIN_TO - SPIN_FROM));
      const angle = 0.6 - smooth(k) * SPIN_TURNS * Math.PI * 2;
      const spin = this.spinGrip;
      this.scratchDir.set(Math.cos(angle) * SPIN_LEAN, Math.sqrt(1 - SPIN_LEAN * SPIN_LEAN), Math.sin(angle) * SPIN_LEAN);
      spin.quat.setFromUnitVectors(UP, this.scratchDir).multiply(SPIN.quat);
      spin.pos.copy(SPIN.pos);
      const weight = smooth(clamp01(u / SPIN_FROM)) * (1 - smooth(clamp01((u - SPIN_TO) / (1 - SPIN_TO))));
      mixGrip(rest, spin, weight, out);
      return;
    }
    const { wind, end } = this.strike === 'plunge' ? PLUNGE : NUNCHAKU_STRIKES[this.nunchakuStrike]!;
    if (u < N_RAISE) mixGrip(rest, wind, smooth(u / N_RAISE), out);
    else if (u < N_STRIKE) mixGrip(wind, end, smooth((u - N_RAISE) / (N_STRIKE - N_RAISE)), out);
    else if (u < N_HOLD) mixGrip(end, end, 0, out);
    else mixGrip(end, rest, smooth(clamp01((u - N_HOLD) / (1 - N_HOLD))), out);
  }

  /** Pose of the left hand at fraction `u` of the throw (negative = rest). */
  private throwPose(u: number, out: Pose): void {
    const rest = this.leftBase;
    mix(LEFT_REST, LEFT_EMPTY, smooth(clamp01(this.empty)), rest);
    if (u < 0) out.splice(0, 6, ...rest);
    else if (u < 0.1) mix(LEFT_REST, LEFT_COCKED, easeOut(u / 0.1), out);
    else if (u < 0.4) mix(LEFT_COCKED, LEFT_OUT, easeOut((u - 0.1) / 0.3), out);
    else if (u < 0.62) mix(LEFT_OUT, LEFT_OUT, 0, out);
    else mix(LEFT_OUT, rest, smooth((u - 0.62) / 0.38), out);
  }

  /** Builds the streak from the blade positions of the last moments of the cut. It does not depend on the frame rate. */
  private updateTrail(): void {
    const start = STRIKE_SECONDS[this.strike] * U_RAISE;
    const end = STRIKE_SECONDS[this.strike] * U_CUT;
    const fadeSeconds = 0.07;
    const t = this.swingTime;
    if (t < start || t > end + fadeSeconds) {
      this.trail.visible = false;
      return;
    }
    const fade = t <= end ? 1 : 1 - (t - end) / fadeSeconds;
    const pose = this.samplePose;
    for (let i = 0; i < TRAIL_SAMPLES; i++) {
      this.swingPose(Math.min(end, Math.max(start, t - i * TRAIL_STEP_SECONDS)), pose);
      this.scratchMatrix.compose(pose.pos, pose.quat, ONE);
      const k = (1 - i / (TRAIL_SAMPLES - 1)) ** 1.5 * fade * 0.2;
      for (let j = 0; j < 2; j++) {
        // Inner point at a third of the blade, outer point at the tip (with the curve of the blade).
        const z = j === 0 ? -0.5 : -0.03 - BLADE_LENGTH;
        this.scratchDir.set(0, j === 0 ? 0.014 : 0.034, z).applyMatrix4(this.scratchMatrix);
        this.trailPositions.setXYZ(i * 2 + j, this.scratchDir.x, this.scratchDir.y, this.scratchDir.z);
        const c = j === 0 ? 0 : k;
        this.trailColors.setXYZ(i * 2 + j, c, c, c);
      }
    }
    this.trailPositions.needsUpdate = true;
    this.trailColors.needsUpdate = true;
    this.trail.visible = true;
  }

  /** Moves the hands and the forearms away from the middle of the handle (`heroHold`). */
  private makeRoom(room: number): void {
    const right = this.rightHand.root;
    right.position.copy(this.scratchDir.set(0, room, 0).applyQuaternion(right.quaternion)).add(this.wristAtKatana);
    this.rightSleeve.position.copy(right.position);
    this.leftHand.root.position.set(0, room, 0);
    this.leftSleeve.position.set(0, room, 0);
  }

  /** Turns a forearm so that it goes from the wrist toward the elbow. `elbow` is that direction in camera space. */
  private aimForearm(sleeve: THREE.Group, hand: Hand, parent: THREE.Group, elbow: THREE.Vector3): void {
    this.scratchDir.copy(elbow).normalize().applyQuaternion(this.scratchQuat.copy(parent.quaternion).invert());
    sleeve.quaternion.setFromUnitVectors(DOWN, this.scratchDir);
    hand.aimArm(this.scratchDir.applyQuaternion(this.scratchQuat.copy(hand.root.quaternion).invert()));
  }
}
