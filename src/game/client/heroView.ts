import * as THREE from 'three/webgpu';
import {
  aimBone, bendChain, boneNamesBelow, cleanRootMotion, findBone, measureGroundSpeed, rotateWorld, solveTwoBone, splitClip,
} from '../../engine/view/index.ts';
import type { CharacterTemplate, ClipName, RootMotionOptions } from '../../engine/view/index.ts';
import { Tuning } from '../sim/index.ts';
import type { AttackState } from './playerBody.ts';
import type { PlayerMotion } from './playerMotion.ts';
import { Hand, HAND_POSES, KATANA_IN_HAND, STAR_IN_HAND } from './hand.ts';
import { createKatana, SWING_SECONDS } from './viewModel.ts';

/** Layers of the hero. Each plays a clip of the character (`source`); two layers can use one clip at different moments. */
const CLIPS = {
  idle: { source: 'idle', root: { horizontal: 'centre', face: true } },
  run: { source: 'run', root: { horizontal: 'centre' } },
  back: { source: 'back', root: { horizontal: 'centre' } },
  crouch: { source: 'crouch', root: { horizontal: 'treadmill', face: true } },
  jump: { source: 'jump', root: { horizontal: 'centre', ground: true, face: true } },
  cutDown: { source: 'attack', root: { horizontal: 'start', face: true } },
  cutBackhand: { source: 'attack3', root: { horizontal: 'start', anchor: 0.96, face: true } },
  cutAcross: { source: 'attack3', root: { horizontal: 'start', anchor: 0.29, face: true } },
  cutUp: { source: 'attack4', root: { horizontal: 'start', anchor: 0.82, face: true } },
  cutOverhead: { source: 'attack5', root: { horizontal: 'start', anchor: 0.79, face: true } },
  hit: { source: 'hit', root: { horizontal: 'treadmill' } },
  death: { source: 'death', root: { horizontal: 'start' } },
} satisfies Record<string, { source: ClipName; root: RootMotionOptions }>;
type HeroClip = keyof typeof CLIPS;
const CLIP_NAMES = Object.keys(CLIPS) as HeroClip[];

const FEET = ['mixamorig:LeftFoot', 'mixamorig:RightFoot'];
/** Ground speed of the crouch walk clip in metres per second, before the scale of the character. */
const CROUCH_CLIP_SPEED = 1.7;
/** Moments of the crouch walk clip (fractions) with the two feet on the ground: the pose of a crouch without motion. */
const CROUCH_PLANTS = [0.19, 0.69];
/** The clip crouches less than the collision shape of the game; the hips go down by this more (metres at scale 1). */
const CROUCH_EXTRA = 0.2;
/** Jump clip: the feet leave the ground, and the time from there to the landing. The fall speed selects the moment. */
const JUMP_TAKEOFF = 0.47;
const JUMP_FLIGHT = 0.6;
/**
 * The cuts, in the order of the first-person view (`CUTS` in viewModel.ts). The clip plays from `start` with `speed`,
 * so that the blade is in the middle of its path when the simulation resolves the hit. After `hold` seconds the
 * body goes back to its other motion.
 */
const CUTS: { clip: HeroClip; start: number; speed: number; hold: number }[] = [
  { clip: 'cutDown', start: 0.33, speed: 1.5, hold: 0.3 },
  { clip: 'cutBackhand', start: 0.96, speed: 1.5, hold: 0.3 },
  { clip: 'cutAcross', start: 0.29, speed: 1.5, hold: 0.3 },
  { clip: 'cutUp', start: 0.82, speed: 1.5, hold: 0.3 },
  { clip: 'cutOverhead', start: 0.79, speed: 1.5, hold: 0.32 },
];
/**
 * The backward run clip goes back and to the right, with the chest to the front. For other directions the hips turn.
 * Angle of its travel against the view (0 = forward, positive = right).
 */
