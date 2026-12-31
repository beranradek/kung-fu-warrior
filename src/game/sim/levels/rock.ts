import type { BlockerDef, BoxDef, DecorDef, EnvironmentDef, LevelDef, LightDef, ModelDef, StairsDef } from '../level.ts';
import { ramp } from './kit.ts';
import { daySky } from './garden.ts';

/**
 * Parts for the levels of the Tide Rock: a granite island with a village street, an abbey on the top and ramparts around it.
 * The layout follows the visitor walk of a real tidal island abbey (research: docs/research/07-mont-saint-michel-route.md);
 * the names, the art and the details are our own.
 */
export const GRANITE = 0x9a9488;
export const GRANITE_DARK = 0x716c62;
export const GRANITE_WARM = 0xa89c8a;
export const COBBLE = 0x8d877a;
export const SLATE = 0x4a5560;
export const TIMBER = 0xe6dcc4;
export const BEAM = 0x3a2a1e;
export const OAK = 0x6a4a2e;
export const GRASS = 0x5f8a45;
export const SAND = 0xb9ab8c;
export const SEA = 0x2f6a8c;

/** Point on the map: x and z. */
export type P2 = [number, number];
type P3 = [number, number, number];

/** All static content of a level. The helpers below add to it. */
export interface Parts {
  boxes: BoxDef[];
  decor: DecorDef[];
  blockers: BlockerDef[];
  stairs: StairsDef[];
  lights: LightDef[];
  models: ModelDef[];
}

export const parts = (): Parts => ({ boxes: [], decor: [], blockers: [], stairs: [], lights: [], models: [] });

interface Line {
  mid: P2;
  length: number;
  yaw: number;
  /** Unit vector along the line and unit vector to its left side. */
  dir: P2;
  left: P2;
}

function line(a: P2, b: P2): Line {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const length = Math.hypot(dx, dz) || 1e-6;
  return {
    mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], length, yaw: Math.atan2(dx, dz), dir: [dx / length, dz / length],
    left: [dz / length, -dx / length],
  };
}

/** Level floor between two corners, with its top at `top`. */
export function floor(p: Parts, a: P2, b: P2, top: number, material = 'cobble', color = COBBLE, thickness = 1): void {
  p.boxes.push({
    pos: [(a[0] + b[0]) / 2, top - thickness / 2, (a[1] + b[1]) / 2],
    size: [Math.abs(b[0] - a[0]), thickness, Math.abs(b[1] - a[1])], color, material,
  });
}

/** Sloped street from the middle of its lower edge to the middle of its upper edge. */
export function slope(p: Parts, from: P3, to: P3, width: number, material = 'cobble', color = COBBLE): void {
  p.boxes.push(ramp(from, to, width, color, material, 1));
}

/** Flight of stairs with solid stone cheeks at the two sides (set `cheeks` to 0 for none). */
export function flight(p: Parts, from: P3, to: P3, width: number, color = GRANITE, cheeks = 0): void {
  p.stairs.push({ from, to, width, color, material: 'granite' });
  if (cheeks <= 0) return;
  const l = line([from[0], from[2]], [to[0], to[2]]);
  for (const side of [-1, 1]) {
    const off = side * (width / 2 + cheeks / 2);
    const lo: P3 = [from[0] + l.left[0] * off, from[1] + 0.35, from[2] + l.left[1] * off];
    const hi: P3 = [to[0] + l.left[0] * off, to[1] + 0.35, to[2] + l.left[1] * off];
    p.boxes.push(ramp(lo, hi, cheeks, GRANITE_DARK, 'granite', 1.6));
  }
}

/** Wall from `a` to `b`, from the height `y0` to `y1`. `shift` moves it to its left side (negative = right). */
export function wall(
  p: Parts, a: P2, b: P2, y0: number, y1: number, thickness = 0.8, material = 'granite', color = GRANITE, shift = 0,
): void {
  const l = line(a, b);
  p.boxes.push({
    pos: [l.mid[0] + l.left[0] * shift, (y0 + y1) / 2, l.mid[1] + l.left[1] * shift], size: [thickness, y1 - y0, l.length], color,
    material, yaw: l.yaw,
  });
}

/** Invisible wall, for edges where the player must not fall or jump over a low parapet. */
export function fence(p: Parts, a: P2, b: P2, y0: number, y1: number, thickness = 0.4): void {
  const l = line(a, b);
  p.blockers.push({ pos: [l.mid[0], (y0 + y1) / 2, l.mid[1]], size: [thickness, y1 - y0, l.length], yaw: l.yaw });
}

