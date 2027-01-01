import type { BoxDef, DecorDef, LevelDef, LightDef, ModelDef } from '../level.ts';
import {
  banner, barrel, DARK_WOOD, gate, gateDoors, hills, lantern, RED, rock, ROOF, statue, STONE, trainingPost, tree, WALL, wall, weaponRack,
  WOOD,
} from './kit.ts';
import type { Solid } from './kit.ts';
import { addFountain, addStatue, daySky, plant, plantRow, trunk, withGarden } from './garden.ts';
import { parts } from './rock.ts';

/** Training hall at the north side: raised plank floor, back wall, pillars and a two-tier roof. */
function hall(): BoxDef[] {
  const out: BoxDef[] = [
    { pos: [0, 0.2, -15], size: [16, 0.4, 8], color: WOOD, material: 'wood' },
    { pos: [0, 0.1, -10.6], size: [6, 0.2, 0.8], color: STONE, material: 'stone' },
    // Back wall with a doorway (2.6 m wide, 3.4 m high) to the lantern market behind the hall.
    { pos: [-4.65, 2.4, -18.8], size: [6.7, 4.0, 0.4], color: WALL, material: 'plaster' },
    { pos: [4.65, 2.4, -18.8], size: [6.7, 4.0, 0.4], color: WALL, material: 'plaster' },
    { pos: [0, 4.1, -18.8], size: [2.6, 0.6, 0.4], color: WALL, material: 'plaster' },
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

const POSTS: [number, number, number][] = [[-11, -8, 0.3], [-14, -11, 1.1], [-9.5, -12.5, 2.0]];

/** Paper lanterns in a row below the front beam of the hall. Each second one carries a light. */
const HALL_LANTERN_X = [-6.2, -3.7, -1.2, 1.2, 3.7, 6.2];
const HALL_LANTERNS: ModelDef[] = HALL_LANTERN_X.map((x) => ({ model: 'paper-lantern', pos: [x, 3.55, -10.9], height: 0.75 }));
const HALL_LIGHTS: LightDef[] = [-5, 0, 5].map((x) => ({ pos: [x, 3.6, -10.6], color: 0xff7a3a, intensity: 14, range: 10, flicker: 0.25 }));

const LANTERNS = [lantern(-6, 6), lantern(6, 6), lantern(-6, -4), lantern(6, -4), lantern(-3.4, -9.6), lantern(3.4, -9.6),
  lantern(16.4, 1.4)];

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

/** The dragon fountain at the east side, statues and plants along the walls. */
const garden = parts();
const fountains: NonNullable<LevelDef['fountains']> = [];
addFountain(garden, fountains, [13, 0, -2], 3.6, 0.35);
addStatue(garden, 'statue-swordsman', [-16.6, 0, 3.6], 2.5, Math.PI / 2, 0.6);
addStatue(garden, 'statue-dragon', [-16.4, 0, -7], 2.0, Math.PI / 2, 0.6);
addStatue(garden, 'statue-monk', [16.6, 0, 8.6], 1.7, -Math.PI / 2, 0.45);
addStatue(garden, 'statue-crane', [9.4, 0, -6.4], 1.7, -0.6, 0.35);
for (const [x, z] of [[16.2, -9.2], [-16.2, 14], [16.2, 5.2]] as const) garden.blockers.push(trunk(x, 0, z));
garden.models.push(
  plant('green-tree', 16.2, -0.05, -9.2, 6.1), plant('maple', -16.2, -0.05, 14, 5.8), plant('maple', 16.2, -0.05, 5.2, 5.4),
  ...plantRow(['hydrangea', 'bush', 'azalea', 'bush'], [18.9, -13], [18.9, 4], 0, 8, 0.95),
  ...plantRow(['bush', 'hydrangea', 'azalea'], [18.9, 8], [18.9, 15], 0, 4, 0.95),
  ...plantRow(['bush', 'azalea', 'bush', 'fern', 'hydrangea'], [-18.9, -11], [-18.9, 13], 0, 12, 0.9),
  ...plantRow(['fern', 'hydrangea', 'bush'], [-16.5, -18.7], [-9.5, -18.7], 0, 6, 0.9),
  ...plantRow(['bush', 'hydrangea', 'fern'], [10.2, -18.7], [16, -18.7], 0, 5, 0.9),
  ...plantRow(['azalea', 'bush'], [6, 18.7], [15.5, 18.7], 0, 6, 0.85),
  ...plantRow(['azalea', 'bush'], [-14.5, 18.7], [-6, 18.7], 0, 6, 0.85),
  ...plantRow(['grass-tuft', 'fern', 'reeds'], [10.6, -5], [15.4, -5.2], 0, 6, 0.55),
  ...plantRow(['bamboo'], [-14.4, -14.6], [-13.4, -16.6], 0, 5, 4.8, 0.35),
);
for (const { blocker: { pos } } of SOLIDS.slice(0, LANTERNS.length)) {
  garden.models.push(plant('grass-tuft', pos[0] + 0.6, 0, pos[2] + 0.2, 0.32));
}

/**
 * Test level: a walled courtyard (40 x 40 m) with a gate, a training hall, lanterns and crates.
 * +X is east, -Z is north. The player starts at the south gate and looks north.
 */
const base: LevelDef = {
  id: 'courtyard',
  name: 'Courtyard',
  weapons: ['fists'],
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
    ...gateDoors(0, 20),
    ...hall(),
    ...LANTERNS.map((l) => l.glow),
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
    // Dark passage behind the door of the hall.
    { shape: 'box', pos: [0, 2.1, -19.66], size: [2.6, 3.4, 0.06], color: 0x050507 },
    ...weaponRack(19.3, 6),
    ...banner(-3.2, 18.6, Math.PI, 0x9c2b1f),
    ...banner(3.2, 18.6, Math.PI, 0x9c2b1f),
    ...banner(-8.6, -10.4, 0, 0x2b3a55),
    ...banner(8.6, -10.4, 0, 0x2b3a55),
    ...hills(),
  ],
  bounds: { min: [-20.5, -1, -20.5], max: [20.5, 30, 20.5] },
  enemies: [
    // Bare hands only, until the last one: the swordsman in front of the hall waits for the end of the other fights.
    { kind: 'recruit', pos: [-4, 0, -2], yaw: Math.PI, patrol: [[-10, -2], [-10, 6], [-3, 6], [-3, -2]] },
    { kind: 'recruit', pos: [5, 0, -6], yaw: Math.PI, patrol: [[10, -7], [10, 3], [4, 3], [4, -7]] },
    { kind: 'brawler', pos: [-5, 0, -9], yaw: Math.PI },
    { kind: 'swordsman', pos: [0, 0.4, -14], yaw: Math.PI, waits: 6 },
    { kind: 'recruit', pos: [8.5, 0, 9], yaw: Math.PI, patrol: [[8.5, 9], [8.5, 4], [5, 4], [5, 9]] },
  ],
  // The door in the back wall of the hall opens when the courtyard is clear.
  exit: {
    door: { pos: [0, 2.1, -18.8], size: [2.6, 3.4, 0.3], color: DARK_WOOD, material: 'door' },
    zone: { pos: [0, 1.6, -19.0], size: [2.4, 2.4, 0.9] },
    next: 'alley',
    approach: [[0, -8], [0, -12], [0, -17]],
  },
  // Rainy night: cool moonlight, warm lanterns, wet stone.
  environment: {
    sky: { horizon: 0x2b2f4a, mid: 0x151a30, zenith: 0x070a16 },
    fog: { color: 0x1a2036, density: 0.016 },
    key: { pos: [-15, 21, -20], color: 0x8fa8ff, intensity: 1.0 },
    ambient: { sky: 0x3a4670, ground: 0x1a1612, intensity: 1.1 },
    reflections: 1.0,
    glowColor: 0xff9a3c,
    wetness: 0.85,
    rain: 1300,
    exposure: 1.15,
    bloom: { strength: 0.55, radius: 0.6, threshold: 0.9 },
    screenReflections: 0.8,
    ambientOcclusion: 0.9,
  },
};

export const courtyard: LevelDef = withGarden(base, garden, {
  fountains,
  villagers: [
    { kind: 'villager-worker', pos: [-12.5, 0, 12.5], yaw: Math.PI / 2, patrol: [[-12.5, 12.5], [-12.5, 8]] },
    { kind: 'villager-woman', pos: [9.6, 0, 0.8], yaw: -Math.PI / 2 },
  ],
}, {
  heaven: daySky({ body: 'moon', clouds: 0.62, cloudLight: 0x4b587f, cloudShade: 0x10152a, birds: undefined }),
});
