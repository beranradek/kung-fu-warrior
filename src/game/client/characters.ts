import type { CharacterDef, ModelOptions, RigBones } from '../../engine/view/index.ts';
import type { HAND_POSES } from './hand.ts';
import type { WeaponKind } from './weapons.ts';

/** Bones of the Meshy rigs, for the feet on slopes and stairs and for the fall of a dead body. */
const RIG: RigBones = {
  hips: 'mixamorig:Hips',
  legs: [
    ['mixamorig:LeftUpLeg', 'mixamorig:LeftLeg', 'mixamorig:LeftFoot'],
    ['mixamorig:RightUpLeg', 'mixamorig:RightLeg', 'mixamorig:RightFoot'],
  ],
  spine: ['mixamorig:Spine', 'mixamorig:Spine1', 'mixamorig:Spine2'],
  arms: [
    ['mixamorig:LeftArm', 'mixamorig:LeftForeArm', 'mixamorig:LeftHand'],
    ['mixamorig:RightArm', 'mixamorig:RightForeArm', 'mixamorig:RightHand'],
  ],
  neck: 'mixamorig:Neck',
  crown: 'mixamorig:HeadTop_End',
};

/** `walkRate` and `runRate`: speed of the clips that puts the feet on the ground without a slide. */
function villager(id: string, walk: string, talk: string, walkRate: number, runRate: number): CharacterDef {
  return {
    id, source: 'glb', url: `/characters/${id}.glb`,
    clips: { idle: 'Idle', walk, talk, run: 'Run_02', hit: 'Hit_Reaction', death: 'dying_backwards',
      cower: 'Cautious_Crouch_Walk_Forward', bow: 'Mocap_Bow' },
    tuning: {
      walk: { speed: walkRate }, run: { speed: runRate }, hit: { speed: 1.8 }, death: { speed: 1.2 }, cower: { speed: 0.12 },
    },
    lookBones: ['mixamorig:Head', 'mixamorig:Neck'],
    rig: RIG,
  };
}

/** Get up from the ground, for the fighters that a leg sweep throws down (motion capture, `MOCAP` in tools/assets.ts). */
const GET_UP = { upBack: 'Mocap_Up_Back', upFront: 'Mocap_Up_Front', upSide: 'Mocap_Up_Side' } as const;
/** They take as long as the get-up in the game (`Tuning.sweep.riseTicks`, 1.5 s). */
const GET_UP_SPEED = { upBack: { speed: 2.07 }, upFront: { speed: 1.53 }, upSide: { speed: 1.8 } };

/**
 * Character catalogue. GLB characters come from Meshy (`npm run meshy -- character ...`); the file goes to `public/characters/`.
 * `clips` maps engine clip names to clip names in the file.
 */
