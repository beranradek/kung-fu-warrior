import * as THREE from 'three/webgpu';
import type { PlayerMotion } from './playerMotion.ts';
import { bake, ball, limb, mesh } from './shapes.ts';

const HIP_Y = 0.93;
const THIGH = 0.44;
const SHIN = 0.41;
const HIP_X = 0.095;
/**
 * In first person the body stands this far behind the eye. A person who looks down bends the neck and the head goes
 * forward; the second number is this extra distance at a full look down. Without it the belly hides the feet.
 */
const FIRST_PERSON_BACK = 0.07;
const LOOK_DOWN_BACK = 0.2;

const ROBE = 0x28324c;
const TROUSERS = 0x1c2231;
const SASH = 0x8c1f1a;
const SKIN = 0xc8946c;
const SOLE = 0x2a1e14;
const HAIR = 0x0e0d10;

interface Leg {
  hip: THREE.Group;
  knee: THREE.Group;
  foot: THREE.Group;
}

/**
 * Body of the player, built from simple shapes: robe, sash, legs with a walk cycle, feet in sandals.
 * In first person the player sees it when they look down, and it casts the player's shadow.
 * Head and arms show only for an outside camera; in first person the hands of the view model take their place.
 */
export class PlayerBody {
  readonly root = new THREE.Group();
  private readonly pelvis = new THREE.Group();
  private readonly chest = new THREE.Group();
  private readonly upper = new THREE.Group();
  private readonly legs: Leg[] = [];
  private readonly arms: THREE.Group[] = [];

