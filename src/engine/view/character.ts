import * as THREE from 'three/webgpu';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { color, luminance, max, mix, smoothstep, texture } from 'three/tsl';
import { Footing } from './footing.ts';
import type { FootingInput } from './footing.ts';
import { createHumanoid, createHumanoidClips } from './humanoid.ts';
import { animatedObjects, closeLoop, PoseBlend } from './poseBlend.ts';
import { bendChain, findBone } from './rig.ts';
import type { HumanoidPalette } from './humanoid.ts';

/** Clip names that game code can ask for. Each character maps them to its own clips. */
export type ClipName =
  | 'idle' | 'walk' | 'run' | 'back' | 'crouch' | 'jump'
  | 'attack' | 'attack2' | 'attack3' | 'attack4' | 'attack5' | 'throw' | 'hit' | 'death'
  | 'jab' | 'cross' | 'palms' | 'elbow' | 'backfist' | 'kickFront' | 'kickRound' | 'kickSide' | 'kickSweep' | 'kickFly'
  | 'hook' | 'uppercut' | 'kickCrescent' | 'kickAxe' | 'kickBack'
  | 'ready' | 'block' | 'block2' | 'block3' | 'blockLow' | 'dodge' | 'dodge2' | 'duck' | 'duck2'
  | 'look' | 'taunt' | 'bow'
  | 'swing1' | 'swing2' | 'swingSpin'
  | 'staffGuard' | 'staffSwing' | 'staffSlam' | 'staffThrust'
  | 'cleave' | 'whirl' | 'rise'
  | 'upBack' | 'upFront' | 'upSide'
  | 'talk' | 'cower';

/**
 * Data description of a character. `procedural` is the built-in placeholder.
 * `glb` is an imported file (for example from Meshy) - `clips` maps engine clip names to clip names in the file.
 */
/** Playback changes for one clip: `speed` scales time, `start` skips the first seconds (for example a long wind-up). */
export interface ClipTuning {
  speed?: number;
  start?: number;
  /** Turn of the whole model (radians, about the up axis) while this clip plays, for a clip that is made side-on. */
  yaw?: number;
}

/** Simple box prop fixed to a bone, for example a weapon in a hand. Sizes and offsets are in the bone's local space. */
export interface BoneProp {
  bone: string;
  shape?: 'box' | 'cylinder';
  size: [number, number, number];
  offset: [number, number, number];
  rotation?: [number, number, number];
  color: number;
}

export type CharacterDef =
  | { id: string; source: 'procedural'; palette: HumanoidPalette; tuning?: Partial<Record<ClipName, ClipTuning>> }
  | {
    id: string;
    source: 'glb';
    url: string;
    clips: Partial<Record<ClipName, string>>;
    scale?: number;
    /** Colour of the clothes, when a second character uses the same file. Skin, leather and white cloth keep their colour. */
    cloth?: number;
    tuning?: Partial<Record<ClipName, ClipTuning>>;
    props?: BoneProp[];
    /** Bones that turn toward a look target, from the head down (for example head, neck). The turn is shared between them. */
    lookBones?: string[];
    /** Bones for the feet on slopes and stairs (`Footing`). Without it the character plays its clips only. */
    rig?: RigBones;
  };

/**
 * Names of the bones that `Footing` and `Ragdoll` move. Each leg is thigh, shin, foot; each arm is upper arm, forearm, hand;
 * the left one comes first. The spine goes from the hips up; `crown` is the top of the head.
 */
export interface RigBones {
  hips: string;
  legs: [string, string, string][];
  spine: string[];
  arms: [string, string, string][];
  neck: string;
  crown: string;
}

export interface CharacterTemplate {
  def: CharacterDef;
  clips: Partial<Record<ClipName, THREE.AnimationClip>>;
  /** Makes a new independent instance (own skeleton, shared geometry and materials). */
  instantiate(): THREE.Object3D;
}

/** Radius of the space of a person in any pose, as a part of its height: a body that falls goes away from its place. */
const REACH = 1.4;

const closedLoops = new WeakMap<THREE.AnimationClip, THREE.AnimationClip>();

/** The clip without a jump at its end, made one time for all instances. Not for a clip that travels: clean its root motion first. */
function closedLoop(clip: THREE.AnimationClip): THREE.AnimationClip {
  let closed = closedLoops.get(clip);
  if (!closed) closedLoops.set(clip, closed = closeLoop(clip));
  return closed;
}

const files = new Map<string, Promise<GLTF>>();

