/**
 * Solver for loose pieces that are only for the eye: rigid boxes and rings that fly, turn, hit the ground or a wall with a corner,
 * slide and come to rest. No contact between the pieces. Plain numbers, no three.js objects.
 */
export interface Tumbler {
  x: number; y: number; z: number;
  qx: number; qy: number; qz: number; qw: number;
  vx: number; vy: number; vz: number;
  wx: number; wy: number; wz: number;
  /** Half sizes along the own axes. */
  hx: number; hy: number; hz: number;
  /** A ring or a disc in the XY plane has round edges. */
  round: boolean;
  /** Seconds without motion. At `REST_SECONDS` the piece sleeps. */
  still: number;
  asleep: boolean;
}

/** A point of a surface and its normal. */
export interface Surface {
  x: number; y: number; z: number;
  nx: number; ny: number; nz: number;
}

const GRAVITY = 9.8;
const REST_SECONDS = 0.25;
const FRICTION = 0.55;
const BOUNCE = 0.28;
/** A corner this near to the surface touches it: a flat piece then stands on all its corners and does not rock. */
const SKIN = 0.004;
/** The corners push one after the other: more than one pass, or a wide board rocks for ever. */
const PASSES = 4;
const DIAGONAL = Math.SQRT1_2;
const BOX: readonly (readonly [number, number])[] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const RING: readonly (readonly [number, number])[] = [
  [1, 0], [-1, 0], [0, 1], [0, -1], [DIAGONAL, DIAGONAL], [DIAGONAL, -DIAGONAL], [-DIAGONAL, DIAGONAL], [-DIAGONAL, -DIAGONAL],
];
/** Rotation matrix of the piece in work, row by row. */
const m = new Float64Array(9);

export function createTumbler(): Tumbler {
  return {
    x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, hx: 0, hy: 0, hz: 0,
    round: false, still: 0, asleep: false,
  };
}

function turnMatrix(t: Tumbler): void {
  const { qx, qy, qz, qw } = t;
  m[0] = 1 - 2 * (qy * qy + qz * qz);
  m[1] = 2 * (qx * qy - qz * qw);
  m[2] = 2 * (qx * qz + qy * qw);
  m[3] = 2 * (qx * qy + qz * qw);
  m[4] = 1 - 2 * (qx * qx + qz * qz);
  m[5] = 2 * (qy * qz - qx * qw);
  m[6] = 2 * (qx * qz - qy * qw);
  m[7] = 2 * (qy * qz + qx * qw);
  m[8] = 1 - 2 * (qx * qx + qy * qy);
}

/** One step. `dt` must be small (1/60 s or less). The surfaces are planes near the piece. */
export function tumble(t: Tumbler, dt: number, ...surfaces: readonly (Surface | undefined)[]): void {
  if (t.asleep) return;
  t.vy -= GRAVITY * dt;
  const air = 1 - 0.25 * dt;
  t.vx *= air;
  t.vz *= air;
  t.x += t.vx * dt;
  t.y += t.vy * dt;
  t.z += t.vz * dt;
  // q' = q + dt/2 * w * q
  const k = dt / 2;
  const { qx, qy, qz, qw, wx, wy, wz } = t;
  const nx = qx + k * (wx * qw + wy * qz - wz * qy);
  const ny = qy + k * (wy * qw + wz * qx - wx * qz);
  const nz = qz + k * (wz * qw + wx * qy - wy * qx);
  const nw = qw - k * (wx * qx + wy * qy + wz * qz);
  const length = Math.hypot(nx, ny, nz, nw);
  t.qx = nx / length;
  t.qy = ny / length;
  t.qz = nz / length;
  t.qw = nw / length;
  turnMatrix(t);

  let corners = 0;
  for (let pass = 0; pass < PASSES; pass++) {
    for (const s of surfaces) if (s) corners = Math.max(corners, contact(t, s));
    if (corners === 0) break;
  }
  if (corners === 0) {
    t.still = 0;
    return;
  }
  const drag = Math.max(0, 1 - 3 * dt);
  t.wx *= drag;
  t.wy *= drag;
  t.wz *= drag;
  const onEnd = Math.abs(m[4]!) > 0.9 && t.hy > 2 * Math.max(t.hx, t.hz);
  const onEdge = Math.abs(m[5]!) < 0.8 && t.hz < 0.35 * Math.min(t.hx, t.hy);
  if (corners > 2 && !onEnd && !onEdge && Math.hypot(t.vx, t.vy, t.vz) < 0.5 && Math.hypot(t.wx, t.wy, t.wz) < 2.5) {
    // It lies on one side: the impulses of the corners, one after the other, would let it rock for ever.
    for (const key of ['vx', 'vy', 'vz', 'wx', 'wy', 'wz'] as const) t[key] *= 0.6;
  }
  const slow = Math.hypot(t.vx, t.vy, t.vz) < 0.16 && Math.hypot(t.wx, t.wy, t.wz) < 0.7;
  t.still = slow ? t.still + dt : 0;
  if (t.still < REST_SECONDS) return;
  // Nothing holds a piece that stands on its end or a thin board that stands on its edge: it falls over,
  // in the direction in which it leans already.
  if (onEnd || onEdge) {
    const column = onEnd ? 0 : 1;
    const way = (onEnd ? -m[4]! * m[5]! : m[5]! * m[3]!) < 0 ? -2.5 : 2.5;
    t.wx += m[column]! * way;
    t.wy += m[column + 3]! * way;
    t.wz += m[column + 6]! * way;
    t.still = 0;
    return;
  }
  t.asleep = true;
}