export const characters: Record<string, CharacterDef> = {
  // The player. Third-person and outside cameras show this model; `HeroView` drives it.
  hero: {
    id: 'hero', source: 'glb', url: '/characters/hero.glb',
    // The game is made for a person of 1.8 m; the source model is 1.67 m.
    scale: 1.06,
    clips: {
      idle: 'Combat_Stance', run: 'Run_02', crouch: 'Cautious_Crouch_Walk_Forward', jump: 'Regular_Jump',
      attack: 'Right_Hand_Sword_Slash', hit: 'Hit_Reaction', death: 'dying_backwards',
      back: 'BackRight_Run',
      attack3: 'Charged_Slash', attack4: 'Charged_Upward_Slash', attack5: 'Weapon_Combo_2',
      jab: 'Left_Jab_from_Guard', cross: 'Right_Jab_from_Guard', palms: 'Punch_Forward_with_Both_Fists', elbow: 'Elbow_Strike',
      kickFront: 'Mocap_Front_Kick', kickRound: 'Mocap_Roundhouse', kickSweep: 'Mocap_Sweep', kickFly: 'Lunge_Spin_Kick',
      // Motion capture (`MOCAP` in tools/assets.ts).
      kickSide: 'Mocap_Side_Kick', backfist: 'Mocap_Backfist', ready: 'Mocap_Footwork',
      hook: 'Mocap_Hook', uppercut: 'Mocap_Uppercut', kickCrescent: 'Mocap_Crescent', kickAxe: 'Mocap_Axe_Kick',
      kickBack: 'Mocap_Back_Kick',
      // Nunchaku: parts of two weapon combos and a spin in a jump.
      swing1: 'Double_Combo_Attack', swing2: 'Triple_Combo_Attack', swingSpin: 'Double_Blade_Spin',
      // Staff: clips for a weapon in two hands.
      staffGuard: 'Two_Handed_Parry', staffSwing: 'Reaping_Swing', staffSlam: 'Heavy_Hammer_Swing', staffThrust: 'Thrust_Slash',
      // Heavy cut from above the head, full turn, strike upward; forearms in front of the face.
      cleave: 'Attack', whirl: 'Axe_Spin_Attack', rise: 'Weapon_Combo', block: 'Mocap_Block',
    },
  },
  guard: {
    id: 'guard',
    source: 'glb',
    url: '/characters/guard.glb',
    clips: {
      ...GET_UP,
      idle: 'Idle', walk: 'Casual_Walk', run: 'Run_02', attack: 'Attack', hit: 'Hit_Reaction', death: 'dying_backwards',
      attack2: 'Reaping_Swing', look: 'Mocap_Look_Around', taunt: 'Mocap_Victory',
    },
    // Attack clips: `start` and `speed` put the strike of the clip (`reach` of `npm run game -- asset`) on the hit tick.
    // Walk and run speeds stop foot sliding: simulation speed / ground speed of the clip (field `groundSpeed`).
    tuning: {
      ...GET_UP_SPEED,
      walk: { speed: 1.34 }, run: { speed: 0.88 }, attack: { start: 0.3, speed: 2.2 }, attack2: { start: 1.53, speed: 2.0 },
      hit: { speed: 2.4 }, death: { speed: 1.4 },
    },
    lookBones: ['mixamorig:Head', 'mixamorig:Neck'],
    rig: RIG,
  },
  // Two more fighters with the model of the guard: one with bare hands, one with a katana. The colour of the clothes tells them apart.
  recruit: {
    id: 'recruit', source: 'glb', url: '/characters/guard.glb', cloth: 0x8a7f68,
    clips: {
      ...GET_UP,
      idle: 'Idle', walk: 'Casual_Walk', run: 'Run_02', attack: 'Left_Hook_from_Guard', attack2: 'Right_Uppercut_from_Guard',
      attack3: 'Mocap_Push_Kick', ready: 'Mocap_Footwork', hit: 'Hit_Reaction', death: 'dying_backwards', look: 'Mocap_Look_Around',
      taunt: 'Mocap_Taunt',
    },
    tuning: {
      ...GET_UP_SPEED,
      walk: { speed: 1.34 }, run: { speed: 0.82 }, attack: { speed: 0.7 }, attack2: { start: 0.24, speed: 1 },
      attack3: { start: 0.34, speed: 1.4 }, hit: { speed: 2.4 }, death: { speed: 1.4 },
    },
    lookBones: ['mixamorig:Head', 'mixamorig:Neck'],
    rig: RIG,
  },
  swordsman: {
    id: 'swordsman', source: 'glb', url: '/characters/guard.glb', cloth: 0x7a1f1a,
    clips: {
      ...GET_UP,
      idle: 'Idle', walk: 'Casual_Walk', run: 'Run_02', attack: 'Right_Hand_Sword_Slash', attack2: 'Attack', ready: 'Combat_Stance',
      hit: 'Hit_Reaction', death: 'dying_backwards', look: 'Mocap_Look_Around', taunt: 'Mocap_Victory',
    },
    tuning: {
      ...GET_UP_SPEED,
      walk: { speed: 1.34 }, run: { speed: 0.88 }, attack: { start: 0.1, speed: 1.35 }, attack2: { start: 0.3, speed: 2.0 },
      hit: { speed: 2.4 }, death: { speed: 1.4 },
    },
    lookBones: ['mixamorig:Head', 'mixamorig:Neck'],
    rig: RIG,
  },
  // The model of the brawler with nunchaku.
  chainman: {
    id: 'chainman', source: 'glb', url: '/characters/brawler.glb', cloth: 0x80601c,
    clips: {
      ...GET_UP,
      idle: 'Combat_Stance', walk: 'Walk_Fight_Forward', run: 'Run_02', attack: 'Double_Combo_Attack', attack2: 'Triple_Combo_Attack',
      hit: 'Face_Punch_Reaction_1', death: 'Knock_Down_1', ready: 'Mocap_Footwork', look: 'Mocap_Look_Around', taunt: 'Mocap_Taunt',
    },
    tuning: {
      ...GET_UP_SPEED,
      walk: { speed: 1.27 }, run: { speed: 0.93 }, attack: { start: 0.27, speed: 1.0 }, attack2: { start: 1.75, speed: 1.3 },
      hit: { start: 2.4, speed: 2.2 }, death: { speed: 1.3 },
    },
    lookBones: ['mixamorig:Head', 'mixamorig:Neck'],
    rig: RIG,
  },
  ninja: {
    id: 'ninja', source: 'glb', url: '/characters/ninja.glb',
    clips: {
      ...GET_UP,
      idle: 'Combat_Stance', walk: 'Sneaky_Walk', run: 'RunFast', attack: 'Right_Hand_Sword_Slash', attack2: 'Roundhouse_Kick',
      hit: 'Hit_Reaction_1', death: 'Shot_and_Fall_Forward', dodge: 'Mocap_Dodge',
      dodge2: 'Mocap_Dodge_Right', duck: 'Mocap_Duck', duck2: 'Mocap_Duck_Right', attack3: 'Mocap_Back_Kick',
      look: 'Mocap_Look_Around', taunt: 'Mocap_Taunt_2',
    },
    tuning: {
      ...GET_UP_SPEED,
      walk: { speed: 1.83 }, run: { speed: 0.88 }, attack: { start: 0.55, speed: 1.6 }, attack2: { start: 1.04, speed: 1.8 },
      dodge: { start: 0.2, speed: 2.4 }, dodge2: { start: 0.1, speed: 2.4 }, duck: { start: 0.48, speed: 2.4 },
      duck2: { start: 0.05, speed: 2.4 }, attack3: { start: 0.51, speed: 1.8 },
      hit: { speed: 1.6 }, death: { speed: 1.3 },
    },
    lookBones: ['mixamorig:Head', 'mixamorig:Neck'],
    rig: RIG,
  },
  brute: {
    id: 'brute', source: 'glb', url: '/characters/brute.glb',
    clips: {
      idle: 'Idle', walk: 'Slow_Orc_Walk', run: 'Run_02', attack: 'Heavy_Hammer_Swing', attack2: 'Charged_Axe_Chop',
      hit: 'Hit_Reaction_to_Waist', death: 'Knock_Down', look: 'Mocap_Look_Around', taunt: 'Mocap_Victory',
    },
    tuning: {
      walk: { speed: 1.45 }, run: { speed: 0.65 }, attack: { start: 0.55, speed: 1.3 }, attack2: { start: 3.7, speed: 1.6 },
      hit: { speed: 2.2 }, death: { speed: 1.2 },
    },
    lookBones: ['mixamorig:Head', 'mixamorig:Neck'],
    rig: RIG,
  },
  brawler: {
    id: 'brawler', source: 'glb', url: '/characters/brawler.glb',
    clips: {
      ...GET_UP,
      idle: 'Combat_Stance', walk: 'Walk_Fight_Forward', run: 'Run_02', attack: 'Left_Hook_from_Guard',
      attack2: 'Right_Uppercut_from_Guard', hit: 'Face_Punch_Reaction_1', death: 'Knock_Down_1',
      attack3: 'Mocap_Push_Kick', block: 'Mocap_Block', ready: 'Mocap_Footwork',
      block2: 'Mocap_Block_Left', block3: 'Mocap_Block_Right', blockLow: 'Mocap_Block_Low', attack4: 'Mocap_Axe_Kick',
      look: 'Mocap_Look_Around', taunt: 'Mocap_Taunt',
    },
    tuning: {
      ...GET_UP_SPEED,
      walk: { speed: 1.27 }, run: { speed: 1 }, attack: { start: 0, speed: 1.4 }, attack2: { start: 0.33, speed: 1.6 },
      attack3: { start: 0.5, speed: 1.7 }, block: { start: 0.12, speed: 1.5 },
      block2: { start: 0.45, speed: 1.5 }, block3: { start: 0.55, speed: 1.5 }, blockLow: { start: 0.5, speed: 1.6 },
      attack4: { start: 0.63, speed: 1.7 },
      // The reaction clip is long: the game plays the part where the head goes back.
      hit: { start: 2.4, speed: 2.2 }, death: { speed: 1.3 },
    },
    lookBones: ['mixamorig:Head', 'mixamorig:Neck'],
    rig: RIG,
  },
  archer: {
    id: 'archer', source: 'glb', url: '/characters/archer.glb',
    clips: {
      ...GET_UP,
      idle: 'Archery_Aim_with_Lateral_Scan', walk: 'Walk_Forward_with_Bow_Aimed', run: 'Run_02', attack: 'Archery_Shot',
      hit: 'Hit_Reaction_with_Bow', death: 'Shot_and_Fall_Backward',
    },
    // The shot clip is 5 s long (take an arrow, draw, aim, let go at about 4.1 s); the game plays its last part.
    // The archery clips stand side-on, with the bow arm to the left of the model: `yaw` turns the bow to the target.
    tuning: {
      ...GET_UP_SPEED,
      idle: { yaw: -Math.PI / 2 }, walk: { speed: 0.94, yaw: -Math.PI / 2 }, run: { speed: 0.8 },
      attack: { start: 3.3, speed: 1.0, yaw: -Math.PI / 2 }, hit: { speed: 2.0 }, death: { speed: 1.5 },
    },
    lookBones: ['mixamorig:Head', 'mixamorig:Neck'],
    rig: RIG,
  },
  // The boss. `attack` = cut, `attack2` = slam on the ground, `attack3` = charge (order of `EnemyKinds.shogun.moves`).
  shogun: {
    id: 'shogun', source: 'glb', url: '/characters/shogun.glb', scale: 1.25,
    clips: {
      idle: 'Axe_Breathe_and_Look_Around', walk: 'Slow_Orc_Walk', run: 'Run_02', attack: 'Charged_Slash', attack2: 'Charged_Ground_Slam',
      attack3: 'Standard_Forward_Charge', hit: 'Hit_Reaction_to_Waist', death: 'Knock_Down',
    },
    tuning: {
      walk: { speed: 1.45 }, run: { speed: 0.59 }, death: { speed: 0.9 }, attack: { start: 0.39, speed: 1.2 },
      attack2: { start: 0.34, speed: 1.3 }, attack3: { speed: 1.4 },
    },
    lookBones: ['mixamorig:Head', 'mixamorig:Neck'],
    rig: RIG,
  },
  // Peaceful people: light clothes, no weapon, no hood or mask.
  'villager-woman': villager('villager-woman', 'Walking_Woman', 'Talk_Passionately', 0.7, 1.24),
  'villager-elder': villager('villager-elder', 'Casual_Walk', 'Talk_with_Hands_Open', 1.2, 1.27),
  'villager-worker': villager('villager-worker', 'Casual_Walk', 'Wave_for_Help_3', 1.2, 1.12),
  /** Procedural placeholder. Keep it as a fallback and as a test of the rig + clip path without a file. */
  dummy: {
    id: 'dummy',
    source: 'procedural',
    palette: { skin: 0xd9a57b, cloth: 0x2b3a55, trim: 0x1b1f2a, hat: 0xc9a45c, weapon: 0x5a3a22 },
  },
  monk: {
    id: 'monk',
    source: 'procedural',
    palette: { skin: 0xc98f66, cloth: 0xb5541f, trim: 0x5c2a12, hat: 0x8c7a4f, weapon: 0x3a2a1a },
  },
};