const BACK_TRAVEL = (Math.PI * 3) / 4;
const HIT_SECONDS = 0.45;
/** A triangle of the model is part of a hand when the hand bone holds its three corners by more than this. */
const HAND_CUT_WEIGHT = 0.6;
/** Size of the hands with fingers against a real hand, their place along the forearm and their colour (x vertex colour). */
const HAND_SCALE = 1.05;
const HAND_WRIST_OFFSET = 0.02;
const HERO_SKIN_TINT = new THREE.Color().setRGB(1.5, 1.33, 1.28, THREE.LinearSRGBColorSpace);

/** Left arm in a throw, as directions in the frame of the character (x = left, y = up, z = forward). */
const THROW_COCK_UPPER = new THREE.Vector3(-0.3, -0.8, 0.5).normalize();
const THROW_COCK_FORE = new THREE.Vector3(-0.85, 0.45, 0.15).normalize();
const THROW_OUT_UPPER = new THREE.Vector3(0.22, -0.12, 0.95).normalize();
const THROW_OUT_FORE = new THREE.Vector3(0.1, 0.02, 1).normalize();

const UP = new THREE.Vector3(0, 1, 0);
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (v: number): number => v * v * (3 - 2 * v);

interface Layer {
  lower: THREE.AnimationAction;
  upper: THREE.AnimationAction;
  duration: number;
  time: number;
}

interface LegBones {
  thigh: THREE.Object3D;
  shin: THREE.Object3D;
  foot: THREE.Object3D;
}

/**
 * The player seen from outside: the hero model with clips for the legs and for the upper body, mixed by what the
 * player does. Procedural motion on top gives one body: hips turn into a side step, the spine follows the aim,
 * leg IK takes the weight in a crouch and a landing, the left arm throws. It reads the game and never changes it.
 */
export class HeroView {
  readonly root: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly layers = {} as Record<HeroClip, Layer>;
  private readonly scale: number;
  private readonly runGroundSpeed: number;
  private readonly backGroundSpeed: number;

  private readonly hips: THREE.Object3D;
  private readonly spine: THREE.Object3D[];
  private readonly neck: THREE.Object3D[];
  private readonly legs: LegBones[];
  private readonly leftArm: { upper: THREE.Object3D; fore: THREE.Object3D; hand: THREE.Object3D };
  private readonly star: THREE.Mesh;
  private readonly leftHand: Hand;
  /** 1 = the left hand has no star. */
  private empty = 0;
  /** Bones that procedural motion changes, with their pose from the clips. The mixer writes only values that change. */
  private readonly touched: { bone: THREE.Object3D; q: THREE.Quaternion }[] = [];
  private readonly hipsPos = new THREE.Vector3();

  private hipYaw = 0;
  private runDir = 1;
  /** 1 = the legs run backward. */
  private backBlend = 0;
  private attackBlend = 0;
  private deathBlend = 0;
  private deathTime = 0;
  private hitTime = -1;
  private jumpTime = JUMP_TAKEOFF;

  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly q1 = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  private readonly m3 = new THREE.Matrix3();
  private readonly m4 = new THREE.Matrix4();
  private readonly footPos = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly footQuat = [new THREE.Quaternion(), new THREE.Quaternion()];

