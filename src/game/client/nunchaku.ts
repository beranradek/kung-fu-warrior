import * as THREE from 'three/webgpu';
import { bake } from './shapes.ts';

/** Length of one stick and of the chain between the sticks, in metres. */
export const STICK_LENGTH = 0.3;
const CHAIN_LENGTH = 0.085;
const LINKS = 5;
/**
 * The held stick is in the frame of the katana: the hand holds the part along +Z, the chain end looks along -Z.
 * The hand is on the lower half, so that the chain hangs free of the fingers.
 */
const HELD_TOP = -0.15;
const SUBSTEP = 1 / 240;
/** Part of the speed that stays after one substep (air drag and friction of the chain). */
const DAMPING = 0.992;
const GRAVITY = 9.81;
const FORWARD = new THREE.Vector3(0, 0, -1);
/**
 * The frame of the second stick against the frame of the held stick, when the two sticks are in one line with the chain
 * tight between them (hold in two hands): a half turn about the middle of the chain. The same step leads back.
 */
export const OTHER_STICK = {
  position: new THREE.Vector3(0, 0, 2 * HELD_TOP - CHAIN_LENGTH),
  quaternion: new THREE.Quaternion(0, 1, 0, 0),
};

let linkGeometry: THREE.BufferGeometry | undefined;
let steel: THREE.Material | undefined;
let stickModel: THREE.Group | undefined;

/** One stick: eight sides, thicker at the free end, a brass cap at the chain end (origin). The stick goes along +Z. */
function createStick(): THREE.Group {
  if (stickModel) return stickModel.clone();
  const wood = new THREE.MeshStandardMaterial({ color: 0x6a3418, roughness: 0.38, flatShading: true });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc19a45, metalness: 0.85, roughness: 0.32 });
  const rod = new THREE.CylinderGeometry(0.0145, 0.019, STICK_LENGTH, 8);
  rod.rotateX(-Math.PI / 2).translate(0, 0, STICK_LENGTH / 2);
  const group = new THREE.Group();
  group.add(new THREE.Mesh(rod, wood));
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0155, 0.0158, 0.022, 12), brass);
  cap.rotation.x = Math.PI / 2;
  cap.position.z = 0.011;
  const eye = new THREE.Mesh(new THREE.TorusGeometry(0.006, 0.002, 6, 12), brass);
  eye.position.z = -0.004;
  eye.rotation.y = Math.PI / 2;
  // Two cut rings near the free end, for the grip.
  for (const z of [STICK_LENGTH - 0.03, STICK_LENGTH - 0.05]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0187, 0.0012, 5, 16), brass);
    ring.position.z = z;
    group.add(ring);
  }
  group.add(cap, eye);
  bake(group);
  stickModel = group;
  return group.clone();
}

/**
 * Nunchaku: two sticks on a chain. `held` goes into the frame of the weapon hand. `loose` (chain and free stick) goes into
 * the object in whose space the free stick swings: a pendulum on the chain end of the held stick (Verlet integration with
 * fixed lengths). This is view-only motion; the simulation decides the hits.
 */
export class Nunchaku {
  readonly held = new THREE.Group();
  readonly loose = new THREE.Group();
  private readonly stick: THREE.Group;
  private readonly links: THREE.Mesh[] = [];
  /** Chain end of the held stick, start of the free stick and its far end, in the space of the parent of `loose`. */
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly c = new THREE.Vector3();
  private readonly prevB = new THREE.Vector3();
  private readonly prevC = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly anchor = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private started = false;

  constructor() {
    steel ??= new THREE.MeshStandardMaterial({ color: 0xb8bec8, metalness: 0.9, roughness: 0.3 });
    linkGeometry ??= new THREE.TorusGeometry(0.0062, 0.0017, 5, 10).scale(1, 1.45, 1);
    const held = createStick();
    held.position.z = HELD_TOP;
    this.held.add(held);
    this.stick = createStick();
    this.loose.add(this.stick);
    for (let i = 0; i < LINKS; i++) {
      const link = new THREE.Mesh(linkGeometry, steel);
      this.links.push(link);
      this.loose.add(link);
    }
    for (const part of [this.held, this.loose]) part.traverse((o) => (o.castShadow = true));
  }

  setVisible(visible: boolean): void {
    if (visible && !this.held.visible) this.started = false;
    this.held.visible = visible;
    this.loose.visible = visible;
  }

