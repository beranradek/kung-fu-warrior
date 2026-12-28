import * as THREE from 'three/webgpu';
import { getTexture } from './textures.ts';

const SWING_SECONDS = 0.42;
const THROW_SECONDS = 0.36;

const DOWN = new THREE.Vector3(0, -1, 0);
const SKIN = 0xd9a57b;
const SLEEVE = 0x1d2433;
const WRIST = 0x8c1f1a;

/** Four-point throwing star with a centre hole. Shared by the hand model and by flying projectiles. Lies in the XZ plane. */
export function createShurikenGeometry(radius = 0.1): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const points = 4;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? radius : radius * 0.3;
    const a = (i / (points * 2)) * Math.PI * 2;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();
  const hole = new THREE.Path();
  hole.absarc(0, 0, radius * 0.12, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const bevel = { bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 1 };
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.006, ...bevel });
  g.translate(0, 0, -0.003);
  g.rotateX(Math.PI / 2);
  return g;
}

/** Curved single-edge blade. Length goes along -Z, the cutting edge looks down (-Y). */
function createBladeGeometry(): THREE.BufferGeometry {
  const length = 0.74;
  const shape = new THREE.Shape();
  // Profile in XY: X is the distance from the guard, Y is the height. The spine rises toward the tip (curvature).
  shape.moveTo(0, -0.016);
  shape.quadraticCurveTo(length * 0.55, -0.014, length - 0.05, 0.012);
  shape.quadraticCurveTo(length - 0.01, 0.024, length, 0.042);
  shape.quadraticCurveTo(length * 0.55, 0.02, 0, 0.016);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: 0.003, bevelEnabled: true, bevelSize: 0.0035, bevelThickness: 0.0025, bevelSegments: 2, curveSegments: 16,
  });
  g.translate(0, 0, -0.0015);
  g.rotateY(Math.PI / 2);
  return g;
}

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  return m;
}

/** Closed fist around a grip that runs along Z. `side` is +1 for a right hand, -1 for a left hand. */
function createFist(skin: THREE.Material, side: number): THREE.Group {
  const hand = new THREE.Group();
  hand.add(mesh(new THREE.BoxGeometry(0.03, 0.085, 0.085), skin, 0.03 * side, -0.005, 0));
  for (let i = 0; i < 4; i++) {
    const z = -0.032 + i * 0.0215;
    hand.add(mesh(new THREE.BoxGeometry(0.06, 0.022, 0.019), skin, 0, 0.034, z));
    hand.add(mesh(new THREE.BoxGeometry(0.024, 0.062, 0.019), skin, -0.03 * side, 0.004, z));
  }
  const thumb = mesh(new THREE.BoxGeometry(0.024, 0.024, 0.06), skin, 0.012 * side, 0.03, -0.062);
  thumb.rotation.y = 0.35 * side;
  hand.add(thumb);
  return hand;
}

/** Forearm with sleeve and wrist wrap. It starts at the wrist (origin) and goes back and down, out of the view. */
function createForearm(skin: THREE.Material, sleeve: THREE.Material, wrist: THREE.Material): THREE.Group {
  const arm = new THREE.Group();
  const bare = mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.1, 10), skin, 0, -0.05, 0);
  const wrap = mesh(new THREE.CylinderGeometry(0.044, 0.047, 0.07, 10), wrist, 0, -0.125, 0);
  const cloth = mesh(new THREE.CylinderGeometry(0.05, 0.075, 0.5, 10), sleeve, 0, -0.4, 0);
  arm.add(bare, wrap, cloth);
  return arm;
}

/**
 * First-person weapons of the player: katana in the right hand, shuriken throw with the left hand.
 * It is a child of the camera. All motion here is view-only; the simulation decides hits.
 */
export class ViewModel {
  readonly root = new THREE.Group();
  private readonly right = new THREE.Group();
  private readonly left = new THREE.Group();
  private readonly star: THREE.Mesh;
  private readonly rightForearm: THREE.Group;
  private readonly leftForearm: THREE.Group;
  private readonly scratchQuat = new THREE.Quaternion();
  private readonly scratchDir = new THREE.Vector3();
  private swingTime = -1;
  private throwTime = -1;
  private bobPhase = 0;
  private bobAmount = 0;