  constructor(template: CharacterTemplate, shurikenGeometry: THREE.BufferGeometry, shurikenMaterial: THREE.Material) {
    this.root = template.instantiate();
    this.scale = this.root.scale.x;
    this.mixer = new THREE.AnimationMixer(this.root);
    const bone = (name: string): THREE.Object3D => findBone(this.root, `mixamorig:${name}`);
    this.hips = bone('Hips');
    this.spine = [bone('Spine'), bone('Spine1'), bone('Spine2')];
    this.neck = [bone('Neck'), bone('Head')];
    this.legs = ['Left', 'Right'].map((s) => ({ thigh: bone(`${s}UpLeg`), shin: bone(`${s}Leg`), foot: bone(`${s}Foot`) }));
    this.leftArm = { upper: bone('LeftArm'), fore: bone('LeftForeArm'), hand: bone('LeftHand') };
    const touched = [this.hips, ...this.spine, ...this.neck, this.leftArm.upper, this.leftArm.fore];
    for (const leg of this.legs) touched.push(leg.thigh, leg.shin, leg.foot);
    for (const b of touched) this.touched.push({ bone: b, q: b.quaternion.clone() });
    this.hipsPos.copy(this.hips.position);

    // The model has hands without finger bones. Hands with fingers take their place and hold the weapons.
    this.root.updateMatrixWorld(true);
    this.removeHands([bone('RightHand'), bone('LeftHand')]);
    const rightHand = this.attachHand(1, bone('RightHand'), bone('RightHandMiddle4'));
    rightHand.pose(HAND_POSES.grip);
    const katana = createKatana().group;
    katana.position.copy(KATANA_IN_HAND.position);
    katana.quaternion.copy(KATANA_IN_HAND.quaternion);
    rightHand.root.add(katana);
    this.leftHand = this.attachHand(-1, this.leftArm.hand, bone('LeftHandMiddle4'));
    this.star = new THREE.Mesh(shurikenGeometry, shurikenMaterial);
    this.star.scale.setScalar(0.6);
    this.star.position.copy(STAR_IN_HAND.position);
    this.star.quaternion.copy(STAR_IN_HAND.quaternion);
    this.leftHand.root.add(this.star);
    for (const hand of [rightHand, this.leftHand]) hand.root.traverse((o) => (o.castShadow = true));

    // Each clip becomes two actions: legs with hips, and the body above the hips.
    const probe = template.instantiate();
    const upperBones = boneNamesBelow(this.spine[0]!);
    for (const name of CLIP_NAMES) {
      const def = CLIPS[name];
      const source = template.clips[def.source];
      if (!source) throw new Error(`Hero: clip "${def.source}" is missing`);
      const clip = cleanRootMotion(source, probe, 'mixamorig:Hips', FEET, def.root);
      const parts = splitClip(clip, upperBones);
      const start = (part: THREE.AnimationClip): THREE.AnimationAction => {
        const action = this.mixer.clipAction(part);
        // Time is set by hand each frame.
        action.timeScale = 0;
        action.setEffectiveWeight(0);
        action.play();
        return action;
      };
      this.layers[name] = { lower: start(parts.outside), upper: start(parts.inside), duration: clip.duration, time: 0 };
    }
    this.runGroundSpeed = measureGroundSpeed(template, 'run', FEET) || 3.9;
    this.backGroundSpeed = measureGroundSpeed(template, 'back', FEET) || 2.8;
    this.layers.crouch.time = CROUCH_PLANTS[0]! * this.layers.crouch.duration;
  }

  /** The player took a hit. */
  hit(): void {
    this.hitTime = 0;
  }

