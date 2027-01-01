/**
 * Asset build: raw GLB files (`assets-raw/`, not in git) -> optimised runtime files (`public/`).
 * Steps: remove unused data, resample animation keys, resize + WebP textures, quantise + meshopt compression.
 * Skinned meshes are never simplified, joined or flattened - that breaks the rig.
 * Usage: `npm run assets` (all entries) or `npm run assets -- guard`. Prints one JSON object.
 */
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Logger, NodeIO } from '@gltf-transform/core';
import type { Document, Node } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { dedup, mergeDocuments, meshopt, prune, resample, textureCompress } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { CMU_SKELETON, parseBvh, retarget } from './mocap.ts';
import type { Bvh, MotionOptions, Rig } from './mocap.ts';
import { islandMask, surfaceMaps } from './surface.ts';
import type { SurfaceOptions } from './surface.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Folder of the unpacked BVH files, below `assets-raw/`. Source and license: CREDITS.md. */
const ACCAD = 'accad/male2/Male2_';
/** Clips from motion capture: the file and the part of it that the game plays. The clip has the name of the entry. */
const MOCAP = {
  Mocap_Side_Kick: { file: 'G3_SidekickLeadingRight', from: 0.2, to: 1.7, aim: { joint: 'RightFoot', time: 0.5 } },
  Mocap_Push_Kick: { file: 'G18_PushKickRight', from: 0, to: 1.6, aim: { joint: 'RightFoot', time: 0.9 }, shift: -0.35 },
  Mocap_Backfist: { file: 'E11_BackfistLeft', from: 0.3, to: 1.3, aim: { joint: 'LeftHand', time: 0.3 } },
  Mocap_Block: { file: 'E17_BlockMiddleHigh', from: 0.3, to: 1.7, turn: 50 },
  Mocap_Dodge: { file: 'E19_DodgeLeft', from: 0.4, to: 1.9, turn: 50 },
  Mocap_Block_Left: { file: 'E11_BlockLeftHigh', from: 0.3, to: 1.6, turn: 50 },
  Mocap_Block_Right: { file: 'E13_BlockRightHigh', from: 0.1, to: 1.4, turn: 50 },
  Mocap_Block_Low: { file: 'E18_BlockMiddleLow', from: 0.3, to: 1.6, turn: 50 },
  Mocap_Dodge_Right: { file: 'E20_DodgeRight', from: 0.4, to: 1.9, turn: 50 },
  Mocap_Duck: { file: 'E21_DuckLeft', from: 0.4, to: 1.9, turn: 50 },
  Mocap_Duck_Right: { file: 'E22_DuckRight', from: 0.4, to: 1.9, turn: 50 },
  Mocap_Hook: { file: 'E5_HookLeft', from: 0.3, to: 1.5, aim: { joint: 'LeftHand', time: 0.63 } },
  Mocap_Uppercut: { file: 'E8_UppercutRight', from: 0.1, to: 1.3, aim: { joint: 'RightHand', time: 0.5 } },
  Mocap_Crescent: { file: 'G13_CrescentRight', from: 0.1, to: 1.8, aim: { joint: 'RightFoot', time: 0.97 } },
  Mocap_Axe_Kick: { file: 'G6_AxeKick', from: 0.9, to: 2.7, aim: { joint: 'RightFoot', time: 1.03 }, shift: -0.3 },
  Mocap_Back_Kick: { file: 'G4_SpinningBackKick', from: 0.3, to: 2.1, aim: { joint: 'LeftFoot', time: 0.9 } },
  Mocap_Look_Around: { file: 'A4_LookAround', from: 1, to: 7, loop: 0.6 },
  Mocap_Taunt: { file: 'D11_ReadyToTaunt1ToReady', from: 0.8, to: 4, turn: 50 },
  Mocap_Taunt_2: { file: 'D12_ReadyToTaunt1ToReady', from: 0.8, to: 4, turn: 50 },
  Mocap_Victory: { file: 'D9_Victory1', from: 0.3, to: 4.3 },
  Mocap_Bow: { file: 'D7_WalkToBow', from: 2.9, to: 5.9 },
  Mocap_Footwork: { file: 'E8_Bounce', from: 3.7, to: 5.75, loop: 0.35, turn: 50 },
  Mocap_Front_Kick: { file: 'G2_FrontKick', from: 0.3, to: 1.25, aim: { joint: 'RightFoot', time: 0.43 } },
  Mocap_Roundhouse: { file: 'G9_RoundhouseRight', from: 0, to: 1.15, aim: { joint: 'RightFoot', time: 0.43 } },
  // A low kick out of a long form, with the hands on the ground. The turn on the standing foot makes a sweep of it.
  Mocap_Sweep: {
    file: 'Extended_3', from: 22.8, to: 24, aim: { joint: 'LeftFoot', time: 0.3 }, shift: -0.25,
    spin: { joint: 'RightFoot', from: 0, to: 0.95, degrees: -360 },
  },
  // Get up from the ground. These files are from CMU (`cmu`).
  Mocap_Up_Back: { file: '140_08', from: 2, to: 5.1, toEnd: true, cmu: true },
  Mocap_Up_Front: { file: '139_16', from: 1.4, to: 3.7, toEnd: true, cmu: true },
  Mocap_Up_Side: { file: '139_18', from: 2, to: 4.7, toEnd: true, cmu: true },
} satisfies Record<string, MotionOptions & { file: string; cmu?: boolean }>;

