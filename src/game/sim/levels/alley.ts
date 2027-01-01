import type { BoxDef, DecorDef, LevelDef, LightDef, ModelDef } from '../level.ts';
import {
  banner, barrel, DARK_WOOD, exitDoor, gate, gateDoors, hills, lantern, ramp, RED, ROOF, STONE, tree, WALL, WOOD,
} from './kit.ts';
import { addStatue, daySky, plant, plantRow, withGarden } from './garden.ts';
import { parts } from './rock.ts';

const HALF_WIDTH = 6;
const HALF_LENGTH = 28;
/** The street is cut in two by a collapsed house at this Z. The only way through is the gap below its roof beam. */
const BARRIER_Z = 0;
/** Height of the gap. A crouched player is 1.1 m high, a standing one 1.8 m. */
export const CRAWL_GAP = 1.3;
const CRAWL_WIDTH = 2.6;

/** House front at one side of the street: plaster wall, dark beams, a roof edge and a paper window. */
function house(side: 1 | -1, z: number, length: number, height: number): { boxes: BoxDef[]; decor: DecorDef[] } {
  const x = side * (HALF_WIDTH + 1.5);
  const face = side * (HALF_WIDTH - 0.03);
  return {
    boxes: [
      { pos: [x, height / 2, z], size: [3, height, length], color: WALL, material: 'plaster' },
      { pos: [x - side * 0.5, height + 0.15, z], size: [4.6, 0.3, length + 0.4], color: ROOF, material: 'roof' },
      { pos: [x, height + 0.6, z], size: [2.6, 0.6, length - 0.6], color: ROOF, material: 'roof' },
    ],
    decor: [
      { shape: 'box', pos: [face, height - 0.5, z], size: [0.08, 0.24, length], color: DARK_WOOD, material: 'wood' },
      { shape: 'box', pos: [face, 0.25, z], size: [0.08, 0.5, length], color: 0x77726a, material: 'stone' },
      { shape: 'box', pos: [face, height / 2, z - length / 2 + 0.15], size: [0.1, height, 0.26], color: DARK_WOOD, material: 'wood' },
      { shape: 'box', pos: [face, height / 2, z + length / 2 - 0.15], size: [0.1, height, 0.26], color: DARK_WOOD, material: 'wood' },
      { shape: 'box', pos: [face, 2.0, z], size: [0.06, 1.5, Math.min(2.4, length * 0.4)], color: 0xf3d9a0, material: 'paper' },
    ],
  };
}

/** Market stall: a solid counter, four posts and a cloth roof. `side` is the side of the street it stands at. */
function stall(side: 1 | -1, z: number, cloth: number): { boxes: BoxDef[]; decor: DecorDef[] } {
  const x = side * (HALF_WIDTH - 1.1);
  const decor: DecorDef[] = [
    { shape: 'box', pos: [x - side * 0.1, 2.35, z], size: [2.3, 0.06, 2.8], color: cloth, roll: side * 0.22 },
    { shape: 'box', pos: [x - side * 1.2, 1.95, z], size: [0.05, 0.3, 2.8], color: 0xe8dcc0 },
    // Goods on the counter.
    { shape: 'sphere', pos: [x - side * 0.2, 1.06, z - 0.6], size: [0.3, 0.3, 0.3], color: 0xd0702a },
    { shape: 'sphere', pos: [x - side * 0.35, 1.05, z - 0.3], size: [0.28, 0.28, 0.28], color: 0xc8a030 },
    { shape: 'cylinder', pos: [x - side * 0.2, 1.1, z + 0.5], size: [0.3, 0.36, 0.3], color: 0x7a8f9c },
  ];
  for (const dz of [-1.3, 1.3]) {
    decor.push({ shape: 'cylinder', pos: [x + side * 0.9, 1.3, z + dz], size: [0.08, 2.6, 0.08], color: DARK_WOOD });
    decor.push({ shape: 'cylinder', pos: [x - side * 1.0, 1.05, z + dz], size: [0.08, 2.1, 0.08], color: DARK_WOOD });
  }
  return { boxes: [{ pos: [x, 0.46, z], size: [1.5, 0.92, 2.6], color: WOOD, material: 'wood' }], decor };
}