/** Parapet of a rampart or a terrace: a low wall with merlons, and an invisible wall above it. */
export function parapet(p: Parts, a: P2, b: P2, y: number, merlons = true, color = GRANITE): void {
  const l = line(a, b);
  wall(p, a, b, y - 0.6, y + 1.0, 0.5, 'granite', color);
  fence(p, a, b, y + 1.0, y + 6);
  if (!merlons) return;
  const count = Math.max(1, Math.floor(l.length / 1.7));
  for (let i = 0; i < count; i++) {
    const t = ((i + 0.5) / count - 0.5) * l.length;
    p.decor.push({
      shape: 'box', pos: [l.mid[0] + l.dir[0] * t, y + 1.35, l.mid[1] + l.dir[1] * t], size: [0.5, 0.7, 0.9], color,
      material: 'granite', yaw: l.yaw,
    });
  }
}

/**
 * Gate in a wall from `a` to `b`: two wall parts, a lintel and a pointed arch above an opening in the middle.
 * The wall goes from `y0` to `y1`; the opening is `width` wide and `height` high.
 */
export function gateWall(
  p: Parts, a: P2, b: P2, y0: number, y1: number, width: number, height: number, thickness = 1.2, color = GRANITE,
): void {
  const l = line(a, b);
  const at = (t: number): P2 => [l.mid[0] + l.dir[0] * t, l.mid[1] + l.dir[1] * t];
  wall(p, a, at(-width / 2), y0 - 0.5, y1, thickness, 'granite', color);
  wall(p, at(width / 2), b, y0 - 0.5, y1, thickness, 'granite', color);
  wall(p, at(-width / 2), at(width / 2), y0 + height + 0.6, y1, thickness, 'granite', color);
  // Pointed arch: two leaning stones that close the top corners of the opening.
  for (const side of [-1, 1]) {
    const c = at(side * width * 0.27);
    p.boxes.push({
      pos: [c[0], y0 + height + 0.15, c[1]], size: [thickness * 0.98, 0.5, width * 0.62], color: GRANITE_DARK, material: 'granite',
      yaw: l.yaw, pitch: side * 0.5,
    });
  }
}

/** Round tower: a granite drum with a solid square core, and a slate cone when `roof` is given (height of the cone). */
export function tower(p: Parts, x: number, z: number, radius: number, y0: number, y1: number, roof = 0, color = GRANITE): void {
  const h = y1 - y0;
  p.decor.push({ shape: 'cylinder', pos: [x, y0 + h / 2, z], size: [radius * 2, h, radius * 2], color, material: 'granite' });
  p.decor.push({
    shape: 'cylinder', pos: [x, y1 + 0.2, z], size: [radius * 2.16, 0.5, radius * 2.16], color: GRANITE_DARK, material: 'granite',
  });
  for (const yaw of [0, Math.PI / 4]) p.blockers.push({ pos: [x, y0 + h / 2, z], size: [radius * 1.7, h, radius * 1.7], yaw });
  if (roof > 0) {
    const size: P3 = [radius * 2.3, roof, radius * 2.3];
    p.decor.push({ shape: 'cone', pos: [x, y1 + 0.45 + roof / 2, z], size, color: SLATE, material: 'slate' });
  }
}

/** Round stone column with a base and a capital. It is solid. */
export function column(p: Parts, x: number, z: number, y0: number, height: number, radius = 0.28, color = GRANITE_WARM): void {
  p.decor.push({ shape: 'cylinder', pos: [x, y0 + height / 2, z], size: [radius * 2, height, radius * 2], color, material: 'granite' });
  for (const y of [y0 + 0.12, y0 + height - 0.12]) {
    p.decor.push({ shape: 'box', pos: [x, y, z], size: [radius * 2.7, 0.24, radius * 2.7], color: GRANITE_DARK, material: 'granite' });
  }
  p.blockers.push({ pos: [x, y0 + height / 2, z], size: [radius * 1.8, height, radius * 1.8] });
}

/** Torch on a wall or a post: a bracket, a flame and a light. */
export function torch(p: Parts, x: number, y: number, z: number, intensity = 20, range = 13): void {
  p.decor.push({ shape: 'cylinder', pos: [x, y - 0.25, z], size: [0.07, 0.5, 0.07], color: BEAM });
  p.decor.push({ shape: 'sphere', pos: [x, y + 0.1, z], size: [0.2, 0.3, 0.2], color: 0xffb060, material: 'glow' });
  p.lights.push({ pos: [x, y + 0.15, z], color: 0xff9a40, intensity, range, flicker: 0.6 });
}

export interface HouseOptions {
  /** Depth of the house behind its front, in metres. */
  depth?: number;
  /** Height of the floor of the house (the street at its lower end). */
  base: number;
  /** Number of half-timbered floors above the granite ground floor. */
  floors?: number;
  /** Colour of the shop sign; without it the house has no sign. */
  sign?: number;
  /** Colour of the plaster between the beams. */
  plaster?: number;
  /** Height of the granite ground floor at the upper end of the street in front of the house. */
  ground?: number;
  /** Height of the street in front of the house: 0 = at `a`, 1 = at `b`. Without it the street is level at `base`. */
  street?: (t: number) => number;
  /** A house that the player can go into: one room behind an open door. It gets the room, to put things into it. */
  room?: (room: Room) => void;
}

