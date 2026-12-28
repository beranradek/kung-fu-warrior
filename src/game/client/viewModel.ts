import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { keepOutOfSurfaceBuffers } from '../../engine/view/index.ts';
import type { PlayerMotion } from './playerMotion.ts';
import { bake, ball, mesh } from './shapes.ts';
import type { Triple } from './shapes.ts';
import { createSkin, fingerBones } from './organic.ts';
import type { SkinPart } from './organic.ts';
import { getTexture } from './textures.ts';

export const SWING_SECONDS = 0.5;
/** Parts of the swing as a fraction of its time: raise, cut, hold, then return. The simulation hits in the middle of the cut. */
export const U_RAISE = 0.16;
export const U_CUT = 0.4;
export const U_HOLD = 0.56;
const THROW_SECONDS = 0.36;
/** A new attack starts from the pose of the moment, blended over this time, so that fast repeats do not jump. */
const BLEND_SECONDS = 0.05;
const BLOOD_SECONDS = 7;
const TRAIL_SAMPLES = 12;
const TRAIL_STEP_SECONDS = 0.007;
const BLADE_LENGTH = 0.72;
/** Size of the star in the hand relative to the flying star (the flying one is larger, so that the player can see it). */
const HAND_STAR_SCALE = 0.6;

const DOWN = new THREE.Vector3(0, -1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
const SKIN = 0xc8946c;
const NAIL = 0xe9cdb8;
const SLEEVE = 0x1d2433;
const WRIST = 0x8c1f1a;

/** Position (x, y, z) and Euler rotation (x, y, z) of a hand in camera space. */
type Pose = [number, number, number, number, number, number];

// Right hand: the hand low on the right, the blade points up, forward and to the centre.
const RIGHT_REST: Pose = [0.21, -0.2, -0.38, 0.55, 0.32, -0.18];
/** Two cuts that alternate: down from the right shoulder to the left hip, then back up from the left hip. */
const CUTS: { wind: Pose; end: Pose }[] = [
  { wind: [0.27, -0.06, -0.34, 1.25, 0.22, -0.63], end: [-0.13, -0.25, -0.5, -1.35, 1.32, 1.12] },
  { wind: [-0.1, -0.27, -0.44, -1.15, 1.3, 1.05], end: [0.3, -0.03, -0.42, 0.95, -0.25, -0.8] },
];
// Left hand: palm up at the left hip with a star, cocked across the body, then flicked out forward.
const LEFT_REST: Pose = [-0.25, -0.25, -0.4, 0.42, -0.42, 0.1];
const LEFT_COCKED: Pose = [-0.1, -0.2, -0.33, 0.45, -1.05, 0.3];
const LEFT_OUT: Pose = [-0.3, -0.19, -0.58, 0.2, 0.45, -0.1];

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
const clamp01 = (v: number): number => clamp(v, 0, 1);
const smooth = (v: number): number => v * v * (3 - 2 * v);
const easeOut = (v: number): number => 1 - (1 - v) * (1 - v);

function mix(a: Pose, b: Pose, k: number, out: Pose): void {
  for (let i = 0; i < 6; i++) out[i] = a[i]! + (b[i]! - a[i]!) * k;
}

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

interface HandMaterials {
  skin: THREE.Material;
  nail: THREE.Material;
  sleeve: THREE.Material;
  wrist: THREE.Material;
}

/** Material of the hand skin. The colour is per vertex, see `createSkin`. */
function skinMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
}

/**
 * Right hand closed around a grip that runs along Z (blade side = -Z). Each finger has three bones that go over the
 * grip, down its left side and below it; the thumb lies over the top behind the guard. All skin is one surface.
 */
