import type { BoxDef, LevelDef } from '../level.ts';
import type { Parts, Room } from './rock.ts';

/** Furniture of the open houses. It breaks: `table`, `stool`, `shelf`, `chest`, `bed`, `screen` and `vase` are models of the client. */

type P3 = [number, number, number];

/** What an open house adds to its level besides the static parts. */
export interface Household {
  parts: Parts;
  breakables: BoxDef[];
  props: BoxDef[];
  villagers: NonNullable<LevelDef['villagers']>;
}

const SIZES: Record<string, { size: P3; hp: number }> = {
  table: { size: [1.4, 0.75, 0.8], hp: 100 },
  stool: { size: [0.42, 0.47, 0.42], hp: 50 },
  shelf: { size: [1.2, 1.7, 0.4], hp: 100 },
  chest: { size: [0.95, 0.57, 0.55], hp: 100 },
  bed: { size: [1.98, 0.8, 0.98], hp: 150 },
  screen: { size: [1.62, 1.6, 0.24], hp: 50 },
  vase: { size: [0.32, 0.9, 0.32], hp: 50 },
};

/** A piece of furniture on level ground, outside of a room. */
export function furniture(material: string, x: number, z: number, yaw = 0): BoxDef {
  const { size, hp } = SIZES[material]!;
  return { pos: [x, size[1] / 2, z], size: [...size], color: 0xb07a48, material, yaw, hp };
}

/** `turn` = 0: the back of the piece is at the back wall. */
function put(room: Room, material: string, across: number, along: number, turn = 0, up = 0): BoxDef {
  const { size, hp } = SIZES[material]!;
  return { pos: room.at(across, along, up + size[1] / 2), size: [...size], color: 0xb07a48, material, yaw: room.yaw + turn, hp };
}

/** Lamp below the ceiling with its light, a mat on the floor and a picture roll at the back wall. */
function basics(h: Household, room: Room, mat: number): void {
  const lamp = room.at(room.depth * 0.5, 0, 2.15);
  h.parts.models.push({ model: 'paper-lantern', pos: lamp, height: 0.5 });
  h.parts.lights.push({ pos: [lamp[0], lamp[1] - 0.15, lamp[2]], color: 0xffb468, intensity: 13, range: 8, flicker: 0.12 });
  const flat = (across: number, along: number, up: number, size: P3, color: number): void => {
    h.parts.decor.push({ shape: 'box', pos: room.at(across, along, up), size, color, yaw: room.yaw });
  };
  flat(room.depth * 0.52, 0, 0.012, [2.7, 0.024, 1.9], mat);
  flat(room.depth * 0.52, 0, 0.016, [2.4, 0.024, 1.6], 0xd8c49a);
  flat(room.depth * 0.52, 0, 0.02, [2.2, 0.024, 1.4], mat);
  const wall = room.depth - 0.06;
  flat(wall, 0.3, 1.65, [0.52, 1.1, 0.02], 0xefe6cf);
  flat(wall - 0.01, 0.3, 1.72, [0.3, 0.42, 0.02], mat);
  for (const y of [1.08, 2.22]) flat(wall - 0.01, 0.3, y, [0.64, 0.05, 0.05], 0x3a2a1e);
}

/** Living room: a table with three stools, a shelf, a chest and a vase. A woman lives here. */
export const livingRoom = (h: Household) => (room: Room): void => {
  const { depth, half } = room;
  basics(h, room, 0x8c3524);
  h.breakables.push(
    put(room, 'table', depth * 0.52, 0), put(room, 'shelf', depth - 0.3, half - 0.85), put(room, 'chest', depth - 0.38, -half + 0.65),
  );
  h.props.push(
    put(room, 'stool', depth * 0.52 - 0.85, 0.35), put(room, 'stool', depth * 0.52 + 0.85, -0.2),
    put(room, 'stool', depth * 0.52, 1.1, 0.6),
    put(room, 'vase', depth * 0.52, 0.2, 0, 0.76),
  );
  h.villagers.push({ kind: 'villager-woman', pos: room.at(1.3, half - 0.8, 0.05), yaw: room.yaw });
};

/** Bedroom: a bed behind a painted screen, a chest at its foot and a tall vase. */
export const bedroom = (h: Household) => (room: Room): void => {
  const { depth, half } = room;
  basics(h, room, 0x2f5266);
  h.breakables.push(
    put(room, 'bed', depth - 1.1, half - 0.6, Math.PI / 2), put(room, 'screen', depth - 2.6, half - 0.95),
    put(room, 'chest', depth - 0.38, half - 1.9), put(room, 'shelf', depth - 0.3, -half + 0.8),
  );
  h.props.push(put(room, 'vase', depth - 0.4, -half + 1.75), put(room, 'stool', 1.5, half - 0.6));
};

/** Store of a craftsman: shelves, chests, a work table with a crate and barrels beside it. */
export const storeRoom = (h: Household) => (room: Room): void => {
  const { depth, half } = room;
  basics(h, room, 0x5d6b3c);
  h.breakables.push(
    put(room, 'shelf', depth - 0.3, half - 0.8), put(room, 'shelf', depth - 0.3, half - 2.1), put(room, 'chest', depth - 0.38, -half + 0.6),
    put(room, 'table', depth * 0.5, half - 0.6, Math.PI / 2),
  );
  h.props.push(
    { pos: room.at(depth - 1.4, -half + 0.6, 0.53), size: [0.72, 1.05, 0.72], color: 0x7a4a2a, material: 'barrel', hp: 50 },
    put(room, 'stool', depth * 0.5, half - 1.5), put(room, 'vase', depth * 0.5, half - 0.6, 0, 0.76),
  );
  h.villagers.push({ kind: 'villager-worker', pos: room.at(depth * 0.55, -0.9, 0.05), yaw: room.yaw });
};