/** The room of an open house. `across` goes from the front (0) to the back wall (`depth`), `along` from -`half` to `half`. */
export interface Room {
  at(across: number, along: number, up?: number): P3;
  depth: number;
  half: number;
  /** Yaw of a thing that stands with its back to the back wall and looks to the front. */
  yaw: number;
}

const DOOR_WIDTH = 1.35;
const DOOR_HEIGHT = 2.25;
const ROOM_WALL = 0.35;

/**
 * Village house with its front on the line from `a` to `b`. The house is on the left side of the line (`side` 1) or on
 * the right side (-1). Granite ground floor, half-timbered upper floors that lean over the street, a steep slate roof
 * with the ridge along the street, lit windows, a door and a shop sign on an iron arm.
 */
export function house(p: Parts, a: P2, b: P2, side: 1 | -1, options: HouseOptions): void {
  const l = line(a, b);
  const depth = options.depth ?? 6;
  const floors = options.floors ?? 1;
  const street = options.street ?? ((): number => options.base);
  const y0 = Math.min(street(0), street(1), options.base);
  const ground = (options.ground ?? 3.0) + Math.max(street(0), street(1)) - y0;
  const upper = 2.7;
  const over = 0.3;
  const n: P2 = [l.left[0] * side, l.left[1] * side];
  const at = (across: number, along = 0): P2 => [l.mid[0] + n[0] * across + l.dir[0] * along, l.mid[1] + n[1] * across + l.dir[1] * along];
  const streetAt = (along: number): number => street(along / l.length + 0.5);
  const body = at(depth / 2);
  const doorAlong = -l.length * 0.22;
  const doorY = streetAt(doorAlong);
  if (options.room) {
    const room: Room = {
      at: (across, along, up = 0) => {
        const [x, z] = at(across, along);
        return [x, doorY + up, z];
      },
      depth: depth - ROOM_WALL, half: l.length / 2 - ROOM_WALL, yaw: Math.atan2(-n[0], -n[1]),
    };
    hollowGround(p, room, { y0, top: y0 + ground, depth, length: l.length, yaw: l.yaw, doorAlong, doorY });
    options.room(room);
  } else {
    p.boxes.push({
      pos: [body[0], y0 + ground / 2 - 1, body[1]], size: [depth, ground + 2, l.length], color: GRANITE_WARM, material: 'granite',
      yaw: l.yaw,
    });
  }
  const top = y0 + ground + floors * upper;
  const upperMid = at(depth / 2 - over / 2);
  p.boxes.push({
    pos: [upperMid[0], y0 + ground + (floors * upper) / 2, upperMid[1]], size: [depth + over, floors * upper, l.length + 0.1],
    color: options.plaster ?? TIMBER, material: 'timber', yaw: l.yaw,
  });
  // Beam below the overhang.
  const beam = at(-over / 2);
  p.decor.push({
    shape: 'box', pos: [beam[0], y0 + ground - 0.1, beam[1]], size: [over + 0.1, 0.22, l.length + 0.2], color: BEAM, material: 'wood',
    yaw: l.yaw,
  });
  // Roof: two slabs that meet at the ridge. Their boxes are turned so that the pitch is around the ridge.
  const span = depth + over + 0.7;
  const angle = 0.9;
  const slab = span / 2 / Math.cos(angle);
  const rise = (span / 2) * Math.tan(angle);
  for (const s of [-1, 1]) {
    const c = at(depth / 2 - over / 2 + (s * span) / 4);
    p.decor.push({
      shape: 'box', pos: [c[0], top + rise / 2, c[1]], size: [l.length + 0.5, 0.16, slab + 0.1], color: SLATE, material: 'slate',
      yaw: l.yaw + Math.PI / 2, pitch: s * side * angle,
    });
  }
  // Gable walls close the two ends below the roof.
  for (const end of [-1, 1]) {
    for (const [w, h] of [[0.72, 0.34], [0.4, 0.68]] as const) {
      const c = at(depth / 2 - over / 2, end * (l.length / 2 - 0.12));
      p.decor.push({
        shape: 'box', pos: [c[0], top + (rise * h) / 2, c[1]], size: [span * w, rise * h, 0.2], color: options.plaster ?? TIMBER,
        material: 'timber', yaw: l.yaw,
      });
    }
  }
  const chimney = at(depth * 0.7, l.length * 0.28);
  p.decor.push({
    shape: 'box', pos: [chimney[0], top + rise * 0.75, chimney[1]], size: [0.6, rise * 0.9, 0.6], color: GRANITE_DARK,
    material: 'granite', yaw: l.yaw,
  });
  // Windows of the upper floors, door and window of the ground floor.
  const bays = Math.max(1, Math.round(l.length / 2.8));
  for (let f = 0; f < floors; f++) {
    for (let i = 0; i < bays; i++) {
      const c = at(-over - 0.02, ((i + 0.5) / bays - 0.5) * l.length);
      p.decor.push({
        shape: 'box', pos: [c[0], y0 + ground + f * upper + 1.45, c[1]], size: [0.06, 1.15, 0.85], color: 0xffd9a0, material: 'glass',
        yaw: l.yaw,
      });
    }
  }
  const door = at(-0.03, doorAlong);
  if (!options.room) {
    p.decor.push({ shape: 'box', pos: [door[0], doorY + 1.05, door[1]], size: [0.1, 2.1, 1.05], color: OAK, material: 'door', yaw: l.yaw });
    p.decor.push({
      shape: 'box', pos: [door[0], doorY + 2.2, door[1]], size: [0.16, 0.2, 1.35], color: GRANITE_DARK, material: 'granite', yaw: l.yaw,
    });
  }
  if (l.length > 5) {
    const shop = at(-0.03, l.length * 0.2);
    const shopY = streetAt(l.length * 0.2);
    p.decor.push({
      shape: 'box', pos: [shop[0], shopY + 1.55, shop[1]], size: [0.08, 1.1, 1.6], color: 0xffd9a0, material: 'glass', yaw: l.yaw,
    });
    p.decor.push({
      shape: 'box', pos: [shop[0], shopY + 0.95, shop[1]], size: [0.2, 0.1, 1.8], color: GRANITE_DARK, material: 'granite', yaw: l.yaw,
    });
  }
  if (options.sign !== undefined) {
    const arm = at(-0.55, l.length * 0.36);
    const armY = Math.min(streetAt(l.length * 0.36) + 3.0, y0 + ground - 0.35);
    p.decor.push({ shape: 'box', pos: [arm[0], armY, arm[1]], size: [1.0, 0.05, 0.05], color: 0x1c1c20, yaw: l.yaw });
    p.decor.push({
      shape: 'box', pos: [arm[0] - n[0] * 0.15, armY - 0.4, arm[1] - n[1] * 0.15], size: [0.62, 0.62, 0.05], color: options.sign,
      yaw: l.yaw,
    });
  }
}