/** Collapsed house across the street. Rubble fills both sides; the roof beam in the middle leaves a low gap. */
function barrier(): { boxes: BoxDef[]; decor: DecorDef[]; models: ModelDef[] } {
  const sideWidth = HALF_WIDTH - CRAWL_WIDTH / 2;
  const sideX = CRAWL_WIDTH / 2 + sideWidth / 2;
  const boxes: BoxDef[] = [
    // The beam: its lower face is the top of the gap.
    { pos: [0, CRAWL_GAP + 0.3, BARRIER_Z], size: [CRAWL_WIDTH + 0.6, 0.6, 1.3], color: DARK_WOOD, material: 'wood' },
    { pos: [0, CRAWL_GAP + 1.5, BARRIER_Z], size: [CRAWL_WIDTH + 0.2, 1.8, 0.9], color: WALL, material: 'plaster' },
    { pos: [0, CRAWL_GAP + 2.55, BARRIER_Z + 0.1], size: [CRAWL_WIDTH + 1.4, 0.3, 2.0], color: ROOF, material: 'roof' },
  ];
  for (const side of [-1, 1]) {
    boxes.push({ pos: [side * sideX, 1.5, BARRIER_Z], size: [sideWidth, 3.0, 1.6], color: STONE, material: 'stone' });
    boxes.push({ pos: [side * (sideX + 0.4), 3.5, BARRIER_Z - 0.1], size: [sideWidth - 0.8, 1.0, 1.2], color: WALL, material: 'plaster' });
    boxes.push({ pos: [side * (sideX + 0.2), 4.15, BARRIER_Z], size: [sideWidth + 0.4, 0.3, 2.4], color: ROOF, material: 'roof' });
  }
  const decor: DecorDef[] = [
    // Broken rafters that lean on the rubble.
    { shape: 'box', pos: [-2.6, 1.9, BARRIER_Z + 1.0], size: [0.22, 4.4, 0.22], color: DARK_WOOD, material: 'wood', roll: 0.9, yaw: 0.3 },
    { shape: 'box', pos: [2.9, 1.6, BARRIER_Z - 1.0], size: [0.2, 3.8, 0.2], color: DARK_WOOD, material: 'wood', roll: -1.0, yaw: -0.2 },
    { shape: 'box', pos: [3.4, 0.12, BARRIER_Z + 1.5], size: [1.6, 0.1, 0.9], color: ROOF, material: 'roof', yaw: 0.5 },
    { shape: 'box', pos: [-3.8, 0.1, BARRIER_Z - 1.6], size: [1.3, 0.1, 0.8], color: ROOF, material: 'roof', yaw: -0.4 },
  ];
  const models: ModelDef[] = [
    { model: 'rock-cluster', pos: [-2.3, 0, BARRIER_Z + 1.2], height: 0.7, yaw: 1.0 },
    { model: 'rock-cluster', pos: [2.4, 0, BARRIER_Z - 1.2], height: 0.6, yaw: 3.0 },
    { model: 'stone-blocks', pos: [4.4, 0, BARRIER_Z + 1.5], height: 1.2, yaw: 0.6 },
    { model: 'stone-blocks', pos: [-4.5, 0, BARRIER_Z - 1.5], height: 1.1, yaw: 2.2 },
  ];
  return { boxes, decor, models };
}

const HOUSES = [
  house(-1, 21, 13.6, 5.2), house(-1, 8, 12, 6.4), house(-1, -8, 12, 5.6), house(-1, -21, 13.6, 6.2),
  house(1, 22, 11.6, 6.0), house(1, 9, 14, 5.0), house(1, -7.5, 11, 6.6), house(1, -20.5, 14.6, 5.4),
];
const STALLS = [
  stall(-1, 19, 0x9c2b1f), stall(1, 14, 0x2b5a55), stall(-1, 7, 0xc08a2a), stall(1, -8, 0x9c2b1f), stall(-1, -15, 0x2b3a55),
];
const BARRIER = barrier();
const LANTERNS = [lantern(-4.9, 24.5), lantern(4.9, 3.2), lantern(-4.9, -4.2), lantern(4.9, -24.5)];

/** Paper lanterns on ropes across the street. Each second rope carries a light. */
const ROPE_Z = [22, 16, 10, 4, -5, -11, -17, -23];
const ROPE_LANTERNS: ModelDef[] = ROPE_Z.flatMap((z, i) =>
  [-3.2, 0, 3.2].map((x, j): ModelDef => (
    // The rope hangs down in the middle.
    { model: 'paper-lantern', pos: [x + (i % 2) * 0.8, 3.7 + Math.abs(j - 1) * 0.25, z], height: 0.7 }
  )));
