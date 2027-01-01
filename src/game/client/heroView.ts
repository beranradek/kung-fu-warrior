import * as THREE from 'three/webgpu';
import {
  aimBone, animatedObjects, approach, bendChain, bodyPart, boneNamesBelow, cleanRootMotion, closeLoop, findBone, Footing,
  measureGroundSpeed,
  PoseBlend, rotateWorld, solveTwoBone, splitClip, SteadySlerp,
} from '../../engine/view/index.ts';
import type { CharacterTemplate, ClipName, GroundProbe, LegBones, RootMotionOptions } from '../../engine/view/index.ts';
import { TICK_DT } from '../../engine/sim/index.ts';
import { Tuning } from '../sim/index.ts';
import type { StrikeKind, Weapon } from '../sim/index.ts';
import { KICK_FEEL, KickOffset, kickWeight } from './kickFeel.ts';
import { isKick } from './strikes.ts';
import type { AttackState } from './strikes.ts';
import type { PlayerMotion } from './playerMotion.ts';
import { KATANA_IN_HAND, KATANA_IN_LEFT_HAND, STAR_IN_HAND } from './hand.ts';
import type { Hand } from './hand.ts';
import { fitHands } from './handRig.ts';
import { HERO_POSES, heroHand, heroHold } from './heroHand.ts';
import { Nunchaku, OTHER_STICK } from './nunchaku.ts';
import type { HandSide } from './nunchakuHands.ts';
import { Coat, COAT_BONES } from './coat.ts';
import { addBones, addPoint } from './poseTrack.ts';
import type { PointSet } from './poseTrack.ts';
import { createKatana } from './katana.ts';
import { KATANA_BLOCK, KATANA_HANDS, NUNCHAKU_BOTH, STAFF_BLOCK, STAFF_HANDS, WEAPON_TIP } from './viewModel.ts';
import type { Grip } from './viewModel.ts';
import { createWeapon } from './weapons.ts';

/** Length of the scabbard (metres). */
const SCABBARD = 0.76;
/** Layers of the hero. Each plays a clip of the character (`source`); two layers can use one clip at different moments. */
const CLIPS = {
  idle: { source: 'idle', root: { horizontal: 'centre', face: true } },
  run: { source: 'run', root: { horizontal: 'centre' } },
  back: { source: 'back', root: { horizontal: 'centre' } },
  // Stance with bare hands, light on the feet.
  ready: { source: 'ready', root: { horizontal: 'centre' } },
  crouch: { source: 'crouch', root: { horizontal: 'treadmill', face: true } },
  jump: { source: 'jump', root: { horizontal: 'centre', ground: true, face: true } },
  cutDown: { source: 'attack', root: { horizontal: 'start', face: true } },
  cutBackhand: { source: 'attack3', root: { horizontal: 'start', anchor: 0.96, face: true } },
  cutAcross: { source: 'attack3', root: { horizontal: 'start', anchor: 0.29, face: true } },
  cutUp: { source: 'attack4', root: { horizontal: 'start', anchor: 0.82, face: true } },
  cutOverhead: { source: 'attack5', root: { horizontal: 'start', anchor: 0.79, face: true } },
  jab: { source: 'jab', root: { horizontal: 'start', anchor: 0.37, face: true } },
  cross: { source: 'cross', root: { horizontal: 'start', anchor: 0.47, face: true } },
  palms: { source: 'palms', root: { horizontal: 'start', anchor: 0.77, face: true } },
  elbow: { source: 'elbow', root: { horizontal: 'start', anchor: 0.95, face: true } },
  backfist: { source: 'backfist', root: { horizontal: 'start', anchor: 0.15, face: true } },
  hook: { source: 'hook', root: { horizontal: 'start', anchor: 0.5, face: true } },
  uppercut: { source: 'uppercut', root: { horizontal: 'start', anchor: 0.2, face: true } },
  kickCrescent: { source: 'kickCrescent', root: { horizontal: 'start', anchor: 0.5, face: true } },
  kickAxe: { source: 'kickAxe', root: { horizontal: 'start', anchor: 0.58, face: true } },
  kickBack: { source: 'kickBack', root: { horizontal: 'start', anchor: 0.5, face: true } },
  kickSide: { source: 'kickSide', root: { horizontal: 'start', anchor: 0.2, face: true } },
  kickFront: { source: 'kickFront', root: { horizontal: 'start', anchor: 0.12, face: true } },
  kickRound: { source: 'kickRound', root: { horizontal: 'start', anchor: 0.04, face: true } },
  kickSweep: { source: 'kickSweep', root: { horizontal: 'start', anchor: 0.04, face: true } },
  kickFly: { source: 'kickFly', root: { horizontal: 'start', anchor: 0.92, face: true } },
  swingHigh: { source: 'swing1', root: { horizontal: 'start', anchor: 1.48, face: true } },
  swingAcross: { source: 'swing1', root: { horizontal: 'start', anchor: 0.46, face: true } },
  swingDown: { source: 'swing2', root: { horizontal: 'start', anchor: 2.18, face: true } },
  swingSpin: { source: 'swingSpin', root: { horizontal: 'start', anchor: 1.03, face: true } },
  // Staff: a guard with two hands, a wide swing, a strike down from above the head, a thrust with a step.
  staffGuard: { source: 'staffGuard', root: { horizontal: 'centre', face: true } },
  staffSwing: { source: 'staffSwing', root: { horizontal: 'start', anchor: 2.03, face: true } },
  staffSlam: { source: 'staffSlam', root: { horizontal: 'start', anchor: 0.86, face: true } },
  staffThrust: { source: 'staffThrust', root: { horizontal: 'start', anchor: 1.72, face: true } },
  // Heavy cut from above the head, the same strike from a jump, full turn, strike upward.
  cleave: { source: 'cleave', root: { horizontal: 'start', anchor: 0.74, face: true } },
  plunge: { source: 'cleave', root: { horizontal: 'start', anchor: 0.8, face: true } },
  whirl: { source: 'whirl', root: { horizontal: 'start', anchor: 0.4, face: true } },
  rise: { source: 'rise', root: { horizontal: 'start', anchor: 0.44, face: true } },
  // Block with the forearms.
  block: { source: 'block', root: { horizontal: 'centre', face: true } },
  hit: { source: 'hit', root: { horizontal: 'treadmill' } },
  death: { source: 'death', root: { horizontal: 'start' } },
} satisfies Record<string, { source: ClipName; root: RootMotionOptions }>;
type HeroClip = keyof typeof CLIPS;
/** Clips that play in a circle. */
const LOOPS: ReadonlySet<HeroClip> = new Set<HeroClip>(['idle', 'run', 'back', 'ready', 'crouch']);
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
interface StrikeClip {
  clip: HeroClip;
  /** For a kick, in place of `speed`: the moment of the hit and the last moment of the clip (seconds). */
  path?: { hit: number; end: number };
  start: number;
  speed: number;
  hold: number;
  /** True when the legs do the strike: the clip then also drives the legs of a player who runs. */
  legs?: boolean;
  /**
   * The bone that hits and the moment of its largest reach in the clip. The body turns so that the strike goes along
   * the view of the player: the clips come from a side-on stance, each at its own angle.
   */
  aim?: { bone: string; time: number };
}
/** The leg stays out for this time after the hit (seconds). */
const KICK_STOP = 0.05;
const KICK_HIT = Tuning.kick.windup * TICK_DT;