/** Impulses at the corners behind the surface. Returns the number of corners that touch it. */
function contact(t: Tumbler, s: Surface): number {
  // Inverse moments of inertia for mass 1; thin pieces get some more inertia, or they spin without an end.
  const pad = 0.0006;
  const ix = 3 / (t.hy * t.hy + t.hz * t.hz + pad);
  const iy = 3 / (t.hx * t.hx + t.hz * t.hz + pad);
  const iz = 3 / (t.hx * t.hx + t.hy * t.hy + pad);
  let deep = 0;
  let corners = 0;
  for (const [cx, cy] of t.round ? RING : BOX) {
    for (let side = -1; side <= 1; side += 2) {
      const [lx, ly, lz] = [cx * t.hx, cy * t.hy, side * t.hz];
      const rx = m[0]! * lx + m[1]! * ly + m[2]! * lz;
      const ry = m[3]! * lx + m[4]! * ly + m[5]! * lz;
      const rz = m[6]! * lx + m[7]! * ly + m[8]! * lz;
      const depth = (s.x - t.x - rx) * s.nx + (s.y - t.y - ry) * s.ny + (s.z - t.z - rz) * s.nz;
      if (depth <= -SKIN) continue;
      corners++;
      deep = Math.max(deep, depth);
      const vx = t.vx + t.wy * rz - t.wz * ry;
      const vy = t.vy + t.wz * rx - t.wx * rz;
      const vz = t.vz + t.wx * ry - t.wy * rx;
      const into = vx * s.nx + vy * s.ny + vz * s.nz;
      if (into >= 0) continue;
      const push = (-into * (into < -0.9 ? 1 + BOUNCE : 1)) / share(rx, ry, rz, s.nx, s.ny, s.nz, ix, iy, iz);
      kick(t, rx, ry, rz, s.nx * push, s.ny * push, s.nz * push, ix, iy, iz);
      const [tx, ty, tz] = [vx - into * s.nx, vy - into * s.ny, vz - into * s.nz];
      const slide = Math.hypot(tx, ty, tz);
      if (slide < 1e-4) continue;
      const [ux, uy, uz] = [tx / slide, ty / slide, tz / slide];
      const stop = Math.min(FRICTION * push, slide / share(rx, ry, rz, ux, uy, uz, ix, iy, iz));
      kick(t, rx, ry, rz, -ux * stop, -uy * stop, -uz * stop, ix, iy, iz);
    }
  }
  const lift = Math.max(0, deep - 0.0005) * 0.7;
  t.x += s.nx * lift;
  t.y += s.ny * lift;
  t.z += s.nz * lift;
  return corners;
}

/** Inverse inertia times (ax, ay, az), in world axes. The result is in `turn`. */
const turn = new Float64Array(3);
function byInertia(ax: number, ay: number, az: number, ix: number, iy: number, iz: number): void {
  const lx = (m[0]! * ax + m[3]! * ay + m[6]! * az) * ix;
  const ly = (m[1]! * ax + m[4]! * ay + m[7]! * az) * iy;
  const lz = (m[2]! * ax + m[5]! * ay + m[8]! * az) * iz;
  turn[0] = m[0]! * lx + m[1]! * ly + m[2]! * lz;
  turn[1] = m[3]! * lx + m[4]! * ly + m[5]! * lz;
  turn[2] = m[6]! * lx + m[7]! * ly + m[8]! * lz;
}

/** Speed that an impulse of 1 along the unit vector n gives to the point r of the piece. */
function share(
  rx: number, ry: number, rz: number, nx: number, ny: number, nz: number, ix: number, iy: number, iz: number,
): number {
  const [ax, ay, az] = [ry * nz - rz * ny, rz * nx - rx * nz, rx * ny - ry * nx];
  byInertia(ax, ay, az, ix, iy, iz);
  return 1 + ax * turn[0]! + ay * turn[1]! + az * turn[2]!;
}

function kick(
  t: Tumbler, rx: number, ry: number, rz: number, jx: number, jy: number, jz: number, ix: number, iy: number, iz: number,
): void {
  t.vx += jx;
  t.vy += jy;
  t.vz += jz;
  byInertia(ry * jz - rz * jy, rz * jx - rx * jz, rx * jy - ry * jx, ix, iy, iz);
  t.wx += turn[0]!;
  t.wy += turn[1]!;
  t.wz += turn[2]!;
}