/** Get up from the back, the front and the side: for all fighters that a leg sweep throws down. */
const UP = ['Mocap_Up_Back', 'Mocap_Up_Front', 'Mocap_Up_Side'] as const;

interface AssetEntry {
  /** Path below `assets-raw/`. */
  source: string;
  /** Path below `public/`. */
  target: string;
  /** Longest texture side in pixels. */
  textureSize: number;
  textureQuality: number;
  /** More raw files with the same rig (paths below `assets-raw/`). Only their animation clips go into the target. */
  extraClips?: string[];
  /**
   * Raw files of a different character with the same bones. Their clips are fitted to this rig: each bone keeps its own
   * length, the hips move in proportion to the height of the hips. This saves the price of the clips for a new character.
   */
  borrowedClips?: string[];
  /** Clips that the game uses. All other clips of the raw files are left out. */
  clips?: string[];
  /** Clips whose body moves away from the character: the way over the ground is taken out (the simulation moves the character). */
  inPlace?: string[];
  /** Clips that start beside the character: they are moved so that the first pose is at its place. */
  fromRoot?: string[];
  /** Clips from motion capture (`MOCAP`), fitted to this rig. */
  mocap?: (keyof typeof MOCAP)[];
  /** Makes normal, roughness and metalness maps from the colour texture (`surface.ts`). */
  surface?: SurfaceOptions;
}

/** Trees, the paper lantern and the far pagoda have no maps: their leaves and flat colours have no relief to show. */
const STONE: SurfaceOptions = { outfit: 'stone', relief: 1.2, grain: 1.2 };
const WOOD: SurfaceOptions = { outfit: 'wood' };

/** Static prop generated by `npm run meshy -- prop --name <name>`. */
function prop(name: string, textureSize: number, surface?: SurfaceOptions): AssetEntry {
  return { source: `meshy/props/${name}/model.glb`, target: `props/${name}.glb`, textureSize, textureQuality: 80, surface };
}

/** Peaceful person: two clips of its own; run, hit, fall and crouch come from the guard and the first hero model. */
function villager(name: string, own: string[]): AssetEntry {
  return {
    source: `meshy/${name}/anim.glb`, target: `characters/${name}.glb`, textureSize: 1024, textureQuality: 82,
    surface: { outfit: 'cloth' }, borrowedClips: ['meshy/guard/anim.glb', 'meshy/hero/anim.glb'],
    clips: [...own, 'Idle', 'Run_02', 'Hit_Reaction', 'dying_backwards', 'Cautious_Crouch_Walk_Forward'],
    inPlace: ['Hit_Reaction', 'Cautious_Crouch_Walk_Forward'], mocap: ['Mocap_Bow'],
  };
}

