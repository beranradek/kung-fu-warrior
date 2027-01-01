import * as THREE from 'three/webgpu';
import type { PlayerMotion } from './playerMotion.ts';
import { bake, ball, limb, mesh } from './shapes.ts';
import { isKick, STRIKE_SECONDS } from './strikes.ts';
import type { AttackState, KickKind } from './strikes.ts';
import { createKatana } from './katana.ts';
import { U_CUT, U_HOLD, U_RAISE } from './viewModel.ts';

const HIP_Y = 0.93;
const THIGH = 0.44;
const SHIN = 0.41;
const LEG = THIGH + SHIN;
const HIP_X = 0.095;
const UPPER_ARM = 0.28;
const FOREARM = 0.27;
/** How far the hips go down in a full crouch. */
const CROUCH_DROP = 0.47;
/**
 * In first person the body stands this far behind the eye. A person who looks down bends the neck and the head goes
 * forward; the second number is this extra distance at a full look down. Without it the belly hides the feet.
 */
const FIRST_PERSON_BACK = 0.07;
const LOOK_DOWN_BACK = 0.2;

const ROBE = 0x28324c;
const TROUSERS = 0x1c2231;
const SASH = 0x8c1f1a;
const SKIN = 0xb98058;
const SOLE = 0x2a1e14;
const HAIR = 0x0e0d10;

/** Arm pose: shoulder forward angle, shoulder side angle (positive = away from the body), elbow bend, chest twist. */
type ArmPose = [number, number, number, number];

const RIGHT_REST: ArmPose = [0.25, 0.05, 1.0, 0];
/** The two cuts of the view model, seen from outside: down from the right shoulder, then back up from the left hip. */
const CUTS: { wind: ArmPose; end: ArmPose }[] = [
  { wind: [2.3, 0.2, 1.3, -0.35], end: [0.7, -0.75, 0.35, 0.45] },
  { wind: [0.5, -0.8, 0.5, 0.45], end: [1.7, 0.35, 0.5, -0.35] },
];
const LEFT_REST: ArmPose = [0.15, 0.05, 0.75, 0];
const LEFT_COCKED: ArmPose = [0.5, -0.7, 1.3, -0.25];
const LEFT_OUT: ArmPose = [1.35, 0.15, 0.15, 0.3];

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (v: number): number => v * v * (3 - 2 * v);
const easeOut = (v: number): number => 1 - (1 - v) * (1 - v);

function mix(a: ArmPose, b: ArmPose, k: number, out: ArmPose): void {
  for (let i = 0; i < 4; i++) out[i] = a[i]! + (b[i]! - a[i]!) * k;
}

interface Leg {
  hip: THREE.Group;
  knee: THREE.Group;
  foot: THREE.Group;
}

interface Arm {
  shoulder: THREE.Group;
  elbow: THREE.Group;
}

/**
 * Body of the player, built from simple shapes: robe, sash, legs with a walk cycle and a crouch, feet in sandals,
 * arms with the katana and a star. In first person the player sees belly and legs on a look down, and the body casts
 * the player's shadow; chest, head and arms show only for an outside camera, because the view model has the hands.
 */
export class PlayerBody {
  readonly root = new THREE.Group();
  private readonly pelvis = new THREE.Group();
  /** Pivot of the upper body at the height of the hips. */
  private readonly chest = new THREE.Group();
  private readonly upper = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly legs: Leg[] = [];
  private readonly arms: Arm[] = [];
  private readonly star: THREE.Mesh;
  private readonly rightPose: ArmPose = [...RIGHT_REST];
  private readonly leftPose: ArmPose = [...LEFT_REST];