/** What an enemy holds, and how its hands with fingers look. The weapon hand makes a grip; the other hand has `other`. */
export interface EnemyGear {
  /** `none` = bare fists. */
  weapon: WeaponKind | 'none';
  /** 1 = right hand, -1 = left hand. */
  weaponHand: 1 | -1;
  other: keyof typeof HAND_POSES;
  /** Multiplies the skin colour of the hands (linear RGB), to match the skin of the model. */
  tint: [number, number, number];
  /** Colour of the cloth wrap around the palm. */
  cloth: number;
  /** Size of the hands against the body. */
  size?: number;
  /** Turn of the weapon in the fist (see `hold` in weapons.ts). */
  turn?: number;
}

export const enemyGear: Record<string, EnemyGear> = {
  guard: { weapon: 'staff', weaponHand: 1, other: 'relaxed', tint: [0.95, 0.72, 0.8], cloth: 0x2b3350, turn: 1.48 },
  recruit: { weapon: 'none', weaponHand: 1, other: 'fist', tint: [0.95, 0.72, 0.8], cloth: 0xcfc4ac },
  swordsman: { weapon: 'katana', weaponHand: 1, other: 'relaxed', tint: [0.95, 0.72, 0.8], cloth: 0x3a1210 },
  chainman: { weapon: 'nunchaku', weaponHand: 1, other: 'fist', tint: [0.95, 0.74, 0.86], cloth: 0x2a2a30 },
  ninja: { weapon: 'sword', weaponHand: 1, other: 'fist', tint: [1.0, 0.9, 0.86], cloth: 0x121216 },
  brute: { weapon: 'hammer', weaponHand: 1, other: 'fist', tint: [1.2, 1.08, 1.3], cloth: 0x3a2418, size: 1.25, turn: 1.48 },
  brawler: { weapon: 'none', weaponHand: 1, other: 'fist', tint: [0.95, 0.74, 0.86], cloth: 0xd0ebe0 },
  archer: { weapon: 'bow', weaponHand: -1, other: 'pinch', tint: [1.2, 1.12, 1.35], cloth: 0x4a2f1c },
  shogun: { weapon: 'greatsword', weaponHand: 1, other: 'fist', tint: [0.12, 0.12, 0.14], cloth: 0x15151a, size: 1.2 },
};