const ROPES: DecorDef[] = ROPE_Z.map((z) => ({ shape: 'box', pos: [0, 4.55, z], size: [HALF_WIDTH * 2, 0.03, 0.03], color: 0x2a1c12 }));
const ROPE_LIGHTS: LightDef[] = ROPE_Z.filter((_, i) => i % 2 === 0)
  .map((z) => ({ pos: [0, 3.7, z], color: 0xff8a3a, intensity: 20, range: 12, flicker: 0.3 }));

/** Behind the collapsed house the street goes up a hill: it rises by `RISE` between these two Z values. */
const RISE = 1.6;
const HILL_FOOT = -3;
const HILL_TOP = -11;
/** Height of the street at `z`. */
const streetY = (z: number): number => RISE * Math.min(1, Math.max(0, (HILL_FOOT - z) / (HILL_FOOT - HILL_TOP)));

/**
 * Puts a level that is made for level ground on the hill of the street: each object goes up by the height of the
 * street at its place. A house wall keeps its foot on the ground and gets higher.
 */
function onHill(level: LevelDef): LevelDef {
  type P3 = [number, number, number];
  const up = (pos: P3): P3 => [pos[0], pos[1] + streetY(pos[2]), pos[2]];
  const box = (b: BoxDef): BoxDef => {
    const h = streetY(b.pos[2]);
    const wall = (b.material === 'plaster' || b.material === 'stone') && b.pos[1] - b.size[1] / 2 < 0.01;
    if (!wall) return { ...b, pos: up(b.pos) };
    return { ...b, pos: [b.pos[0], b.pos[1] + h / 2, b.pos[2]], size: [b.size[0], b.size[1] + h, b.size[2]] };
  };
  const exit = level.exit!;
  return {
    ...level,
    boxes: level.boxes.map(box),
    props: level.props.map((b) => ({ ...b, pos: up(b.pos) })),
    decor: level.decor.map((d) => (d.material === 'backdrop' ? d : { ...d, pos: up(d.pos) })),
    models: level.models.map((m) => (Math.abs(m.pos[0]) > HALF_WIDTH + 2 ? m : { ...m, pos: up(m.pos) })),
    lights: level.lights.map((l) => ({ ...l, pos: up(l.pos) })),
    blockers: level.blockers.map((b) => (b.size[1] > 10 ? b : { ...b, pos: up(b.pos) })),
    enemies: level.enemies.map((e) => ({ ...e, pos: [e.pos[0], streetY(e.pos[2]) + 0.1, e.pos[2]] })),
    exit: { ...exit, door: { ...exit.door, pos: up(exit.door.pos) }, zone: { ...exit.zone, pos: up(exit.zone.pos) } },
  };
}

/** The ground of the street: level, the hill, level again. Laid after `onHill`. */
function ground(): { boxes: BoxDef[]; decor: DecorDef[] } {
  const foot: [number, number, number] = [0, 0, HILL_FOOT];
  const top: [number, number, number] = [0, RISE, HILL_TOP];
  const paved = ramp([0, 0.012, HILL_FOOT], [0, RISE + 0.012, HILL_TOP], 3.4, 0x6f6a61, 'stone', 0.024);
  return {
    boxes: [
      { pos: [0, -0.5, (30 + HILL_FOOT) / 2], size: [20, 1, 30 - HILL_FOOT], color: 0x8d8578, material: 'ground' },
      ramp(foot, top, 20, 0x8d8578, 'ground', 1),
      { pos: [0, RISE - 1.5, (HILL_TOP - 30) / 2], size: [20, 3, 30 + HILL_TOP], color: 0x8d8578, material: 'ground' },
    ],
    decor: [
      // Paved middle of the street.
      { shape: 'box', pos: [0, 0.012, 14.2], size: [3.4, 0.024, 26.4], color: 0x6f6a61, material: 'stone' },
      { shape: 'box', pos: [0, 0.012, (HILL_FOOT - 1) / 2], size: [3.4, 0.024, -HILL_FOOT - 1], color: 0x6f6a61, material: 'stone' },
      { shape: 'box', pos: paved.pos, size: paved.size, color: paved.color, material: 'stone', yaw: paved.yaw, pitch: paved.pitch },
      {
        shape: 'box', pos: [0, RISE + 0.012, (HILL_TOP - 27.4) / 2], size: [3.4, 0.024, 27.4 + HILL_TOP], color: 0x6f6a61,
        material: 'stone',
      },
    ],
  };
}

/**
 * Level 2: the lantern market at dusk. A narrow street (12 x 56 m) that goes north, cut in two by a collapsed house.
 * The player must crawl below the roof beam; the enemies cannot follow. Behind the house the street goes up a hill.
 */