/** Runtime files are meshopt-compressed by `npm run assets`. Characters with the same file share its geometry and textures. */
function loadFile(url: string): Promise<GLTF> {
  let file = files.get(url);
  if (!file) {
    file = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
    // After an error a next call tries again.
    file.catch(() => files.delete(url));
    files.set(url, file);
  }
  return file;
}

let proceduralClips: Record<string, THREE.AnimationClip> | undefined;

/** Loads a character once. Instances are cheap copies. */
export async function loadCharacter(def: CharacterDef): Promise<CharacterTemplate> {
  if (def.source === 'procedural') {
    proceduralClips ??= createHumanoidClips();
    return { def, clips: proceduralClips, instantiate: () => createHumanoid(def.palette) };
  }
  const gltf = await loadFile(def.url);
  const clips: Partial<Record<ClipName, THREE.AnimationClip>> = {};
  for (const [name, source] of Object.entries(def.clips) as [ClipName, string][]) {
    const clip = gltf.animations.find((a) => a.name === source);
    const known = gltf.animations.map((a) => a.name).join(', ');
    if (!clip) throw new Error(`Character ${def.id}: clip "${source}" not found. File has: ${known}`);
    clips[name] = clip;
  }
  gltf.scene.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  if (def.scale) gltf.scene.scale.setScalar(def.scale);
  const reach = new THREE.Box3().setFromObject(gltf.scene, true).max.y * REACH;
  const propMaterials = new Map<number, THREE.MeshStandardMaterial>();
  const dyed = def.cloth === undefined ? undefined : dye(gltf.scene, def.cloth);
  const instantiate = (): THREE.Object3D => {
    const root = cloneSkinned(gltf.scene);
    if (dyed) root.traverse((o) => ((o as THREE.SkinnedMesh).isSkinnedMesh && ((o as THREE.SkinnedMesh).material = dyed)));
    setReach(root, reach);
    for (const prop of def.props ?? []) attachProp(root, prop, propMaterials, def.id);
    return root;
  };
  return { def, clips, instantiate };
}

/** Mean brightness (linear) of the blue and green cloth in the colour textures of the models. */
const CLOTH_BRIGHTNESS = 0.032;

/** The material of a model with its blue and green cloth in another colour. Folds and worn places of the cloth stay. */
function dye(scene: THREE.Object3D, cloth: number): THREE.Material | undefined {
  let source: THREE.MeshStandardMaterial | undefined;
  scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) source ??= (o as THREE.SkinnedMesh).material as THREE.MeshStandardMaterial;
  });
  if (!source?.map) return undefined;
  const { map, normalMap, normalScale, roughnessMap, metalnessMap, roughness, metalness, side } = source;
  const material = new THREE.MeshStandardNodeMaterial({
    map, normalMap, normalScale, roughnessMap, metalnessMap, roughness, metalness, side,
  });
  const own = texture(map).rgb;
  const cold = max(own.g, own.b);
  const share = smoothstep(0.12, 0.3, cold.sub(own.r).div(cold.add(0.002)));
  material.colorNode = mix(own, color(cloth).mul(luminance(own).div(CLOTH_BRIGHTNESS)), share);
  return material;
}

/**
 * Sets the space that the body can fill in any pose: a sphere around the middle of the standing person. The bounds of the geometry
 * are those of the rest pose, and without bounds each person would be drawn for each view, also behind the camera.
 */
function setReach(root: THREE.Object3D, reach: number): void {
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, reach / REACH / 2, 0), reach)
      .applyMatrix4(new THREE.Matrix4().copy(mesh.matrixWorld).invert());
  });
}

function attachProp(root: THREE.Object3D, prop: BoneProp, materials: Map<number, THREE.MeshStandardMaterial>, id: string): void {
  const bone = root.getObjectByName(prop.bone) ?? root.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(prop.bone));
  if (!bone) throw new Error(`Character ${id}: bone "${prop.bone}" for a prop not found`);
  let material = materials.get(prop.color);
  if (!material) {
    material = new THREE.MeshStandardMaterial({ color: prop.color, roughness: 0.8 });
    materials.set(prop.color, material);
  }
  const geometry = prop.shape === 'cylinder'
    ? new THREE.CylinderGeometry(prop.size[0] / 2, prop.size[2] / 2, prop.size[1], 10)
    : new THREE.BoxGeometry(...prop.size);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...prop.offset);
  if (prop.rotation) mesh.rotation.set(...prop.rotation);
  // The bone can have a scale from the source file; the prop sizes are given in metres.
  const worldScale = bone.getWorldScale(new THREE.Vector3());
  mesh.scale.set(1 / worldScale.x, 1 / worldScale.y, 1 / worldScale.z);
  mesh.position.multiply(mesh.scale);
  mesh.castShadow = true;
  bone.add(mesh);
}

