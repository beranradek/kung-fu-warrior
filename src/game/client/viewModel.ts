import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { keepOutOfSurfaceBuffers } from '../../engine/view/index.ts';
import { getTexture } from './textures.ts';

const SWING_SECONDS = 0.5;
/** Parts of the swing as a fraction of its time: raise, cut, hold, then return. The simulation hits in the middle of the cut. */
const U_RAISE = 0.16;
const U_CUT = 0.4;
const U_HOLD = 0.56;
const THROW_SECONDS = 0.36;
/** A new attack starts from the pose of the moment, blended over this time, so that fast repeats do not jump. */
const BLEND_SECONDS = 0.05;
const BLOOD_SECONDS = 7;
const TRAIL_SAMPLES = 12;
const TRAIL_STEP_SECONDS = 0.007;
const BLADE_LENGTH = 0.72;
/** Size of the star in the hand relative to the flying star (the flying one is larger, so that the player can see it). */
const HAND_STAR_SCALE = 0.6;

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
const SKIN = 0xc8946c;
const NAIL = 0xe9cdb8;
const SLEEVE = 0x1d2433;
const WRIST = 0x8c1f1a;

type Triple = [number, number, number];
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

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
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

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  return m;
}

/** Round limb segment (capsule) from `a` to `b`. Finger bones, thumb and hand bones are made from it. */
function limb(material: THREE.Material, a: Triple, b: Triple, radius: number): THREE.Mesh {
  const from = new THREE.Vector3(...a);
  const dir = new THREE.Vector3(...b).sub(from);
  const length = dir.length();
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 3, 10), material);
  m.position.copy(from).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(UP, dir.normalize());
  return m;
}

/** Chain of limb segments through the given points. */
function chain(material: THREE.Material, points: Triple[], radius: number, taper = 0.9): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  for (let i = 0; i + 1 < points.length; i++) out.push(limb(material, points[i]!, points[i + 1]!, radius * taper ** i));
  return out;
}

function ball(material: THREE.Material, pos: Triple, radius: number, scale: Triple = [1, 1, 1]): THREE.Mesh {
  const m = mesh(new THREE.SphereGeometry(radius, 12, 8), material, ...pos);
  m.scale.set(...scale);
  return m;
}

/**
 * Merges all meshes of a rigid group into one mesh per material. The group keeps its transform.
 * It cuts the draw calls of the detailed hand and weapon models.
 */
function bake(group: THREE.Group): void {
  group.updateMatrixWorld(true);
  const inverse = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const meshes: THREE.Mesh[] = [];
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.push(o);
  });
  for (const m of meshes) {
    const source = m.geometry as THREE.BufferGeometry;
    const g = source.index ? source.toNonIndexed() : source.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, m.matrixWorld));
    const material = m.material as THREE.Material;
    const list = byMaterial.get(material) ?? [];
    list.push(g);
    byMaterial.set(material, list);
    m.removeFromParent();
  }
  for (const [material, list] of byMaterial) group.add(new THREE.Mesh(mergeGeometries(list, false), material));
}

interface HandMaterials {
  skin: THREE.Material;
  nail: THREE.Material;
  sleeve: THREE.Material;
  wrist: THREE.Material;
}

/**
 * Right hand closed around a grip that runs along Z (blade side = -Z). Each finger has three bones that go over the
 * grip, down its left side and below it; the thumb lies over the top behind the guard.
 */