const level: LevelDef = {
  id: 'alley',
  name: 'Lantern Market',
  weapons: ['katana'],
  playerStart: { pos: [0, 0, 25.5], yaw: 0 },
  boxes: [
    { pos: [0, -0.6, 0], size: [400, 1, 400], color: 0x4f4a3a },
    ...HOUSES.flatMap((h) => h.boxes),
    ...STALLS.flatMap((s) => s.boxes),
    ...BARRIER.boxes,
    ...gate(0, HALF_LENGTH),
    ...gateDoors(0, HALF_LENGTH),
    ...gate(0, -HALF_LENGTH),
    ...[-1, 1].flatMap((side): BoxDef[] => [
      { pos: [side * 4.2, 2.2, HALF_LENGTH], size: [3.6, 4.4, 0.5], color: WALL, material: 'plaster' },
      { pos: [side * 4.2, 2.2, -HALF_LENGTH], size: [3.6, 4.4, 0.5], color: WALL, material: 'plaster' },
    ]),
    ...LANTERNS.map((l) => l.glow),
  ],
  props: [
    { pos: [-4.6, 0.5, 12], size: [1, 1, 1], color: 0xa9793f, material: 'crate', hp: 100 },
    { pos: [-4.5, 1.5, 12.1], size: [1, 1, 1], color: 0xb98848, material: 'crate', hp: 100 },
    { pos: [3.2, 0.4, 20], size: [0.8, 0.8, 0.8], color: 0xa9793f, material: 'crate', hp: 100 },
    { pos: [4.6, 0.5, -14], size: [1, 1, 1], color: 0xa9793f, material: 'crate', hp: 100 },
    { pos: [-4.4, 0.5, -22], size: [1, 1, 1], color: 0xa9793f, material: 'crate', hp: 100 },
    barrel(4.9, 9.5), barrel(4.4, 10.5, 1.1), barrel(-5.0, 3.0, 0.5), barrel(-4.9, -10.2, 2.0), barrel(4.8, -19, 0.9),
    barrel(5.0, -20.1, 2.4),
  ],
  breakables: [],
  blockers: [
    { pos: [-HALF_WIDTH - 0.3, 10, 0], size: [0.6, 20, 58] },
    { pos: [HALF_WIDTH + 0.3, 10, 0], size: [0.6, 20, 58] },
    { pos: [0, 10, HALF_LENGTH], size: [14, 20, 0.6] },
    { pos: [0, 13.5, -HALF_LENGTH], size: [14, 20, 0.6] },
    // No way over the collapsed house.
    { pos: [0, 12, BARRIER_Z], size: [12, 16, 1.2] },
    ...LANTERNS.map((l) => l.blocker),
  ],
  models: [
    ...LANTERNS.flatMap((l) => l.models),
    ...ROPE_LANTERNS,
    ...BARRIER.models,
    tree('maple-tree', -12.5, 14, 12, 0.4), tree('pine-tree', 13.1, -2, 14, 1.3), tree('maple-tree', 12, -24, 11, 2.2),
    tree('pine-tree', -12.5, -16, 13, 3.1),
    { model: 'pagoda', pos: [10, -1, -62], height: 40, yaw: 0.3 },
    { model: 'pagoda', pos: [-30, -1, -50], height: 26, yaw: 1.2 },
  ],
  lights: [...LANTERNS.map((l) => l.light), ...ROPE_LIGHTS],
  decor: [
    ...HOUSES.flatMap((h) => h.decor),
    ...STALLS.flatMap((s) => s.decor),
    ...BARRIER.decor,
    ...ROPES,
    // Dark passage behind the south gate, where the player came from.
    ...banner(-2.9, 27.2, Math.PI, 0xc08a2a),
    ...banner(2.9, 27.2, Math.PI, 0xc08a2a),
    ...banner(-2.9, -27.2, 0, RED),
    ...banner(2.9, -27.2, 0, RED),
    ...hills(0x5a3a4a),
  ],
  bounds: { min: [-HALF_WIDTH - 0.5, -1, -HALF_LENGTH - 1.5], max: [HALF_WIDTH + 0.5, 30, HALF_LENGTH + 0.5] },
  enemies: [
    { kind: 'ninja', pos: [-2.5, 0, 12], yaw: Math.PI, patrol: [[-2.5, 12], [-2.5, 5], [2.5, 5], [2.5, 12]], drop: 'shurikens' },
    { kind: 'recruit', pos: [1.5, 0, 16.5], yaw: Math.PI },
    { kind: 'brawler', pos: [3, 0, 3.5], yaw: Math.PI },
    { kind: 'swordsman', pos: [-2, 0, -9], yaw: Math.PI, patrol: [[-2, -9], [-2, -18], [2.5, -18], [2.5, -9]] },
    { kind: 'ninja', pos: [3.5, 0, -15], yaw: Math.PI },
    { kind: 'brawler', pos: [-3, 0, -13], yaw: Math.PI },
    { kind: 'archer', pos: [0, 0, -24.5], yaw: Math.PI },
    // The last one: he brings the nunchaku.
    { kind: 'chainman', pos: [0.5, 0, -22], yaw: Math.PI, waits: 6 },
  ],
  exit: {
    door: exitDoor(0, -HALF_LENGTH),
    zone: { pos: [0, 1.5, -HALF_LENGTH - 0.3], size: [3.6, 3, 1.4] },
    next: 'shrine',
    approach: [[0, 4], [0, -4], [0, -24]],
  },
  // Dusk after the rain: a red sky, deep shadows between the houses, warm paper lanterns.
  environment: {
    sky: { horizon: 0xd0603a, mid: 0x5a3560, zenith: 0x141a38 },
    fog: { color: 0x4a2f44, density: 0.012 },
    key: { pos: [-22, 12, -16], color: 0xff9a66, intensity: 1.3 },
    ambient: { sky: 0x6a4a7a, ground: 0x2a1c16, intensity: 1.2 },
    reflections: 0.9,
    glowColor: 0xff8a3a,
    wetness: 0.45,
    rain: 0,
    exposure: 1.1,
    bloom: { strength: 0.4, radius: 0.6, threshold: 0.95 },
    screenReflections: 0.6,
    ambientOcclusion: 0.9,
  },
};