/** Ground floor of an open house: four walls with a door opening, plank floor, plaster and beams inside. */
function hollowGround(
  p: Parts, room: Room,
  h: { y0: number; top: number; depth: number; length: number; yaw: number; doorAlong: number; doorY: number },
): void {
  const { yaw, doorY } = h;
  const low = h.y0 - 2;
  // Box by its middle (across, along), its size and the heights of its lower and upper face.
  const box = (across: number, along: number, sx: number, sz: number, y0: number, y1: number, color: number, material: string,
    solid = true): void => {
    const [x, , z] = room.at(across, along);
    const part = { pos: [x, (y0 + y1) / 2, z] as P3, size: [sx, y1 - y0, sz] as P3, color, material, yaw };
    if (solid) p.boxes.push(part);
    else p.decor.push({ shape: 'box', ...part });
  };
  const half = h.length / 2;
  const t = ROOM_WALL;
  const inner = h.length - 2 * t;
  const lintel = doorY + DOOR_HEIGHT;
  const left = h.doorAlong - DOOR_WIDTH / 2;
  const right = h.doorAlong + DOOR_WIDTH / 2;
  // Floor, back, ends, then the front around the door.
  box(h.depth / 2, 0, h.depth, h.length, low, doorY, 0x8a6a4a, 'wood');
  box(h.depth - t / 2, 0, t, h.length, doorY, h.top, GRANITE_WARM, 'granite');
  for (const end of [-1, 1]) box(h.depth / 2, end * (half - t / 2), h.depth - 0.02, t, doorY, h.top, GRANITE_WARM, 'granite');
  box(t / 2, (left - half) / 2, t, left + half, doorY, h.top, GRANITE_WARM, 'granite');
  box(t / 2, (right + half) / 2, t, half - right, doorY, h.top, GRANITE_WARM, 'granite');
  box(t / 2, h.doorAlong, t, DOOR_WIDTH, lintel, h.top, GRANITE_WARM, 'granite');
  // Door frame and the open leaf, inside against the wall at the side of the door.
  for (const along of [left + 0.05, right - 0.05]) box(t / 2, along, t + 0.14, 0.1, doorY, lintel, BEAM, 'wood', false);
  box(t / 2, h.doorAlong, t + 0.14, DOOR_WIDTH + 0.2, lintel - 0.1, lintel + 0.1, BEAM, 'wood', false);
  box(t + 0.62, left - 0.02, 1.2, 0.07, doorY + 0.03, lintel - 0.12, OAK, 'door', false);
  // Lime plaster and a dark skirting inside; beams below the ceiling.
  const lime = 0xe9dfc8;
  box(h.depth - t - 0.02, 0, 0.04, inner, doorY, h.top, lime, 'plaster', false);
  box(h.depth - t - 0.05, 0, 0.05, inner, doorY, doorY + 0.16, BEAM, 'wood', false);
  for (const end of [-1, 1]) {
    box(h.depth / 2, end * (half - t - 0.02), h.depth - 2 * t, 0.04, doorY, h.top, lime, 'plaster', false);
    box(h.depth / 2, end * (half - t - 0.05), h.depth - 2 * t, 0.05, doorY, doorY + 0.16, BEAM, 'wood', false);
  }
  box(t + 0.02, (right + half - t) / 2, 0.04, half - t - right, doorY, h.top, lime, 'plaster', false);
  box(t + 0.02, (left - half + t) / 2, 0.04, left + half - t, doorY, h.top, lime, 'plaster', false);
  // The window of the front lets light in.
  box(t + 0.05, h.length * 0.2, 0.03, 1.5, doorY + 1.0, doorY + 2.0, 0xffd9a0, 'glass', false);
  for (let k = 0; k < 4; k++) box(h.depth / 2, ((k + 0.5) / 4 - 0.5) * inner, h.depth - 2 * t, 0.2, h.top - 0.26, h.top, BEAM, 'wood',
    false);
  box(h.depth / 2, 0, h.depth - 2 * t, inner, h.top - 0.03, h.top, 0x9a7a58, 'wood', false);
}