function createFist(m: HandMaterials): THREE.Group {
  const hand = new THREE.Group();
  const radii = [0.0098, 0.0102, 0.0096, 0.0086];
  const base: SkinPart = { bones: [], blobs: [] };
  const fingers: SkinPart[] = [];
  const flush: { at: Triple; radius: number }[] = [];
  for (let i = 0; i < 4; i++) {
    const z = -0.033 + i * 0.022;
    const k = i === 3 ? 0.93 : 1;
    const r = radii[i]!;
    const path: Triple[] = [[0.03, 0.032 * k, z], [0.002, 0.042 * k, z], [-0.026, 0.016, z], [-0.01, -0.029 * k, z + 0.002]];
    // Knuckle, and the hand bone from the knuckle back to the wrist.
    fingers.push({ bones: fingerBones(path, r, 0.94), blobs: [{ c: [0.031, 0.034 * k, z], r: [r * 1.2, r * 1.2, r * 1.12] }] });
    base.bones!.push({ a: [0.032, 0.03 * k, z], b: [0.04, -0.03, z * 0.62 + 0.004], ra: 0.0125, rb: 0.0135 });
    flush.push({ at: path[0]!, radius: 0.012 }, { at: path[1]!, radius: 0.01 });
    flush.push({ at: path[2]!, radius: 0.009 }, { at: path[3]!, radius: 0.011 });
  }
  // Back of the hand, heel of the hand and the mound at the base of the thumb.
  base.blobs!.push({ c: [0.034, 0, 0], r: [0.016, 0.04, 0.047] });
  base.blobs!.push({ c: [0.034, -0.032, 0.004], r: [0.031, 0.031, 0.037] });
  base.blobs!.push({ c: [0.022, -0.016, -0.028], r: [0.02, 0.023, 0.024] });
  // Thumb: three bones over the grip.
  const thumb: Triple[] = [[0.026, -0.008, -0.04], [0.016, 0.02, -0.054], [0.002, 0.032, -0.062], [-0.014, 0.034, -0.064]];
  fingers.push({ bones: fingerBones(thumb, 0.0118, 0.95) });
  flush.push({ at: thumb[1]!, radius: 0.011 }, { at: thumb[3]!, radius: 0.012 });
  // Cloth wrap around the hand, between the knuckles and the wrist; nail of the thumb.
  hand.add(ball(m.nail, [-0.011, 0.0432, -0.064], 0.0075, [1.15, 0.3, 0.95]));
  bake(hand);
  const material = skinMaterial();
  hand.add(new THREE.Mesh(createSkin({ base, fingers, blend: 0.007, cell: 0.0016, color: SKIN, flush }), material));
  const wrap = { thickness: 0.0022, axis: 1, min: -0.034, max: 0.012 } as const;
  hand.add(new THREE.Mesh(createSkin({ fingers: [base], blend: 0.007, cell: 0.002, color: WRIST, cloth: wrap }), material));
  return hand;
}

