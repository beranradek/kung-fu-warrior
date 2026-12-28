import type { BoxDef, DecorDef, LevelDef, LightDef, ModelDef } from '../level.ts';

const STONE = 0x8a8478;
const WALL = 0xd9d2c0;
const WOOD = 0x6b3f26;
const DARK_WOOD = 0x3d2418;
const ROOF = 0x2f3d46;
const RED = 0x9c2b1f;

function wall(x: number, z: number, sx: number, sz: number): BoxDef[] {
  return [
    { pos: [x, 1.6, z], size: [sx, 3.2, sz], color: WALL, material: 'plaster' },
    { pos: [x, 3.35, z], size: [sx + 0.5, 0.3, sz + 0.5], color: ROOF, material: 'roof' },
  ];
}

/** Gate: two posts and two beams. */
function gate(x: number, z: number): BoxDef[] {
  return [
    { pos: [x - 2.2, 2.2, z], size: [0.45, 4.4, 0.45], color: RED, material: 'wood' },
    { pos: [x + 2.2, 2.2, z], size: [0.45, 4.4, 0.45], color: RED, material: 'wood' },
    { pos: [x, 4.55, z], size: [6.4, 0.4, 0.6], color: DARK_WOOD, material: 'wood' },
    { pos: [x, 3.7, z], size: [5.2, 0.3, 0.4], color: RED, material: 'wood' },
    // Closed doors: the level ends here.
    { pos: [x - 1.0, 1.7, z], size: [1.95, 3.4, 0.22], color: DARK_WOOD, material: 'door' },
    { pos: [x + 1.0, 1.7, z], size: [1.95, 3.4, 0.22], color: DARK_WOOD, material: 'door' },
    { pos: [x, 1.6, z + 0.16], size: [3.6, 0.22, 0.14], color: WOOD, material: 'wood' },
  ];
}

/** Height of the light chamber of the stone lantern model, as a part of the model height. */
const LANTERN_HEIGHT = 1.9;
const LANTERN_LIGHT_Y = LANTERN_HEIGHT * 0.62;

/** Stone lantern: model + invisible collider + a small glowing core that also places a point light. */
function lantern(x: number, z: number): Solid & { glow: BoxDef; light: LightDef } {
  return {
    light: { pos: [x, LANTERN_LIGHT_Y, z], color: 0xff9a3c, intensity: 22, range: 13, flicker: 0.5 },
    decor: [],
    models: [{ model: 'stone-lantern', pos: [x, 0, z], height: LANTERN_HEIGHT }],
    blocker: { pos: [x, LANTERN_HEIGHT / 2, z], size: [0.7, LANTERN_HEIGHT, 0.7] },
    glow: { pos: [x, LANTERN_LIGHT_Y, z], size: [0.2, 0.22, 0.2], color: 0xffc070, material: 'glow' },
  };
}

/** Training hall at the north side: raised plank floor, back wall, pillars and a two-tier roof. */
function hall(): BoxDef[] {
  const out: BoxDef[] = [
    { pos: [0, 0.2, -15], size: [16, 0.4, 8], color: WOOD, material: 'wood' },
    { pos: [0, 0.1, -10.6], size: [6, 0.2, 0.8], color: STONE, material: 'stone' },
    { pos: [0, 2.4, -18.8], size: [16, 4.0, 0.4], color: WALL, material: 'plaster' },
    { pos: [-7.8, 2.4, -16.9], size: [0.4, 4.0, 3.4], color: WALL, material: 'plaster' },
    { pos: [7.8, 2.4, -16.9], size: [0.4, 4.0, 3.4], color: WALL, material: 'plaster' },
    { pos: [0, 4.55, -11.4], size: [16, 0.3, 0.4], color: DARK_WOOD, material: 'wood' },
    { pos: [0, 4.85, -15], size: [19, 0.3, 10.6], color: ROOF, material: 'roof' },
    { pos: [0, 5.35, -15], size: [15, 0.7, 7], color: ROOF, material: 'roof' },
    { pos: [0, 5.95, -15], size: [10, 0.5, 3.6], color: ROOF, material: 'roof' },
    { pos: [0, 6.3, -15], size: [10.6, 0.25, 0.5], color: DARK_WOOD, material: 'wood' },
  ];
  for (const x of [-7.5, -2.5, 2.5, 7.5]) {
    out.push({ pos: [x, 2.4, -11.4], size: [0.5, 4.0, 0.5], color: RED, material: 'wood' });
    out.push({ pos: [x, 0.5, -11.4], size: [0.7, 0.2, 0.7], color: STONE, material: 'stone' });
  }
  return out;
}