/** One line per runtime asset. Add new Meshy characters here. */
export const ASSETS: Record<string, AssetEntry> = {
  guard: {
    source: 'meshy/guard/anim.glb', target: 'characters/guard.glb', textureSize: 1024, textureQuality: 82, surface: { outfit: 'cloth' },
    extraClips: ['meshy/guard-moves/anim.glb'], inPlace: ['Hit_Reaction'],
    mocap: ['Mocap_Look_Around', 'Mocap_Victory', 'Mocap_Push_Kick', 'Mocap_Footwork', 'Mocap_Taunt', ...UP],
    // The recruit (fists) and the swordsman have the same model.
    borrowedClips: ['meshy/brawler/anim.glb', 'meshy/hero/anim.glb'],
    clips: ['Idle', 'Casual_Walk', 'Run_02', 'Attack', 'Hit_Reaction', 'dying_backwards', 'Reaping_Swing',
      'Left_Hook_from_Guard', 'Right_Uppercut_from_Guard', 'Combat_Stance', 'Right_Hand_Sword_Slash'],
  },
  ninja: {
    source: 'meshy/ninja/anim.glb', target: 'characters/ninja.glb', textureSize: 1024, textureQuality: 82, surface: { outfit: 'cloth' },
    inPlace: ['Sneaky_Walk', 'Roundhouse_Kick'],
    mocap: ['Mocap_Dodge', 'Mocap_Dodge_Right', 'Mocap_Duck', 'Mocap_Duck_Right', 'Mocap_Back_Kick', 'Mocap_Look_Around', 'Mocap_Taunt_2',
      ...UP],
  },
  brute: {
    source: 'meshy/brute/anim.glb', target: 'characters/brute.glb', textureSize: 1024, textureQuality: 82,
    surface: { outfit: 'cloth' }, fromRoot: ['Knock_Down'], mocap: ['Mocap_Look_Around', 'Mocap_Victory'],
  },
  brawler: {
    source: 'meshy/brawler/anim.glb', target: 'characters/brawler.glb', textureSize: 1024, textureQuality: 82, surface: { outfit: 'cloth' },
    mocap: ['Mocap_Push_Kick', 'Mocap_Block', 'Mocap_Footwork', 'Mocap_Block_Left', 'Mocap_Block_Right', 'Mocap_Block_Low',
      'Mocap_Axe_Kick', 'Mocap_Look_Around', 'Mocap_Taunt', ...UP],
    // The chainman (nunchaku) has the same model.
    borrowedClips: ['meshy/hero-nunchaku/anim.glb'],
    clips: ['Combat_Stance', 'Walk_Fight_Forward', 'Run_02', 'Left_Hook_from_Guard', 'Right_Uppercut_from_Guard', 'Face_Punch_Reaction_1',
      'Knock_Down_1', 'Double_Combo_Attack', 'Triple_Combo_Attack'],
    inPlace: ['Double_Combo_Attack', 'Triple_Combo_Attack'],
  },
  archer: {
    source: 'meshy/archer/anim.glb', target: 'characters/archer.glb', textureSize: 1024, textureQuality: 82, surface: { outfit: 'cloth' },
    mocap: [...UP],
  },
  /** The cloth is cut apart by `tools/hero_coat.py`. */
  hero: {
    source: 'meshy/hero-elder/rig-coat.glb', target: 'characters/hero.glb', textureSize: 1024, textureQuality: 86,
    surface: { outfit: 'cloth' },
    mocap: ['Mocap_Side_Kick', 'Mocap_Backfist', 'Mocap_Footwork', 'Mocap_Hook', 'Mocap_Uppercut', 'Mocap_Crescent', 'Mocap_Axe_Kick',
      'Mocap_Back_Kick', 'Mocap_Block', 'Mocap_Front_Kick', 'Mocap_Roundhouse', 'Mocap_Sweep'],
    borrowedClips: ['meshy/hero/anim.glb', 'meshy/hero-moves/anim.glb', 'meshy/hero-kungfu/anim.glb', 'meshy/hero-nunchaku/anim.glb',
      'meshy/hero-staff/anim.glb'],
    clips: [
      'Combat_Stance', 'Run_02', 'BackRight_Run', 'Cautious_Crouch_Walk_Forward', 'Regular_Jump', 'Right_Hand_Sword_Slash',
      'Charged_Slash', 'Charged_Upward_Slash', 'Weapon_Combo_2', 'Hit_Reaction', 'dying_backwards',
      'Left_Jab_from_Guard', 'Right_Jab_from_Guard', 'Elbow_Strike', 'Punch_Forward_with_Both_Fists',
      'Lunge_Spin_Kick', 'Kung_Fu_Punch',
      'Double_Blade_Spin', 'Double_Combo_Attack', 'Triple_Combo_Attack',
      'Reaping_Swing', 'Heavy_Hammer_Swing', 'Two_Handed_Parry', 'Thrust_Slash',
      'Attack', 'Axe_Spin_Attack', 'Weapon_Combo',
    ],
  },
  /** Made by `tools/mpfb/hero_hand.py` with all its maps. */
  'hero-hand': { source: 'mpfb/hero-hand.glb', target: 'characters/hero-hand.glb', textureSize: 1024, textureQuality: 88 },
  shogun: {
    source: 'meshy/shogun/anim.glb', target: 'characters/shogun.glb', textureSize: 1024, textureQuality: 86,
    surface: { outfit: 'armour', relief: 0.8 },
    borrowedClips: ['meshy/brute/anim.glb', 'meshy/hero-moves/anim.glb'],
    clips: [
      'Axe_Breathe_and_Look_Around', 'Charged_Ground_Slam', 'Standard_Forward_Charge', 'Slow_Orc_Walk', 'Run_02',
      'Hit_Reaction_to_Waist', 'Knock_Down', 'Charged_Slash',
    ],
    inPlace: ['Standard_Forward_Charge'], fromRoot: ['Knock_Down'],
  },
  // The three villagers have the hands of MPFB2 (`tools/mpfb/hands.py`).
  // The own clips of the woman and the elder come from their Meshy files; the worker has only borrowed clips.
  'villager-woman': {
    ...villager('villager-woman', ['Walking_Woman', 'Talk_Passionately']), source: 'mpfb/woman-hands.glb',
    borrowedClips: ['meshy/guard/anim.glb', 'meshy/hero/anim.glb', 'meshy/villager-woman/anim.glb'],
  },
  'villager-elder': {
    ...villager('villager-elder', ['Casual_Walk', 'Talk_with_Hands_Open']), source: 'mpfb/elder-hands.glb',
    borrowedClips: ['meshy/guard/anim.glb', 'meshy/hero/anim.glb', 'meshy/villager-elder/anim.glb'],
  },
  // The first farmer model looked like a boy; only its wave is in use.
  'villager-worker': {
    ...villager('villager-worker', ['Casual_Walk', 'Wave_for_Help_3']), source: 'mpfb/worker-hands.glb',
    borrowedClips: ['meshy/guard/anim.glb', 'meshy/hero/anim.glb', 'meshy/villager-farmer/anim.glb'],
  },
  'stone-lantern': prop('stone-lantern', 1024, STONE),
  barrel: prop('barrel', 512, WOOD),
  'training-dummy': prop('training-dummy', 1024, WOOD),
  crate: prop('crate', 512, WOOD),
  'maple-tree': prop('maple-tree', 1024),
  'pine-tree': prop('pine-tree', 1024),
  'rock-large': prop('rock-large', 1024, STONE),
  'rock-cluster': prop('rock-cluster', 512, STONE),
  'stone-blocks': prop('stone-blocks', 1024, STONE),
  'paper-lantern': prop('paper-lantern', 512),
  pagoda: prop('pagoda', 1024),
  'guardian-statue': prop('guardian-statue', 1024, STONE),
  'statue-swordsman': prop('statue-swordsman', 1024, STONE),
  'statue-dragon': prop('statue-dragon', 1024, STONE),
  'statue-crane': prop('statue-crane', 512, { outfit: 'bronze' }),
  'statue-fox': prop('statue-fox', 512, STONE),
  'statue-monk': prop('statue-monk', 1024, STONE),
  'dragon-fountain': prop('dragon-fountain', 1024, STONE),
};