/**
 * The bay around the rock: sand flats near the rock, the sea around them and far hills of the coast.
 * `y` is the height of the sand; `sand` is the size of the flats in metres.
 */
export function bay(p: Parts, y: number, sand = 300): void {
  p.boxes.push({ pos: [0, y - 0.5, 0], size: [sand, 1, sand], color: SAND, material: 'sand' });
  p.decor.push({ shape: 'box', pos: [0, y - 0.3, 0], size: [3000, 0.2, 3000], color: SEA, material: 'sea' });
  // Long shallow channels of water in the sand.
  const k = sand / 300;
  for (const [x, z, sx, sz] of [[-95, -30, 90, 26], [80, 50, 100, 22], [20, -110, 150, 30], [-50, 105, 120, 24]] as const) {
    p.decor.push({ shape: 'box', pos: [x * k, y + 0.03, z * k], size: [sx * k, 0.04, sz * k], color: SEA, material: 'sea' });
  }
  // Fishing boats at anchor and small rocks with grass.
  for (let i = 0; i < 9; i++) {
    const a = i * 0.7 + 0.35;
    const d = sand * 0.62 + 35 + ((i * 37) % 70);
    boat(p, Math.cos(a) * d, y - 0.2, Math.sin(a) * d, i * 1.3, 1 + (i % 3) * 0.25);
  }
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9 + 0.8;
    const d = sand * 0.6 + 60 + ((i * 53) % 90);
    const h = 5 + ((i * 3) % 4) * 2.5;
    const at: P3 = [Math.cos(a) * d, y + h * 0.18, Math.sin(a) * d];
    p.decor.push(
      { shape: 'sphere', pos: at, size: [h * 2.6, h, h * 1.8], color: 0x6c675c, material: 'boulder', yaw: i },
      { shape: 'sphere', pos: [at[0], at[1] + h * 0.22, at[2]], size: [h * 1.7, h * 0.66, h * 1.2], color: 0x5d7747,
        material: 'boulder', yaw: i + 1 },
    );
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.3;
    const d = 380 + (i % 3) * 40;
    const h = 16 + ((i * 5) % 4) * 6;
    p.decor.push({
      shape: 'cone', pos: [Math.cos(a) * d, y + h / 2 - 3, Math.sin(a) * d], size: [h * 9, h, h * 6], color: 0x6f7f8c, material: 'backdrop',
    });
  }
}