  /** Advances clip times and blends. Call with the view time step. */
  advance(dt: number, motion: PlayerMotion, dead: boolean, attack: AttackState): void {
    const L = this.layers;
    const speed = Math.hypot(motion.forward, motion.strafe) * Tuning.player.speed;

    // Direction of travel against the view. Beyond a side step the legs run backward.
    const angle = Math.atan2(motion.strafe, motion.forward);
    if (speed > 0.5) {
      if (Math.abs(angle) > 1.95) this.runDir = -1;
      else if (Math.abs(angle) < 1.65) this.runDir = 1;
    }
    const legAngle = this.runDir > 0 ? angle : Math.atan2(Math.sin(angle - BACK_TRAVEL), Math.cos(angle - BACK_TRAVEL));
    const wantedYaw = THREE.MathUtils.clamp(legAngle, -1.05, 1.05) * clamp01(speed / 2);
    this.hipYaw += (wantedYaw - this.hipYaw) * Math.min(1, dt * 9);

    L.idle.time += dt;
    this.backBlend += ((this.runDir < 0 ? 1 : 0) - this.backBlend) * Math.min(1, dt * 10);
    L.run.time += dt * THREE.MathUtils.clamp(speed / this.runGroundSpeed, 0.55, 1.5);
    L.back.time += dt * THREE.MathUtils.clamp(speed / this.backGroundSpeed, 0.55, 1.8);
    const crouch = L.crouch;
    if (speed > 0.4) {
      crouch.time += dt * Math.min(1.6, speed / (CROUCH_CLIP_SPEED * this.scale)) * this.runDir;
    } else {
      // Without motion the feet go to the ground: play on to the next moment with the two feet down.
      const phase = THREE.MathUtils.euclideanModulo(crouch.time / crouch.duration, 1);
      const gap = Math.min(...CROUCH_PLANTS.map((p) => THREE.MathUtils.euclideanModulo(p - phase, 1)));
      crouch.time += Math.min(dt * 0.9, gap * crouch.duration);
    }

    // Jump: the vertical speed selects the pose (up, top, down). After the landing the clip plays on while it fades.
    if (!motion.grounded) {
      const u = THREE.MathUtils.clamp((Tuning.player.jumpSpeed - motion.velY) / (2 * Tuning.player.jumpSpeed), 0, 1.1);
      const wanted = JUMP_TAKEOFF + u * JUMP_FLIGHT;
      this.jumpTime += (wanted - this.jumpTime) * Math.min(1, dt * 18);
    } else if (motion.air > 0.02) {
      this.jumpTime = Math.min(L.jump.duration - 0.3, this.jumpTime + dt * 1.5);
    } else {
      this.jumpTime = JUMP_TAKEOFF;
    }
    L.jump.time = this.jumpTime;

    const cut = CUTS[attack.cut] ?? CUTS[0]!;
    const swingSeconds = attack.swing >= 0 ? attack.swing * SWING_SECONDS : -1;
    const cutting = swingSeconds >= 0 && swingSeconds < cut.hold;
    this.attackBlend += ((cutting ? 1 : 0) - this.attackBlend) * Math.min(1, dt * (cutting ? 30 : 9));
    if (swingSeconds >= 0) L[cut.clip].time = Math.min(L[cut.clip].duration - 0.01, cut.start + swingSeconds * cut.speed);

    if (this.hitTime >= 0 && (this.hitTime += dt) > HIT_SECONDS) this.hitTime = -1;
    if (this.hitTime >= 0) L.hit.time = 0.1 + this.hitTime * 1.5;

    this.deathTime = dead ? Math.min(L.death.duration - 0.01, this.deathTime + dt * 1.3) : 0;
    this.deathBlend = dead ? Math.min(1, this.deathBlend + dt * 8) : 0;
    L.death.time = this.deathTime;

    this.empty += ((attack.ammo <= 0 && attack.throw < 0 ? 1 : 0) - this.empty) * Math.min(1, dt * 7);

    this.setWeights(motion, attack.cut);
  }

  /** Shares the weight of each layer between the clips. Each layer always sums to 1. */
  private setWeights(motion: PlayerMotion, cutIndex: number): void {
    const L = this.layers;
    const stride = clamp01(motion.stride);
    const crouch = motion.crouch;
    const hit = this.hitTime >= 0 ? 0.6 * (1 - this.hitTime / HIT_SECONDS) : 0;
    const cutClip = (CUTS[cutIndex] ?? CUTS[0]!).clip;
    for (const name of CLIP_NAMES) {
      L[name].lower.setEffectiveWeight(0);
      L[name].upper.setEffectiveWeight(0);
    }
    // Legs: a cut moves them only when the player stands; in a run or a crouch they keep their work.
    let rest = 1;
    const lower = (name: HeroClip, share: number): void => {
      const w = rest * clamp01(share);
      L[name].lower.setEffectiveWeight(w);
      rest -= w;
    };
    lower('death', this.deathBlend);
    lower('jump', motion.air);
    lower(cutClip, this.attackBlend * (1 - stride) * (1 - crouch));
    lower('hit', hit * (1 - stride) * (1 - crouch));
    lower('crouch', crouch);
    lower('back', stride * this.backBlend);
    lower('run', stride);
    lower('idle', 1);

    rest = 1;
    const upper = (name: HeroClip, share: number): void => {
      const w = rest * clamp01(share);
      L[name].upper.setEffectiveWeight(w);
      rest -= w;
    };
    upper('death', this.deathBlend);
    upper(cutClip, this.attackBlend);
    upper('jump', motion.air);
    upper('hit', hit);
    upper('crouch', crouch);
    upper('back', stride * this.backBlend);
    upper('run', stride);
    upper('idle', 1);
  }