const HIPS = 'mixamorig:Hips';

type Quat = [number, number, number, number];

function multiply(a: Quat, b: Quat): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

const inverse = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];

/** Height of the hips in the rest pose, and the turn of the space that their values are in (files with clips have Z up). */
function hipsFrame(doc: Document): { height: number; turn: Quat } {
  const hips = doc.getRoot().listNodes().find((node) => node.getName() === HIPS);
  if (!hips) throw new Error(`The rig has no node "${HIPS}"`);
  return { height: Math.hypot(...hips.getTranslation()), turn: (hips.getParentNode()?.getRotation() ?? [0, 0, 0, 1]) as Quat };
}

/**
 * Prepares the clips of `extra` for the rig of `doc`: the turns of the bones stay, the offsets between bones go away (each
 * rig has its own) and the path of the hips is scaled to the size of the rig.
 */
function fitClips(doc: Document, extra: Document): void {
  const own = hipsFrame(doc);
  const other = hipsFrame(extra);
  const scale = own.height / other.height;
  const turn = multiply(inverse(own.turn), other.turn);
  const known = new Set(doc.getRoot().listNodes().map((node) => node.getName()));
  const present = new Set(doc.getRoot().listAnimations().map((animation) => animation.getName()));
  for (const animation of extra.getRoot().listAnimations()) {
    if (present.has(animation.getName())) {
      animation.dispose();
      continue;
    }
    for (const channel of animation.listChannels()) {
      const name = channel.getTargetNode()?.getName() ?? '';
      const path = channel.getTargetPath();
      if (name === HIPS && (path === 'rotation' || path === 'translation')) {
        const sampler = channel.getSampler()!;
        const output = sampler.getOutput()!.clone();
        for (let i = 0; i < output.getCount(); i++) {
          const v: number[] = output.getElement(i, []);
          if (path === 'rotation') output.setElement(i, multiply(turn, [v[0]!, v[1]!, v[2]!, v[3]!]));
          else {
            const moved = multiply(multiply(turn, [v[0]! * scale, v[1]! * scale, v[2]! * scale, 0]), inverse(turn));
            output.setElement(i, moved.slice(0, 3));
          }
        }
        sampler.setOutput(output);
      } else if (path !== 'rotation' || !known.has(name)) channel.dispose();
    }
  }
}