/** Fishing boat with one sail. The water line is at `y`. */
export function boat(p: Parts, x: number, y: number, z: number, yaw: number, scale = 1): void {
  const put = (dx: number, dy: number, dz: number, size: P3, color: number, material?: string, pitch = 0): void => {
    p.decor.push({
      shape: 'box', pos: [x + (Math.cos(yaw) * dx + Math.sin(yaw) * dz) * scale, y + dy * scale, z
        + (-Math.sin(yaw) * dx + Math.cos(yaw) * dz) * scale],
      size: [size[0] * scale, size[1] * scale, size[2] * scale], color, material, yaw, pitch,
    });
  };
  for (const side of [-1, 1]) put(side * 0.95, 0.45, 0, [0.14, 1.1, 5.4], 0x5a3f2a, 'wood');
  put(0, 0.25, 0, [1.9, 0.2, 5.4], 0x7a5a3c, 'wood');
  put(0, 0.75, -3.1, [1.5, 0.9, 1.2], 0x5a3f2a, 'wood', 0.5);
  put(0, 0.6, 2.75, [1.9, 1.0, 0.16], 0x5a3f2a, 'wood');
  put(0, 3.2, -0.5, [0.14, 6, 0.14], 0x4a3524);
  put(0.06, 3.7, 0.95, [0.05, 3.9, 2.7], 0xd9c39a);
  for (const h of [2.4, 3.7, 5.0]) put(0.1, h, 0.95, [0.06, 0.07, 2.8], 0x6a4a30);
}

/**
 * The rock with the abbey as a far silhouette: walls at the foot, a cone of roofs, the abbey wall and the spire with a
 * golden figure. `scale` 1 is the full size (about 150 m high). The base centre is at (x, y, z).
 */
export function rockSilhouette(p: Parts, x: number, y: number, z: number, scale = 1, color = 0x5b6470): void {
  const add = (shape: DecorDef['shape'], dy: number, sx: number, sy: number, sz: number, c = color, material = 'backdrop'): void => {
    p.decor.push({ shape, pos: [x, y + (dy + sy / 2) * scale, z], size: [sx * scale, sy * scale, sz * scale], color: c, material });
  };
  add('cylinder', 0, 250, 14, 230);
  add('cone', 10, 240, 62, 220);
  add('cylinder', 38, 150, 16, 130);
  add('box', 50, 96, 32, 62);
  add('box', 78, 70, 20, 26);
  add('box', 78, 20, 44, 20);
  add('cone', 120, 14, 34, 14);
  add('sphere', 153, 3, 5, 3, 0xffd76a, 'glow');
}

/** Environment of the rock levels. Each level changes some values for its time of the day. */
export function rockEnvironment(change: Partial<EnvironmentDef> = {}): EnvironmentDef {
  return {
    sky: { horizon: 0xf2c9a4, mid: 0x9db7cf, zenith: 0x41669a },
    heaven: daySky({ birds: { count: 15, height: 26, radius: 62, color: 0xe4e8ec } }),
    fog: { color: 0xc4cbd0, density: 0.006 },
    key: { pos: [-30, 26, 18], color: 0xffe2b8, intensity: 2.7 },
    ambient: { sky: 0xa9c0d6, ground: 0x6a6258, intensity: 1.5 },
    reflections: 0.7,
    glowColor: 0xffb870,
    wetness: 0.25,
    rain: 0,
    exposure: 1.0,
    bloom: { strength: 0.35, radius: 0.6, threshold: 0.95 },
    screenReflections: 0.35,
    ambientOcclusion: 0.9,
    ...change,
  };
}

/** Makes the level definition from the parts. */
export function rockLevel(p: Parts, rest: Omit<LevelDef, 'boxes' | 'decor' | 'blockers' | 'stairs' | 'lights' | 'models'>): LevelDef {
  return { ...rest, boxes: p.boxes, decor: p.decor, blockers: p.blockers, stairs: p.stairs, lights: p.lights, models: p.models };
}

/** What stands at one side of a path. */
export type Side = 'houses' | 'wall' | 'cliff' | 'parapet' | 'open';

export interface PathNode {
  /** Middle of the path at this node. Each node has a level landing. */
  at: P3;
  /** Sides of the part that starts at this node (left and right in the walk direction). */
  left?: Side;
  right?: Side;
}

export interface PathOptions {
  width: number;
  left?: Side;
  right?: Side;
  material?: string;
  color?: number;
  /** Height of a `wall` side above the path. */
  wallHeight?: number;
  /** Changes the look of the row of houses. */
  seed?: number;
  /** Houses that the player can go into, by `houseKey` (part, side, number of the house in the part). */
  rooms?: Record<string, (room: Room) => void>;
}

export const houseKey = (part: number, side: 'left' | 'right', index: number): string => `${part}:${side}:${index}`;

const PLASTERS = [TIMBER, 0xd9c7a6, 0xcdd2c2, 0xe3cdb2, 0xd2b9a0];
const SIGNS = [0x9c2b1f, 0x2b3a55, 0x3f6b3a, 0xc79a2b];
/** A part that is steeper than this becomes a flight of stairs. */
const STAIRS_GRADE = 0.24;

interface PathPart {
  a: P3;
  b: P3;
  line: Line;
  /** Level length at the start and at the end (halves of the landings). */
  ha: number;
  hb: number;
  /** Signed change of the side lines at the two ends for the left side (the right side has the other sign). */
  ea: number;
  eb: number;
}

