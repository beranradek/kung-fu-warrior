import type { Area, BoxDef, DecorDef, LevelDef, LightDef, ModelDef, PondDef } from '../level.ts';
import {
  banner, barrel, DARK_WOOD, gate, gateDoors, hills, lantern, potionChest, ramp, RED, ROOF, starBarrel, STONE, WALL, wall, WOOD,
} from './kit.ts';
import { addPond, addStatue, daySky, groundWithPond, plant, plantRow } from './garden.ts';
import type { PlantKind } from './garden.ts';
import { parts, rockLevel } from './rock.ts';

/**
 * Map (x to the east, -z to the north): gate at z 56, garden path, pond with an arched bridge at z 22 to 34, inner gate at
 * z 14, round plaza of the boss around (0, -8), stairs and hall of the temple at z -31.
 */
const HALF = 17;
const SOUTH = 56;
const NORTH = -34;
/** Middle and radius of the plaza. */
const PLAZA = { z: -8, r: 14.5 };
const POND = { x: 0, z: 28, sx: 25, sz: 11 };
const BRIDGE_TOP = 1.15;
const PINK = 0xf2a7c0;
/** Place of the boss (x, z), and the distance of the chests from it. */
const BOSS = [0, -14] as const;
const CHEST_RING = 7;
/** Each barrel with stars stands at a random place in its areas: beside the paths, and two in the yard of the boss. */
const STAR_BARRELS: Area[][] = [
  [[-14, 37, -3, 51], [3, 37, 14, 51]], [[-14, 15, -3, 21], [3, 15, 14, 21]], [[-14, -23, -4, 11]], [[4, -23, 14, 11]],
];

const p = parts();
const ponds: PondDef[] = [];

groundWithPond(p, [-HALF - 1, NORTH - 6], [HALF + 1, SOUTH + 2], 0, 1, 0x7d9a5c, 'grass', POND);
p.boxes.push({ pos: [0, -1.1, 0], size: [500, 1, 500], color: 0x6b8a50, material: 'grass' });
addPond(p, ponds, POND, 0, 16, [-2.2, 2.2]);

// Walls with a stone foot, the two gates.
const walls: BoxDef[] = [
  ...wall(-HALF, (SOUTH + NORTH) / 2, 0.6, SOUTH - NORTH), ...wall(HALF, (SOUTH + NORTH) / 2, 0.6, SOUTH - NORTH),
  ...wall(-9.8, SOUTH, 14.4, 0.6), ...wall(9.8, SOUTH, 14.4, 0.6), ...wall(0, NORTH, HALF * 2, 0.6),
  ...wall(-9.8, 14, 14.4, 0.6), ...wall(9.8, 14, 14.4, 0.6),
];
p.boxes.push(...walls, ...gate(0, SOUTH), ...gateDoors(0, SOUTH), ...gate(0, 14));
for (const side of [-1, 1]) {
  p.decor.push({ shape: 'box', pos: [side * (HALF - 0.38), 0.3, 11], size: [0.2, 0.6, 89], color: 0x77726a, material: 'stone' });
  p.blockers.push({ pos: [side * HALF, 12, 11], size: [0.6, 24, 92] });
  p.blockers.push({ pos: [side * 9.8, 12, 14], size: [14.4, 24, 0.6] });
}
p.blockers.push({ pos: [0, 12, SOUTH], size: [36, 24, 0.6] }, { pos: [0, 12, NORTH], size: [36, 24, 0.6] });
p.blockers.push({ pos: [0, 14.5, 14], size: [6, 19, 0.6] });

// Path: from the gate to the bridge, from the bridge to the plaza, and on to the temple.
const paving = (z0: number, z1: number, width: number, up = 0.012): void => {
  p.decor.push({ shape: 'box', pos: [0, up, (z0 + z1) / 2], size: [width, 0.024, z0 - z1], color: 0x8f897c, material: 'stone' });
  for (const side of [-1, 1]) {
    p.decor.push({ shape: 'box', pos: [side * (width / 2 + 0.12), up + 0.03, (z0 + z1) / 2], size: [0.24, 0.08, z0 - z1],
      color: 0x6d675c, material: 'stone' });
  }
};
paving(SOUTH, 35, 3.6);
paving(21.2, 5, 3.6);
p.decor.push(
  { shape: 'cylinder', pos: [0, 0.01, PLAZA.z], size: [PLAZA.r * 2, 0.04, PLAZA.r * 2], color: 0x77726a, material: 'stone' },
  { shape: 'cylinder', pos: [0, 0.02, PLAZA.z], size: [PLAZA.r * 1.9, 0.04, PLAZA.r * 1.9], color: 0xa9a192, material: 'ground' },
  { shape: 'cylinder', pos: [0, 0.03, PLAZA.z], size: [PLAZA.r * 0.94, 0.04, PLAZA.r * 0.94], color: 0x8c3a2c, material: 'stone' },
  { shape: 'cylinder', pos: [0, 0.036, PLAZA.z], size: [PLAZA.r * 0.88, 0.04, PLAZA.r * 0.88], color: 0xb8b0a0, material: 'ground' },
);