/** Solid object made of a visible round shape and an invisible box collider. */
interface Solid {
  decor: DecorDef[];
  models: ModelDef[];
  blocker: { pos: [number, number, number]; size: [number, number, number] };
}

/** Wooden barrel: a physics prop that one katana hit breaks. */
function barrel(x: number, z: number, yaw = 0): BoxDef {
  return { pos: [x, 0.53, z], size: [0.72, 1.05, 0.72], color: 0x7a4a2a, material: 'barrel', yaw, hp: 50 };
}

/** Wooden training dummy: fixed in place, three katana hits break it. */
function trainingPost(x: number, z: number, yaw: number): BoxDef {
  return { pos: [x, 1.0, z], size: [0.5, 1.85, 0.5], color: 0x7a4a2a, material: 'training-dummy', yaw, hp: 150 };
}

const POSTS: [number, number, number][] = [[-11, -8, 0.3], [-14, -11, 1.1], [-9.5, -12.5, 2.0]];

/** Banner on a pole: two-tone cloth, no symbol. */
function banner(x: number, z: number, yaw: number, cloth: number): DecorDef[] {
  const dx = Math.cos(yaw) * 0.4;
  const dz = -Math.sin(yaw) * 0.4;
  return [
    { shape: 'cylinder', pos: [x, 2.6, z], size: [0.09, 5.2, 0.09], color: DARK_WOOD },
    { shape: 'box', pos: [x + dx, 3.7, z + dz], size: [0.7, 2.6, 0.03], color: cloth, yaw },
    { shape: 'box', pos: [x + dx, 4.75, z + dz], size: [0.72, 0.5, 0.035], color: 0xe8dcc0, yaw },
    { shape: 'box', pos: [x + dx * 0.9, 5.05, z + dz * 0.9], size: [0.85, 0.05, 0.05], color: DARK_WOOD, yaw },
  ];
}

/** Tree behind the wall. `kind` is a model of the prop catalogue. */
function tree(kind: 'maple-tree' | 'pine-tree', x: number, z: number, height: number, yaw: number): ModelDef {
  return { model: kind, pos: [x, -0.2, z], height, yaw };
}

/** Rock with a box collider that is a little smaller than the model. */
function rock(x: number, z: number, height: number, yaw: number): Solid {
  return {
    decor: [],
    models: [{ model: 'rock-large', pos: [x, -0.1, z], height, yaw }],
    blocker: { pos: [x, height * 0.4, z], size: [height * 1.0, height * 0.8, height * 0.9] },
  };
}

function statue(x: number, z: number, yaw: number): Solid {
  return {
    decor: [],
    models: [{ model: 'guardian-statue', pos: [x, 0, z], height: 2.1, yaw }],
    blocker: { pos: [x, 1.05, z], size: [1.0, 2.1, 1.0] },
  };
}

/** Paper lanterns in a row below the front beam of the hall. Each second one carries a light. */
const HALL_LANTERN_X = [-6.2, -3.7, -1.2, 1.2, 3.7, 6.2];
const HALL_LANTERNS: ModelDef[] = HALL_LANTERN_X.map((x) => ({ model: 'paper-lantern', pos: [x, 3.55, -10.9], height: 0.75 }));
const HALL_LIGHTS: LightDef[] = [-5, 0, 5].map((x) => ({ pos: [x, 3.6, -10.6], color: 0xff7a3a, intensity: 14, range: 10, flicker: 0.25 }));

/** Ring of far hills. The fog turns them into silhouettes. */
function hills(): DecorDef[] {
  const out: DecorDef[] = [];
  const count = 14;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + 0.2;
    const d = 120 + (i % 3) * 18;
    const h = 34 + ((i * 7) % 5) * 9;
    const pos: [number, number, number] = [Math.cos(a) * d, h / 2 - 4, Math.sin(a) * d];
    out.push({ shape: 'cone', pos, size: [h * 2.6, h, h * 2.6], color: 0x4a3a55, material: 'backdrop' });
  }
  return out;
}

/** Weapon rack with staffs, against the east wall. */
function weaponRack(x: number, z: number): DecorDef[] {
  const out: DecorDef[] = [
    { shape: 'box', pos: [x, 0.8, z - 1.1], size: [0.12, 1.6, 0.12], color: DARK_WOOD },
    { shape: 'box', pos: [x, 0.8, z + 1.1], size: [0.12, 1.6, 0.12], color: DARK_WOOD },
    { shape: 'box', pos: [x, 1.45, z], size: [0.1, 0.1, 2.4], color: DARK_WOOD },
    { shape: 'box', pos: [x, 0.35, z], size: [0.1, 0.1, 2.4], color: DARK_WOOD },
  ];
  for (let i = 0; i < 5; i++) {
    out.push({ shape: 'cylinder', pos: [x - 0.12, 1.0, z - 0.8 + i * 0.4], size: [0.05, 2.0, 0.05], color: 0x8a6a3a, roll: -0.12 });
  }
  return out;
}

