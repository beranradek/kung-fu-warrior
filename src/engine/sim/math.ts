/** Plain-data vector. Simulation code does not depend on a render library. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const vec3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });

export const clamp = (v: number, min: number, max: number): number => (v < min ? min : v > max ? max : v);

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Interpolates angles on the shortest arc. */
export function lerpAngle(a: number, b: number, t: number): number {
  const d = wrapAngle(b - a);
  return a + d * t;
}

/** Wraps an angle to (-PI, PI]. */
export function wrapAngle(a: number): number {
  const twoPi = Math.PI * 2;
  let r = a % twoPi;
  if (r > Math.PI) r -= twoPi;
  if (r <= -Math.PI) r += twoPi;
  return r;
}

export const length = (x: number, y: number, z: number): number => Math.sqrt(x * x + y * y + z * z);

export function distance(a: Vec3, b: Vec3): number {
  return length(a.x - b.x, a.y - b.y, a.z - b.z);
}

/**
 * Unit look direction. Convention: yaw 0 looks along -Z, positive yaw turns left (counter-clockwise from above),
 * positive pitch looks up. This is the same as a three.js camera with rotation order YXZ.
 */
export function lookDirection(yaw: number, pitch: number, out: Vec3): Vec3 {
  const cp = Math.cos(pitch);
  out.x = -Math.sin(yaw) * cp;
  out.y = Math.sin(pitch);
  out.z = -Math.cos(yaw) * cp;
  return out;
}

/** Yaw that makes an object at `from` look at `to` (see lookDirection). */
export const yawTowards = (from: Vec3, to: Vec3): number => Math.atan2(-(to.x - from.x), -(to.z - from.z));