// Arched bridge over the pond: ramp, level middle, ramp; red rails.
{
  const z0 = POND.z + POND.sz / 2 + 0.9;
  const z1 = POND.z - POND.sz / 2 - 0.9;
  const mid = 1.6;
  const deck = 0x8a5a38;
  p.boxes.push(
    ramp([0, 0, z0], [0, BRIDGE_TOP, POND.z + mid], 3.4, deck, 'wood', 0.22),
    ramp([0, 0, z1], [0, BRIDGE_TOP, POND.z - mid], 3.4, deck, 'wood', 0.22),
    { pos: [0, BRIDGE_TOP - 0.11, POND.z], size: [3.4, 0.22, mid * 2 + 0.06], color: deck, material: 'wood' },
  );
  const height = (z: number): number => BRIDGE_TOP * Math.min(1, (z > POND.z ? z0 - z : z - z1) / (z0 - POND.z - mid));
  for (const x of [-1.62, 1.62]) {
    const posts = 9;
    for (let i = 0; i < posts; i++) {
      const z = z0 - 0.3 + ((z1 + 0.3 - (z0 - 0.3)) * i) / (posts - 1);
      p.decor.push(
        { shape: 'box', pos: [x, height(z) + 0.45, z], size: [0.13, 1.05, 0.13], color: RED, material: 'wood' },
        { shape: 'sphere', pos: [x, height(z) + 1.04, z], size: [0.19, 0.19, 0.19], color: 0xb98a34 },
      );
    }
    for (const up of [0.42, 0.86]) {
      for (const [from, to] of [[z0 - 0.2, POND.z + mid], [z1 + 0.2, POND.z - mid]] as const) {
        const rail = ramp([x, height(from) + up, from], [x, BRIDGE_TOP + up, to], 0.09, RED, 'wood', 0.09);
        p.decor.push({ shape: 'box', ...rail });
      }
      p.decor.push({ shape: 'box', pos: [x, BRIDGE_TOP + up - 0.045, POND.z], size: [0.09, 0.09, mid * 2 + 0.1], color: RED,
        material: 'wood' });
    }
    p.blockers.push({ pos: [x * 1.08, 1.2, POND.z], size: [0.2, 2.4, z0 - z1 - 0.5] });
    for (const z of [POND.z + mid, POND.z - mid]) {
      p.decor.push({ shape: 'cylinder', pos: [x * 0.85, 0.35, z], size: [0.24, 1.5, 0.24], color: DARK_WOOD, material: 'wood' });
    }
  }
}

// Temple at the north end: a high base with stairs, pillars and three roofs. It is scenery: its door is shut.
{
  const z = -29.4;
  p.boxes.push(
    { pos: [0, 0.5, z], size: [21, 1, 7], color: STONE, material: 'stone' },
    { pos: [0, 3, z - 2.6], size: [18, 4.2, 0.5], color: WALL, material: 'plaster' },
    { pos: [0, 5.3, z + 2.6], size: [19, 0.4, 0.5], color: DARK_WOOD, material: 'wood' },
    { pos: [0, 5.7, z - 0.4], size: [24, 0.35, 10.4], color: ROOF, material: 'roof' },
    { pos: [0, 6.4, z - 0.8], size: [18, 1.0, 6.4], color: ROOF, material: 'roof' },
    { pos: [0, 7.8, z - 1], size: [12, 2.0, 4.6], color: RED, material: 'wood' },
    { pos: [0, 9.0, z - 1], size: [16, 0.35, 7.6], color: ROOF, material: 'roof' },
    { pos: [0, 9.6, z - 1], size: [11, 0.9, 4.4], color: ROOF, material: 'roof' },
    { pos: [0, 10.2, z - 1], size: [11.8, 0.28, 0.5], color: DARK_WOOD, material: 'wood' },
  );
  p.stairs.push({ from: [0, 0, z + 5.2], to: [0, 1, z + 3.5], width: 6, steps: 6, color: STONE, material: 'stone' });
  for (const x of [-9, -5.4, -1.9, 1.9, 5.4, 9]) {
    p.boxes.push(
      { pos: [x, 3.1, z + 2.6], size: [0.5, 4.2, 0.5], color: RED, material: 'wood' },
      { pos: [x, 1.1, z + 2.6], size: [0.75, 0.2, 0.75], color: STONE, material: 'stone' },
    );
  }
  for (const x of [-7, -3.8, 3.8, 7]) {
    p.decor.push({ shape: 'box', pos: [x, 2.9, z - 2.3], size: [2.4, 2.8, 0.06], color: 0xf3ead2, material: 'paper' });
  }
  p.decor.push({ shape: 'box', pos: [0, 2.7, z - 2.28], size: [3, 3.4, 0.12], color: DARK_WOOD, material: 'door' });
  for (const x of [-7.2, -3.6, 0, 3.6, 7.2]) p.models.push({ model: 'paper-lantern', pos: [x, 4.2, z + 3.1], height: 0.85 });
  for (const x of [-5.4, 5.4]) p.lights.push({ pos: [x, 4.2, z + 3.4], color: 0xff8a4a, intensity: 22, range: 13, flicker: 0.2 });
}

