import * as THREE from 'three/webgpu';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { createHumanoid, createHumanoidClips } from './humanoid.ts';
import type { HumanoidPalette } from './humanoid.ts';

/** Clip names that game code can ask for. Each character maps them to its own clips. */
export type ClipName = 'idle' | 'walk' | 'run' | 'attack' | 'hit' | 'death';

/**
 * Data description of a character. `procedural` is the built-in placeholder.
 * `glb` is an imported file (for example from Meshy) - `clips` maps engine clip names to clip names in the file.
 */
/** Playback changes for one clip: `speed` scales time, `start` skips the first seconds (for example a long wind-up). */
export interface ClipTuning {
  speed?: number;
  start?: number;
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
    tuning?: Partial<Record<ClipName, ClipTuning>>;
    props?: BoneProp[];
  };

export interface CharacterTemplate {
  def: CharacterDef;
  clips: Partial<Record<ClipName, THREE.AnimationClip>>;
  /** Makes a new independent instance (own skeleton, shared geometry and materials). */
  instantiate(): THREE.Object3D;
}

let proceduralClips: Record<string, THREE.AnimationClip> | undefined;

/** Loads a character once. Instances are cheap copies. */
export async function loadCharacter(def: CharacterDef): Promise<CharacterTemplate> {
  if (def.source === 'procedural') {
    proceduralClips ??= createHumanoidClips();
    return { def, clips: proceduralClips, instantiate: () => createHumanoid(def.palette) };
  }
  // Runtime files are meshopt-compressed by `npm run assets`.
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(def.url);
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
    o.frustumCulled = false;
  });
  if (def.scale) gltf.scene.scale.setScalar(def.scale);
  const propMaterials = new Map<number, THREE.MeshStandardMaterial>();
  const instantiate = (): THREE.Object3D => {
    const root = cloneSkinned(gltf.scene);
    for (const prop of def.props ?? []) attachProp(root, prop, propMaterials, def.id);
    return root;
  };
  return { def, clips, instantiate };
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

const ONE_SHOT: ReadonlySet<ClipName> = new Set(['attack', 'hit', 'death']);

/** Plays named clips on one character instance, with cross-fades. */
export class Animator {
  readonly root: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<ClipName, THREE.AnimationAction>();
  private current: ClipName | undefined;
  private readonly tuning: Partial<Record<ClipName, ClipTuning>>;

  constructor(template: CharacterTemplate) {
    this.root = template.instantiate();
    this.mixer = new THREE.AnimationMixer(this.root);
    this.tuning = template.def.tuning ?? {};
    for (const [name, clip] of Object.entries(template.clips) as [ClipName, THREE.AnimationClip][]) {
      const action = this.mixer.clipAction(clip);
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

  /** Starts a clip. A clip that is already active continues, except if `restart` is set. */
  play(name: ClipName, fade = 0.15, restart = false): void {
    const next = this.actions.get(name);
    if (!next || (this.current === name && !restart)) return;
    const prev = this.current ? this.actions.get(this.current) : undefined;
    next.reset();
    next.setEffectiveTimeScale(this.tuning[name]?.speed ?? 1);
    next.time = this.tuning[name]?.start ?? 0;
    next.play();
    if (prev && prev !== next && fade > 0) next.crossFadeFrom(prev, fade, false);
    else if (prev && prev !== next) prev.stop();
    this.current = name;
  }

  update(dt: number): void {
    this.mixer.update(dt);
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