const LANTERNS = [lantern(-6, 6), lantern(6, 6), lantern(-6, -4), lantern(6, -4), lantern(-3.4, -9.6), lantern(3.4, -9.6)];

const SOLIDS: Solid[] = [
  ...LANTERNS,
  {
    decor: [],
    models: [{ model: 'stone-blocks', pos: [-13, 0, 2], height: 1.6, yaw: 0.3 }],
    blocker: { pos: [-13, 0.75, 2], size: [2.4, 1.5, 2.4] },
  },
  rock(-17.6, -16.8, 2.4, 0.4), rock(16.8, 16.6, 1.9, 2.2), rock(-16.9, 9.5, 1.5, 4.0),
  statue(-3.6, 17.3, Math.PI), statue(3.6, 17.3, Math.PI),
];

/**
 * Test level: a walled courtyard (40 x 40 m) with a gate, a training hall, lanterns and crates.
 * +X is east, -Z is north. The player starts at the south gate and looks north.
 */
export const courtyard: LevelDef = {
  id: 'courtyard',
  name: 'Courtyard',
  playerStart: { pos: [0, 0, 15], yaw: 0 },
  boxes: [
    { pos: [0, -0.5, 0], size: [44, 1, 44], color: 0xb3ab9c, material: 'ground' },
    { pos: [0, -0.6, 0], size: [400, 1, 400], color: 0x5c5a3f },
    ...wall(0, -20, 40, 0.6),
    ...wall(-20, 0, 0.6, 40),
    ...wall(20, 0, 0.6, 40),
    ...wall(-12, 20, 16, 0.6),
    ...wall(12, 20, 16, 0.6),
    ...gate(0, 20),
    ...hall(),
    ...LANTERNS.map((l) => l.glow),
    { pos: [13, 0.4, -2], size: [4, 0.8, 4], color: STONE, material: 'stone' },
    { pos: [13, 1.0, -2], size: [2, 0.4, 2], color: STONE, material: 'stone' },
  ],
  props: [
    // Wooden crates and barrels: the katana breaks them (crate two hits, barrel one hit).
    { pos: [3.5, 0.5, 9], size: [1, 1, 1], color: 0xa9793f, material: 'crate', hp: 100 },
    { pos: [4.6, 0.5, 9.3], size: [1, 1, 1], color: 0xa9793f, material: 'crate', hp: 100 },
    { pos: [4.0, 1.5, 9.1], size: [1, 1, 1], color: 0xb98848, material: 'crate', hp: 100 },
    { pos: [-9, 0.4, -6], size: [0.8, 0.8, 0.8], color: 0xa9793f, material: 'crate', hp: 100 },
    { pos: [-4, 0.9, -13], size: [0.7, 1.0, 0.7], color: 0x7a4a2a, material: 'crate', hp: 100 },
    barrel(-18.6, 17.8), barrel(-17.6, 18.3, 1.2), barrel(-18.5, 16.7, 2.1), barrel(17.9, -17.6, 0.7), barrel(18.4, -16.4, 2.6),
    // Two barrels close to the start, so that the player meets a breakable prop early.
    barrel(-2.6, 12.2, 0.4), barrel(-3.4, 12.8, 1.9),
  ],
  breakables: POSTS.map(([x, z, yaw]) => trainingPost(x, z, yaw)),
  // Invisible walls above the visible ones: stacked crates + a jump must not get the player over the wall.
  blockers: [
    { pos: [0, 10, -20], size: [41, 20, 0.6] },
    { pos: [0, 10, 20], size: [41, 20, 0.6] },
    { pos: [-20, 10, 0], size: [0.6, 20, 41] },
    { pos: [20, 10, 0], size: [0.6, 20, 41] },
    ...SOLIDS.map((o) => o.blocker),
  ],
  models: [
    ...SOLIDS.flatMap((o) => o.models),
    ...HALL_LANTERNS,
    tree('maple-tree', -24.5, -12, 11, 0.4), tree('pine-tree', -25, 6, 13, 1.3), tree('maple-tree', 25, -3, 12, 2.2),
    tree('pine-tree', 25.5, 13, 11, 3.1), tree('pine-tree', -9, -26, 14, 0.9), tree('maple-tree', 12, -26.5, 12, 4.0),
    tree('maple-tree', -14, 25.5, 10, 5.1), tree('pine-tree', 15, 25, 12, 2.7),
    { model: 'rock-cluster', pos: [18.3, 0, 11.5], height: 0.7, yaw: 0.6 },
    { model: 'rock-cluster', pos: [-18.4, 0, -3.5], height: 0.8, yaw: 2.4 },
    { model: 'rock-cluster', pos: [9.5, 0, 18.4], height: 0.6, yaw: 4.1 },
    // Far towers behind the wall give the skyline depth.
    { model: 'pagoda', pos: [34, -1, -40], height: 34, yaw: 0.5 },
    { model: 'pagoda', pos: [-46, -1, -30], height: 26, yaw: 1.2 },
  ],
  lights: [...LANTERNS.map((l) => l.light), ...HALL_LIGHTS],
  decor: [
    ...SOLIDS.flatMap((o) => o.decor),
    // Stone bases of the training posts.
    ...POSTS.map(([x, z]): DecorDef => ({ shape: 'cylinder', pos: [x, 0.04, z], size: [1.1, 0.08, 1.1], color: STONE, material: 'stone' })),
    // Stone path from the gate to the hall, a little above the ground to avoid flicker.
    { shape: 'box', pos: [0, 0.012, 4.4], size: [3.2, 0.024, 30], color: 0x6f6a61, material: 'stone' },
    // Stone course at the foot of the walls.
    { shape: 'box', pos: [0, 0.3, -19.62], size: [39.4, 0.6, 0.2], color: 0x77726a, material: 'stone' },
    { shape: 'box', pos: [-19.62, 0.3, 0], size: [0.2, 0.6, 39.4], color: 0x77726a, material: 'stone' },
    { shape: 'box', pos: [19.62, 0.3, 0], size: [0.2, 0.6, 39.4], color: 0x77726a, material: 'stone' },
    { shape: 'box', pos: [-11.5, 0.3, 19.62], size: [16.4, 0.6, 0.2], color: 0x77726a, material: 'stone' },
    { shape: 'box', pos: [11.5, 0.3, 19.62], size: [16.4, 0.6, 0.2], color: 0x77726a, material: 'stone' },
    // Paper screens on the back wall of the hall.
    { shape: 'box', pos: [-4.8, 2.2, -18.56], size: [5.4, 2.8, 0.06], color: 0xf3ead2, material: 'paper' },
    { shape: 'box', pos: [4.8, 2.2, -18.56], size: [5.4, 2.8, 0.06], color: 0xf3ead2, material: 'paper' },
    { shape: 'box', pos: [0, 2.3, -18.55], size: [2.6, 3.4, 0.1], color: DARK_WOOD, material: 'door' },
    ...weaponRack(19.3, 6),
    ...banner(-3.2, 18.6, Math.PI, 0x9c2b1f),
    ...banner(3.2, 18.6, Math.PI, 0x9c2b1f),
    ...banner(-8.6, -10.4, 0, 0x2b3a55),
    ...banner(8.6, -10.4, 0, 0x2b3a55),
    ...hills(),
  ],
  bounds: { min: [-20.5, -1, -20.5], max: [20.5, 30, 20.5] },
  enemies: [
    { kind: 'guard', pos: [-4, 0, -2], yaw: Math.PI, patrol: [[-10, -2], [-10, 6], [-3, 6], [-3, -2]] },
    { kind: 'guard', pos: [5, 0, -6], yaw: Math.PI, patrol: [[10, -7], [10, 3], [4, 3], [4, -7]] },
    { kind: 'guard', pos: [0, 0.4, -14], yaw: Math.PI },
  ],
  // Rainy night: cool moonlight, warm lanterns, wet stone.
  environment: {
    sky: { horizon: 0x2b2f4a, mid: 0x151a30, zenith: 0x070a16 },
    fog: { color: 0x1a2036, density: 0.016 },
    key: { pos: [-18, 26, 12], color: 0x8fa8ff, intensity: 0.9 },
    ambient: { sky: 0x3a4670, ground: 0x1a1612, intensity: 1.1 },
    reflections: 1.0,
    glowColor: 0xff9a3c,
    wetness: 0.85,
    rain: 1800,
    exposure: 1.15,
    bloom: { strength: 0.55, radius: 0.6, threshold: 0.9 },
    screenReflections: 0.8,
    ambientOcclusion: 0.9,
  },
};