  constructor(shurikenGeometry: THREE.BufferGeometry, shurikenMaterial: THREE.Material) {
    const robe = new THREE.MeshStandardMaterial({ color: ROBE, roughness: 0.92, side: THREE.DoubleSide });
    const trousers = new THREE.MeshStandardMaterial({ color: TROUSERS, roughness: 0.95 });
    const sash = new THREE.MeshStandardMaterial({ color: SASH, roughness: 0.85 });
    const skin = new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.8 });
    const sole = new THREE.MeshStandardMaterial({ color: SOLE, roughness: 0.9 });
    const hair = new THREE.MeshStandardMaterial({ color: HAIR, roughness: 0.6 });

    // The body looks along -Z (yaw 0). Parts of pelvis and chest are modelled around the hip joint at the origin.
    const hips = new THREE.Group();
    hips.add(ball(trousers, [0, 0.02, 0], 1, [0.175, 0.12, 0.125]));
    // Lower edge of the robe, the sash with its knot and two loose ends at the left hip.
    const skirt = mesh(new THREE.CylinderGeometry(0.168, 0.2, 0.26, 18, 1, true), robe, 0, 0.02, 0);
    skirt.scale.z = 0.74;
    const belt = mesh(new THREE.CylinderGeometry(0.172, 0.176, 0.085, 18), sash, 0, 0.14, 0);
    belt.scale.z = 0.76;
    hips.add(skirt, belt, ball(sash, [-0.1, 0.14, -0.1], 0.034, [1.2, 1, 0.8]));
    hips.add(limb(sash, [-0.1, 0.13, -0.11], [-0.125, -0.14, -0.12], 0.016));
    hips.add(limb(sash, [-0.095, 0.13, -0.11], [-0.07, -0.09, -0.125], 0.015));
    bake(hips);
    this.pelvis.add(hips);

    const belly = new THREE.Group();
    const lower = limb(robe, [0, 0.16, 0], [0, 0.27, 0], 0.158);
    lower.scale.z = 0.72;
    belly.add(lower, limb(sash, [0.03, 0.4, -0.1], [-0.06, 0.2, -0.118], 0.012));
    bake(belly);
    this.chest.add(belly);

    // Upper chest, shoulders, head and arms: only for an outside camera. In first person they would fill the view.
    const ribs = new THREE.Group();
    const body = limb(robe, [0, 0.27, 0], [0, 0.44, 0], 0.158);
    body.scale.z = 0.72;
    ribs.add(body);
    ribs.add(limb(sash, [0.085, 0.52, -0.085], [0.03, 0.4, -0.1], 0.012));
    ribs.add(limb(sash, [-0.085, 0.52, -0.085], [0.0, 0.36, -0.116], 0.012));
    ribs.add(limb(robe, [-0.15, 0.47, 0], [0.15, 0.47, 0], 0.068));
    bake(ribs);
    this.upper.add(ribs);

    // Head on a neck pivot: face, hair with a top knot, headband with a loose end.
    this.head.position.set(0, 0.52, 0);
    const skull = new THREE.Group();
    skull.add(limb(skin, [0, -0.03, 0], [0, 0.08, 0], 0.048));
    skull.add(ball(skin, [0, 0.17, -0.005], 1, [0.088, 0.108, 0.098]));
    skull.add(ball(skin, [0, 0.15, -0.098], 0.016, [1, 1.3, 1]));
    skull.add(ball(hair, [0, 0.195, 0.012], 1, [0.092, 0.095, 0.1]));
    skull.add(ball(hair, [0, 0.295, 0.03], 0.034, [1, 1.2, 1]));
    const band = mesh(new THREE.CylinderGeometry(0.091, 0.091, 0.026, 18), sash, 0, 0.21, 0);
    band.scale.z = 1.08;
    skull.add(band, limb(sash, [0.02, 0.21, 0.098], [0.06, 0.04, 0.14], 0.012));
    bake(skull);
    this.head.add(skull);
    this.upper.add(this.head);

    for (const side of [-1, 1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.2, 0.46, 0);
      const upperArm = new THREE.Group();
      upperArm.add(limb(robe, [0, 0, 0], [0, -UPPER_ARM, 0], 0.056));
      bake(upperArm);
      const elbow = new THREE.Group();
      elbow.position.set(0, -UPPER_ARM, 0);
      const forearm = new THREE.Group();
      forearm.add(limb(robe, [0, 0, 0], [0, -0.15, 0], 0.052));
      forearm.add(limb(sash, [0, -0.15, 0], [0, -FOREARM + 0.03, 0], 0.04));
      forearm.add(ball(skin, [0, -FOREARM - 0.03, 0], 0.043, [0.85, 1.1, 1]));
      bake(forearm);
      elbow.add(forearm);
      shoulder.add(upperArm, elbow);
      this.arms.push({ shoulder, elbow });
      this.upper.add(shoulder);
    }
    // Right hand: the katana, held at the grip. Left hand: a star.
    const katana = createKatana().group;
    katana.position.set(0, -FOREARM - 0.035, -0.07);
    this.arms[1]!.elbow.add(katana);
    this.star = mesh(shurikenGeometry, shurikenMaterial, 0, -FOREARM - 0.05, -0.05);
    this.star.scale.setScalar(0.6);
    this.arms[0]!.elbow.add(this.star);
    this.chest.add(this.upper);

    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(side * HIP_X, 0, 0);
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
   * Writes the pose. (x, y, z) is the position of the feet, `yaw` and `pitch` the view direction (pitch negative = down).
   * `firstPerson` hides chest, head and arms and moves the body back from the eye.
   */
  update(
    motion: PlayerMotion, x: number, y: number, z: number, yaw: number, pitch: number, firstPerson: boolean, attack: AttackState,
  ): void {
    const crouch = motion.crouch;
    // In first person the crouched body stays behind the eye, or the belly comes into the view.
    const back = firstPerson ? FIRST_PERSON_BACK + LOOK_DOWN_BACK * Math.max(0, Math.sin(-pitch)) + 0.1 * crouch : 0;
    this.root.position.set(x + Math.sin(yaw) * back, y, z + Math.cos(yaw) * back);
    this.root.rotation.set(0, yaw, 0);
    this.upper.visible = !firstPerson;
    // A dead player lies on the back; in first person the camera is then on the ground and the body is hidden.
    this.root.visible = !(firstPerson && motion.death > 0);
    if (motion.death > 0) {
      const k = smooth(motion.death);
      this.root.rotation.x = k * Math.PI * 0.5;
      this.root.position.y = y + k * 0.14;
    }

    const stride = motion.stride;
    const air = motion.air;
    // Hips: down in a crouch and after a landing, a small drop and roll with each step.
    const hipY = HIP_Y - CROUCH_DROP * crouch + motion.landing * 0.9 - Math.abs(Math.sin(motion.stridePhase)) * 0.025 * stride;
    this.pelvis.position.set(0, hipY, 0);
    this.pelvis.rotation.set(-0.12 * crouch, Math.sin(motion.stridePhase) * 0.09 * stride, Math.cos(motion.stridePhase) * 0.03 * stride);

    // Direction of travel in the body frame: the legs swing along it, so that a side step does not look like a march.
    const along = Math.abs(motion.forward) > Math.abs(motion.strafe) * 0.6 ? Math.sign(motion.forward) || 1 : 0.35;
    const side = motion.strafe * (1 - Math.min(1, Math.abs(motion.forward)));
    const reach = hipY - (HIP_Y - LEG);
    for (let i = 0; i < 2; i++) {
      const leg = this.legs[i]!;
      const phase = motion.stridePhase + (i === 0 ? 0 : Math.PI);
      // Stance from two-bone geometry: the ankle stays on the ground below the hip while the hip goes down.
      // In a crouch the left foot is in front and the right foot behind on its toes - a stance ready to move.
      const ahead = (i === 0 ? 0.2 : -0.24) * crouch;
      const d = Math.min(LEG - 1e-4, Math.hypot(ahead, reach));
      const hipAngle = Math.atan2(ahead, reach) + Math.acos((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d));
      const kneeAngle = Math.PI - Math.acos((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN));
      const swing = Math.sin(phase) * (0.52 - 0.2 * crouch) * stride * along;
      // The knee bends while the leg comes forward, and a little when the foot takes the weight.
      const bend = (0.12 + 0.75 * Math.max(0, Math.cos(phase))) * stride * (1 - 0.5 * crouch);
      leg.hip.rotation.x = (hipAngle + swing) * (1 - air) + 0.45 * air;
      leg.hip.rotation.z = (i === 0 ? -1 : 1) * (0.035 + 0.16 * crouch) - Math.sin(phase) * 0.22 * stride * side;
      leg.knee.rotation.x = -((kneeAngle + bend) * (1 - air) + 0.8 * air) - 0.04;
      // The foot stays close to level: it takes back the rotation of hip and knee. Push-off at the end of a step;
      // the rear foot of the crouch stands on its toes.
      const heel = Math.max(0, -Math.sin(phase)) * 0.3 * stride + (i === 1 ? 0.55 * crouch * (1 - stride) : 0);
      leg.foot.rotation.x = -(leg.hip.rotation.x + leg.knee.rotation.x) * 0.9 + heel + 0.3 * air - this.pelvis.rotation.x;
      leg.foot.rotation.z = -leg.hip.rotation.z;
    }
    if (isKick(attack.strike) && attack.seconds >= 0) this.kick(attack.strike, attack.seconds / STRIKE_SECONDS[attack.strike]);

    // Arms and chest twist from the attacks.
    const r = this.rightPose;
    const l = this.leftPose;
    this.swingPose(attack.swing, attack.cut, r);
    this.throwPose(attack.throw, l);
    const walk = Math.sin(motion.stridePhase) * stride;
    const right = this.arms[1]!;
    right.shoulder.rotation.set(r[0] - walk * 0.1 + 0.25 * crouch, 0, r[1]);
    right.elbow.rotation.x = r[2];
    const left = this.arms[0]!;
    left.shoulder.rotation.set(l[0] + walk * 0.3 + 0.2 * crouch, 0, -l[1]);
    left.elbow.rotation.x = l[2] + 0.3 * crouch;
    this.star.visible = attack.ammo > 0 && attack.shown === 'shuriken' && (attack.throw < 0 || attack.throw < 0.2 || attack.throw > 0.78);

    // Chest: leans forward in a crouch and with speed, turns against the hips, rises with the breath.
    const lean = -0.03 - (firstPerson ? 0.12 : 0.5) * crouch - motion.forward * 0.1 * stride;
    this.chest.position.y = hipY + motion.breathWave * 0.004;
    this.chest.rotation.set(lean, -Math.sin(motion.stridePhase) * 0.07 * stride + r[3] + l[3], -motion.strafe * 0.06);
    // The head keeps the eyes on the target: it takes back the lean of the chest and follows the view pitch.
    this.head.rotation.set(-lean * 0.85 + pitch * 0.55, 0, 0);
  }

  /**
   * Kick with the right leg at fraction `u` of its time: the knee comes up (chamber), the leg goes out at the hit
   * moment, the knee comes back and the foot goes down. In first person the player sees the leg at the lower edge.
   */
  private kick(kind: KickKind, u: number): void {
    const leg = this.legs[1]!;
    const up = smooth(clamp01(u / 0.16)) * (1 - smooth(clamp01((u - 0.72) / 0.28)));
    const out = smooth(clamp01((u - 0.14) / 0.16)) * (1 - smooth(clamp01((u - 0.45) / 0.27)));
    const base = { hip: leg.hip.rotation.x, side: leg.hip.rotation.z, knee: leg.knee.rotation.x };
    // Hip angle to the front, hip angle to the side, knee angle: at the chamber and at the full kick.
    const shape = {
      front: { chamber: [1.6, 0.05, -1.9], end: [2.15, 0.04, -0.06], twist: 0.1 },
      roundhouse: { chamber: [1.4, 1.1, -1.9], end: [2.0, 0.3, -0.08], twist: 0.6 },
      side: { chamber: [1.9, 0.5, -2.0], end: [2.1, 0.12, -0.05], twist: 0.9 },
      crescent: { chamber: [1.9, 1.0, -0.7], end: [2.2, -0.35, -0.08], twist: 0.4 },
      axe: { chamber: [2.6, 0.1, -0.35], end: [1.9, 0.05, -0.05], twist: 0.05 },
      back: { chamber: [1.8, 0.25, -2.1], end: [2.1, 0.02, -0.04], twist: 1.1 },
      sweep: { chamber: [0.9, 1.0, -0.5], end: [1.25, -0.45, -0.05], twist: 0.5 },
      flying: { chamber: [1.7, 0.05, -1.9], end: [2.15, 0.04, -0.05], twist: 0.15 },
    }[kind];
    const pose = shape.chamber.map((c, i) => c + (shape.end[i]! - c) * out);
    leg.hip.rotation.x = base.hip + (pose[0]! - base.hip) * up;
    leg.hip.rotation.z = base.side + (pose[1]! - base.side) * up;
    leg.knee.rotation.x = base.knee + (pose[2]! - base.knee) * up;
    // The foot is in line with the shin: the toes point at the target.
    leg.foot.rotation.x += (-0.55 - leg.foot.rotation.x) * up;
    // The hips come up and forward with the kick, so that the player sees the leg.
    this.pelvis.position.y += 0.08 * up;
    this.pelvis.position.z = -0.16 * up;
    this.pelvis.rotation.y += shape.twist * out;
    this.pelvis.rotation.x -= 0.12 * up;
    // Flying kick: the other leg folds below the body.
    if (kind === 'flying') {
      const other = this.legs[0]!;
      other.hip.rotation.x += (0.9 - other.hip.rotation.x) * up;
      other.knee.rotation.x += (-2.0 - other.knee.rotation.x) * up;
    }
  }

  private swingPose(u: number, cut: number, out: ArmPose): void {
    const { wind, end } = CUTS[cut % CUTS.length]!;
    if (u < 0) mix(RIGHT_REST, RIGHT_REST, 0, out);
    else if (u < U_RAISE) mix(RIGHT_REST, wind, easeOut(u / U_RAISE), out);
    else if (u < U_CUT) mix(wind, end, smooth((u - U_RAISE) / (U_CUT - U_RAISE)), out);
    else if (u < U_HOLD) mix(end, end, 0, out);
    else mix(end, RIGHT_REST, smooth(clamp01((u - U_HOLD) / (1 - U_HOLD))), out);
  }

  private throwPose(u: number, out: ArmPose): void {
    if (u < 0) mix(LEFT_REST, LEFT_REST, 0, out);
    else if (u < 0.1) mix(LEFT_REST, LEFT_COCKED, easeOut(u / 0.1), out);
    else if (u < 0.4) mix(LEFT_COCKED, LEFT_OUT, easeOut((u - 0.1) / 0.3), out);
    else if (u < 0.62) mix(LEFT_OUT, LEFT_OUT, 0, out);
    else mix(LEFT_OUT, LEFT_REST, smooth((u - 0.62) / 0.38), out);
  }
}