/**
 * Copies the animation clips of `extra` into `doc`. The two files have the same rig; channels go to the node of `doc`
 * with the same name. All other content of `extra` is removed.
 */
function addClips(doc: Document, extra: Document, borrowed = false): void {
  const root = doc.getRoot();
  if (borrowed) fitClips(doc, extra);
  const own = new Map<string, Node>();
  for (const node of root.listNodes()) own.set(node.getName(), node);
  const scenes = new Set(root.listScenes());
  const animations = new Set(root.listAnimations());
  mergeDocuments(doc, extra);
  for (const animation of root.listAnimations()) {
    if (animations.has(animation)) continue;
    for (const channel of animation.listChannels()) {
      const name = channel.getTargetNode()?.getName() ?? '';
      const node = own.get(name);
      if (!node) throw new Error(`Clip "${animation.getName()}": the rig has no node "${name}"`);
      channel.setTargetNode(node);
    }
  }
  for (const scene of root.listScenes()) if (!scenes.has(scene)) scene.dispose();
  const ownNodes = new Set(own.values());
  for (const node of root.listNodes()) if (!ownNodes.has(node)) node.dispose();
  // A GLB file holds one buffer.
  const [buffer, ...others] = root.listBuffers();
  for (const accessor of root.listAccessors()) accessor.setBuffer(buffer!);
  for (const other of others) other.dispose();
}

/** The same motion with 30 pictures per second, as in the other files. */
function thirty(bvh: Bvh): Bvh {
  const step = Math.max(1, Math.round(1 / 30 / bvh.frameTime));
  return { ...bvh, frameTime: bvh.frameTime * step, frames: bvh.frames.filter((_, i) => i % step === 0) };
}