/** Forearm with a bare wrist, a wrapped bracer and a sleeve. It starts at the wrist (origin) and goes along -Y. */
function createForearm(m: HandMaterials): THREE.Group {
  const arm = new THREE.Group();
  arm.add(mesh(new THREE.CylinderGeometry(0.034, 0.041, 0.1, 16), m.skin, 0, -0.05, 0));
  arm.add(mesh(new THREE.CylinderGeometry(0.043, 0.047, 0.09, 16), m.wrist, 0, -0.135, 0));
  for (let i = 0; i < 4; i++) {
    const band = mesh(new THREE.TorusGeometry(0.0445 + i * 0.001, 0.0035, 6, 18), m.wrist, 0, -0.097 - i * 0.026, 0);
    band.rotation.x = Math.PI / 2;
    arm.add(band);
  }
  arm.add(mesh(new THREE.CylinderGeometry(0.052, 0.08, 0.5, 16), m.sleeve, 0, -0.42, 0));
  const cuff = mesh(new THREE.TorusGeometry(0.052, 0.007, 6, 18), m.sleeve, 0, -0.176, 0);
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
 * First-person weapons of the player: katana in the right hand, throwing stars in the left hand.
 * It is a child of the camera. All motion here is view-only; the simulation decides hits.
 */
export class ViewModel {
  readonly root = new THREE.Group();
  private readonly right = new THREE.Group();
  private readonly left = new THREE.Group();
  private readonly star: THREE.Mesh;
  private readonly fingers = new THREE.Group();
  private readonly thumb = new THREE.Group();
  private readonly rightForearm: THREE.Group;
  private readonly leftForearm: THREE.Group;
  private readonly bladeBlood: THREE.MeshStandardMaterial;
  private readonly bloodMesh: THREE.Mesh;
  private readonly trail: THREE.Mesh;
  private readonly trailPositions: THREE.BufferAttribute;
  private readonly trailColors: THREE.BufferAttribute;
  private readonly scratchQuat = new THREE.Quaternion();
  private readonly scratchDir = new THREE.Vector3();
  private readonly scratchEuler = new THREE.Euler();
  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchMatrix = new THREE.Matrix4();
  private readonly rightPose: Pose = [...RIGHT_REST];
  private readonly leftPose: Pose = [...LEFT_REST];
  private readonly rightFrom: Pose = [...RIGHT_REST];
  private readonly leftFrom: Pose = [...LEFT_REST];
  private readonly samplePose: Pose = [...RIGHT_REST];
  private swingTime = -1;
  private cut = 1;
  private throwTime = -1;
  private ammo = 1;
  private blood = 0;
  private readonly motion: PlayerMotion;

  constructor(shurikenGeometry: THREE.BufferGeometry, shurikenMaterial: THREE.Material, motion: PlayerMotion) {
    this.motion = motion;
    const hands: HandMaterials = {
      skin: new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.8 }),
      nail: new THREE.MeshStandardMaterial({ color: NAIL, roughness: 0.3 }),
      sleeve: new THREE.MeshStandardMaterial({ color: SLEEVE, roughness: 0.95 }),
      wrist: new THREE.MeshStandardMaterial({ color: WRIST, roughness: 0.9 }),
    };

    const katana = createKatana();
    this.bladeBlood = katana.bloodMaterial;
    this.bloodMesh = katana.bloodMesh;

    const fist = createFist(hands);
    fist.position.set(0, -0.004, 0.07);
    this.rightForearm = createForearm(hands);
    this.rightForearm.position.set(0.034, -0.036, 0.074);
    this.right.add(katana.group, fist, this.rightForearm);

    // Left hand, palm up: fingers point along -Z, the thumb is on the -X side. The star lies on the fingers below the thumb.
    const palm = new THREE.Group();
    const fingerX = [-0.033, -0.011, 0.011, 0.033];
    const fingerLength = [0.94, 1, 0.95, 0.8];
    const knuckleZ = -0.04;
    const fingerParts: SkinPart[] = [];
    const fingerFlush: { at: Triple; radius: number }[] = [];
    const palmPart: SkinPart = { blobs: [] };
    for (let i = 0; i < 4; i++) {
      const x = fingerX[i]!;
      const l = fingerLength[i]!;
      const r = i === 3 ? 0.0086 : 0.0097;
      // Index and middle finger carry the star and stay nearly flat; ring and little finger curl in.
      const c = i < 2 ? 1 : 2.4;
      const path: Triple[] = [[x, 0, 0], [x, 0.002 * c, -0.04 * l], [x, 0.006 * c, -0.064 * l], [x, 0.011 * c, -0.082 * l]];
      fingerParts.push({ bones: fingerBones(path, r, 0.93), blobs: [{ c: [x, 0, 0], r: [r * 1.15, r * 1.15, r * 1.15] }] });
      fingerFlush.push({ at: path[1]!, radius: 0.009 }, { at: path[2]!, radius: 0.008 }, { at: path[3]!, radius: 0.011 });
      // The palm ends in the same knuckles, so the fingers can turn without a gap.
      palmPart.blobs!.push({ c: [x, 0, knuckleZ], r: [r * 1.15, r * 1.15, r * 1.15] });
    }
    // Palm, the two mounds below thumb and little finger, heel of the hand.
    palmPart.blobs!.push({ c: [0, -0.002, 0.002], r: [0.046, 0.015, 0.05] });
    palmPart.blobs!.push({ c: [-0.032, 0.006, 0.016], r: [0.019, 0.0152, 0.0285] });
    palmPart.blobs!.push({ c: [0.03, 0.004, 0.012], r: [0.014, 0.0112, 0.0266] });
    palmPart.blobs!.push({ c: [0, -0.004, 0.05], r: [0.0345, 0.024, 0.03] });
    const skin = skinMaterial();
    const wrap = { thickness: 0.0022, axis: 2, min: -0.004, max: 0.036 } as const;
    palm.add(new THREE.Mesh(createSkin({ fingers: [palmPart], blend: 0.012, cell: 0.002, color: WRIST, cloth: wrap }), skin));
    const palmFlush = [{ at: [-0.032, 0.012, 0.016] as Triple, radius: 0.02 }, { at: [0.03, 0.01, 0.012] as Triple, radius: 0.016 }];
    palm.add(new THREE.Mesh(createSkin({ fingers: [palmPart], blend: 0.012, cell: 0.0018, color: SKIN, flush: palmFlush }), skin));
    this.fingers.position.set(0, 0, knuckleZ);
    const fingerSkin = createSkin({ fingers: fingerParts, blend: 0.006, cell: 0.0016, color: SKIN, flush: fingerFlush });
    this.fingers.add(new THREE.Mesh(fingerSkin, skin));
    this.thumb.position.set(-0.044, 0.006, 0.004);
    const thumbPath: Triple[] = [[0, 0, 0], [0.003, 0.016, -0.026], [0.011, 0.026, -0.046], [0.026, 0.03, -0.06]];
    this.thumb.add(ball(hands.nail, [0.021, 0.0388, -0.057], 0.0075, [1, 0.3, 1.2]));
    bake(this.thumb);
    this.thumb.add(new THREE.Mesh(
      createSkin({ fingers: [{ bones: fingerBones(thumbPath, 0.012, 0.94) }], blend: 0.006, cell: 0.0016, color: SKIN,
        flush: [{ at: thumbPath[3]!, radius: 0.012 }, { at: thumbPath[1]!, radius: 0.01 }] }),
      skin,
    ));
    this.star = mesh(shurikenGeometry, shurikenMaterial, -0.016, 0.027, -0.086);
    this.star.scale.setScalar(HAND_STAR_SCALE);
    this.star.rotation.y = 0.5;
    this.leftForearm = createForearm(hands);
    this.leftForearm.position.set(0, -0.006, 0.052);
    this.left.add(palm, this.fingers, this.thumb, this.star, this.leftForearm);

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

    this.root.add(this.right, this.left, this.trail);
    this.root.traverse((o) => {
      o.castShadow = false;
      o.receiveShadow = false;
    });
  }

  swing(): void {
    this.rightFrom.splice(0, 6, ...this.rightPose);
    this.cut = 1 - this.cut;
    this.swingTime = 0;
  }

  throwStar(): void {
    this.leftFrom.splice(0, 6, ...this.leftPose);
    this.throwTime = 0;
  }

  /** Fraction 0..1 of the running swing, or -1. The body model of the outside view plays the same attack. */
  get swingProgress(): number {
    return this.swingTime >= 0 ? this.swingTime / SWING_SECONDS : -1;
  }

  /** Which of the two cuts runs (0 or 1). */
  get cutIndex(): number {
    return this.cut;
  }

  /** Fraction 0..1 of the running throw, or -1. */
  get throwProgress(): number {
    return this.throwTime >= 0 ? this.throwTime / THROW_SECONDS : -1;
  }

  /** True while the blade moves through the cut. A hit in this time puts blood on the blade. */
  get cutting(): boolean {
    return this.swingTime >= 0 && this.swingTime < SWING_SECONDS * U_HOLD;
  }

  /** The blade hit a body: blood stays on it for some seconds, then the rain washes it off. */
  bloody(): void {
    this.blood = 1;
  }

  /** `ammo` is the number of stars that remain. */
  advance(dt: number, ammo: number): void {
    if (this.swingTime >= 0 && (this.swingTime += dt) > SWING_SECONDS) this.swingTime = -1;
    if (this.throwTime >= 0 && (this.throwTime += dt) > THROW_SECONDS) this.throwTime = -1;
    this.ammo = ammo;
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
    const lagY = clamp(m.turnPitch * 0.005, -0.03, 0.03) + m.landing * 0.55 + clamp(-m.velY * 0.004, -0.03, 0.03) * m.air;
    const lagZ = m.forward * 0.012 * m.stride;
    const roll = -m.strafe * 0.07 + clamp(-m.turnYaw * 0.012, -0.08, 0.08);
    const breath = m.breathWave;
    const busy = this.swingTime >= 0 ? 0.3 : 1;

    const r = this.rightPose;
    this.swingPose(this.swingTime, r);
    if (this.swingTime >= 0 && this.swingTime < BLEND_SECONDS) mix(this.rightFrom, r, smooth(this.swingTime / BLEND_SECONDS), r);
    // In a crouch the hands come in and the blade turns flat, ready for a low cut.
    const low = m.crouch * busy;
    this.right.position.set(r[0] + bobX + lagX * busy - 0.02 * low, r[1] + bobY + lagY + breath * 0.0035 + 0.015 * low, r[2] + lagZ);
    this.right.rotation.set(
      r[3] + (clamp(m.turnPitch * 0.014, -0.08, 0.08) + breath * 0.012 + m.landing * 0.6) * busy,
      r[4] + clamp(-m.turnYaw * 0.02, -0.12, 0.12) * busy,
      r[5] + roll * busy - 0.22 * low,
    );
    // The forearm always goes from the wrist toward the player's right elbow (down, right, back in camera space),
    // whatever the weapon rotation is. This keeps the arm believable during the swing.
    this.aimForearm(this.rightForearm, this.right, 0.3);
    this.bladeBlood.opacity = Math.min(1, this.blood * 1.6);
    this.bloodMesh.visible = this.blood > 0.01;
    this.updateTrail();

    const l = this.leftPose;
    const u = this.throwTime >= 0 ? this.throwTime / THROW_SECONDS : -1;
    this.throwPose(u, l);
    if (this.throwTime >= 0 && this.throwTime < BLEND_SECONDS) mix(this.leftFrom, l, smooth(this.throwTime / BLEND_SECONDS), l);
    // The left hand moves against the right hand when the player walks.
    const leftBreath = Math.sin(m.breath - 0.7);
    this.left.position.set(l[0] - bobX + lagX * 1.25, l[1] - bobY + lagY * 1.2 + leftBreath * 0.004, l[2] - lagZ);
    this.left.rotation.set(
      l[3] + clamp(m.turnPitch * 0.016, -0.1, 0.1) + leftBreath * 0.014 + m.landing * 0.7,
      l[4] + clamp(-m.turnYaw * 0.024, -0.14, 0.14),
      l[5] + roll * 1.2 + 0.15 * m.crouch,
    );
    // Fingers open at the release and close again on the next star.
    const open = u < 0 ? 0 : smooth(clamp01((u - 0.18) / 0.14)) * (1 - smooth(clamp01((u - 0.7) / 0.2)));
    const empty = this.ammo <= 0 ? 1 : 0;
    this.fingers.rotation.x = -0.3 * open + 0.5 * empty * (1 - open);
    // At rest the thumb rolls the star a little between the fingers.
    const fidget = u < 0 && this.ammo > 0 ? Math.sin(m.breath * 0.63) : 0;
    this.thumb.rotation.z = 0.55 * open + 0.03 * fidget;
    this.star.rotation.y = 0.5 + 0.1 * fidget;
    this.star.visible = (u >= 0 && u < 0.2) || (this.ammo > 0 && (u < 0 || u > 0.78));
    this.aimForearm(this.leftForearm, this.left, -0.3);
  }

  /** Pose of the right hand at `time` seconds into the swing (negative = rest). */
  private swingPose(time: number, out: Pose): void {
    if (time < 0) {
      out.splice(0, 6, ...RIGHT_REST);
      return;
    }
    const u = time / SWING_SECONDS;
    const { wind, end } = CUTS[this.cut]!;
    if (u < U_RAISE) mix(RIGHT_REST, wind, easeOut(u / U_RAISE), out);
    else if (u < U_CUT) mix(wind, end, smooth((u - U_RAISE) / (U_CUT - U_RAISE)), out);
    else if (u < U_HOLD) mix(end, end, 0, out);
    else mix(end, RIGHT_REST, smooth(clamp01((u - U_HOLD) / (1 - U_HOLD))), out);
  }

  /** Pose of the left hand at fraction `u` of the throw (negative = rest). */
  private throwPose(u: number, out: Pose): void {
    if (u < 0) out.splice(0, 6, ...LEFT_REST);
    else if (u < 0.1) mix(LEFT_REST, LEFT_COCKED, easeOut(u / 0.1), out);
    else if (u < 0.4) mix(LEFT_COCKED, LEFT_OUT, easeOut((u - 0.1) / 0.3), out);
    else if (u < 0.62) mix(LEFT_OUT, LEFT_OUT, 0, out);
    else mix(LEFT_OUT, LEFT_REST, smooth((u - 0.62) / 0.38), out);
  }

  /** Builds the streak from the blade positions of the last moments of the cut. It does not depend on the frame rate. */
  private updateTrail(): void {
    const start = SWING_SECONDS * U_RAISE;
    const end = SWING_SECONDS * U_CUT;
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
      this.scratchQuat.setFromEuler(this.scratchEuler.set(pose[3], pose[4], pose[5]));
      this.scratchMatrix.compose(this.scratchPos.set(pose[0], pose[1], pose[2]), this.scratchQuat, ONE);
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

  private aimForearm(forearm: THREE.Group, hand: THREE.Group, side: number): void {
    this.scratchDir.set(side, -0.62, 0.72).normalize().applyQuaternion(this.scratchQuat.copy(hand.quaternion).invert());
    forearm.quaternion.setFromUnitVectors(DOWN, this.scratchDir);
  }
}