/** A kick: `start`, `hit` and `end` are moments of its clip, `seconds` is the time of the whole motion. */
const kick = (clip: HeroClip, bone: string, start: number, hit: number, end: number, seconds = 0.52): StrikeClip =>
  ({ clip, start, speed: 1, hold: seconds, legs: true, aim: { bone, time: hit }, path: { hit, end } });

/** A kick comes from rest to the speed of its clip in this time (seconds). */
const SOFT_START = 0.035;

/** Moment of the clip at `since` seconds into the strike. */
function clipTime(strike: StrikeClip, since: number): number {
  const { start, speed, hold, path } = strike;
  if (!path) return start + since * speed;
  // It begins a little further on and slowly, so that the moment of the hit stays.
  const seconds = since < SOFT_START ? (since * since / SOFT_START + SOFT_START) / 2 : since;
  if (seconds < KICK_HIT) return start + (path.hit - start) * (seconds / KICK_HIT);
  const back = clamp01((seconds - KICK_HIT - KICK_STOP) / (hold - KICK_HIT - KICK_STOP));
  return path.hit + (path.end - path.hit) * back * back * (1.6 - 0.6 * back);
}

/**
 * Hand strikes and kicks. `start` and `speed` put the moment of the largest reach of the clip
 * (`npm run game -- asset --character hero`, field `reach`) on the hit tick of the simulation.
 */