function pathParts(nodes: PathNode[], width: number): { parts: PathPart[]; turns: number[]; halves: number[] } {
  const lines = nodes.slice(0, -1).map((n, i) => line([n.at[0], n.at[2]], [nodes[i + 1]!.at[0], nodes[i + 1]!.at[2]]));
  const turns = nodes.map((_, i) => {
    const before = lines[i - 1];
    const after = lines[i];
    if (!before || !after) return 0;
    const sin = before.dir[0] * after.left[0] + before.dir[1] * after.left[1];
    const cos = before.dir[0] * after.dir[0] + before.dir[1] * after.dir[1];
    // Positive = turn to the left.
    return -Math.atan2(sin, cos);
  });
  const halves = turns.map((t) => (width / 2) * Math.min(1, Math.tan(Math.abs(t) / 2)) + 0.6);
  const parts = lines.map((l, i): PathPart => {
    const miter = (t: number): number => Math.sign(t) * (width / 2) * Math.min(1, Math.tan(Math.abs(t) / 2));
    return {
      a: nodes[i]!.at, b: nodes[i + 1]!.at, line: l, ha: halves[i]!, hb: halves[i + 1]!, ea: miter(turns[i]!), eb: miter(turns[i + 1]!),
    };
  });
  return { parts, turns, halves };
}

/** Height of the path at the distance `t` (metres) from the start of a part. */
function partHeight(part: PathPart, t: number): number {
  const run = part.line.length - part.ha - part.hb;
  const k = Math.min(1, Math.max(0, (t - part.ha) / run));
  return part.a[1] + (part.b[1] - part.a[1]) * k;
}

/**
 * Street, lane, stairs or wall walk through the nodes. Each node gets a level landing; a part between two nodes is
 * level ground, a slope or (when it is steep) a flight of stairs. The sides get houses, walls or parapets.
 * A turn of more than 50 degrees must be about 90 degrees, and a flight of stairs must not start at a small turn.
 */
export function path(p: Parts, nodes: PathNode[], o: PathOptions): void {
  const w = o.width;
  const material = o.material ?? 'cobble';
  const color = o.color ?? COBBLE;
  const { parts: list, turns, halves } = pathParts(nodes, w);
  nodes.forEach((node, i) => {
    const before = list[i - 1]?.line;
    const after = list[i]?.line;
    const turn = turns[i]!;
    const sharp = Math.abs(turn) > 0.87;
    const yaw = sharp || !after ? (before ?? after)!.yaw : before ? before.yaw + turn / 2 : after.yaw;
    const h = halves[i]!;
    const half = Math.abs(turn) / 2;
    const length = sharp ? h : h * Math.cos(half) + (w / 2) * Math.sin(half) + 0.05;
    const across = sharp ? h : w / 2 + h * Math.sin(half) + 0.3;
    p.boxes.push({ pos: [node.at[0], node.at[1] - 1.5, node.at[2]], size: [across * 2, 3, length * 2], color, material, yaw });
  });
  list.forEach((part, i) => {
    const l = part.line;
    const run = l.length - part.ha - part.hb;
    if (run < 0.5) throw new Error(`Path part ${i} is too short for its landings`);
    const start: P3 = [part.a[0] + l.dir[0] * part.ha, part.a[1], part.a[2] + l.dir[1] * part.ha];
    const end: P3 = [part.b[0] - l.dir[0] * part.hb, part.b[1], part.b[2] - l.dir[1] * part.hb];
    const rise = part.b[1] - part.a[1];
    if (Math.abs(rise) < 0.02) {
      p.boxes.push({ pos: [l.mid[0], part.a[1] - 1.5, l.mid[1]], size: [w, 3, l.length], color, material, yaw: l.yaw });
    } else if (Math.abs(rise) / run > STAIRS_GRADE) {
      const [from, to] = rise > 0 ? [start, end] : [end, start];
      p.stairs.push({ from, to, width: w, color: GRANITE, material: 'granite' });
      // Solid rock below the flight.
      const low = Math.min(part.a[1], part.b[1]);
      p.boxes.push({ pos: [l.mid[0], low - 1.5, l.mid[1]], size: [w, 3, l.length], color, material, yaw: l.yaw });
    } else {
      const [from, to] = rise > 0 ? [start, end] : [end, start];
      p.boxes.push(ramp(from, to, w, color, material, 1.2));
    }
    for (const sign of [1, -1] as const) {
      const kind = (sign === 1 ? nodes[i]!.left ?? o.left : nodes[i]!.right ?? o.right) ?? 'wall';
      if (kind === 'open') continue;
      // The side line is longer at the outer side of a turn and shorter at the inner side.
      const t0 = sign * part.ea;
      const t1 = l.length - sign * part.eb;
      const at = (t: number, out = 0): P2 => [
        part.a[0] + l.dir[0] * t + l.left[0] * sign * (w / 2 + out), part.a[2] + l.dir[1] * t + l.left[1] * sign * (w / 2 + out),
      ];
      const heightAt = (t: number): number => partHeight(part, Math.min(l.length, Math.max(0, t)));
      const pieces = (step: number, make: (from: number, to: number, index: number) => void): void => {
        const count = Math.max(1, Math.round((t1 - t0) / step));
        for (let k = 0; k < count; k++) make(t0 + ((t1 - t0) * k) / count, t0 + ((t1 - t0) * (k + 1)) / count, k);
      };
      if (kind === 'houses') {
        pieces(7.5, (from, to, k) => {
          const pick = (o.seed ?? 0) * 7 + i * 5 + k * 3 + (sign === 1 ? 0 : 2);
          house(p, at(from), at(to), sign, {
            base: heightAt(from), street: (t) => heightAt(from + (to - from) * t), floors: pick % 3 === 0 ? 2 : 1,
            plaster: PLASTERS[pick % PLASTERS.length]!, sign: pick % 2 === 0 ? SIGNS[pick % SIGNS.length] : undefined,
            depth: 5 + (pick % 3), room: o.rooms?.[houseKey(i, sign === 1 ? 'left' : 'right', k)],
          });
        });
      } else if (kind === 'parapet') {
        const step = Math.abs(rise) / run > STAIRS_GRADE ? 1.7 : Math.abs(rise) > 0.02 ? 3.4 : 400;
        pieces(step, (from, to) => parapet(p, at(from, 0.25), at(to, 0.25), heightAt((from + to) / 2)));
        // Face of the wall below the parapet.
        const low = Math.min(part.a[1], part.b[1]);
        wall(p, at(t0, 0.3), at(t1, 0.3), low - 30, Math.max(part.a[1], part.b[1]) - 0.55, 0.6, 'granite', GRANITE);
      } else {
        const high = Math.max(part.a[1], part.b[1]) + (kind === 'cliff' ? 11 : o.wallHeight ?? 5);
        const tint = kind === 'cliff' ? GRANITE_DARK : GRANITE;
        wall(p, at(t0, 0.5), at(t1, 0.5), Math.min(part.a[1], part.b[1]) - 3, high, 1, 'granite', tint);
      }
    }
  });
}