// Ropes with paper lanterns, from the inner gate across the plaza: a feast is on.
const rope = (x0: number, z0: number, x1: number, z1: number, count: number, y = 5): ModelDef[] => {
  const length = Math.hypot(x1 - x0, z1 - z0);
  const yaw = Math.atan2(x1 - x0, z1 - z0);
  p.decor.push({ shape: 'box', pos: [(x0 + x1) / 2, y + 0.28, (z0 + z1) / 2], size: [0.03, 0.03, length], color: 0x2a1c12, yaw });
  for (const [x, z] of [[x0, z0], [x1, z1]] as const) {
    p.decor.push({ shape: 'cylinder', pos: [x, y / 2 + 0.2, z], size: [0.14, y + 0.4, 0.14], color: RED, material: 'wood' });
    p.blockers.push({ pos: [x, 2, z], size: [0.2, 4, 0.2] });
  }
  return Array.from({ length: count }, (_, i): ModelDef => {
    const t = (i + 0.5) / count;
    return { model: 'paper-lantern', pos: [x0 + (x1 - x0) * t, y - 0.55, z0 + (z1 - z0) * t], height: 0.62 };
  });
};
p.models.push(...rope(-15, 4.6, 15, 4.6, 9), ...rope(-15.4, -20.8, 15.4, -20.8, 9));
p.lights.push({ pos: [0, 4.2, 4.6], color: 0xff9a5a, intensity: 18, range: 13, flicker: 0.2 });

const LANTERNS = [
  lantern(-3, 47), lantern(3, 38), lantern(-3.2, 17.2), lantern(3.2, 17.2), lantern(-11.4, 2.2), lantern(11.4, 2.2), lantern(-13.6, -15),
  lantern(13.6, -15),
];
for (const l of LANTERNS) {
  p.models.push(...l.models);
  p.boxes.push(l.glow);
  p.blockers.push(l.blocker);
  const light: LightDef = { ...l.light, intensity: 14, range: 10 };
  p.lights.push(light);
}

// Statues: a row of guards on the way, dragons and swordsmen around the plaza, cranes at the water.
addStatue(p, 'guardian-statue', [-4, 0, 52.4], 1.9, 0, 0.3);
addStatue(p, 'guardian-statue', [4, 0, 52.4], 1.9, 0, 0.3);
addStatue(p, 'statue-monk', [-10.6, 0, 43], 2.0, 1.2, 0.5);
addStatue(p, 'statue-fox', [4.6, 0, 42.6], 1.3, -1.2, 0.45);
addStatue(p, 'statue-crane', [-7.6, 0, 36.4], 1.9, 2.6, 0.25);
addStatue(p, 'statue-crane', [8.4, 0, 19.6], 1.9, 0.4, 0.25);
addStatue(p, 'statue-dragon', [-6.4, 0, 9.6], 2.4, 0.5, 0.7);
addStatue(p, 'statue-dragon', [6.4, 0, 9.6], 2.4, -0.5, 0.7);
addStatue(p, 'statue-swordsman', [-15, 0, -8], 3.0, Math.PI / 2, 0.8);
addStatue(p, 'statue-swordsman', [15, 0, -8], 3.0, -Math.PI / 2, 0.8);