/** Time from a strike to the largest bend of the back, in seconds. */
const FLINCH_PEAK = 0.085;
const MAX_LOOK_YAW = 1.1;
const MAX_LOOK_PITCH = 0.45;
const UP = new THREE.Vector3(0, 1, 0);
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();

/**
 * Ground speed that a walk or run clip is made for, in metres per second.
 * A foot that stands on the ground moves against the travel relative to the body, with the locomotion speed.
 * Play the clip with `simulation speed / this value` to stop foot sliding. Returns 0 when no foot bone is found.
 */
export function measureGroundSpeed(template: CharacterTemplate, clipName: ClipName, footBones: string[]): number {
  const clip = template.clips[clipName];
  if (!clip) return 0;
  const root = template.instantiate();
  const feet = footBones.map((n) => root.getObjectByName(n) ?? root.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(n)));
  if (feet.some((f) => !f)) return 0;
  const mixer = new THREE.AnimationMixer(root);
  const action = mixer.clipAction(clip);
  action.play();
  const steps = 60;
  const dt = clip.duration / steps;
  const pos = new THREE.Vector3();
  const samples = feet.map(() => [] as { x: number; y: number; z: number }[]);
  for (let i = 0; i <= steps; i++) {
    action.time = Math.min(i * dt, clip.duration - 1e-4);
    mixer.update(0);
    root.updateMatrixWorld(true);
    feet.forEach((foot, f) => {
      foot!.getWorldPosition(pos);
      samples[f]!.push({ x: pos.x, y: pos.y, z: pos.z });
    });
  }
  let sum = 0;
  let count = 0;
  for (const track of samples) {
    const minY = Math.min(...track.map((s) => s.y));
    const maxY = Math.max(...track.map((s) => s.y));
    const stance = minY + (maxY - minY) * 0.2;
    for (let i = 1; i < track.length; i++) {
      const a = track[i - 1]!;
      const b = track[i]!;
      // Stance phase: the foot is low and moves against the direction of travel (any direction: forward, back, side).
      if (a.y > stance || b.y > stance) continue;
      sum += Math.hypot(a.x - b.x, a.z - b.z) / dt;
      count++;
    }
  }
  mixer.stopAllAction();
  return count > 0 ? Math.round((sum / count) * 100) / 100 : 0;
}

export const ONE_SHOT: ReadonlySet<ClipName> = new Set([
  'attack', 'attack2', 'attack3', 'attack4', 'attack5', 'throw', 'jump', 'hit', 'death', 'block', 'block2', 'block3', 'blockLow',
  'dodge', 'dodge2', 'duck', 'duck2', 'taunt', 'bow', 'upBack', 'upFront', 'upSide',
]);

/** Plays named clips on one character instance. Each change of the clip is smooth, also in the middle of an earlier one. */
export class Animator {
  readonly root: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly blend: PoseBlend;
  private readonly actions = new Map<ClipName, THREE.AnimationAction>();
  private current: ClipName | undefined;
  private readonly tuning: Partial<Record<ClipName, ClipTuning>>;
  private readonly lookBones: THREE.Object3D[] = [];
  private readonly lookTarget = new THREE.Vector3();
  private lookWanted = 0;
  private yawNow = 0;
  private lookWeight = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  private readonly footing: Footing | undefined;
  /**
   * Bones that `Footing` turns, with the value that the mixer gave them. The mixer writes a bone only when the value of
   * the clip changes, so a turn on top of the clip must be taken back before the next mixer update.
   */
  private readonly touched: { bone: THREE.Object3D; q: THREE.Quaternion }[] = [];
  private hips: THREE.Object3D | undefined;
  private readonly spine: THREE.Object3D[] = [];
  /** Bend of the back from a strike: axis in the world, largest angle, time since the strike, and time in which nothing moves. */
  private readonly flinchAxis = new THREE.Vector3(1, 0, 0);
  private flinchBend = 0;
  private flinchTime = 0;
  private held = 0;
  private readonly hipsPos = new THREE.Vector3();
  /** Speed of the walk and run clips against their normal speed: lower on a way uphill. */
  pace = 1;
  /** Speed of all clips against their normal speed, for example of an enemy that rages. */
  rate = 1;

