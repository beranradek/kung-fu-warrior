import type { BlockerDef, BoxDef, DecorDef, LightDef, ModelDef } from '../level.ts';

/** Shared parts of the levels: colours, walls, gates, lanterns, props and far scenery. */
export const STONE = 0x8a8478;
export const WALL = 0xd9d2c0;
export const WOOD = 0x6b3f26;
export const DARK_WOOD = 0x3d2418;
export const ROOF = 0x2f3d46;
export const RED = 0x9c2b1f;

export function wall(x: number, z: number, sx: number, sz: number): BoxDef[] {
  return [
    { pos: [x, 1.6, z], size: [sx, 3.2, sz], color: WALL, material: 'plaster' },
    { pos: [x, 3.35, z], size: [sx + 0.5, 0.3, sz + 0.5], color: ROOF, material: 'roof' },
  ];
}

/** Gate: two posts and two beams. The opening is 3.95 m wide. */
export function gate(x: number, z: number): BoxDef[] {
  return [
    { pos: [x - 2.2, 2.2, z], size: [0.45, 4.4, 0.45], color: RED, material: 'wood' },
    { pos: [x + 2.2, 2.2, z], size: [0.45, 4.4, 0.45], color: RED, material: 'wood' },
    { pos: [x, 4.55, z], size: [6.4, 0.4, 0.6], color: DARK_WOOD, material: 'wood' },
    { pos: [x, 3.7, z], size: [5.2, 0.3, 0.4], color: RED, material: 'wood' },
  ];
}

/** Closed doors of a gate that do not open: the level ends here. */
export function gateDoors(x: number, z: number): BoxDef[] {
  return [
    { pos: [x - 1.0, 1.7, z], size: [1.95, 3.4, 0.22], color: DARK_WOOD, material: 'door' },
    { pos: [x + 1.0, 1.7, z], size: [1.95, 3.4, 0.22], color: DARK_WOOD, material: 'door' },
    { pos: [x, 1.6, z + 0.16], size: [3.6, 0.22, 0.14], color: WOOD, material: 'wood' },
  ];
}

/** The door of a gate that opens when the level is clear. It fills the gate of `gate()`. */
export function exitDoor(x: number, z: number): BoxDef {
  return { pos: [x, 1.75, z], size: [3.95, 3.5, 0.22], color: DARK_WOOD, material: 'door' };
}

/** Height of the light chamber of the stone lantern model, as a part of the model height. */
export const LANTERN_HEIGHT = 1.9;
export const LANTERN_LIGHT_Y = LANTERN_HEIGHT * 0.62;

/** Stone lantern: model + invisible collider + a small glowing core that also places a point light. */
export function lantern(x: number, z: number): Solid & { glow: BoxDef; light: LightDef } {
  return {
    light: { pos: [x, LANTERN_LIGHT_Y, z], color: 0xff9a3c, intensity: 22, range: 13, flicker: 0.5 },
    decor: [],
    models: [{ model: 'stone-lantern', pos: [x, 0, z], height: LANTERN_HEIGHT }],
    blocker: { pos: [x, LANTERN_HEIGHT / 2, z], size: [0.7, LANTERN_HEIGHT, 0.7] },
    glow: { pos: [x, LANTERN_LIGHT_Y, z], size: [0.2, 0.22, 0.2], color: 0xffc070, material: 'glow' },
  };
}

/** Solid object made of a visible round shape and an invisible box collider. */
export interface Solid {
  decor: DecorDef[];
  models: ModelDef[];
  blocker: { pos: [number, number, number]; size: [number, number, number] };
}

/** Wooden barrel: a physics prop that one katana hit breaks. */
export function barrel(x: number, z: number, yaw = 0): BoxDef {
  return { pos: [x, 0.53, z], size: [0.72, 1.05, 0.72], color: 0x7a4a2a, material: 'barrel', yaw, hp: 50 };
}

/** Chest with a healing potion. It stands fixed; one katana hit breaks it. */
export function potionChest(x: number, z: number, yaw = 0): BoxDef {
  return { pos: [x, 0.36, z], size: [1, 0.62, 0.6], color: 0x7a4a2a, material: 'potion-chest', yaw, hp: 50, drop: { kind: 'potion' } };
}

