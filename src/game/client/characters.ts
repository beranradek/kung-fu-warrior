import type { CharacterDef } from '../../engine/view/index.ts';

/**
 * Character catalogue. GLB characters come from Meshy (`npm run meshy -- character ...`); the file goes to `public/characters/`.
 * `clips` maps engine clip names to clip names in the file.
 */
export const characters: Record<string, CharacterDef> = {
  guard: {
    id: 'guard',
    source: 'glb',
    url: '/characters/guard.glb',
    clips: { idle: 'Idle', walk: 'Casual_Walk', run: 'Run_02', attack: 'Attack', hit: 'Hit_Reaction', death: 'dying_backwards' },
    // The staff runs along the hand bone, so it stands upright in idle and leads the arm in the strike.
    // The strike of the source clip is at about 1.1 s; the simulation hits 0.37 s after the wind-up starts.
    tuning: { attack: { start: 0.3, speed: 2.2 }, hit: { speed: 2.4 }, death: { speed: 1.4 } },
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

/** Static prop models (`public/props/`), built by `npm run assets`. `roughness` overrides the value of the file. */
export const propModels: Record<string, { url: string; roughness?: number }> = {
  'stone-lantern': { url: '/props/stone-lantern.glb', roughness: 0.55 },
  barrel: { url: '/props/barrel.glb', roughness: 0.5 },
  'training-dummy': { url: '/props/training-dummy.glb', roughness: 0.6 },
  crate: { url: '/props/crate.glb', roughness: 0.55 },
};