  constructor() {
    const robe = new THREE.MeshStandardMaterial({ color: ROBE, roughness: 0.92 });
    const trousers = new THREE.MeshStandardMaterial({ color: TROUSERS, roughness: 0.95 });
    const sash = new THREE.MeshStandardMaterial({ color: SASH, roughness: 0.85 });
    const skin = new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.8 });
    const sole = new THREE.MeshStandardMaterial({ color: SOLE, roughness: 0.9 });
    const hair = new THREE.MeshStandardMaterial({ color: HAIR, roughness: 0.6 });

    // The body looks along -Z (yaw 0).
    const hips = new THREE.Group();
    hips.add(ball(trousers, [0, HIP_Y + 0.02, 0], 1, [0.175, 0.12, 0.125]));
    // Lower edge of the robe, the sash with its knot and two loose ends at the left hip.
    const skirt = mesh(new THREE.CylinderGeometry(0.168, 0.2, 0.26, 18, 1, true), robe, 0, HIP_Y + 0.02, 0);
    skirt.scale.z = 0.74;
    (skirt.material as THREE.Material).side = THREE.DoubleSide;
    const belt = mesh(new THREE.CylinderGeometry(0.172, 0.176, 0.085, 18), sash, 0, HIP_Y + 0.14, 0);
    belt.scale.z = 0.76;
    hips.add(skirt, belt, ball(sash, [-0.1, HIP_Y + 0.14, -0.1], 0.034, [1.2, 1, 0.8]));
    hips.add(limb(sash, [-0.1, HIP_Y + 0.13, -0.11], [-0.125, HIP_Y - 0.14, -0.12], 0.016));
    hips.add(limb(sash, [-0.095, HIP_Y + 0.13, -0.11], [-0.07, HIP_Y - 0.09, -0.125], 0.015));
    bake(hips);
    this.pelvis.add(hips);

    // Chest: robe body, crossed collar with a red trim, shoulders.
    const torso = new THREE.Group();
    const belly = limb(robe, [0, HIP_Y + 0.16, 0], [0, HIP_Y + 0.27, 0], 0.158);
    belly.scale.z = 0.72;
    torso.add(belly);
    torso.add(limb(sash, [0.03, HIP_Y + 0.4, -0.1], [-0.06, HIP_Y + 0.2, -0.118], 0.012));
    bake(torso);
    this.chest.add(torso);

    // Upper chest, shoulders, head and arms: only for an outside camera. In first person they would fill the view.
    const ribs = new THREE.Group();
    const body = limb(robe, [0, HIP_Y + 0.27, 0], [0, HIP_Y + 0.44, 0], 0.158);
    body.scale.z = 0.72;
    ribs.add(body);
    ribs.add(limb(sash, [0.085, HIP_Y + 0.52, -0.085], [0.03, HIP_Y + 0.4, -0.1], 0.012));
    ribs.add(limb(sash, [-0.085, HIP_Y + 0.52, -0.085], [0.0, HIP_Y + 0.36, -0.116], 0.012));
    ribs.add(limb(robe, [-0.15, HIP_Y + 0.47, 0], [0.15, HIP_Y + 0.47, 0], 0.068));
    bake(ribs);
    this.upper.add(ribs);

    const head = new THREE.Group();
    head.add(limb(skin, [0, HIP_Y + 0.5, 0], [0, HIP_Y + 0.6, 0], 0.048));
    head.add(ball(skin, [0, HIP_Y + 0.69, -0.005], 1, [0.088, 0.108, 0.098]));
    head.add(ball(hair, [0, HIP_Y + 0.715, 0.012], 1, [0.092, 0.095, 0.1]));
    head.add(ball(hair, [0, HIP_Y + 0.815, 0.03], 0.034, [1, 1.2, 1]));
    const band = mesh(new THREE.CylinderGeometry(0.091, 0.091, 0.026, 18), sash, 0, HIP_Y + 0.73, 0);
    band.scale.z = 1.08;
    head.add(band, limb(sash, [0.02, HIP_Y + 0.73, 0.098], [0.06, HIP_Y + 0.56, 0.14], 0.012));
    bake(head);
    this.upper.add(head);
    for (const side of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(side * 0.2, HIP_Y + 0.46, 0);
      arm.add(limb(robe, [0, 0, 0], [side * 0.03, -0.27, 0.02], 0.056));
      arm.add(limb(robe, [side * 0.03, -0.27, 0.02], [side * 0.01, -0.4, -0.2], 0.05));
      arm.add(limb(sash, [side * 0.01, -0.4, -0.2], [0, -0.43, -0.27], 0.04));
      arm.add(ball(skin, [0, -0.44, -0.31], 0.042, [0.8, 1, 1.2]));
      bake(arm);
      this.arms.push(arm);
      this.upper.add(arm);
    }
    this.chest.add(this.upper);

    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(side * HIP_X, HIP_Y, 0);
      const thigh = new THREE.Group();
      thigh.add(limb(trousers, [0, 0, 0], [0, -THIGH, 0], 0.082));
      bake(thigh);
      const knee = new THREE.Group();
      knee.position.set(0, -THIGH, 0);
      const shin = new THREE.Group();
      // Wide trouser leg to below the knee, then the leg wrap down to the ankle.
      shin.add(limb(trousers, [0, 0, 0], [0, -0.2, 0], 0.076));
      shin.add(limb(sash, [0, -0.2, 0], [0, -SHIN + 0.04, 0.005], 0.052));
      for (let i = 0; i < 3; i++) {
        const ring = mesh(new THREE.TorusGeometry(0.052, 0.006, 6, 14), sash, 0, -0.23 - i * 0.055, 0.002);
        ring.rotation.x = Math.PI / 2;
        shin.add(ring);
      }
      bake(shin);
      const foot = new THREE.Group();
      foot.position.set(0, -SHIN, 0);
      const parts = new THREE.Group();
      parts.add(ball(skin, [0, -0.035, -0.055], 1, [0.047, 0.036, 0.115]));
      parts.add(ball(skin, [0, -0.015, 0.02], 0.045, [0.9, 1, 1]));
      for (let i = 0; i < 5; i++) {
        const x = side * (0.03 - i * 0.015);
        parts.add(ball(skin, [x, -0.048, -0.165 + Math.abs(i - 0.8) * 0.008], i === 0 ? 0.015 : 0.011, [1, 0.8, 1.5]));
      }
      parts.add(mesh(new THREE.BoxGeometry(0.105, 0.022, 0.27), sole, 0, -0.078, -0.06));
      // Sandal straps: from between the toes to both sides of the foot.
      parts.add(limb(sash, [side * 0.02, -0.05, -0.15], [0.05, -0.05, -0.02], 0.007));
      parts.add(limb(sash, [side * 0.02, -0.05, -0.15], [-0.05, -0.05, -0.02], 0.007));
      bake(parts);
      foot.add(parts);
      knee.add(shin, foot);
      hip.add(thigh, knee);
      this.legs.push({ hip, knee, foot });
      this.pelvis.add(hip);
    }

    this.root.add(this.pelvis, this.chest);
    this.root.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
  }

  /**
   * Writes the pose. (x, y, z) is the position of the feet, `yaw` the view direction.
   * `firstPerson` hides head and arms and moves the body back from the eye; `pitch` is the view pitch (negative = down).
   */
  update(motion: PlayerMotion, x: number, y: number, z: number, yaw: number, pitch: number, firstPerson: boolean): void {
    const back = firstPerson ? FIRST_PERSON_BACK + LOOK_DOWN_BACK * Math.max(0, Math.sin(-pitch)) : 0;
    this.root.position.set(x + Math.sin(yaw) * back, y, z + Math.cos(yaw) * back);
    this.root.rotation.set(0, yaw, 0);
    this.upper.visible = !firstPerson;
    // A dead player lies on the back; in first person the camera is then on the ground and the body is hidden.
    this.root.visible = !(firstPerson && motion.death > 0);
    if (motion.death > 0) {
      const k = motion.death * motion.death * (3 - 2 * motion.death);
      this.root.rotation.x = k * Math.PI * 0.5;
      this.root.position.y = y + k * 0.14;
    }

    const stride = motion.stride;
    const air = motion.air;
    // Direction of travel in the body frame: the legs swing along it, so that a side step does not look like a march.
    const along = Math.abs(motion.forward) > Math.abs(motion.strafe) * 0.6 ? Math.sign(motion.forward) || 1 : 0.35;
    const side = motion.strafe * (1 - Math.min(1, Math.abs(motion.forward)));
    for (let i = 0; i < 2; i++) {
      const leg = this.legs[i]!;
      const phase = motion.stridePhase + (i === 0 ? 0 : Math.PI);
      const swing = Math.sin(phase) * 0.52 * stride * along;
      // The knee bends while the leg comes forward, and a little when the foot takes the weight.
      const bend = (0.12 + 0.75 * Math.max(0, Math.cos(phase))) * stride;
      leg.hip.rotation.x = swing * (1 - air) + 0.45 * air;
      leg.hip.rotation.z = (i === 0 ? -1 : 1) * 0.035 - Math.sin(phase) * 0.22 * stride * side;
      leg.knee.rotation.x = -(bend * (1 - air) + 0.8 * air) - 0.04;
      // The foot stays close to level: it takes back the rotation of hip and knee, with a push-off at the end of the step.
      leg.foot.rotation.x = -(leg.hip.rotation.x + leg.knee.rotation.x) * 0.85 + Math.max(0, -Math.sin(phase)) * 0.3 * stride + 0.3 * air;
    }
    // Hips drop and roll with the steps, the chest turns against them and rises with the breath.
    const dip = motion.landing * 0.9 - Math.abs(Math.sin(motion.stridePhase)) * 0.025 * stride;
    this.pelvis.position.y = dip;
    this.pelvis.rotation.set(0, Math.sin(motion.stridePhase) * 0.09 * stride, Math.cos(motion.stridePhase) * 0.03 * stride);
    this.chest.position.y = dip + motion.breathWave * 0.004;
    this.chest.rotation.set(-0.015 - motion.forward * 0.03 * stride, -Math.sin(motion.stridePhase) * 0.07 * stride, -motion.strafe * 0.05);
    for (let i = 0; i < 2; i++) {
      const phase = motion.stridePhase + (i === 0 ? Math.PI : 0);
      this.arms[i]!.rotation.x = Math.sin(phase) * 0.3 * stride;
    }
  }
}