/** Barrel with a supply of throwing stars, for `LevelDef.scatter`. */
export const starBarrel: BoxDef = { ...barrel(0, 0), material: 'star-barrel', drop: { kind: 'shurikens', amount: 10 } };

/** Wooden training dummy: fixed in place, three katana hits break it. */
export function trainingPost(x: number, z: number, yaw: number): BoxDef {
  return { pos: [x, 1.0, z], size: [0.5, 1.85, 0.5], color: 0x7a4a2a, material: 'training-dummy', yaw, hp: 150 };
}

/** Banner on a pole: two-tone cloth, no symbol. */
export function banner(x: number, z: number, yaw: number, cloth: number): DecorDef[] {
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
export function tree(kind: 'maple-tree' | 'pine-tree', x: number, z: number, height: number, yaw: number): ModelDef {
  return { model: kind, pos: [x, -0.2, z], height, yaw };
}

/** Rock with a box collider that is a little smaller than the model. */
export function rock(x: number, z: number, height: number, yaw: number): Solid {
  return {
    decor: [],
    models: [{ model: 'rock-large', pos: [x, -0.1, z], height, yaw }],
    blocker: { pos: [x, height * 0.4, z], size: [height * 1.0, height * 0.8, height * 0.9] },
  };
}

export function statue(x: number, z: number, yaw: number): Solid {
  return {
    decor: [],
    models: [{ model: 'guardian-statue', pos: [x, 0, z], height: 2.1, yaw }],
    blocker: { pos: [x, 1.05, z], size: [1.0, 2.1, 1.0] },
  };
}

/** Ring of far hills. The fog turns them into silhouettes. */
export function hills(color = 0x4a3a55): DecorDef[] {
  const out: DecorDef[] = [];
  const count = 14;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + 0.2;
    const d = 120 + (i % 3) * 18;
    const h = 34 + ((i * 7) % 5) * 9;
    const pos: [number, number, number] = [Math.cos(a) * d, h / 2 - 4, Math.sin(a) * d];
    out.push({ shape: 'cone', pos, size: [h * 2.6, h, h * 2.6], color, material: 'backdrop' });
  }
  return out;
}

/** Weapon rack with staffs, against the east wall. */
export function weaponRack(x: number, z: number): DecorDef[] {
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


type Point = [number, number, number];

/** Centre, yaw and pitch of a slab of `thickness` whose top face goes from the point `from` to the point `to`. */
function slab(from: Point, to: Point, thickness: number): { pos: Point; length: number; yaw: number; pitch: number } {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const flat = Math.hypot(dx, dz);
  const angle = Math.atan2(dy, flat);
  // The normal of the top face looks up and back down the slope.
  const back = (Math.sin(angle) * thickness) / 2 / (flat || 1);
  const pos: Point = [
    (from[0] + to[0]) / 2 + dx * back, (from[1] + to[1]) / 2 - (Math.cos(angle) * thickness) / 2, (from[2] + to[2]) / 2 + dz * back,
  ];
  return { pos, length: Math.hypot(flat, dy), yaw: Math.atan2(dx, dz), pitch: -angle };
}

/**
 * Sloped ground: a slab whose top face goes from the middle of its lower edge (`from`) to the middle of its upper edge (`to`).
 * Characters walk up to 50 degrees; a street is 5 to 12 degrees.
 */
export function ramp(from: Point, to: Point, width: number, color: number, material = 'ground', thickness = 0.6): BoxDef {
  const s = slab(from, to, thickness);
  return { pos: s.pos, size: [width, thickness, s.length], color, material, yaw: s.yaw, pitch: s.pitch };
}

/** Invisible sloped collider, for example over a rough visible surface. */
export function rampBlocker(from: Point, to: Point, width: number, thickness = 0.6): BlockerDef {
  const s = slab(from, to, thickness);
  return { pos: s.pos, size: [width, thickness, s.length], yaw: s.yaw, pitch: s.pitch };
}
