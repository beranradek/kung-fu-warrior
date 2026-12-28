import type { BoxDef, DecorDef, LevelDef, LightDef, ModelDef } from '../level.ts';
import {
  banner, barrel, DARK_WOOD, gate, gateDoors, hills, lantern, RED, rock, ROOF, statue, STONE, tree, WALL, wall, WOOD,
} from './kit.ts';
import type { Solid } from './kit.ts';

/** Height of the upper terrace above the lower one. */
const TOP = 2.0;
/** The stairs go up from this Z to the north. */
const STAIRS_Z = 9;
const STAIRS_HALF_WIDTH = 4;
/** South edge of the upper terrace: the stairs are 4.2 m long. */
const EDGE_Z = STAIRS_Z - 4.2;

/** Shrine at the north end: stone base, red pillars, three roofs and a back wall with the inner door. */
function shrine(z: number): BoxDef[] {
  const y = TOP;
  const out: BoxDef[] = [
    { pos: [0, y + 0.2, z], size: [14, 0.4, 9], color: STONE, material: 'stone' },
    { pos: [0, y + 0.1, z + 4.9], size: [5, 0.2, 0.8], color: STONE, material: 'stone' },
    { pos: [-4.4, y + 2.6, z - 4.1], size: [5.2, 4.4, 0.4], color: WALL, material: 'plaster' },
    { pos: [4.4, y + 2.6, z - 4.1], size: [5.2, 4.4, 0.4], color: WALL, material: 'plaster' },
    { pos: [0, y + 4.4, z - 4.1], size: [3.6, 0.8, 0.4], color: WALL, material: 'plaster' },
    { pos: [-6.8, y + 2.6, z - 2.2], size: [0.4, 4.4, 3.6], color: WALL, material: 'plaster' },
    { pos: [6.8, y + 2.6, z - 2.2], size: [0.4, 4.4, 3.6], color: WALL, material: 'plaster' },
    { pos: [0, y + 4.95, z + 3.9], size: [14, 0.3, 0.4], color: DARK_WOOD, material: 'wood' },
    { pos: [0, y + 5.25, z], size: [17.5, 0.3, 12], color: ROOF, material: 'roof' },
    { pos: [0, y + 5.8, z], size: [13, 0.8, 8], color: ROOF, material: 'roof' },
    { pos: [0, y + 7.1, z], size: [9, 1.8, 5], color: RED, material: 'wood' },
    { pos: [0, y + 8.15, z], size: [12, 0.3, 8], color: ROOF, material: 'roof' },
    { pos: [0, y + 8.7, z], size: [8, 0.8, 4.4], color: ROOF, material: 'roof' },
    { pos: [0, y + 9.25, z], size: [8.6, 0.25, 0.5], color: DARK_WOOD, material: 'wood' },
  ];
  for (const x of [-6.5, -2.4, 2.4, 6.5]) {
    out.push({ pos: [x, y + 2.6, z + 3.9], size: [0.55, 4.4, 0.55], color: RED, material: 'wood' });
    out.push({ pos: [x, y + 0.5, z + 3.9], size: [0.8, 0.2, 0.8], color: STONE, material: 'stone' });
  }
  return out;
}

/** Old side gate, sunk into the ground, across the west path of the upper terrace. Its beam leaves a gap to crawl below. */
function lowGate(x: number, z: number): { boxes: BoxDef[]; decor: DecorDef[] } {
  return {
    boxes: [
      { pos: [x, TOP + 1.3 + 0.25, z], size: [5.0, 0.5, 0.5], color: RED, material: 'wood' },
      { pos: [x - 2.6, TOP + 1.05, z], size: [0.5, 2.1, 0.5], color: RED, material: 'wood' },
      { pos: [x + 2.6, TOP + 1.05, z], size: [0.5, 2.1, 0.5], color: RED, material: 'wood' },
      { pos: [x - 2.6, TOP + 0.15, z], size: [0.8, 0.3, 0.8], color: STONE, material: 'stone' },
      { pos: [x + 2.6, TOP + 0.15, z], size: [0.8, 0.3, 0.8], color: STONE, material: 'stone' },
    ],
    decor: [
      { shape: 'box', pos: [x, TOP + 2.25, z], size: [6.6, 0.3, 0.7], color: DARK_WOOD, material: 'wood' },
      { shape: 'box', pos: [x, TOP + 2.45, z], size: [7.0, 0.14, 0.9], color: ROOF, material: 'roof' },
      { shape: 'box', pos: [x, TOP + 1.85, z], size: [0.3, 0.6, 0.12], color: DARK_WOOD, material: 'wood' },
    ],
  };
}