function createFist(m: HandMaterials): THREE.Group {
  const hand = new THREE.Group();
  const radii = [0.0098, 0.0102, 0.0096, 0.0086];
  for (let i = 0; i < 4; i++) {
    const z = -0.033 + i * 0.022;
    const k = i === 3 ? 0.93 : 1;
    const r = radii[i]!;
    const path: Triple[] = [[0.03, 0.032 * k, z], [0.002, 0.042 * k, z], [-0.026, 0.016, z], [-0.01, -0.029 * k, z + 0.002]];
    hand.add(...chain(m.skin, path, r, 0.94));
    // Knuckle, and the hand bone from the knuckle back to the wrist.
    hand.add(ball(m.skin, [0.031, 0.033 * k, z], r * 1.18));
    hand.add(limb(m.skin, [0.032, 0.03 * k, z], [0.04, -0.03, z * 0.62 + 0.004], 0.0125));
  }
  // Back of the hand: one smooth slab over the hand bones.
  hand.add(ball(m.skin, [0.034, 0, 0], 1, [0.016, 0.04, 0.047]));
  // Thumb: mound at the base, two bones over the grip, nail.
  hand.add(ball(m.skin, [0.022, -0.016, -0.028], 0.02, [1, 1.15, 1.2]));
  hand.add(...chain(m.skin, [[0.026, -0.008, -0.04], [0.013, 0.027, -0.058], [-0.013, 0.034, -0.064]], 0.0112, 0.92));
  hand.add(ball(m.nail, [-0.01, 0.0425, -0.064], 0.0075, [1.15, 0.35, 0.95]));
  hand.add(ball(m.skin, [0.034, -0.032, 0.004], 0.031, [1, 1, 1.2]));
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
  private bobPhase = 0;
  private bobAmount = 0;

  constructor(shurikenGeometry: THREE.BufferGeometry, shurikenMaterial: THREE.Material) {
    const steel = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.85, roughness: 0.2, side: THREE.DoubleSide });
    const brass = new THREE.MeshStandardMaterial({ color: 0xc19a45, metalness: 0.85, roughness: 0.32 });
    const iron = new THREE.MeshStandardMaterial({ color: 0x2a2a30, metalness: 0.7, roughness: 0.5 });
    const wrapTexture = getTexture('wrap')!.clone();
    wrapTexture.repeat.set(1, 7);
    wrapTexture.needsUpdate = true;
    const grip = new THREE.MeshStandardMaterial({
      color: 0x9c2a22, map: wrapTexture, bumpMap: wrapTexture, bumpScale: 1.5, roughness: 0.85,
    });
    const hands: HandMaterials = {
      skin: new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.8 }),
      nail: new THREE.MeshStandardMaterial({ color: NAIL, roughness: 0.3 }),
      sleeve: new THREE.MeshStandardMaterial({ color: SLEEVE, roughness: 0.95 }),
      wrist: new THREE.MeshStandardMaterial({ color: WRIST, roughness: 0.9 }),
    };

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
    this.bladeBlood = new THREE.MeshStandardMaterial({
      color: 0xa3110d, roughness: 0.3, alphaMap: createBladeBloodTexture(), transparent: true, opacity: 0, depthWrite: false,
      side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.bloodMesh = mesh(bladeGeometry, this.bladeBlood, 0, 0, -0.03);
    this.bloodMesh.scale.set(1.3, 1, 1);
    this.bloodMesh.visible = false;

    const fist = createFist(hands);
    fist.position.set(0, -0.004, 0.07);
    bake(fist);
    this.rightForearm = createForearm(hands);
    this.rightForearm.position.set(0.034, -0.036, 0.074);
    this.right.add(fittings, blade, this.bloodMesh, fist, this.rightForearm);

    // Left hand, palm up: fingers point along -Z, the thumb is on the -X side. The star lies on the fingers below the thumb.
    const palm = new THREE.Group();
    const fingerX = [-0.033, -0.011, 0.011, 0.033];
    const fingerLength = [0.94, 1, 0.95, 0.8];
    for (let i = 0; i < 4; i++) {
      const x = fingerX[i]!;
      const l = fingerLength[i]!;
      const r = i === 3 ? 0.0086 : 0.0097;
      // Index and middle finger carry the star and stay nearly flat; ring and little finger curl in.
      const c = i < 2 ? 1 : 2.4;
      const path: Triple[] = [[x, 0, 0], [x, 0.002 * c, -0.04 * l], [x, 0.006 * c, -0.064 * l], [x, 0.011 * c, -0.082 * l]];
      this.fingers.add(...chain(hands.skin, path, r, 0.93));
      this.fingers.add(ball(hands.skin, [x, 0, 0], r * 1.15));
    }
    palm.add(ball(hands.skin, [0, -0.002, 0.002], 1, [0.046, 0.015, 0.05]));
    palm.add(ball(hands.skin, [-0.032, 0.006, 0.016], 0.019, [1, 0.8, 1.5]));
    palm.add(ball(hands.skin, [0.03, 0.004, 0.012], 0.014, [1, 0.8, 1.9]));
    palm.add(ball(hands.skin, [0, -0.004, 0.05], 0.03, [1.15, 0.8, 1]));
    bake(palm);
    this.fingers.position.set(0, 0, -0.04);
    bake(this.fingers);
    this.thumb.position.set(-0.044, 0.006, 0.004);
    this.thumb.add(...chain(hands.skin, [[0, 0, 0], [0.004, 0.022, -0.036], [0.026, 0.03, -0.06]], 0.0112, 0.92));
    this.thumb.add(ball(hands.nail, [0.02, 0.0385, -0.056], 0.0075, [1, 0.35, 1.2]));
    bake(this.thumb);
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

  /** True while the blade moves through the cut. A hit in this time puts blood on the blade. */
  get cutting(): boolean {
    return this.swingTime >= 0 && this.swingTime < SWING_SECONDS * U_HOLD;
  }

  /** The blade hit a body: blood stays on it for some seconds, then the rain washes it off. */
  bloody(): void {
    this.blood = 1;
  }

  /** `moving` is true when the player walks on the ground; `ammo` is the number of stars that remain. */
  advance(dt: number, moving: boolean, ammo: number): void {
    if (this.swingTime >= 0 && (this.swingTime += dt) > SWING_SECONDS) this.swingTime = -1;
    if (this.throwTime >= 0 && (this.throwTime += dt) > THROW_SECONDS) this.throwTime = -1;
    this.ammo = ammo;
    this.blood = Math.max(0, this.blood - dt / BLOOD_SECONDS);
    this.bobAmount += ((moving ? 1 : 0) - this.bobAmount) * Math.min(1, dt * 10);
    this.bobPhase += dt * 11 * this.bobAmount;
  }

  /** Vertical camera bob in metres, so that the camera and the weapon move together. */
  get cameraBob(): number {
    return Math.sin(this.bobPhase * 2) * 0.035 * this.bobAmount;
  }

  /** Writes the current pose. Call one time per rendered frame. */
  update(): void {
    const bobX = Math.cos(this.bobPhase) * 0.012 * this.bobAmount;
    const bobY = Math.sin(this.bobPhase * 2) * 0.01 * this.bobAmount;

    const r = this.rightPose;
    this.swingPose(this.swingTime, r);
    if (this.swingTime >= 0 && this.swingTime < BLEND_SECONDS) mix(this.rightFrom, r, smooth(this.swingTime / BLEND_SECONDS), r);
    this.right.position.set(r[0] + bobX, r[1] + bobY, r[2]);
    this.right.rotation.set(r[3], r[4], r[5]);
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
    this.left.position.set(l[0] - bobX, l[1] + bobY, l[2]);
    this.left.rotation.set(l[3], l[4], l[5]);
    // Fingers open at the release and close again on the next star.
    const open = u < 0 ? 0 : smooth(clamp01((u - 0.18) / 0.14)) * (1 - smooth(clamp01((u - 0.7) / 0.2)));
    const empty = this.ammo <= 0 ? 1 : 0;
    this.fingers.rotation.x = -0.3 * open + 0.5 * empty * (1 - open);
    this.thumb.rotation.z = 0.55 * open;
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