const HILL = onHill(level);
const GROUND = ground();


/** Plants in front of the houses, small statues and people of the market. */
const garden = parts();
const up = (x: number, z: number): [number, number, number] => [x, streetY(z), z];
addStatue(garden, 'statue-fox', up(-4.4, -25.6), 1.25, 0, 0.5);
addStatue(garden, 'statue-fox', up(3.7, -26.3), 1.25, 0, 0.5);
addStatue(garden, 'statue-monk', up(5.1, 6.4), 1.3, -Math.PI / 2, 0.4);
for (const [side, from, to] of [[-1, 27, 22.5], [1, 27, 17], [-1, 15.5, 13.5], [1, 8.8, 7.6], [-1, -6, -8.5], [1, -10.5, -13],
  [1, -16, -18], [-1, -18, -21]] as const) {
  const count = Math.max(2, Math.round((from - to) / 0.95));
  plantRow(['bush', 'azalea', 'fern', 'camellia'], [side * 5.5, from], [side * 5.5, to], 0, count, 0.75, 0.12)
    .forEach((m) => garden.models.push({ ...m, pos: up(m.pos[0], m.pos[2]) }));
}
garden.models.push(
  // Slim trees behind the houses, and wide blossoms only behind the two gates: a cherry tree is wider than the street.
  plant('cedar', -14.8, -0.1, 3, 18), plant('cedar', 14.6, -0.1, 8, 17), plant('cedar', 15, -0.1, -13, 19),
  plant('bamboo', 13.6, -0.1, 16, 10), plant('bamboo', -13.6, -0.1, -7, 10),
  plant('sakura', -8.5, -0.1, -38.5, 9), plant('sakura', 9.5, -0.1, -39.5, 8.5), plant('maple', -8, -0.1, 37, 9),
  plant('sakura', 8.5, -0.1, 38.5, 9),
);

export const alley: LevelDef = withGarden(
  { ...HILL, boxes: [...GROUND.boxes, ...HILL.boxes], decor: [...GROUND.decor, ...HILL.decor] }, garden, {
    villagers: [
      { kind: 'villager-woman', pos: [-3.4, 0, 19.6], yaw: -Math.PI / 2 },
      { kind: 'villager-elder', pos: [3.6, 0, 7.6], yaw: Math.PI / 2, patrol: [[3.6, 7.6], [3.6, 12.2]] },
      { kind: 'villager-worker', pos: [-3.3, RISE + 0.1, -15.6], yaw: -Math.PI / 2 },
    ],
  }, {
    heaven: daySky({
      clouds: 0.55, cloudLight: 0xffa06a, cloudShade: 0x5b3a5c, birds: { count: 11, height: 24, radius: 44, color: 0x1c1420 },
    }),
    petals: { count: 70, color: 0xd8552e },
  },
);