  constructor(template: CharacterTemplate) {
    this.root = template.instantiate();
    const rig = template.def.source === 'glb' ? template.def.rig : undefined;
    if (rig) {
      const bone = (name: string): THREE.Object3D => findBone(this.root, name);
      const legs = rig.legs.map(([thigh, shin, foot]) => ({ thigh: bone(thigh), shin: bone(shin), foot: bone(foot) }));
      // The model is in its rest pose here.
      this.hips = bone(rig.hips);
      this.spine.push(...rig.spine.map(bone));
      this.footing = new Footing(this.root, this.hips, legs, this.spine);
      this.hipsPos.copy(this.hips.position);
      for (const b of [this.hips, ...this.spine, ...legs.flatMap((l) => [l.thigh, l.shin, l.foot])]) {
        this.touched.push({ bone: b, q: b.quaternion.clone() });
      }
    }
    this.mixer = new THREE.AnimationMixer(this.root);
    this.blend = new PoseBlend(animatedObjects(this.root, Object.values(template.clips)));
    this.tuning = template.def.tuning ?? {};
    const lookNames = template.def.source === 'glb' ? (template.def.lookBones ?? []) : [];
    for (const name of lookNames) {
      const bone = this.root.getObjectByName(name) ?? this.root.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(name));
      if (!bone) throw new Error(`Character ${template.def.id}: look bone "${name}" not found`);
      this.lookBones.push(bone);
    }
    for (const [name, clip] of Object.entries(template.clips) as [ClipName, THREE.AnimationClip][]) {
      const action = this.mixer.clipAction(ONE_SHOT.has(name) ? clip : closedLoop(clip));
      if (ONE_SHOT.has(name)) {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      action.setEffectiveTimeScale(this.tuning[name]?.speed ?? 1);
      this.actions.set(name, action);
    }
  }

  get clip(): ClipName | undefined {
    return this.current;
  }

  has(name: ClipName): boolean {
    return this.actions.has(name);
  }

  /** True when the active clip is a one-shot clip that came to its end. */
  get finished(): boolean {
    const action = this.current ? this.actions.get(this.current) : undefined;
    return action !== undefined && action.loop === THREE.LoopOnce && action.time >= action.getClip().duration - 0.02;
  }

  /** Starts a clip. A clip that is already active continues, except if `restart` is set. */
  play(name: ClipName, fade = 0.15, restart = false): void {
    const next = this.actions.get(name);
    if (!next || (this.current === name && !restart)) return;
    const prev = this.current ? this.actions.get(this.current) : undefined;
    next.reset();
    next.setEffectiveTimeScale(this.tuning[name]?.speed ?? 1);
    next.time = this.tuning[name]?.start ?? 0;
    next.play();
    // The first clip gives its turn at once; later clips turn the model smoothly.
    if (!prev) this.yawNow = this.tuning[name]?.yaw ?? 0;
    if (prev && prev !== next) prev.stop();
    // Not a cross-fade of the mixer: a third clip in the middle of a fade, or a clip that starts again, would jump.
    if (prev) this.blend.start(fade);
    this.current = name;
  }

  /**
   * A strike takes the back along with it: it bends by `bend` radians toward (`x`, `z`) in the world and comes back.
   * For `hold` seconds after the strike the body stands still.
   */
  flinch(x: number, z: number, bend: number, hold = 0): void {
    this.held = hold;
    if (Math.hypot(x, z) < 1e-4) return;
    this.flinchAxis.set(z, 0, -x).normalize();
    this.flinchBend = bend;
    this.flinchTime = 0;
  }

  /**
   * Starts a clip from the pose that the bones have now, whoever wrote it (`Ragdoll`). In `update` the body goes from this pose
   * into the clip in `seconds`.
   */
  playFromPose(name: ClipName, seconds: number): void {
    this.blend.capture();
    this.play(name, 0, true);
    // The caller puts the model where the pose is: no turn of the last clip on top of it.
    this.yawNow = this.tuning[name]?.yaw ?? 0;
    // The pose has the turn of the head already; a bend of the back from before the fall is over.
    this.lookWeight = 0;
    this.flinchBend = 0;
    this.held = 0;
    this.blend.start(seconds);
  }

  /** Turn of the model for the active clip (`ClipTuning.yaw`), smoothed. Add it to the yaw of the character. */
  get yaw(): number {
    return this.yawNow;
  }

