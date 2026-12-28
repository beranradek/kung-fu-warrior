import type { CharacterDef, ModelOptions } from '../../engine/view/index.ts';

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
    },
  },
  guard: {
    id: 'guard',
    source: 'glb',
    url: '/characters/guard.glb',
    clips: { idle: 'Idle', walk: 'Casual_Walk', run: 'Run_02', attack: 'Attack', hit: 'Hit_Reaction', death: 'dying_backwards' },
    // The staff runs along the hand bone, so it stands upright in idle and leads the arm in the strike.
    // The strike of the source clip is at about 1.1 s; the simulation hits 0.37 s after the wind-up starts.
    // Walk and run speeds stop foot sliding: simulation speed / ground speed of the clip
    // (0.9 / 0.67 and 3.2 / 3.65 m/s; measure with `npm run game -- asset`, field `groundSpeed`).
    tuning: { walk: { speed: 1.34 }, run: { speed: 0.88 }, attack: { start: 0.3, speed: 2.2 }, hit: { speed: 2.4 }, death: { speed: 1.4 } },
    lookBones: ['mixamorig:Head', 'mixamorig:Neck'],
    props: [{ bone: 'mixamorig:RightHand', shape: 'cylinder', size: [0.04, 1.7, 0.04], offset: [0, 0.09, 0.035], color: 0x5a3a22 }],
  },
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

export function getCharacterDef(id: string): CharacterDef {
  const def = characters[id];
  if (!def) throw new Error(`Unknown character "${id}". Known: ${Object.keys(characters).join(', ')}`);
  return def;
}

/** Static prop models (`public/props/`), built by `npm run assets`. Options tune what the generated file does not hold. */
export const propModels: Record<string, { url: string } & ModelOptions> = {
  'stone-lantern': { url: '/props/stone-lantern.glb', roughness: 0.55 },
  barrel: { url: '/props/barrel.glb', roughness: 0.5 },
  'training-dummy': { url: '/props/training-dummy.glb', roughness: 0.6 },
  crate: { url: '/props/crate.glb', roughness: 0.55 },
  'maple-tree': { url: '/props/maple-tree.glb', roughness: 0.8 },
  'pine-tree': { url: '/props/pine-tree.glb', roughness: 0.8 },
  'rock-large': { url: '/props/rock-large.glb', roughness: 0.45 },
  'rock-cluster': { url: '/props/rock-cluster.glb', roughness: 0.45 },
  'stone-blocks': { url: '/props/stone-blocks.glb', roughness: 0.5 },
  'paper-lantern': { url: '/props/paper-lantern.glb', roughness: 0.8, emissive: 2.6 },
  pagoda: { url: '/props/pagoda.glb', roughness: 0.7, shadows: false },
  'guardian-statue': { url: '/props/guardian-statue.glb', roughness: 0.5 },
};