// Cherry trees: along the path and a ring around the plaza. Each has a trunk that is solid.
const sakura = (x: number, z: number, height: number): void => {
  p.models.push(plant('sakura', x, 0, z, height));
  p.blockers.push({ pos: [x, 1.2, z], size: [0.55, 2.4, 0.55] });
};
for (const [x, z, h] of [
  [-6.6, 49.2, 6.2], [7, 46.4, 7], [-6, 40.2, 6.4], [10.5, 38, 7], [-11.4, 47.6, 6.6], [11.6, 50.6, 6.6], [-11.8, 36.4, 6],
  [-10.4, 19.3, 6.2], [11.9, 19.6, 5.4], [-11.8, 8.7, 6.3], [11.8, 8.7, 6.3], [-11.6, -1.5, 6.6], [11.6, -1.6, 6.6],
  [-11, -20.4, 5], [11, -20.4, 5], [-11.9, -24, 4.6], [11.9, -24, 4.6],
] as const) sakura(x, z, h);
p.models.push(
  // Behind the walls: more blossoms, dark cedars and far towers.
  plant('sakura', -22.8, 0, 30.4, 9), plant('sakura', 23.2, 0, 24, 9.5), plant('sakura', -23.2, 0, -6, 9.5),
  plant('sakura', 22.8, 0, -12, 9),
  plant('sakura', -10.5, 0, 61.8, 9), plant('cedar', 23, 0, 6, 18), plant('cedar', -23.5, 0, 14, 19), plant('cedar', -22.6, 0, -22, 21),
  plant('cedar', 23, 0, -28, 20), plant('cedar', -9, 0, -42, 20), plant('cedar', 8, 0, -43, 22), plant('cedar', 22, 0, 44, 18),
  plant('cedar', -23, 0, 47, 17),
  { model: 'pagoda', pos: [40, -2, -70], height: 44, yaw: 0.4 }, { model: 'pagoda', pos: [-58, -2, -44], height: 32, yaw: 1.1 },
);

// Beds of flowers and bushes.
const BED: PlantKind[] = ['azalea', 'bush', 'flowers', 'camellia', 'bush', 'hydrangea'];
for (const side of [-1, 1]) {
  p.models.push(
    ...plantRow(BED, [side * 15.9, 54], [side * 15.9, 35.4], 0, 17, 0.95),
    ...plantRow(BED, [side * 15.9, 20.5], [side * 15.9, 15], 0, 6, 0.95),
    // With gaps for the swordsman and the lantern post.
    ...plantRow(BED, [side * 15.8, 12.6], [side * 15.8, -5.6], 0, 15, 0.95),
    ...plantRow(BED, [side * 15.8, -10.4], [side * 15.8, -19.6], 0, 8, 0.95),
    ...plantRow(BED, [side * 15.8, -22.6], [side * 15.8, -25], 0, 3, 0.95),
    ...plantRow(['flowers', 'grass-tuft', 'lavender'], [side * 2.4, 54], [side * 2.4, 36.4], 0, 16, 0.42),
    ...plantRow(['azalea', 'bush'], [side * 4.2, 15.3], [side * 14, 15.3], 0, 9, 0.85),
    ...plantRow(['flowers', 'azalea', 'grass-tuft'], [side * 4.4, 12.6], [side * 12, 12.6], 0, 7, 0.7),
    ...plantRow(['bush', 'azalea', 'fern'], [side * 11.4, -26.5], [side * 15.5, -26.5], 0, 5, 0.9),
    ...plantRow(['grass-tuft'], [side * 6, 53], [side * 13, 36.6], 0, 14, 0.45, 2.2),
    ...plantRow(['grass-tuft', 'flowers'], [side * 5, 20], [side * 13, 16.6], 0, 8, 0.42, 1),
  );
}

const decor: DecorDef[] = [
  ...banner(-3.3, 54.6, Math.PI, PINK), ...banner(3.3, 54.6, Math.PI, PINK), ...banner(-3.3, 12.8, Math.PI, RED),
  ...banner(3.3, 12.8, Math.PI, RED),
  ...banner(-7.6, -23.6, 0, RED), ...banner(7.6, -23.6, 0, RED), ...hills(0x8f8fb4),
  // Bench at the pond.
  { shape: 'box', pos: [5.6, 0.42, 36.2], size: [1.8, 0.08, 0.46], color: WOOD, material: 'wood' },
  { shape: 'box', pos: [4.95, 0.2, 36.2], size: [0.1, 0.4, 0.4], color: DARK_WOOD, material: 'wood' },
  { shape: 'box', pos: [6.25, 0.2, 36.2], size: [0.1, 0.4, 0.4], color: DARK_WOOD, material: 'wood' },
];
p.decor.push(...decor);
p.blockers.push({ pos: [5.6, 0.25, 36.2], size: [1.8, 0.5, 0.46] });