/** Adds clips from motion capture to the rig of `doc`. */
function addMocap(doc: Document, names: (keyof typeof MOCAP)[]): void {
  const root = doc.getRoot();
  const [buffer] = root.listBuffers();
  const joints = root.listSkins()[0]!.listJoints();
  const short = (node: Node): string => node.getName().replace('mixamorig:', '');
  const nodes = new Map<string, Node>();
  const visit = (node: Node): void => {
    if (joints.includes(node)) nodes.set(short(node), node);
    node.listChildren().forEach(visit);
  };
  root.listScenes().flatMap((scene) => scene.listChildren()).forEach(visit);
  const rig: Rig = {
    space: new Matrix4().fromArray(nodes.get('Hips')!.getParentNode()?.getWorldMatrix() ?? new Matrix4().toArray()),
    bones: [...nodes].map(([name, node]) => {
      const parent = node.getParentNode();
      return {
        name, parent: parent && joints.includes(parent) ? short(parent) : undefined,
        position: new Vector3(...node.getWorldTranslation()), rotation: new Quaternion(...node.getWorldRotation()),
      };
    }),
  };
  const read = (file: string) => parseBvh(readFileSync(join(ROOT, 'assets-raw', `${ACCAD}${file}.bvh`), 'latin1'));
  const standing = read('A1_Stand');
  for (const name of names) {
    const { file, cmu, ...options }: MotionOptions & { file: string; cmu?: boolean } = MOCAP[name];
    const bvh = cmu ? thirty(parseBvh(readFileSync(join(ROOT, 'assets-raw/cmu', `${file}.bvh`), 'latin1'))) : read(file);
    const motion = cmu ? retarget(bvh, bvh, rig, options, CMU_SKELETON) : retarget(bvh, standing, rig, options);
    const animation = doc.createAnimation(name);
    const input = doc.createAccessor().setType('SCALAR').setArray(new Float32Array(motion.times)).setBuffer(buffer!);
    const add = (node: Node, path: 'rotation' | 'translation', values: number[]): void => {
      const type = path === 'rotation' ? 'VEC4' : 'VEC3';
      const output = doc.createAccessor().setType(type).setArray(new Float32Array(values)).setBuffer(buffer!);
      const sampler = doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation('LINEAR');
      animation.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sampler));
    };
    for (const [bone, track] of motion.rotations) add(nodes.get(bone)!, 'rotation', track.flatMap((q) => q.toArray()));
    add(nodes.get('Hips')!, 'translation', motion.hips.flatMap((v) => v.toArray()));
  }
}

/** Moves the hips of a clip over the ground so that the clip starts at the place of the character and, with `inPlace`, stays there. */
function anchorClip(doc: Document, clip: string, inPlace: boolean): void {
  const [x, y, z, w] = hipsFrame(doc).turn;
  // Up of the world in the space of the hips values.
  const up = multiply(multiply(inverse([x, y, z, w]), [0, 1, 0, 0]), [x, y, z, w]).slice(0, 3);
  const animation = doc.getRoot().listAnimations().find((a) => a.getName() === clip);
  const channel = animation?.listChannels().find((c) => c.getTargetNode()?.getName() === HIPS && c.getTargetPath() === 'translation');
  if (!channel) throw new Error(`Clip "${clip}" has no path of the hips`);
  const output = channel.getSampler()!.getOutput()!;
  const level = (i: number): number[] => {
    const v = output.getElement(i, []);
    const height = v.reduce((sum, value, k) => sum + value * up[k]!, 0);
    return v.map((value, k) => value - height * up[k]!);
  };
  const last = output.getCount() - 1;
  const start = level(0);
  const way = level(last).map((value, k) => (inPlace ? value - start[k]! : 0));
  for (let i = 0; i <= last; i++) output.setElement(i,
    output.getElement(i, []).map((value, k) => value - start[k]! - way[k]! * (i / last)));
}