  /** Writes the pose for one rendered frame. Position is the feet of the player; yaw and pitch are the view angles. */
  update(motion: PlayerMotion, x: number, y: number, z: number, yaw: number, pitch: number, attack: AttackState): void {
    const root = this.root;
    root.position.set(x, y, z);
    // The model faces +Z; simulation yaw 0 looks along -Z.
    root.rotation.y = yaw + Math.PI;

    for (const t of this.touched) t.bone.quaternion.copy(t.q);
    this.hips.position.copy(this.hipsPos);
    for (const layer of Object.values(this.layers)) {
      const time = THREE.MathUtils.euclideanModulo(layer.time, layer.duration);
      layer.lower.time = time;
      layer.upper.time = time;
    }
    this.mixer.update(0);
    for (const t of this.touched) t.q.copy(t.bone.quaternion);
    this.hipsPos.copy(this.hips.position);
    root.updateMatrixWorld(true);

    const alive = 1 - this.deathBlend;
    const right = this.right.set(1, 0, 0).applyQuaternion(root.quaternion);
    // Side step: the hips and legs turn into the direction of travel, the chest stays on the aim.
    if (Math.abs(this.hipYaw) > 1e-3) {
      rotateWorld(this.hips, this.q1.setFromAxisAngle(UP, -this.hipYaw * alive));
      bendChain(this.spine, UP, this.hipYaw * 0.85 * alive);
    }
    // Aim: the spine and the head follow the view up and down. A crouch bends the back and lifts the head.
    const crouch = motion.crouch * alive * (1 - motion.air);
    bendChain(this.spine, right, (-pitch * 0.5 + crouch * 0.22) * alive);
    bendChain(this.neck, right, (-pitch * 0.3 - crouch * 0.2) * alive);
    // Lean into a side step.
    bendChain(this.spine, this.v1.set(0, 0, 1).applyQuaternion(root.quaternion), -motion.strafe * 0.07 * alive);

    // Weight: in a crouch and after a landing the hips go down and the legs bend, with the feet where they were.
    const drop = (crouch * CROUCH_EXTRA * this.scale - motion.landing * 1.3 * (1 - motion.air)) * alive;
    if (drop > 0.002) this.lowerHips(drop, right);

    this.throwArm(attack, pitch, right);
    this.star.visible = attack.ammo > 0 && !(attack.throw >= 0.3 && attack.throw < 0.95);
    const u = attack.throw;
    const open = u < 0 ? 0 : smooth(clamp01((u - 0.25) / 0.12)) * (1 - smooth(clamp01((u - 0.75) / 0.2)));
    if (u >= 0) this.leftHand.pose(HAND_POSES.pinch, HAND_POSES.open, open);
    else this.leftHand.pose(HAND_POSES.pinch, HAND_POSES.fist, smooth(clamp01(this.empty)));
  }

  private lowerHips(drop: number, right: THREE.Vector3): void {
    this.legs.forEach((leg, i) => {
      leg.foot.getWorldPosition(this.footPos[i]!);
      leg.foot.getWorldQuaternion(this.footQuat[i]!);
    });
    // The hips position is in the space of the parent bone.
    const parent = this.hips.parent!;
    parent.updateWorldMatrix(true, false);
    this.m3.setFromMatrix4(this.m4.copy(parent.matrixWorld).invert());
    this.hips.position.add(this.v1.set(0, -drop, 0).applyMatrix3(this.m3));
    this.hips.updateWorldMatrix(false, true);
    // A straight leg bends with the knee to the front.
    const kneeAxis = this.v2.copy(right).negate();
    this.legs.forEach((leg, i) => {
      solveTwoBone(leg.thigh, leg.shin, leg.foot, this.footPos[i]!, kneeAxis);
      leg.foot.parent!.getWorldQuaternion(this.q1);
      leg.foot.quaternion.copy(this.q1.invert().multiply(this.footQuat[i]!));
    });
  }