  update(seconds: number): void {
    const dt = Math.max(0, seconds - this.held);
    this.held = Math.max(0, this.held - seconds);
    const wanted = this.current ? (this.tuning[this.current]?.yaw ?? 0) : 0;
    this.yawNow += (wanted - this.yawNow) * Math.min(1, dt * 10);
    this.blend.restore();
    this.mixer.update(dt * this.rate * (this.current === 'walk' || this.current === 'run' ? this.pace : 1));
    this.blend.apply(dt);
    if (this.flinchBend !== 0) {
      this.flinchTime += dt;
      const t = this.flinchTime / FLINCH_PEAK;
      // Out quickly, back slowly; it starts and ends without a jump.
      const k = t * t * Math.exp(2 - 2 * t);
      if (t > 7) this.flinchBend = 0;
      this.root.updateMatrixWorld(true);
      bendChain(this.spine, this.flinchAxis, this.flinchBend * k);
    }
    for (const t of this.touched) t.q.copy(t.bone.quaternion);
    if (this.hips) this.hipsPos.copy(this.hips.position);
    this.applyLook(dt);
  }

  /** Puts the feet on the ground below them. Call it after `update`, with the root at its place of this frame. */
  stand(input: FootingInput): void {
    if (!this.footing) return;
    // Start from the pose of the mixer, so that two calls in one frame do not add up.
    for (const t of this.touched) t.bone.quaternion.copy(t.q);
    this.hips?.position.copy(this.hipsPos);
    this.footing.apply(input);
  }

  /** Point in world space that the head turns to, or `null` to follow the clip only. */
  lookAt(target: { x: number; y: number; z: number } | null): void {
    this.lookWanted = target ? 1 : 0;
    if (target) this.lookTarget.set(target.x, target.y, target.z);
  }

  /**
   * Procedural head turn on top of the clip: yaw and pitch toward the target, limited to a natural range,
   * blended in and out, and shared between the look bones.
   */
  private applyLook(dt: number): void {
    if (this.lookBones.length === 0) return;
    this.lookWeight += (this.lookWanted - this.lookWeight) * Math.min(1, dt * 6);
    if (this.lookWeight < 0.01) return;
    this.root.updateMatrixWorld(true);
    const head = this.lookBones[0]!;
    const headPos = head.getWorldPosition(_v1);
    const toTarget = _v2.copy(this.lookTarget).sub(headPos);
    // Angles relative to where the body faces (root +Z).
    const facing = this.root.getWorldQuaternion(_q1);
    const local = toTarget.applyQuaternion(_q2.copy(facing).invert());
    const yaw = THREE.MathUtils.clamp(Math.atan2(local.x, local.z), -MAX_LOOK_YAW, MAX_LOOK_YAW);
    const pitch = THREE.MathUtils.clamp(Math.atan2(local.y, Math.hypot(local.x, local.z)), -MAX_LOOK_PITCH, MAX_LOOK_PITCH);
    const k = Math.min(1, dt * 8);
    this.lookYaw += (yaw - this.lookYaw) * k;
    this.lookPitch += (pitch - this.lookPitch) * k;
    const share = this.lookWeight / this.lookBones.length;
    // World-space turn: yaw about the up axis, pitch about the body's right axis.
    const right = _v1.set(1, 0, 0).applyQuaternion(facing);
    const turn = _q2.setFromAxisAngle(UP, this.lookYaw * share).multiply(_q3.setFromAxisAngle(right, -this.lookPitch * share));
    // Apply from the lowest bone up, so that each bone adds its share.
    for (let i = this.lookBones.length - 1; i >= 0; i--) {
      const bone = this.lookBones[i]!;
      const parentWorld = bone.parent!.getWorldQuaternion(_q1);
      const world = _q3.copy(parentWorld).multiply(bone.quaternion);
      world.premultiply(turn);
      bone.quaternion.copy(parentWorld.invert().multiply(world));
      bone.updateMatrixWorld(true);
    }
  }

  /** Shows one exact moment of a clip. Used by the asset viewer and visual tests. */
  freeze(name: ClipName, seconds: number): void {
    this.mixer.stopAllAction();
    const action = this.actions.get(name);
    if (!action) return;
    action.reset().play();
    action.time = Math.min(seconds, action.getClip().duration);
    this.mixer.update(0);
    this.current = name;
  }

  duration(name: ClipName): number {
    return this.actions.get(name)?.getClip().duration ?? 0;
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
  }
}
