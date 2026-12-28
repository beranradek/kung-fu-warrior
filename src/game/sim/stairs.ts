import type { StairsDef } from './level.ts';

/** Geometry of one flight of stairs, worked out from its definition. Distances along the flight start at the first riser. */
export interface StairsShape {
  steps: number;
  /** Height and depth of one step. */
  rise: number;
  run: number;
  /** Horizontal length of the flight and its height. */
  length: number;
  height: number;
  width: number;
  /** Horizontal unit vector from the bottom to the top. */
  dirX: number;
  dirZ: number;
  fromX: number;
  fromY: number;
  fromZ: number;
  /** Yaw of a box whose local +Z looks up the flight. */
  yaw: number;
  /** Angle of the flight against the ground in radians. */
  angle: number;
}

/** Height of a step that is easy to walk, in metres. The number of steps of a flight comes from it. */
const RISE = 0.17;
/** Thickness of the slope collider below its surface. */
const SLOPE_THICKNESS = 0.6;

export function stairsShape(def: StairsDef): StairsShape {
  const dx = def.to[0] - def.from[0];
  const dz = def.to[2] - def.from[2];
  const length = Math.hypot(dx, dz);
  const height = def.to[1] - def.from[1];
  if (length < 1e-3 || height <= 0) throw new Error('Stairs need a horizontal length and must go up from `from` to `to`');
  const steps = def.steps ?? Math.max(1, Math.round(height / RISE));
  return {
    steps, rise: height / steps, run: length / steps, length, height, width: def.width, dirX: dx / length, dirZ: dz / length,
    fromX: def.from[0], fromY: def.from[1], fromZ: def.from[2], yaw: Math.atan2(dx, dz), angle: Math.atan2(height, length),
  };
}

type Triple = [number, number, number];

/**
 * Colliders of a flight: one smooth slope, so that characters do not bump on each step, and a flat cap at the top.
 * The slope touches the middle of each step: it starts half a step before the first riser and reaches the upper floor
 * half a step before the end.
 */
export function stairsColliders(s: StairsShape): {
  slope: { pos: Triple; size: Triple; yaw: number; pitch: number };
  cap: { pos: Triple; size: Triple; yaw: number };
} {
  const slopeLength = Math.hypot(s.length, s.height);
  const cos = Math.cos(s.angle);
  const sin = Math.sin(s.angle);
  // Middle of the surface, then down along the normal by half the thickness.
  const along = s.length / 2 - s.run / 2;
  const half = SLOPE_THICKNESS / 2;
  const pos: Triple = [
    s.fromX + s.dirX * (along + sin * half), s.fromY + s.height / 2 - cos * half, s.fromZ + s.dirZ * (along + sin * half),
  ];
  const capAlong = s.length - s.run / 4;
  return {
    slope: { pos, size: [s.width, SLOPE_THICKNESS, slopeLength], yaw: s.yaw, pitch: -s.angle },
    cap: {
      pos: [s.fromX + s.dirX * capAlong, s.fromY + s.height - half, s.fromZ + s.dirZ * capAlong],
      size: [s.width, SLOPE_THICKNESS, s.run / 2], yaw: s.yaw,
    },
  };
}

/** Height of the step below a point (x, z) of the flight: what a foot stands on. Outside the flight it is the nearer floor. */
export function stepHeight(s: StairsShape, x: number, z: number): number {
  const along = (x - s.fromX) * s.dirX + (z - s.fromZ) * s.dirZ;
  if (along < 0) return s.fromY;
  const index = Math.min(s.steps - 1, Math.floor(along / s.run));
  return s.fromY + (index + 1) * s.rise;
}

/** Visible steps as boxes: each one goes from the lower floor up to its tread. */
export function stairsBoxes(s: StairsShape): { pos: Triple; size: Triple; yaw: number }[] {
  const out: { pos: Triple; size: Triple; yaw: number }[] = [];
  for (let i = 0; i < s.steps; i++) {
    const top = (i + 1) * s.rise;
    const along = (i + 0.5) * s.run;
    out.push({
      pos: [s.fromX + s.dirX * along, s.fromY + top / 2, s.fromZ + s.dirZ * along], size: [s.width, top, s.run], yaw: s.yaw,
    });
  }
  return out;
}