const SHRINE_Z = -22;
const FALLEN = lowGate(-11.8, -6);
const LANTERNS = [
  lantern(-5.2, 20), lantern(5.2, 20), lantern(-5.2, STAIRS_Z + 1.2), lantern(5.2, STAIRS_Z + 1.2),
];
/** Lanterns of the upper terrace: the same model, lifted to the terrace. */
const TOP_LANTERNS = [lantern(-4.6, -8), lantern(4.6, -8), lantern(-4.4, -15.4), lantern(4.4, -15.4)].map((l) => ({
  light: { ...l.light, pos: [l.light.pos[0], l.light.pos[1] + TOP, l.light.pos[2]] } as LightDef,
  models: l.models.map((m): ModelDef => ({ ...m, pos: [m.pos[0], TOP, m.pos[2]] })),
  blocker: { ...l.blocker, pos: [l.blocker.pos[0], l.blocker.pos[1] + TOP, l.blocker.pos[2]] as [number, number, number] },
  glow: { ...l.glow, pos: [l.glow.pos[0], l.glow.pos[1] + TOP, l.glow.pos[2]] } as BoxDef,
  decor: [],
}));
const SOLIDS: Solid[] = [
  ...LANTERNS, ...TOP_LANTERNS,
  rock(-12.5, 22, 2.6, 0.4), rock(12.8, 14.5, 2.2, 2.2), rock(11.5, 26, 1.6, 4.0), rock(-13, 12, 1.8, 1.0),
  statue(-5.4, STAIRS_Z + 3.4, Math.PI), statue(5.4, STAIRS_Z + 3.4, Math.PI),
];

/**
 * Level 3: the mountain shrine at dawn. A lower terrace with rocks, a flight of stairs, and an upper terrace with the shrine.
 * Two archers hold the upper terrace, the warlord (brute) stands in front of the shrine. The level ends at the inner door.
 */