/**
 * Last level: the garden of the cherry trees in the evening sun, on the day of the spring feast. A path goes over a koi
 * pond to the round plaza in front of the temple, where the black shogun waits. The game ends when all enemies are dead.
 */
export const sakuraLevel: LevelDef = rockLevel(p, {
  id: 'sakura',
  name: 'Sakura Garden',
  weapons: ['katana', 'nunchaku', 'shuriken', 'staff'],
  playerStart: { pos: [0, 0, 52], yaw: 0 },
  ponds,
  props: [
    barrel(-9.4, 53.6), barrel(-8.5, 54, 1.4), { pos: [8.8, 0.5, 53.4], size: [1, 1, 1], color: 0xa9793f, material: 'crate', hp: 100 },
    barrel(12.4, 11.6, 0.3), barrel(-12.2, 11.4, 1.8),
  ],
  // A ring of chests around the place where the boss waits.
  breakables: [-1, 1].flatMap((side) => [-1, 1].map((end) => {
    const [x, z] = [side * CHEST_RING * Math.SQRT1_2, end * CHEST_RING * Math.SQRT1_2];
    // The front looks at the boss.
    return potionChest(BOSS[0] + x, BOSS[1] + z, Math.atan2(-x, -z));
  })),
  scatter: STAR_BARRELS.map((areas) => ({ box: starBarrel, areas })),
  // Help before the last fight.
  pickups: [
    { kind: 'health', pos: [-4.6, 0, 16.6] }, { kind: 'shurikens', pos: [4.6, 0, 16.6] }, { kind: 'health', pos: [-10, 0, -22] },
    { kind: 'health', pos: [10, 0, -22] },
  ],
  bounds: { min: [-HALF, -2, NORTH], max: [HALF, 30, SOUTH + 0.5] },
  enemies: [
    { kind: 'swordsman', pos: [2, 0, 41], yaw: Math.PI, patrol: [[2, 41], [-3, 41], [-3, 45], [2, 45]] },
    { kind: 'ninja', pos: [0, BRIDGE_TOP + 0.05, 28], yaw: Math.PI },
    { kind: 'archer', pos: [-5.4, 0, 18.6], yaw: Math.PI },
    { kind: 'chainman', pos: [5.6, 0, 18.4], yaw: Math.PI },
    // Three ninjas in front of the plaza: the boss waits until they are dead, or until the player comes near.
    { kind: 'ninja', pos: [-3.4, 0, 8], yaw: Math.PI, drop: 'potion' },
    { kind: 'ninja', pos: [5.4, 0, 3.4], yaw: Math.PI, drop: 'potion' },
    { kind: 'ninja', pos: [-6, 0, 0], yaw: Math.PI, drop: 'potion' },
    { kind: 'shogun', pos: [BOSS[0], 0.05, BOSS[1]], yaw: Math.PI, waits: 6 },
  ],
  villagers: [
    { kind: 'villager-elder', pos: [5.4, 0, 37.2], yaw: Math.PI },
    { kind: 'villager-woman', pos: [-9.6, 0, 40], yaw: -1.2, patrol: [[-9.6, 40], [-9.2, 45.6]] },
    { kind: 'villager-worker', pos: [11, 0, 44], yaw: Math.PI / 2, patrol: [[11, 44], [11, 49]] },
  ],
  // Evening of a spring day: low golden sun over the temple, pink clouds.
  environment: {
    sky: { horizon: 0xffcfae, mid: 0xb7b2dc, zenith: 0x5670b4 },
    heaven: daySky({ clouds: 0.5, cloudLight: 0xffe2d2, cloudShade: 0xa694bc,
      birds: { count: 14, height: 30, radius: 48, color: 0x4a3e52 } }),
    petals: { count: 420, color: 0xffc3d6 },
    fog: { color: 0xe2c6c8, density: 0.0065 },
    key: { pos: [-20, 17, -18], color: 0xffd9a6, intensity: 2.8 },
    ambient: { sky: 0xb8b4e0, ground: 0x7a6a58, intensity: 1.6 },
    reflections: 0.7,
    glowColor: 0xffb070,
    wetness: 0.12,
    rain: 0,
    exposure: 1.0,
    bloom: { strength: 0.38, radius: 0.6, threshold: 0.95 },
    screenReflections: 0.35,
    ambientOcclusion: 0.9,
  },
});