/** Adds normal and roughness maps to the material of a model. The roughness map has half the size: it has no fine detail. */
async function addSurface(doc: Document, size: number, options: SurfaceOptions): Promise<void> {
  const root = doc.getRoot();
  const [material] = root.listMaterials();
  const image = material?.getBaseColorTexture()?.getImage();
  if (!material || !image || root.listMaterials().length !== 1) throw new Error('Surface maps need one material with a colour texture');
  const mask = new Uint8Array(size * size);
  for (const primitive of root.listMeshes().flatMap((mesh) => mesh.listPrimitives())) {
    const uv = primitive.getAttribute('TEXCOORD_0')!;
    const corners = primitive.getIndices()?.getArray() ?? Uint32Array.from({ length: uv.getCount() }, (_, i) => i);
    islandMask(uv.getArray()!, corners, size).forEach((v, i) => (mask[i]! |= v));
  }
  const rgb = await sharp(image).removeAlpha().resize(size, size).raw().toBuffer();
  const maps = surfaceMaps(rgb, mask, size, options);
  const raw = { raw: { width: size, height: size, channels: 3 as const } };
  const add = async (name: string, pixels: Uint8Array, side: number, quality: number) => doc.createTexture(name).setMimeType('image/webp')
    .setImage(await sharp(pixels, raw).resize(side, side).webp({ quality }).toBuffer());
  doc.createExtension(EXTTextureWebP).setRequired(true);
  material.setNormalTexture(await add('normal', maps.normal, size, 82))
    .setMetallicRoughnessTexture(await add('surface', maps.surface, size / 2, 80))
    .setRoughnessFactor(1).setMetallicFactor(1);
}

async function build(name: string, entry: AssetEntry): Promise<Record<string, unknown>> {
  const source = join(ROOT, 'assets-raw', entry.source);
  const target = join(ROOT, 'public', entry.target);
  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  const doc = await io.read(source);
  // Only warnings: stdout must hold one JSON object.
  doc.setLogger(new Logger(Logger.Verbosity.WARN));
  // Before the clips: their files bring materials of other characters.
  if (entry.surface) await addSurface(doc, entry.textureSize, entry.surface);
  for (const path of entry.extraClips ?? []) addClips(doc, await io.read(join(ROOT, 'assets-raw', path)));
  for (const path of entry.borrowedClips ?? []) addClips(doc, await io.read(join(ROOT, 'assets-raw', path)), true);
  if (entry.mocap) addMocap(doc, entry.mocap);
  if (entry.clips) {
    const found = doc.getRoot().listAnimations().map((a) => a.getName());
    for (const clip of entry.clips) if (!found.includes(clip)) throw new Error(`Clip "${clip}" is not in the raw files`);
    for (const animation of doc.getRoot().listAnimations()) {
      const name = animation.getName();
      if (!entry.clips.includes(name) && !entry.mocap?.some((clip) => clip === name)) animation.dispose();
    }
  }
  for (const clip of entry.inPlace ?? []) anchorClip(doc, clip, true);
  for (const clip of entry.fromRoot ?? []) anchorClip(doc, clip, false);
  await doc.transform(
    dedup(),
    prune(),
    resample(),
    textureCompress({
      encoder: sharp, targetFormat: 'webp', resize: [entry.textureSize, entry.textureSize], quality: entry.textureQuality,
      slots: /^baseColorTexture$/,
    }),
    // Maps that came with the source: those of `addSurface` are small already.
    ...(entry.surface ? [] : [textureCompress({
      encoder: sharp, targetFormat: 'webp', quality: entry.textureQuality, slots: /^(?!baseColorTexture$)/,
    })]),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  mkdirSync(dirname(target), { recursive: true });
  await io.write(target, doc);
  const root = doc.getRoot();
  const before = statSync(source).size;
  const after = statSync(target).size;
  return {
    name,
    target: entry.target,
    bytesBefore: before,
    bytesAfter: after,
    ratio: Math.round((after / before) * 1000) / 1000,
    clips: root.listAnimations().map((a) => a.getName()),
    joints: root.listSkins()[0]?.listJoints().length ?? 0,
    textures: root.listTextures().map((t) => `${t.getMimeType()} ${t.getSize()?.join('x')}`),
  };
}

const wanted = process.argv.slice(2);
const names = wanted.length > 0 ? wanted : Object.keys(ASSETS);
const results: Record<string, unknown>[] = [];
let failed = false;
for (const name of names) {
  const entry = ASSETS[name];
  try {
    if (!entry) throw new Error(`Unknown asset "${name}". Known: ${Object.keys(ASSETS).join(', ')}`);
    results.push(await build(name, entry));
  } catch (error) {
    failed = true;
    results.push({ name, error: error instanceof Error ? error.message : String(error) });
  }
}
console.log(JSON.stringify({ ok: !failed, assets: results }, null, 1));
if (failed) process.exitCode = 1;