export const shrineLevel: LevelDef = {
  id: 'shrine',
  name: 'Mountain Shrine',
  playerStart: { pos: [0, 0, 28], yaw: 0 },
  boxes: [
    { pos: [0, -0.5, 16], size: [34, 1, 34], color: 0x9a9484, material: 'ground' },
    { pos: [0, (TOP - 1) / 2, -14 + EDGE_Z / 2], size: [34, TOP + 1, 28 + EDGE_Z], color: 0xa39c8c, material: 'ground' },
    { pos: [0, -0.6, 0], size: [400, 1, 400], color: 0x55604a },
    // Stone face of the upper terrace, and the foot of the side walls at the lower terrace.
    ...[-1, 1].map((side): BoxDef => (
      { pos: [side * (STAIRS_HALF_WIDTH + 5.75), TOP / 2, EDGE_Z + 0.05], size: [11.5, TOP, 0.3], color: STONE, material: 'stone' }
    )),
    ...[-1, 1].map((side): BoxDef => ({ pos: [side * 15.3, TOP / 2, 0], size: [0.6, TOP, 62], color: STONE, material: 'stone' })),
    // Edge of the upper terrace, at both sides of the stairs.
    ...[-1, 1].map((side): BoxDef => (
      { pos: [side * (STAIRS_HALF_WIDTH + 5.75), TOP + 0.25, EDGE_Z + 0.2], size: [11.5, 0.5, 0.4], color: STONE, material: 'stone' }
    )),
    ...wall(-15.3, 0, 0.6, 62).map((b): BoxDef => ({ ...b, pos: [b.pos[0], b.pos[1] + TOP, b.pos[2]] })),
    ...wall(15.3, 0, 0.6, 62).map((b): BoxDef => ({ ...b, pos: [b.pos[0], b.pos[1] + TOP, b.pos[2]] })),
    ...wall(-9, 31, 12, 0.6),
    ...wall(9, 31, 12, 0.6),
    ...wall(0, -28.3, 30, 0.6).map((b): BoxDef => ({ ...b, pos: [b.pos[0], b.pos[1] + TOP + 1.2, b.pos[2]] })),
    ...gate(0, 31),
    ...gateDoors(0, 31),
    ...shrine(SHRINE_Z),
    ...FALLEN.boxes,
    ...LANTERNS.map((l) => l.glow),
    ...TOP_LANTERNS.map((l) => l.glow),
    // Incense altar in front of the shrine.
    { pos: [0, TOP + 0.45, -12.5], size: [1.8, 0.9, 1.0], color: STONE, material: 'stone' },
  ],
  props: [
    { pos: [8.5, 0.5, 21], size: [1, 1, 1], color: 0xa9793f, material: 'crate', hp: 100 },
    { pos: [9.6, 0.5, 21.4], size: [1, 1, 1], color: 0xa9793f, material: 'crate', hp: 100 },
    { pos: [-8, TOP + 0.5, -3], size: [1, 1, 1], color: 0xa9793f, material: 'crate', hp: 100 },
    barrel(-9.5, 26.5), barrel(-10.4, 25.7, 1.3),
    { ...barrel(9.5, -11.5, 0.6), pos: [9.5, TOP + 0.53, -11.5] }, { ...barrel(10.3, -12.4, 2.0), pos: [10.3, TOP + 0.53, -12.4] },
  ],
  breakables: [],
  stairs: [{ from: [0, 0, STAIRS_Z], to: [0, TOP, EDGE_Z], width: STAIRS_HALF_WIDTH * 2, color: STONE, material: 'stone' }],
  blockers: [
    { pos: [-15.3, 10, 0], size: [0.6, 24, 62] },
    { pos: [15.3, 10, 0], size: [0.6, 24, 62] },
    { pos: [0, 10, 31], size: [31, 24, 0.6] },
    { pos: [0, 10, -28.3], size: [31, 24, 0.6] },
    // The low gate: only the gap below its beam is open.
    { pos: [-11.8, TOP + 6, -6], size: [6.6, 8, 0.5] },
    ...SOLIDS.map((o) => o.blocker),
  ],
  models: [
    ...SOLIDS.flatMap((o) => o.models),
    tree('pine-tree', -19.5, 20, 15, 0.4), tree('pine-tree', 20, 8, 17, 1.3), tree('pine-tree', -20, -4, 16, 2.2),
    tree('maple-tree', 19.5, -14, 12, 3.1), tree('pine-tree', -19, -22, 18, 0.9), tree('pine-tree', 10, -33, 19, 4.0),
    tree('pine-tree', -9, -33.5, 17, 5.1), tree('maple-tree', 14, 34.5, 11, 2.7), tree('pine-tree', -14, 35, 14, 1.9),
    { model: 'rock-cluster', pos: [13.6, TOP, -3], height: 0.9, yaw: 0.6 },
    { model: 'rock-cluster', pos: [-6.5, 0, 14], height: 0.7, yaw: 2.4 },
    { model: 'rock-large', pos: [24, -1, -30], height: 9, yaw: 1.4 },
    { model: 'rock-large', pos: [-27, -1, -18], height: 11, yaw: 3.4 },
    { model: 'pagoda', pos: [-44, 4, -70], height: 30, yaw: 0.7 },
    { model: 'paper-lantern', pos: [-4.4, TOP + 3.9, SHRINE_Z + 4.4], height: 0.75 },
    { model: 'paper-lantern', pos: [0, TOP + 3.9, SHRINE_Z + 4.4], height: 0.75 },
    { model: 'paper-lantern', pos: [4.4, TOP + 3.9, SHRINE_Z + 4.4], height: 0.75 },
  ],
  lights: [
    ...LANTERNS.map((l) => l.light), ...TOP_LANTERNS.map((l) => l.light),
    { pos: [0, TOP + 3.8, SHRINE_Z + 4.8], color: 0xff7a3a, intensity: 18, range: 12, flicker: 0.25 },
  ],
  decor: [
    // Stone path from the gate to the stairs and on to the shrine.
    { shape: 'box', pos: [0, 0.012, 20], size: [3.2, 0.024, 22], color: 0x6f6a61, material: 'stone' },
    { shape: 'box', pos: [0, TOP + 0.012, -6], size: [3.2, 0.024, 22.8], color: 0x6f6a61, material: 'stone' },
    // Incense bowl with a glowing core on the altar.
    { shape: 'cylinder', pos: [0, TOP + 1.02, -12.5], size: [0.6, 0.24, 0.6], color: 0x6a5a3a },
    { shape: 'sphere', pos: [0, TOP + 1.14, -12.5], size: [0.34, 0.12, 0.34], color: 0xffa050, material: 'glow' },
    // Paper screens of the shrine and the dark room behind the inner door.
    { shape: 'box', pos: [-4.4, TOP + 2.5, SHRINE_Z - 3.86], size: [4.4, 3.0, 0.06], color: 0xf3ead2, material: 'paper' },
    { shape: 'box', pos: [4.4, TOP + 2.5, SHRINE_Z - 3.86], size: [4.4, 3.0, 0.06], color: 0xf3ead2, material: 'paper' },
    { shape: 'box', pos: [0, TOP + 2.2, SHRINE_Z - 5.2], size: [3.6, 3.6, 0.06], color: 0x050507 },
    { shape: 'box', pos: [-1.85, TOP + 2.2, SHRINE_Z - 4.7], size: [0.06, 3.6, 1.0], color: 0x050507 },
    { shape: 'box', pos: [1.85, TOP + 2.2, SHRINE_Z - 4.7], size: [0.06, 3.6, 1.0], color: 0x050507 },
    { shape: 'box', pos: [0, TOP + 0.41, SHRINE_Z + 1.2], size: [4, 0.03, 6.4], color: WOOD, material: 'wood' },
    ...banner(-3.2, 29.6, Math.PI, 0x2b3a55),
    ...banner(3.2, 29.6, Math.PI, 0x2b3a55),
    ...banner(-8.4, -16.5, 0, RED).map((d): DecorDef => ({ ...d, pos: [d.pos[0], d.pos[1] + TOP, d.pos[2]] })),
    ...banner(8.4, -16.5, 0, RED).map((d): DecorDef => ({ ...d, pos: [d.pos[0], d.pos[1] + TOP, d.pos[2]] })),
    ...FALLEN.decor,
    ...hills(0x7a8aa0),
  ],
  bounds: { min: [-15.5, -1, -29], max: [15.5, 30, 31.5] },
  enemies: [
    { kind: 'ninja', pos: [-6, 0, 18], yaw: Math.PI, patrol: [[-8, 18], [-8, 12], [-2.5, 12], [-2.5, 18]] },
    { kind: 'brawler', pos: [7, 0, 15], yaw: Math.PI },
    { kind: 'guard', pos: [0, TOP, 2.5], yaw: Math.PI, patrol: [[-3, 3], [3, 3]] },
    { kind: 'archer', pos: [-9, TOP, -10], yaw: Math.PI },
    { kind: 'archer', pos: [9.5, TOP, -8], yaw: Math.PI },
    { kind: 'guard', pos: [5, TOP, -13], yaw: Math.PI, patrol: [[6, -13], [6, -5], [10.5, -5], [10.5, -13]] },
    { kind: 'brute', pos: [0, TOP, -15.2], yaw: Math.PI },
  ],
  exit: {
    door: { pos: [0, TOP + 2.2, SHRINE_Z - 4.1], size: [3.6, 3.6, 0.3], color: DARK_WOOD, material: 'door' },
    zone: { pos: [0, TOP + 1.9, SHRINE_Z - 4.4], size: [3.2, 3, 1.3] },
    next: 'tidegate',
    approach: [[0, STAIRS_Z + 1], [0, EDGE_Z - 1], [2.6, -10], [2.6, -14.5], [0, SHRINE_Z + 3]],
  },
  // Dawn in the mountains: cold mist, a low golden sun, pale sky.
  environment: {
    sky: { horizon: 0xf0c9a0, mid: 0x9fb4c8, zenith: 0x4a6a9a },
    fog: { color: 0xb9c2c8, density: 0.02 },
    key: { pos: [24, 14, 10], color: 0xffd9a8, intensity: 2.4 },
    ambient: { sky: 0x9ab0c8, ground: 0x5a5244, intensity: 1.5 },
    reflections: 0.7,
    glowColor: 0xffb060,
    wetness: 0.2,
    rain: 0,
    exposure: 1.0,
    bloom: { strength: 0.35, radius: 0.6, threshold: 0.95 },
    screenReflections: 0.3,
    ambientOcclusion: 0.9,
  },
};