  /** Throw of a star: the left arm comes across the chest and goes out along the aim; the chest turns with it. */
  private throwArm(attack: AttackState, pitch: number, right: THREE.Vector3): void {
    const u = attack.throw;
    if (u < 0) return;
    const weight = u < 0.75 ? smooth(clamp01(u / 0.15)) : smooth(clamp01((1 - u) / 0.25));
    const out = smooth(clamp01((u - 0.28) / 0.22));
    bendChain(this.spine, UP, weight * THREE.MathUtils.lerp(-0.4, 0.3, out));
    const world = (cock: THREE.Vector3, end: THREE.Vector3, target: THREE.Vector3): THREE.Vector3 => {
      this.q2.setFromAxisAngle(right, -pitch);
      target.copy(end).applyQuaternion(this.root.quaternion).applyQuaternion(this.q2);
      return target.lerp(this.v2.copy(cock).applyQuaternion(this.root.quaternion), 1 - out).normalize();
    };
    aimBone(this.leftArm.upper, this.leftArm.fore, world(THROW_COCK_UPPER, THROW_OUT_UPPER, this.v1), weight);
    aimBone(this.leftArm.fore, this.leftArm.hand, world(THROW_COCK_FORE, THROW_OUT_FORE, this.v1), weight);
  }

  /** Takes the triangles of the hands out of the model (a copy of the shared geometry). */
  private removeHands(hands: THREE.Object3D[]): void {
    this.root.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      const handBones = new Set<number>();
      mesh.skeleton.bones.forEach((b, i) => {
        if (hands.some((h) => h === b || h === b.parent)) handBones.add(i);
      });
      const source = mesh.geometry;
      const skinIndex = source.getAttribute('skinIndex');
      const skinWeight = source.getAttribute('skinWeight');
      const index = source.getIndex();
      if (!index) return;
      const inHand = (v: number): boolean => {
        let w = 0;
        for (let k = 0; k < 4; k++) if (handBones.has(skinIndex.getComponent(v, k))) w += skinWeight.getComponent(v, k);
        return w > HAND_CUT_WEIGHT;
      };
      const kept: number[] = [];
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i);
        const b = index.getX(i + 1);
        const c = index.getX(i + 2);
        if (!(inHand(a) && inHand(b) && inHand(c))) kept.push(a, b, c);
      }
      // Same attribute buffers, own index.
      const geometry = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
      geometry.setIndex(kept);
      geometry.boundingBox = source.boundingBox;
      geometry.boundingSphere = source.boundingSphere;
      mesh.geometry = geometry;
    });
  }

  /**
   * Puts a hand with finger bones on a hand bone of the model in its rest pose (arms down, palms to the body):
   * the fingers go along the bone to `tip`, the back of the hand looks away from the body.
   */
  private attachHand(side: 1 | -1, wrist: THREE.Object3D, tip: THREE.Object3D): Hand {
    const hand = new Hand(side, HERO_SKIN_TINT);
    const from = wrist.getWorldPosition(new THREE.Vector3());
    const z = from.clone().sub(tip.getWorldPosition(new THREE.Vector3())).normalize();
    // The right hand of the model is on its -X side.
    const out = new THREE.Vector3(-side, 0, 0).applyQuaternion(this.root.getWorldQuaternion(new THREE.Quaternion()));
    const y = out.addScaledVector(z, -out.dot(z)).normalize();
    const x = new THREE.Vector3().crossVectors(y, z);
    hand.root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    hand.root.position.copy(from).addScaledVector(z, -HAND_WRIST_OFFSET * this.scale);
    hand.root.scale.setScalar(HAND_SCALE * this.scale);
    // `attach` keeps the world transform.
    wrist.attach(hand.root);
    return hand;
  }
}