/**
 * Point on a path: part `index`, at the part `t` (0..1) of its length, `across` metres to the left of the middle.
 * The height is a little above the path; a character that starts there comes down on its feet.
 */
export function spot(nodes: PathNode[], width: number, index: number, t: number, across = 0): P3 {
  const part = pathParts(nodes, width).parts[index];
  if (!part) throw new Error(`Path has no part ${index}`);
  const d = part.line.length * t;
  return [
    part.a[0] + part.line.dir[0] * d + part.line.left[0] * across, partHeight(part, d) + 0.15,
    part.a[2] + part.line.dir[1] * d + part.line.left[1] * across,
  ];
}

/** Play area around a list of points, with a margin. */
export function boundsOf(points: P3[], margin = 20): { min: P3; max: P3 } {
  const min: P3 = [Infinity, Infinity, Infinity];
  const max: P3 = [-Infinity, -Infinity, -Infinity];
  for (const point of points) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, point[k]! - (k === 1 ? 4 : margin));
      max[k] = Math.max(max[k]!, point[k]! + (k === 1 ? 30 : margin));
    }
  }
  return { min, max };
}

/** The rock below a path: terraces of dark granite and grass from the sand (`bottom`) up to the path. */
export function rockUnder(p: Parts, nodes: PathNode[], bottom: number, radius = 9.5): void {
  nodes.forEach((node, i) => {
    const [x, , z] = node.at;
    // The rock must stay below all parts of the path that are near: look at points along the path.
    let y = node.at[1];
    for (let k = 0; k < nodes.length - 1; k++) {
      const a = nodes[k]!.at;
      const b = nodes[k + 1]!.at;
      for (let t = 0; t <= 1; t += 0.1) {
        const near = Math.hypot(a[0] + (b[0] - a[0]) * t - x, a[2] + (b[2] - a[2]) * t - z) < radius + 3;
        if (near) y = Math.min(y, a[1] + (b[1] - a[1]) * t);
      }
    }
    const tiers: [number, number, number, string][] = [
      [radius, y - 2.3, GRANITE_DARK, 'granite'], [radius * 1.7, y - 8 - (i % 2) * 2, 0x55693f, 'grass'],
      [radius * 2.5, y - 16 - (i % 3) * 2, 0x5d5a52, 'granite'],
    ];
    for (const [r, top, color, material] of tiers) {
      if (top <= bottom + 0.5) continue;
      p.decor.push({ shape: 'cylinder', pos: [x, (top + bottom) / 2, z], size: [r * 2, top - bottom, r * 2], color, material });
    }
  });
}