export function getCharacterDef(id: string): CharacterDef {
  const def = characters[id];
  if (!def) throw new Error(`Unknown character "${id}". Known: ${Object.keys(characters).join(', ')}`);
  return def;
}

/** Static prop models (`public/props/`), built by `npm run assets`. Options tune what the generated file does not hold. */
export const propModels: Record<string, { url: string } & ModelOptions> = {
  'stone-lantern': { url: '/props/stone-lantern.glb' },
  barrel: { url: '/props/barrel.glb' },
  'training-dummy': { url: '/props/training-dummy.glb' },
  crate: { url: '/props/crate.glb' },
  'maple-tree': { url: '/props/maple-tree.glb', roughness: 0.8 },
  'pine-tree': { url: '/props/pine-tree.glb', roughness: 0.8 },
  'rock-large': { url: '/props/rock-large.glb' },
  'rock-cluster': { url: '/props/rock-cluster.glb' },
  'stone-blocks': { url: '/props/stone-blocks.glb' },
  'paper-lantern': { url: '/props/paper-lantern.glb', roughness: 0.8, emissive: 2.6 },
  pagoda: { url: '/props/pagoda.glb', roughness: 0.7, shadows: false },
  'guardian-statue': { url: '/props/guardian-statue.glb' },
  'statue-swordsman': { url: '/props/statue-swordsman.glb' },
  'statue-dragon': { url: '/props/statue-dragon.glb' },
  'statue-crane': { url: '/props/statue-crane.glb' },
  'statue-fox': { url: '/props/statue-fox.glb' },
  'statue-monk': { url: '/props/statue-monk.glb' },
  'dragon-fountain': { url: '/props/dragon-fountain.glb' },
};