const STRIKES: Record<Exclude<StrikeKind, 'katana' | 'nunchaku' | 'staff'>, StrikeClip> = {
  jab: { clip: 'jab', start: 0.37, speed: 1.6, hold: 0.22, aim: { bone: 'LeftHand', time: 0.5 } },
  cross: { clip: 'cross', start: 0.47, speed: 1.6, hold: 0.22, aim: { bone: 'RightHand', time: 0.6 } },
  palms: { clip: 'palms', start: 0.77, speed: 1.6, hold: 0.3, aim: { bone: 'RightHand', time: 0.9 } },
  elbow: { clip: 'elbow', start: 0.95, speed: 1.5, hold: 0.5, aim: { bone: 'RightForeArm', time: 1.25 } },
  backfist: { clip: 'backfist', start: 0.15, speed: 1.7, hold: 0.24, aim: { bone: 'LeftHand', time: 0.3 } },
  hook: { clip: 'hook', start: 0.5, speed: 1.6, hold: 0.26, aim: { bone: 'LeftHand', time: 0.63 } },
  uppercut: { clip: 'uppercut', start: 0.2, speed: 1.5, hold: 0.42, aim: { bone: 'RightHand', time: 0.5 } },
  // Kicks come from the bent knee and go back over it (`path`).
  front: kick('kickFront', 'RightFoot', 0.12, 0.43, 0.86),
  roundhouse: kick('kickRound', 'RightFoot', 0.04, 0.43, 0.95),
  side: kick('kickSide', 'RightFoot', 0.2, 0.5, 1.02),
  crescent: kick('kickCrescent', 'RightFoot', 0.5, 0.87, 1.3),
  axe: kick('kickAxe', 'RightFoot', 0.58, 0.95, 1.35),
  back: kick('kickBack', 'LeftFoot', 0.5, 0.9, 1.4),
  sweep: kick('kickSweep', 'LeftFoot', 0.04, 0.3, 1.18, 0.78),
  flying: kick('kickFly', 'LeftFoot', 0.92, 1.27, 1.6),
  // Spin of the nunchaku: a turn of the whole body in a jump, with the arms out.
  spin: { clip: 'swingSpin', start: 1.03, speed: 1.5, hold: 0.5, legs: true },
  thrust: { clip: 'staffThrust', start: 1.72, speed: 1.5, hold: 0.45 },
  // The legs run on in the stab.
  dash: { clip: 'staffThrust', start: 1.93, speed: 1.5, hold: 0.36 },
  cleave: { clip: 'cleave', start: 0.74, speed: 1.5, hold: 0.5 },
  // The legs stay in the jump until the landing.
  plunge: { clip: 'plunge', start: 0.8, speed: 1.5, hold: 0.46 },
  whirl: { clip: 'whirl', start: 0.4, speed: 1.9, hold: 0.44, legs: true },
};
/** Strikes of the staff, used in turn (the first-person view has the strikes in the same order). */
const STAFFS: StrikeClip[] = [
  { clip: 'staffSlam', start: 0.86, speed: 1.6, hold: 0.36 },
  { clip: 'staffSwing', start: 2.03, speed: 1.6, hold: 0.36 },
  { clip: 'rise', start: 0.44, speed: 1.6, hold: 0.34 },
];
/** The left hand holds the staff at least this far from the right hand, and at most this far to the long and to the short end. */
const STAFF_HANDS_MIN = 0.22;
const STAFF_HANDS_FRONT = 0.75;
const STAFF_HANDS_BACK = 0.5;
/** Moment of the block clip with the forearms in front of the face. */
const BLOCK_TIME = 0.6;
/** Moment of the guard clip that is the pose of the body with the staff at rest. */
const STAFF_GUARD_TIME = 0.6;
/** Strikes of the nunchaku, in the order of the first-person view (`NUNCHAKU_STRIKES` in viewModel.ts). */
const SWINGS: StrikeClip[] = [
  { clip: 'swingHigh', start: 1.48, speed: 1.6, hold: 0.28 },
  { clip: 'swingAcross', start: 0.46, speed: 1.6, hold: 0.28 },
  { clip: 'swingDown', start: 2.18, speed: 1.6, hold: 0.26 },
  { clip: 'rise', start: 0.48, speed: 1.8, hold: 0.26 },
];
const CUTS: StrikeClip[] = [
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
/** Time of the change of the pose for a hit that the player takes and for a new weapon in the hands (strikes: `strikeBlend`). */
const HIT_BLEND = 0.1;
const WEAPON_BLEND = 0.2;
/** The same for a throw, for the way back from a strike (into a block it is quick), and for a pass of the nunchaku to the other hand. */
const THROW_BLEND = 0.08;
const RETURN_BLEND = 0.34;
const GUARD_BLEND = 0.1;
const PASS_BLEND = 0.16;
/** An arm slows down before it is straight, in this last part of its length: else the elbow snaps. */
const ARM_SOFT = 0.1;

/** Left arm in a throw, as directions in the frame of the character (x = left, y = up, z = forward). */
const THROW_COCK_UPPER = new THREE.Vector3(-0.3, -0.8, 0.5).normalize();
const THROW_COCK_FORE = new THREE.Vector3(-0.85, 0.45, 0.15).normalize();
const THROW_OUT_UPPER = new THREE.Vector3(0.22, -0.12, 0.95).normalize();
const THROW_OUT_FORE = new THREE.Vector3(0.1, 0.02, 1).normalize();

/**
 * Nunchaku in two hands. Middle of the chain against the chest bone, in the frame of the character, in metres.
 * The sticks have the same directions as in the first-person view: camera space is the character space turned by a half turn.
 */
const BOTH_CENTRE = new THREE.Vector3(0, -0.04, 0.3);
/** Camera space in the frame of the character. */
const HALF_TURN = new THREE.Quaternion(0, 1, 0, 0);
/** In a block the chain is this much higher (metres). */
const BOTH_RAISE = 0.16;
const BOTH_QUAT = HALF_TURN.clone().multiply(NUNCHAKU_BOTH.quat);
/** Bones that take the mirror image of the pose when the left hand holds the nunchaku. `Left*` bones pair with `Right*`. */
const MIRROR_BONES = [
  'Spine', 'Spine1', 'Spine2', 'Neck', 'Head',
  'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand',
];

interface MirrorBone {
  bone: THREE.Object3D;
  /** Index of the bone on the other side (the bone itself in the middle) and of the parent bone (-1 = not in the list). */
  partner: number;
  parent: number;
  /** Rotation in the rest pose, now, and wanted. All in the frame of the character, without the turn of the hips. */
  rest: THREE.Quaternion;
  pose: THREE.Quaternion;
  next: THREE.Quaternion;
}

interface ArmBones {
  upper: THREE.Object3D;
  fore: THREE.Object3D;
  hand: THREE.Object3D;
  /** Weapon frame of the hand (a child of the hand), and its place against the hand bone. */
  grip: THREE.Group;
  gripQuat: THREE.Quaternion;
  gripOffset: THREE.Vector3;
  /**
   * Upper arm and forearm in the guard with the staff, in front of the body. An arm that goes to a weapon starts there: from the
   * pose of the clip the arm can point away from the weapon, and then the solver has no clear way to it.
   */
  upperHold: THREE.Quaternion;
  foreHold: THREE.Quaternion;
  turns: ArmTurns;
}

/** State of one arm that goes to a weapon (`armToStick`). */
interface ArmTurns { upper: SteadySlerp; fore: SteadySlerp; hand: SteadySlerp; used: boolean }
const newArmTurns = (): ArmTurns => ({ upper: new SteadySlerp(), fore: new SteadySlerp(), hand: new SteadySlerp(), used: false });

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (v: number): number => v * v * (3 - 2 * v);

/** Objects in this layer only cast a shadow: the camera does not see them, the sun does. */
export const SHADOW_ONLY = 3;
/** Bones whose part of the body the player sees in first person. The hands and arms are those of the view model. */
const SEEN_BONES = ['Hips', ...['Left', 'Right'].flatMap((side) => ['UpLeg', 'Leg', 'Foot', 'ToeBase', 'Toe_End'].map((b) => side + b))];
/**
 * In first person the body stands this far behind the eye (metres). A person who looks down bends the neck and the head goes
 * forward; the second number is this extra distance at a full look down. Without it the belly hides the feet.
 */
const FIRST_PERSON_BACK = 0.07;
const LOOK_DOWN_BACK = 0.2;

interface Layer {
  lower: THREE.AnimationAction;
  upper: THREE.AnimationAction;
  duration: number;
  time: number;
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

  /** The part of the body that first person shows, and all that it does not show. */
  private readonly seen: THREE.SkinnedMesh[] = [];
  private firstPerson = false;
  private readonly hips: THREE.Object3D;
  private readonly spine: THREE.Object3D[];
  private readonly neck: THREE.Object3D[];
  private readonly legs: LegBones[];
  private readonly footing: Footing;
  private readonly coat: Coat;
  private readonly scabbard: THREE.Object3D;
  private readonly scabbardEnds: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly leftArm: ArmBones;
  private readonly rightArm: ArmBones;
  /** The right arm in the full turn with the staff: it can come together with a block. */
  private readonly levelTurns = newArmTurns();
  private readonly kickOffset = new KickOffset(2);
  private readonly mirror: MirrorBone[] = [];
  private readonly hipsRest = new THREE.Quaternion();
  /** The hand that the stick of the nunchaku is in; true when the body shows the mirror image (left hand). */
  private heldSide: HandSide = 1;
  private leftSide = false;
  private readonly staff = createWeapon('staff');
  /** 1 = bare hands in the fighting stance. */
  private readyBlend = 0;
  /** Place of the left hand on the staff, in metres from the right hand (negative = to the long end). */
  private staffHand = -STAFF_HANDS;
  private readonly star: THREE.Mesh;
  private readonly leftHand: Hand;
  private readonly rightHand: Hand;
  /** Room between the palm and the middle of the handle, as `makeRoom` set it. */
  private room = 0;
  private readonly katana: THREE.Group;
  /** The katana in its scabbard on the back, for the time when the hands are bare. */
  private readonly sheathed = new THREE.Group();
  private readonly nunchaku = new Nunchaku();
  /** The nunchaku in the sash, for the time when another weapon is in the hands. */
  private readonly tucked = new THREE.Group();
  private pending = 0;
  /** Smooth change into each new motion, over the final pose of all bones. */
  private readonly blend: PoseBlend;
  private lastSeconds = -1;
  private lastThrow = -1;
  private lastShown: Weapon | undefined;
  private readonly strikeTurn = new Map<HeroClip, number>();
  private turn = 0;
  /** 1 = the left hand has no star. */
  private empty = 0;
  /** Bones that procedural motion changes, with their pose from the clips. The mixer writes only values that change. */
  private readonly touched: { bone: THREE.Object3D; q: THREE.Quaternion }[] = [];
  private readonly hipsPos = new THREE.Vector3();

  private hipYaw = 0;
  private runDir = 1;
  /** 1 = the legs run backward. */
  private backBlend = 0;
  /** True while the clip of the strike has the body. */
  private striking = false;
  private deathBlend = 0;
  private block = 0;
  private deathTime = 0;
  private hitTime = -1;
  private jumpTime = JUMP_TAKEOFF;

  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly q1 = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  private readonly q3 = new THREE.Quaternion();
  private readonly q4 = new THREE.Quaternion();
  private readonly jointQ = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
  private readonly v3 = new THREE.Vector3();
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
    // The model is in its rest pose here.
    this.footing = new Footing(this.root, this.hips, this.legs, this.spine);
    this.coat = new Coat(this.root, this.hips, this.legs, this.spine[2]!);
    const arm = (side: string): ArmBones => ({
      upper: bone(`${side}Arm`), fore: bone(`${side}ForeArm`), hand: bone(`${side}Hand`),
      grip: new THREE.Group(), gripQuat: new THREE.Quaternion(), gripOffset: new THREE.Vector3(),
      upperHold: new THREE.Quaternion(), foreHold: new THREE.Quaternion(),
      turns: newArmTurns(),
    });
    this.leftArm = arm('Left');
    this.rightArm = arm('Right');
    this.root.updateMatrixWorld(true);
    const inRoot = (b: THREE.Object3D): THREE.Quaternion =>
      this.root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(b.getWorldQuaternion(new THREE.Quaternion()));
    this.hipsRest.copy(inRoot(this.hips));
    const mirrored = MIRROR_BONES.map((name) => bone(name));
    MIRROR_BONES.forEach((name, i) => {
      const other = name.startsWith('Left') ? name.replace('Left', 'Right') : name.replace('Right', 'Left');
      this.mirror.push({
        bone: mirrored[i]!, partner: MIRROR_BONES.indexOf(other), parent: mirrored.indexOf(mirrored[i]!.parent!),
        rest: inRoot(mirrored[i]!), pose: new THREE.Quaternion(), next: new THREE.Quaternion(),
      });
    });
    const touched = [this.hips, ...new Set([...mirrored, ...this.neck])];
    for (const leg of this.legs) touched.push(leg.thigh, leg.shin, leg.foot);
    for (const b of touched) this.touched.push({ bone: b, q: b.quaternion.clone() });
    this.hipsPos.copy(this.hips.position);

    // The model has hands without finger bones. Hands with fingers take their place and hold the weapons.
    this.root.updateMatrixWorld(true);
    const fitted = fitHands(this.root, { model: heroHand, forearm: true });
    const rightHand = fitted.right;
    this.rightHand = rightHand;
    const katana = createKatana().group;
    this.katana = katana;
    katana.position.copy(KATANA_IN_HAND.position);
    katana.quaternion.copy(KATANA_IN_HAND.quaternion);
    rightHand.root.add(katana);
    // Scabbard across the back, the grip over the right shoulder (the model faces +Z, its right side is -X).
    const scabbard = new THREE.Mesh(
      new THREE.BoxGeometry(0.024, 0.045, SCABBARD), new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.35, metalness: 0.2 }),
    );
    scabbard.position.z = -0.41;
    const carried = new THREE.Group().add(createKatana().group, scabbard);
    carried.traverse((o) => (o.castShadow = true));
    this.sheathed.add(carried);
    this.scabbard = scabbard;
    const chest = this.spine[2]!;
    const chestScale = chest.getWorldScale(new THREE.Vector3()).x / this.scale;
    this.sheathed.scale.setScalar(1 / chestScale);
    this.sheathed.position.set(0.02 / chestScale, 0.12 / chestScale, -0.15 / chestScale);
    // The blade goes down to the left hip: the weapon frame has the blade along -Z.
    carried.rotation.set(-Math.PI / 2, 0, 0);
    this.sheathed.rotation.set(0, 0, -0.62);
    this.sheathed.visible = false;
    chest.add(this.sheathed);
    // Nunchaku: in a hand, with the free stick in the space of the scene; or folded in the sash at the back.
    this.rightArm.grip.position.copy(KATANA_IN_HAND.position);
    this.rightArm.grip.quaternion.copy(KATANA_IN_HAND.quaternion);
    rightHand.root.add(this.rightArm.grip);
    this.leftArm.grip.position.copy(KATANA_IN_LEFT_HAND.position);
    this.leftArm.grip.quaternion.copy(KATANA_IN_LEFT_HAND.quaternion);
    fitted.left.root.add(this.leftArm.grip);
    this.root.updateMatrixWorld(true);
    for (const a of [this.rightArm, this.leftArm]) {
      const inverse = a.hand.getWorldQuaternion(new THREE.Quaternion()).invert();
      a.gripQuat.copy(inverse).multiply(a.grip.getWorldQuaternion(new THREE.Quaternion()));
      a.gripOffset.copy(a.grip.getWorldPosition(new THREE.Vector3())).sub(a.hand.getWorldPosition(new THREE.Vector3()));
      a.gripOffset.applyQuaternion(inverse);
    }
    this.staff.visible = false;
    this.rightArm.grip.add(this.nunchaku.held, this.staff);
    this.nunchaku.setVisible(false);
    const folded = new Nunchaku();
    folded.held.rotation.set(Math.PI / 2, 0, 0.5);
    folded.held.position.set(0.05, -0.3, -0.14);
    const second = folded.held.clone();
    second.position.x += 0.04;
    this.tucked.add(folded.held, second);
    this.tucked.scale.setScalar(1 / chestScale);
    chest.add(this.tucked);
    this.leftHand = fitted.left;
    this.star = new THREE.Mesh(shurikenGeometry, shurikenMaterial);
    this.star.scale.setScalar(0.6);
    this.star.position.copy(STAR_IN_HAND.position);
    this.star.quaternion.copy(STAR_IN_HAND.quaternion);
    this.leftHand.root.add(this.star);
    for (const hand of [rightHand, this.leftHand]) hand.root.traverse((o) => (o.castShadow = true));

    const keep = new Set([...SEEN_BONES.map(bone), ...COAT_BONES.map((name) => findBone(this.root, name))]);
    this.root.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (mesh.isSkinnedMesh && mesh.skeleton.bones.includes(this.hips as THREE.Bone)) this.seen.push(mesh);
    });
    this.seen.forEach((mesh, i) => {
      const part = bodyPart(mesh, keep);
      part.receiveShadow = true;
      part.visible = false;
      mesh.parent!.add(part);
      this.seen[i] = part;
    });

    // Each clip becomes two actions: legs with hips, and the body above the hips.
    const probe = template.instantiate();
    const upperBones = boneNamesBelow(this.spine[0]!);
    const cleaned = new Map<HeroClip, THREE.AnimationClip>();
    for (const name of CLIP_NAMES) {
      const def = CLIPS[name];
      const source = template.clips[def.source];
      if (!source) throw new Error(`Hero: clip "${def.source}" is missing`);
      const cleanedClip = cleanRootMotion(source, probe, 'mixamorig:Hips', FEET, def.root);
      const clip = LOOPS.has(name) ? closeLoop(cleanedClip) : cleanedClip;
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
      cleaned.set(name, clip);
    }
    this.blend = new PoseBlend([
      ...animatedObjects(this.root, cleaned.values()), ...this.leftHand.fingers, ...this.rightHand.fingers,
    ]);
    const guard = new THREE.AnimationMixer(probe);
    guard.clipAction(cleaned.get('staffGuard')!).play();
    guard.setTime(STAFF_GUARD_TIME);
    for (const a of [this.leftArm, this.rightArm]) {
      a.upperHold.copy(findBone(probe, a.upper.name).quaternion);
      a.foreHold.copy(findBone(probe, a.fore.name).quaternion);
    }
    guard.stopAllAction();
    guard.uncacheRoot(probe);
    // Angle between the strike of each clip and the front of the character.
    const from = new THREE.Vector3();
    const to = new THREE.Vector3();
    for (const strike of Object.values(STRIKES)) {
      if (!strike.aim) continue;
      const mixer = new THREE.AnimationMixer(probe);
      mixer.clipAction(cleaned.get(strike.clip)!).play();
      mixer.setTime(strike.aim.time);
      probe.updateMatrixWorld(true);
      findBone(probe, 'mixamorig:Hips').getWorldPosition(from);
      findBone(probe, `mixamorig:${strike.aim.bone}`).getWorldPosition(to);
      this.strikeTurn.set(strike.clip, -Math.atan2(to.x - from.x, to.z - from.z));
      mixer.stopAllAction();
      mixer.uncacheRoot(probe);
    }
    this.runGroundSpeed = measureGroundSpeed(template, 'run', FEET) || 3.9;
    this.backGroundSpeed = measureGroundSpeed(template, 'back', FEET) || 2.8;
    this.layers.crouch.time = CROUCH_PLANTS[0]! * this.layers.crouch.duration;
  }

  /** Places of the bones and of the weapon tip in the space of the character (`trackPoses`). */
  points(out: PointSet): void {
    addBones(out, 'hero', this.root);
    this.coat.points(out, this.root);
    // The held stick of the nunchaku is a different one in each hand.
    const stick = this.heldSide > 0 ? 'nunchaku' : 'nunchaku-left';
    for (const [name, weapon] of Object.entries({ katana: this.katana, staff: this.staff, [stick]: this.nunchaku.held })) {
      if (weapon.visible) addPoint(out, `hero:${name}-tip`, weapon, this.root, WEAPON_TIP);
    }
  }

  /** Left and right foot bone. */
  get feet(): THREE.Object3D[] {
    return this.legs.map((leg) => leg.foot);
  }

  /** First person: the camera sees the legs only; the whole body still casts the shadow. */
  setFirstPerson(on: boolean): void {
    if (on === this.firstPerson) return;
    this.firstPerson = on;
    for (const top of [this.root, this.nunchaku.loose]) {
      top.traverse((o) => {
        if (this.seen.includes(o as THREE.SkinnedMesh)) return;
        if (on) o.layers.disable(0);
        else o.layers.enable(0);
        if (on) o.layers.enable(SHADOW_ONLY);
      });
    }
    for (const part of this.seen) part.visible = on;
    this.blend.reset();
    this.coat.reset();
  }

  /** The player took a hit. */
  hit(): void {
    this.hitTime = 0;
    this.blend.start(HIT_BLEND);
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
    this.hipYaw += (wantedYaw - this.hipYaw) * approach(dt, 9);

    L.idle.time += dt;
    L.ready.time += dt;
    this.backBlend += ((this.runDir < 0 ? 1 : 0) - this.backBlend) * approach(dt, 10);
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
      this.jumpTime += (wanted - this.jumpTime) * approach(dt, 18);
    } else if (motion.air > 0.02) {
      this.jumpTime = Math.min(L.jump.duration - 0.3, this.jumpTime + dt * 1.5);
    } else {
      this.jumpTime = JUMP_TAKEOFF;
    }
    L.jump.time = this.jumpTime;

    const cut = this.strikeClip(attack);
    const swingSeconds = attack.seconds;
    const starts = swingSeconds >= 0 && (this.lastSeconds < 0 || swingSeconds < this.lastSeconds);
    const cutting = starts || (this.striking && swingSeconds >= 0 && swingSeconds < cut.hold);
    if (starts) {
      // A new strike, also in the middle of the last one: its clip has the body at once, `blend` makes the way to it.
      this.blend.start(attack.blend);
      // The arms go to the katana on the short way again; `blend` hides the change. The sticks of the nunchaku are
      // not in `blend` during a change of hands: their arms keep the way.
      if (attack.shown === 'katana') for (const { turns } of [this.leftArm, this.rightArm]) this.letGo(turns);
    } else if (this.striking && !cutting) {
      // Not a fade between two clips: after a full turn they are half a turn apart, and the mixer then jumps from side to side.
      this.blend.start(attack.block > 0 ? GUARD_BLEND : RETURN_BLEND);
    }
    this.striking = cutting;
    if (attack.throw >= 0 && (this.lastThrow < 0 || attack.throw < this.lastThrow)) this.blend.start(THROW_BLEND);
    this.lastThrow = attack.throw;
    this.lastSeconds = swingSeconds;
    if (attack.shown !== this.lastShown) {
      if (this.lastShown) this.blend.start(WEAPON_BLEND);
      this.lastShown = attack.shown;
    }
    if (swingSeconds >= 0) L[cut.clip].time = Math.min(L[cut.clip].duration - 0.01, clipTime(cut, swingSeconds));

    if (this.hitTime >= 0 && (this.hitTime += dt) > HIT_SECONDS) this.hitTime = -1;
    if (this.hitTime >= 0) L.hit.time = 0.1 + this.hitTime * 1.5;

    this.deathTime = dead ? Math.min(L.death.duration - 0.01, this.deathTime + dt * 1.3) : 0;
    this.deathBlend = dead ? Math.min(1, this.deathBlend + dt * 8) : 0;
    L.death.time = this.deathTime;

    this.empty += ((attack.ammo <= 0 && attack.throw < 0 ? 1 : 0) - this.empty) * approach(dt, 7);
    const left = attack.shown === 'nunchaku' && attack.holder < 0;
    if (left !== this.leftSide) this.blend.start(PASS_BLEND);
    this.leftSide = left;
    this.readyBlend += ((attack.shown === 'fists' ? 1 : 0) - this.readyBlend) * approach(dt, 8);
    L.staffGuard.time = STAFF_GUARD_TIME;
    L.block.time = BLOCK_TIME;
    this.block = attack.block;

    this.pending += dt;
    this.turn = cutting ? (this.strikeTurn.get(cut.clip) ?? 0) : 0;
    this.setWeights(motion, cut);
  }

  private strikeClip(attack: AttackState): StrikeClip {
    if (attack.strike === 'katana') return CUTS[attack.cut] ?? CUTS[0]!;
    if (attack.strike === 'nunchaku') return SWINGS[attack.cut] ?? SWINGS[0]!;
    if (attack.strike === 'staff') return STAFFS[attack.cut] ?? STAFFS[0]!;
    return STRIKES[attack.strike];
  }

  /** Shares the weight of each layer between the clips. Each layer always sums to 1. */
  private setWeights(motion: PlayerMotion, strike: StrikeClip): void {
    const L = this.layers;
    const stride = clamp01(motion.stride);
    const crouch = motion.crouch;
    const hit = this.hitTime >= 0 ? 0.6 * (1 - this.hitTime / HIT_SECONDS) : 0;
    const cutClip = strike.clip;
    const cut = this.striking ? 1 : 0;
    const staff = this.lastShown === 'staff' ? 1 : 0;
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
    // A kick takes the legs also in a run and in the air.
    if (strike.legs) lower(cutClip, cut);
    lower('jump', motion.air);
    if (!strike.legs) lower(cutClip, cut * (1 - stride) * (1 - crouch));
    lower('hit', hit * (1 - stride) * (1 - crouch));
    lower('crouch', crouch);
    lower('back', stride * this.backBlend);
    lower('run', stride);
    lower('ready', Math.max(this.readyBlend, this.block));
    lower('idle', 1);

    rest = 1;
    const upper = (name: HeroClip, share: number): void => {
      const w = rest * clamp01(share);
      L[name].upper.setEffectiveWeight(w);
      rest -= w;
    };
    upper('death', this.deathBlend);
    upper(cutClip, cut);
    // The arms with a weapon go to their place in `update()`.
    upper('block', this.block);
    upper('jump', motion.air);
    upper('hit', hit);
    // With the staff the two hands stay in the guard, also in a run.
    upper('staffGuard', staff);
    upper('crouch', crouch);
    upper('back', stride * this.backBlend);
    upper('run', stride);
    upper('ready', this.readyBlend);
    upper('idle', 1);
  }

  /** Writes the pose for one rendered frame. Position is the feet of the player; yaw and pitch are the view angles. */
  update(
    motion: PlayerMotion, x: number, y: number, z: number, yaw: number, pitch: number, attack: AttackState, probe?: GroundProbe,
    dt = 0,
  ): void {
    const root = this.root;
    const back = this.firstPerson ? FIRST_PERSON_BACK + LOOK_DOWN_BACK * Math.max(0, Math.sin(-pitch)) + 0.1 * motion.crouch : 0;
    root.position.set(x + Math.sin(yaw) * back, y, z + Math.cos(yaw) * back);
    // The model faces +Z; simulation yaw 0 looks along -Z.
    root.rotation.y = yaw + Math.PI;

    this.blend.restore();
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
    if (this.firstPerson) this.showKick(attack, dt);
    // The nunchaku in the left hand: the body above the hips does the mirror image of the clips.
    if (this.leftSide) {
      this.mirrorUpper();
      root.updateMatrixWorld(true);
    }

    const alive = 1 - this.deathBlend;
    const right = this.right.set(1, 0, 0).applyQuaternion(root.quaternion);
    // A hand strike or a kick goes along the view: the whole body turns by the angle of its clip.
    if (Math.abs(this.turn) > 1e-3) rotateWorld(this.hips, this.q1.setFromAxisAngle(UP, this.turn * alive));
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
    // Slopes and stairs: the feet go to the ground below them, the back leans into the hill.
    if (probe) this.footing.apply({ base: y, probe, weight: alive * (1 - motion.air), lean: motion.lean * alive, dt });

    this.throwArm(attack, pitch, right);
    const shown = attack.shown;
    const u = attack.throw;
    this.star.visible = attack.ammo > 0 && (shown === 'shuriken' || u >= 0) && !(u >= 0.3 && u < 0.95);
    const open = u < 0 ? 0 : smooth(clamp01((u - 0.25) / 0.12)) * (1 - smooth(clamp01((u - 0.75) / 0.2)));
    // One weapon is in the hands. The katana that is not in the hand is on the back, the nunchaku is in the sash.
    // Empty hands are fists; they open for the push with two palms.
    const pushed = attack.strike === 'palms' ? attack.seconds : -1;
    const palms = pushed < 0 ? 0 : smooth(clamp01(pushed / 0.06)) * (1 - smooth(clamp01((pushed - 0.24) / 0.12)));
    const pole = shown === 'staff';
    const armed = shown === 'katana' || shown === 'nunchaku' || pole;
    const sticks = shown === 'nunchaku';
    // The nunchaku can be in the left hand; in a change of hands the two hands hold it.
    const side: HandSide = sticks ? attack.holder : 1;
    const both = armed ? attack.both : 0;
    if (side !== this.heldSide) {
      this.heldSide = side;
      (side > 0 ? this.rightArm : this.leftArm).grip.add(this.nunchaku.held);
      this.nunchaku.flip();
    }
    this.staff.visible = pole;
    this.katana.visible = shown === 'katana';
    this.sheathed.visible = shown !== 'katana' && attack.owned.includes('katana');
    this.nunchaku.setVisible(sticks);
    this.tucked.visible = !sticks && attack.owned.includes('nunchaku');
    const hold = heroHold(shown);
    this.makeRoom(hold.room);
    if (!armed) this.rightHand.pose(HERO_POSES.fist, HERO_POSES.open, palms);
    else if (side < 0) this.rightHand.pose(HERO_POSES.relaxed, hold.pose, both);
    else this.rightHand.pose(hold.pose);
    if (u >= 0) this.leftHand.pose(HERO_POSES.pinch, HERO_POSES.open, open);
    else if (shown === 'shuriken') this.leftHand.pose(HERO_POSES.pinch, HERO_POSES.fist, smooth(clamp01(Math.max(this.empty, this.block))));
    else if (side < 0) this.leftHand.pose(hold.pose);
    else if (armed) this.leftHand.pose(HERO_POSES.relaxed, hold.pose, both);
    else this.leftHand.pose(HERO_POSES.fist, HERO_POSES.open, palms);
    if (shown === 'katana' || pole) {
      this.holdUp(pole ? STAFF_BLOCK : KATANA_BLOCK, this.block * alive, right);
      if (pole) this.levelStaff((1 - both) * alive, right);
    }
    if (pole) {
      // The left hand holds the staff in front of the right hand.
      const grip = this.rightArm.grip;
      grip.updateWorldMatrix(true, false);
      const q = grip.getWorldQuaternion(this.q4);
      const p = grip.getWorldPosition(this.v3);
      // The clips move the right hand only. The left hand takes the place on the staff that is nearest to its shoulder,
      // on one of the two sides of the right hand, so that the arm can always reach it.
      const axis = this.v1.set(0, 0, 1).applyQuaternion(q);
      const along = this.leftArm.upper.getWorldPosition(this.v2).sub(p).dot(axis) / this.scale;
      const side = along > 0 ? 1 : -1;
      const wanted = side * THREE.MathUtils.clamp(Math.abs(along), STAFF_HANDS_MIN, side > 0 ? STAFF_HANDS_BACK : STAFF_HANDS_FRONT);
      this.staffHand += (wanted - this.staffHand) * approach(dt, 14);
      p.addScaledVector(axis, this.staffHand * this.scale);
      this.armToStick(this.leftArm, p, q, both * alive, right);
    }
    if (shown === 'katana' && both > 0) {
      const grip = this.rightArm.grip;
      grip.updateWorldMatrix(true, false);
      const q = grip.getWorldQuaternion(this.q4);
      const p = grip.getWorldPosition(this.v3).addScaledVector(this.v1.set(0, 0, 1).applyQuaternion(q), KATANA_HANDS * this.scale);
      this.armToStick(this.leftArm, p, q, both * alive, right);
    }
    if (sticks) {
      this.holdInTwoHands(both * alive, right);
    }
    for (const turns of [this.leftArm.turns, this.rightArm.turns, this.levelTurns]) {
      if (!turns.used) this.letGo(turns);
      turns.used = false;
    }
    this.blend.apply(this.pending);
    this.aimForearm(this.rightArm, this.rightHand);
    this.aimForearm(this.leftArm, this.leftHand);
    if (this.sheathed.visible) {
      this.scabbard.updateWorldMatrix(true, false);
      this.scabbardEnds.forEach((end, i) => this.scabbard.localToWorld(end.set(0, 0, i === 0 ? SCABBARD / 2 : -SCABBARD / 2)));
    }
    this.coat.update(this.pending, y, this.sheathed.visible ? this.scabbardEnds : undefined);
    if (sticks) {
      if (!this.nunchaku.loose.parent && root.parent) root.parent.add(this.nunchaku.loose);
      root.updateMatrixWorld(true);
      this.nunchaku.step(this.pending, DOWN, (side > 0 ? this.leftArm : this.rightArm).grip, both);
    }
    this.pending = 0;
  }

  /** First person: moves the body so that a low kick is in the picture (`KickFeel.show`). */
  private showKick({ strike, seconds }: AttackState, dt: number): void {
    const show = isKick(strike) ? KICK_FEEL[strike].show : undefined;
    const k = show && isKick(strike) ? kickWeight(strike, seconds) : 0;
    const { root } = this;
    const right = this.v1.set(-1, 0, 0).applyQuaternion(root.quaternion);
    const aside = this.hips.getWorldPosition(this.v2).sub(root.position).dot(right);
    const [side, ahead] = this.kickOffset.update(seconds, show ? [(show[0] - aside) * k, show[1] * k] : [0, 0], dt) as [number, number];
    if (side === 0 && ahead === 0) return;
    root.position.addScaledVector(right, side);
    root.position.addScaledVector(this.v1.set(0, 0, 1).applyQuaternion(root.quaternion), ahead);
    root.updateMatrixWorld(true);
  }

  private letGo({ upper, fore, hand }: ArmTurns): void {
    for (const turn of [upper, fore, hand]) turn.release();
  }

  /** The wrap of the forearm goes from the hand to the elbow, inside the sleeve. */
  private aimForearm(arm: ArmBones, hand: Hand): void {
    hand.root.updateWorldMatrix(true, false);
    hand.aimArm(hand.root.worldToLocal(arm.fore.getWorldPosition(this.v1)));
  }

  /** Moves the hands on the wrists away from the middle of the handle (`heroHold`). The arms and the weapons stay as they are. */
  private makeRoom(room: number): void {
    if (room === this.room) return;
    for (const { root } of [this.rightHand, this.leftHand]) root.translateY((room - this.room) * root.scale.y);
    this.room = room;
    for (const o of [this.katana, this.rightArm.grip, this.leftArm.grip]) o.position.y = KATANA_IN_HAND.position.y - room;
  }

  /**
   * Changes the pose of the body above the hips into its mirror image: each bone takes the turn of the bone on the other side,
   * seen in a mirror. The legs and the hips keep their pose.
   */
  private mirrorUpper(): void {
    // Frame of the character with the turn of the hips removed: in it the rest pose is the same for all poses.
    this.root.getWorldQuaternion(this.q1).invert();
    this.hips.getWorldQuaternion(this.q2).premultiply(this.q1);
    const toFrame = this.q2.multiply(this.q3.copy(this.hipsRest).invert()).invert().multiply(this.q1);
    for (const m of this.mirror) m.bone.getWorldQuaternion(m.pose).premultiply(toFrame);
    for (const m of this.mirror) {
      const other = this.mirror[m.partner]!;
      const turn = this.q1.copy(other.pose).multiply(this.q3.copy(other.rest).invert());
      turn.set(turn.x, -turn.y, -turn.z, turn.w);
      m.next.copy(turn.multiply(m.rest));
    }
    for (const m of this.mirror) {
      // A parent comes before its children in the list. The pose of a parent that is not in the list does not change.
      if (m.parent >= 0) this.q1.copy(this.mirror[m.parent]!.next);
      else m.bone.parent!.getWorldQuaternion(this.q1).premultiply(toFrame);
      m.bone.quaternion.copy(this.q1.invert().multiply(m.next));
    }
  }

  /**
   * Two hands on the nunchaku: the sticks are in one line in front of the chest. The arms take the hands there.
   * `weight` 0 keeps the pose of the clips.
   */
  private holdInTwoHands(weight: number, right: THREE.Vector3): void {
    if (weight <= 0) return;
    const q = this.q4.copy(this.root.quaternion).multiply(BOTH_QUAT);
    const offset = this.v1.copy(BOTH_CENTRE).setY(BOTH_CENTRE.y + BOTH_RAISE * this.block).applyQuaternion(this.root.quaternion);
    const centre = this.spine[2]!.getWorldPosition(this.v3).add(offset);
    // Frame of the stick in the right hand: the middle of the chain is at `centre`.
    const p = centre.addScaledVector(this.v1.copy(OTHER_STICK.position).applyQuaternion(q), -0.5);
    this.armToStick(this.rightArm, p, q, weight, right);
    p.add(this.v1.copy(OTHER_STICK.position).applyQuaternion(q));
    q.multiply(OTHER_STICK.quaternion);
    this.armToStick(this.leftArm, p, q, weight, right);
  }

  /** Block: the right hand holds the weapon across the front, at the same place as in the first-person view (`hold`, camera space). */
  private holdUp(hold: Grip, weight: number, right: THREE.Vector3): void {
    if (weight <= 0) return;
    const q = this.q4.copy(this.root.quaternion).multiply(HALF_TURN).multiply(hold.quat);
    const p = this.v3.copy(hold.pos).applyQuaternion(HALF_TURN).multiplyScalar(this.scale).applyQuaternion(this.root.quaternion);
    p.add(this.neck[1]!.getWorldPosition(this.v1));
    this.armToStick(this.rightArm, p, q, weight, right);
  }

  /** Full turn: the staff is level and goes around with the hips. */
  private levelStaff(weight: number, right: THREE.Vector3): void {
    if (weight <= 0) return;
    const grip = this.rightArm.grip;
    grip.updateWorldMatrix(true, false);
    const turn = this.hips.getWorldQuaternion(this.q4).multiply(this.q3.copy(this.hipsRest).invert());
    const out = this.v1.set(-0.5, 0, 1).applyQuaternion(turn);
    this.q4.setFromAxisAngle(UP, Math.atan2(-out.x, -out.z));
    this.armToStick(this.rightArm, grip.getWorldPosition(this.v3), this.q4, weight, right, this.levelTurns);
  }

  /**
   * Takes a hand to the place where its weapon frame is at `p` with the rotation `q` (world space). The arm is solved from the
   * guard pose, whatever the clip does; `weight` then turns each joint from the clip to that pose. The hand itself must not
   * go on a straight line: it can come through the shoulder, and the arm would swing around in one picture.
   */
  private armToStick(
    arm: ArmBones, p: THREE.Vector3, q: THREE.Quaternion, weight: number, right: THREE.Vector3, turns = arm.turns,
  ): void {
    turns.used = true;
    const { upper, fore, hand } = arm;
    const wanted = this.q3.copy(q).multiply(this.q2.copy(arm.gripQuat).invert());
    const wrist = this.v2.copy(arm.gripOffset).applyQuaternion(wanted).negate().add(p);
    this.jointQ[0]!.copy(upper.quaternion);
    this.jointQ[1]!.copy(fore.quaternion);
    this.jointQ[2]!.copy(hand.quaternion);
    upper.quaternion.copy(arm.upperHold);
    fore.quaternion.copy(arm.foreHold);
    solveTwoBone(upper, fore, hand, wrist, right, ARM_SOFT);
    hand.quaternion.copy(hand.parent!.getWorldQuaternion(this.q1).invert().multiply(wanted));
    turns.upper.mix(this.jointQ[0]!, upper.quaternion, weight, upper.quaternion);
    turns.fore.mix(this.jointQ[1]!, fore.quaternion, weight, fore.quaternion);
    turns.hand.mix(this.jointQ[2]!, hand.quaternion, weight, hand.quaternion);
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

}