  constructor(shurikenGeometry: THREE.BufferGeometry, shurikenMaterial: THREE.Material) {
    const steel = new THREE.MeshStandardMaterial({ color: 0xe9eef4, metalness: 0.4, roughness: 0.22 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xb8893a, metalness: 0.5, roughness: 0.4 });
    const iron = new THREE.MeshStandardMaterial({ color: 0x23232a, metalness: 0.3, roughness: 0.6 });
    const wrapTexture = getTexture('wrap')!.clone();
    wrapTexture.repeat.set(1, 5);
    wrapTexture.needsUpdate = true;
    const grip = new THREE.MeshStandardMaterial({ color: 0x9c2a22, map: wrapTexture, roughness: 0.85 });
    const skin = new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.75 });
    const sleeve = new THREE.MeshStandardMaterial({ color: SLEEVE, roughness: 0.95 });
    const wrist = new THREE.MeshStandardMaterial({ color: WRIST, roughness: 0.9 });

    // Katana: the guard is at the origin, the blade goes along -Z, the grip along +Z.
    const katana = new THREE.Group();
    katana.add(mesh(createBladeGeometry(), steel, 0, 0, -0.03));
    katana.add(mesh(new THREE.BoxGeometry(0.014, 0.036, 0.03), brass, 0, 0, -0.018));
    const guard = mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.008, 20), iron);
    guard.rotation.x = Math.PI / 2;
    const guardRim = mesh(new THREE.TorusGeometry(0.043, 0.004, 6, 20), brass);
    const gripMesh = mesh(new THREE.CylinderGeometry(0.0165, 0.018, 0.25, 10), grip, 0, 0, 0.13);
    gripMesh.rotation.x = Math.PI / 2;
    gripMesh.scale.set(0.8, 1, 1.25);
    const pommel = mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.016, 10), brass, 0, 0, 0.262);
    pommel.rotation.x = Math.PI / 2;
    pommel.scale.set(0.8, 1, 1.25);
    katana.add(guard, guardRim, gripMesh, pommel);

    const fist = createFist(skin, 1);
    fist.position.set(0, -0.004, 0.07);
    this.rightForearm = createForearm(skin, sleeve, wrist);
    this.rightForearm.position.set(0.03, -0.035, 0.075);
    this.right.add(katana, fist, this.rightForearm);

    // Left hand: open palm with a star between thumb and fingers.
    const palm = new THREE.Group();
    palm.add(mesh(new THREE.BoxGeometry(0.085, 0.028, 0.09), skin));
    for (let i = 0; i < 4; i++) palm.add(mesh(new THREE.BoxGeometry(0.019, 0.022, 0.07), skin, -0.032 + i * 0.0215, 0.002, -0.075));
    const thumb = mesh(new THREE.BoxGeometry(0.022, 0.022, 0.06), skin, 0.052, 0.012, -0.03);
    thumb.rotation.y = -0.5;
    palm.add(thumb);
    this.star = mesh(shurikenGeometry, shurikenMaterial, 0, 0.024, -0.08);
    this.leftForearm = createForearm(skin, sleeve, wrist);
    this.leftForearm.position.set(0, -0.005, 0.045);
    this.left.add(palm, this.star, this.leftForearm);
    this.left.visible = false;

    this.root.add(this.right, this.left);
    this.root.traverse((o) => {
      o.castShadow = false;
      o.receiveShadow = false;
    });
  }

  swing(): void {
    this.swingTime = 0;
  }

  throwStar(): void {
    this.throwTime = 0;
  }

  /** `moving` is true when the player walks on the ground. */
  advance(dt: number, moving: boolean): void {
    if (this.swingTime >= 0 && (this.swingTime += dt) > SWING_SECONDS) this.swingTime = -1;
    if (this.throwTime >= 0 && (this.throwTime += dt) > THROW_SECONDS) this.throwTime = -1;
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
    // Rest pose: the hand low on the right, the blade points up, forward and to the centre.
    let rx = 0.55;
    let ry = 0.32;
    let rz = -0.18;
    let px = 0.21;
    let py = -0.2;
    let pz = -0.38;
    if (this.swingTime >= 0) {
      const u = this.swingTime / SWING_SECONDS;
      // Raise to the right shoulder, cut down to the left, return.
      const raise = Math.sin(Math.min(1, u / 0.25) * Math.PI * 0.5);
      const cut = u < 0.25 ? 0 : Math.sin(Math.min(1, (u - 0.25) / 0.3) * Math.PI * 0.5);
      const back = u < 0.6 ? 0 : (u - 0.6) / 0.4;
      const k = 1 - back * back;
      rx += (0.7 * raise - 1.9 * cut) * k;
      ry += (-0.1 * raise + 1.0 * cut) * k;
      rz += (-0.45 * raise + 1.3 * cut) * k;
      px += (0.06 * raise - 0.34 * cut) * k;
      py += (0.14 * raise - 0.05 * cut) * k;
      pz += (0.04 * raise - 0.12 * cut) * k;
    }
    this.right.position.set(px + bobX, py + bobY, pz);
    this.right.rotation.set(rx, ry, rz);
    // The forearm always goes from the wrist toward the player's right elbow (down, right, back in camera space),
    // whatever the weapon rotation is. This keeps the arm believable during the swing.
    this.aimForearm(this.rightForearm, this.right, 0.3);

    this.left.visible = this.throwTime >= 0;
    if (this.throwTime >= 0) {
      const u = this.throwTime / THROW_SECONDS;
      // Wind up at the left hip, flick forward, drop out of the view.
      const flick = Math.sin(Math.min(1, u / 0.35) * Math.PI * 0.5);
      const drop = u < 0.5 ? 0 : (u - 0.5) / 0.5;
      this.left.position.set(-0.3 + 0.16 * flick, -0.3 + 0.1 * flick - 0.3 * drop * drop, -0.3 - 0.22 * flick);
      this.left.rotation.set(0.5 - 0.5 * flick, 0.9 - 1.0 * flick, 0.5 - 0.3 * flick);
      this.star.visible = u < 0.3;
      this.aimForearm(this.leftForearm, this.left, -0.3);
    }
  }

  private aimForearm(forearm: THREE.Group, hand: THREE.Group, side: number): void {
    this.scratchDir.set(side, -0.62, 0.72).normalize().applyQuaternion(this.scratchQuat.copy(hand.quaternion).invert());
    forearm.quaternion.setFromUnitVectors(DOWN, this.scratchDir);
  }
}