  /**
   * Moves the free stick by `dt` seconds. `gravity` is the down direction in the space of the parent of `loose`.
   * Call after the pose of the hands is set. `grab` is the weapon frame of the other hand; with `weight` 1 that hand
   * holds the free stick.
   */
  step(dt: number, gravity: THREE.Vector3, grab?: THREE.Object3D, weight = 0): void {
    const space = this.loose.parent;
    if (!space || !this.held.visible) return;
    this.held.updateWorldMatrix(true, false);
    space.updateWorldMatrix(true, false);
    space.worldToLocal(this.target.set(0, 0, HELD_TOP).applyMatrix4(this.held.matrixWorld));
    if (!this.started || this.target.distanceTo(this.a) > 1.5) {
      // New in the hand (or the player moved far in one step): the stick hangs straight down.
      this.started = true;
      this.a.copy(this.target);
      this.b.copy(this.a).addScaledVector(gravity, CHAIN_LENGTH);
      this.c.copy(this.b).addScaledVector(gravity, STICK_LENGTH);
      this.prevB.copy(this.b);
      this.prevC.copy(this.c);
    }
    const steps = Math.min(16, Math.max(1, Math.ceil(dt / SUBSTEP)));
    const h = dt / steps;
    this.anchor.copy(this.a);
    for (let i = 1; i <= steps && dt > 0; i++) {
      this.a.lerpVectors(this.anchor, this.target, i / steps);
      this.move(this.b, this.prevB, gravity, h);
      this.move(this.c, this.prevC, gravity, h);
      for (let k = 0; k < 4; k++) {
        this.keep(this.a, this.b, CHAIN_LENGTH, 1);
        // The chain is light, the stick is heavy: most of the correction goes to the chain end.
        this.keep(this.b, this.c, STICK_LENGTH, 0.3);
        this.keep(this.a, this.b, CHAIN_LENGTH, 1);
      }
    }
    this.a.copy(this.target);
    if (grab && weight > 0) {
      grab.updateWorldMatrix(true, false);
      this.b.lerp(space.worldToLocal(this.v.set(0, 0, HELD_TOP).applyMatrix4(grab.matrixWorld)), weight);
      this.c.lerp(space.worldToLocal(this.v.set(0, 0, HELD_TOP + STICK_LENGTH).applyMatrix4(grab.matrixWorld)), weight);
      if (weight >= 1) {
        this.prevB.copy(this.b);
        this.prevC.copy(this.c);
      }
    }
    this.place();
  }

  /**
   * The hand that held the free stick is now the weapon hand: the stick that was held becomes the free stick.
   * Call when the two hands hold the sticks, and put `held` into the frame of the new hand.
   */
  flip(): void {
    this.v.subVectors(this.a, this.b).normalize();
    this.c.copy(this.a).addScaledVector(this.v, STICK_LENGTH);
    this.v.copy(this.a);
    this.a.copy(this.b);
    this.b.copy(this.v);
    this.prevB.copy(this.b);
    this.prevC.copy(this.c);
  }

  /**
   * The fighter lets go of it: one stiff thing with the two sticks as they are now. It takes the place of `held`.
   * After this there is no `step` any more.
   */
  freeze(): THREE.Group {
    const whole = new THREE.Group();
    this.held.parent?.add(whole);
    whole.position.copy(this.held.position);
    whole.quaternion.copy(this.held.quaternion);
    whole.updateWorldMatrix(true, false);
    whole.attach(this.held);
    whole.attach(this.loose);
    return whole;
  }

  private move(p: THREE.Vector3, prev: THREE.Vector3, gravity: THREE.Vector3, h: number): void {
    this.v.subVectors(p, prev).multiplyScalar(DAMPING);
    prev.copy(p);
    p.add(this.v).addScaledVector(gravity, GRAVITY * h * h);
  }

  /** Keeps the distance of two points. `share` is the part of the correction that the second point takes. */
  private keep(p: THREE.Vector3, r: THREE.Vector3, length: number, share: number): void {
    this.v.subVectors(r, p);
    const d = this.v.length() || 1e-6;
    const error = (d - length) / d;
    r.addScaledVector(this.v, -error * share);
    p.addScaledVector(this.v, error * (1 - share));
  }

  private place(): void {
    this.stick.position.copy(this.b);
    this.v.subVectors(this.b, this.c).normalize();
    this.stick.quaternion.setFromUnitVectors(FORWARD, this.v);
    this.v.subVectors(this.b, this.a).normalize();
    this.q.setFromUnitVectors(FORWARD, this.v);
    this.links.forEach((link, i) => {
      link.position.lerpVectors(this.a, this.b, (i + 0.5) / LINKS);
      // Each link is turned by a quarter against the one before. The long axis of the link is along the chain.
      link.quaternion.copy(this.q).multiply(i % 2 === 0 ? LINK_FLAT : LINK_EDGE);
    });
  }
}

/** The sticks on the ground, side by side in a narrow V. Its middle is at the origin. */
export function nunchakuAtRest(): THREE.Group {
  const nunchaku = new Nunchaku();
  const space = new THREE.Group();
  space.add(nunchaku.held, nunchaku.loose);
  nunchaku.step(0, new THREE.Vector3(0.45, 0, 0.89).normalize());
  space.position.set(-0.06, 0, 0);
  return new THREE.Group().add(space);
}

const LINK_FLAT = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
const LINK_EDGE = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, Math.PI / 2, 0));
