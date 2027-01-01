/**
 * A body without muscles: points that fall, links that hold their distance, and hinges that bend one way only.
 * Position-based dynamics with small fixed steps. View only: the simulation does not know about it.
 */

export interface LimpPoint {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Radius of the ball that touches the ground and the walls, in metres. */
  radius: number;
  /** How easily the links move the point: a light hand 1, a heavy chest less. */
  give: number;
}

/** Keeps the distance of two points between `min` and `max`. */
export interface LimpLink { a: number; b: number; min: number; max: number }

/** The middle joint of a limb stays on one side of the line from `root` to `end`: knees to the front, elbows to the back. */
export interface LimpHinge {
  root: number; middle: number; end: number;
  /** Two pairs of points: `across` goes from right to left, `up` from the hips to the shoulders. Front = across x up. */
  across: [number, number]; up: [number, number];
  /** 1 = the joint stays in front of the line, -1 = behind it. */
  side: 1 | -1;
}

export interface CastHit { distance: number; normal: { x: number; y: number; z: number } }
/** Nearest solid thing along a ray. `direction` has unit length. */
export type Cast = (from: { x: number; y: number; z: number }, direction: { x: number; y: number; z: number }, length: number)
=> CastHit | undefined;

const STEP = 1 / 120;
const ITERATIONS = 8;
const GRAVITY = 9.8;
/** Speed that stays after one step: in the air, and along the ground for a point that touches it. */
const AIR = 0.998;
const GROUND = 0.9;
/** Part of the difference in speed of two linked points that goes away in one step: joints do not swing freely. */
const JOINT_DRAG = 0.05;
/** The body rests when no point moves faster than this for some time, and always after `LIMIT` seconds. */
const REST_SPEED = 0.09;
const REST_SECONDS = 0.35;
const LIMIT = 6;
const MAX_STEPS = 12;
/** Limits of the speed: of each point, and upward for a point that the ground pushes out (metres per second). */
const MAX_SPEED = 9;
const MAX_RISE = 0.5;
/** The look for the ground starts this far above a point; for a point deep in the ground from the second height. */
const LOOK_UP = [0.3, 1.2];

export class LimpBody {
  readonly points: LimpPoint[];
  private readonly links: LimpLink[];
  private readonly hinges: LimpHinge[];
  private readonly old: { x: number; y: number; z: number }[];
  private readonly between: { x: number; y: number; z: number }[];
  private readonly from = { x: 0, y: 0, z: 0 };
  private readonly dir = { x: 0, y: 0, z: 0 };
  private time = 0;
  private quiet = 0;
  private rest = 0;

  constructor(points: LimpPoint[], links: LimpLink[], hinges: LimpHinge[] = []) {
    this.points = points;
    this.links = links;
    this.hinges = hinges;
    this.old = points.map(({ x, y, z }) => ({ x, y, z }));
    this.between = points.map(({ x, y, z }) => ({ x, y, z }));
  }

  get resting(): boolean {
    return this.quiet >= REST_SECONDS || this.time >= LIMIT;
  }

  /** Places of the points for the picture: between the last two steps, so that the motion is even at each frame rate. */
  seen(): readonly { x: number; y: number; z: number }[] {
    const k = this.resting ? 1 : Math.min(1, this.rest / STEP);
    this.points.forEach((p, i) => {
      const from = this.old[i]!;
      const to = this.between[i]!;
      to.x = from.x + (p.x - from.x) * k;
      to.y = from.y + (p.y - from.y) * k;
      to.z = from.z + (p.z - from.z) * k;
    });
    return this.between;
  }

  /** The body moves again, for example after a push. */
  wake(): void {
    this.time = Math.min(this.time, STEP);
    this.quiet = 0;
  }

  advance(dt: number, cast: Cast): void {
    if (this.time === 0 && this.rest === 0) this.rise(cast);
    this.rest = Math.min(this.rest + dt, STEP * MAX_STEPS);
    while (this.rest >= STEP && !this.resting) {
      this.rest -= STEP;
      this.step(cast);
    }
  }

  /** A point can start in the ground (the end of a long weapon). The body comes out of it here, without a gain of speed. */
  private rise(cast: Cast): void {
    for (let n = 0; n < ITERATIONS; n++) {
      for (const p of this.points) this.lift(p, cast);
      for (const link of this.links) this.hold(link);
    }
  }

  private step(cast: Cast): void {
    const { points, links, hinges, old } = this;
    for (let i = 0; i < points.length; i++) {
      const p = points[i]!;
      const o = old[i]!;
      o.x = p.x;
      o.y = p.y;
      o.z = p.z;
      p.vy -= GRAVITY * STEP;
      p.x += p.vx * STEP;
      p.y += p.vy * STEP;
      p.z += p.vz * STEP;
    }
    for (let n = 0; n < ITERATIONS; n++) {
      for (const link of links) this.hold(link);
      for (const hinge of hinges) this.bend(hinge);
    }
    let fastest = 0;
    for (let i = 0; i < points.length; i++) {
      const p = points[i]!;
      const o = old[i]!;
      const keep = this.collide(p, o, cast) ? GROUND : AIR;
      p.vx = ((p.x - o.x) / STEP) * keep;
      p.vy = ((p.y - o.y) / STEP) * AIR;
      p.vz = ((p.z - o.z) / STEP) * keep;
      const over = Math.hypot(p.vx, p.vy, p.vz) / MAX_SPEED;
      if (over > 1) {
        p.vx /= over;
        p.vy /= over;
        p.vz /= over;
      }
      fastest = Math.max(fastest, Math.hypot(p.vx, p.vy, p.vz));
    }
    for (const { a, b, min, max } of links) {
      if (min !== max) continue;
      const p = points[a]!;
      const q = points[b]!;
      const k = JOINT_DRAG / 2;
      const dx = (q.vx - p.vx) * k;
      const dy = (q.vy - p.vy) * k;
      const dz = (q.vz - p.vz) * k;
      p.vx += dx;
      p.vy += dy;
      p.vz += dz;
      q.vx -= dx;
      q.vy -= dy;
      q.vz -= dz;
    }
    this.time += STEP;
    this.quiet = fastest < REST_SPEED ? this.quiet + STEP : 0;
  }

  private hold({ a, b, min, max }: LimpLink): void {
    const p = this.points[a]!;
    const q = this.points[b]!;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const dz = q.z - p.z;
    const length = Math.hypot(dx, dy, dz) || 1e-6;
    const wanted = Math.min(max, Math.max(min, length));
    if (wanted === length) return;
    const k = (length - wanted) / length / (p.give + q.give);
    p.x += dx * k * p.give;
    p.y += dy * k * p.give;
    p.z += dz * k * p.give;
    q.x -= dx * k * q.give;
    q.y -= dy * k * q.give;
    q.z -= dz * k * q.give;
  }

  private bend({ root, middle, end, across, up, side }: LimpHinge): void {
    const pts = this.points;
    const a = pts[across[0]]!;
    const b = pts[across[1]]!;
    const c = pts[up[0]]!;
    const d = pts[up[1]]!;
    const ax = b.x - a.x, ay = b.y - a.y, az = b.z - a.z;
    const ux = d.x - c.x, uy = d.y - c.y, uz = d.z - c.z;
    let fx = ay * uz - az * uy, fy = az * ux - ax * uz, fz = ax * uy - ay * ux;
    const length = (Math.hypot(fx, fy, fz) || 1) * side;
    fx /= length;
    fy /= length;
    fz /= length;
    const r = pts[root]!;
    const m = pts[middle]!;
    const e = pts[end]!;
    const depth = (m.x - (r.x + e.x) / 2) * fx + (m.y - (r.y + e.y) / 2) * fy + (m.z - (r.z + e.z) / 2) * fz;
    if (depth >= 0) return;
    const move = -depth * 0.5;
    m.x += fx * move;
    m.y += fy * move;
    m.z += fz * move;
    e.x -= fx * move;
    e.y -= fy * move;
    e.z -= fz * move;
  }

  /** Stops the point at the first solid thing on its way and keeps it above the ground. Returns true for a contact. */
  private collide(p: LimpPoint, o: { x: number; y: number; z: number }, cast: Cast): boolean {
    const { dir } = this;
    let touches = false;
    const dx = p.x - o.x;
    const dy = p.y - o.y;
    const dz = p.z - o.z;
    const way = Math.hypot(dx, dy, dz);
    if (way > 1e-5) {
      dir.x = dx / way;
      dir.y = dy / way;
      dir.z = dz / way;
      const hit = cast(o, dir, way + p.radius);
      if (hit) {
        touches = true;
        const { normal: n } = hit;
        // The part of the way into the surface is taken away; the part along it stays.
        const into = dir.x * n.x + dir.y * n.y + dir.z * n.z;
        const gap = hit.distance * -into - p.radius;
        const deep = way * -into - gap;
        if (into < 0 && deep > 0) {
          p.x += n.x * deep;
          p.y += n.y * deep;
          p.z += n.z * deep;
        }
      }
    }
    if (!this.lift(p, cast)) return touches;
    // The way out of the ground is a correction, not a speed.
    o.y = Math.max(o.y, p.y - MAX_RISE * STEP);
    return true;
  }

  /** Puts a point that is below the ground on it. */
  private lift(p: LimpPoint, cast: Cast): boolean {
    const { from, dir } = this;
    from.x = p.x;
    from.z = p.z;
    dir.x = 0;
    dir.y = -1;
    dir.z = 0;
    for (const up of LOOK_UP) {
      from.y = p.y + up;
      const floor = cast(from, dir, up + p.radius);
      if (!floor) return false;
      // Distance 0: the ray starts in the ground.
      if (floor.distance <= 0.02) continue;
      p.y = from.y - floor.distance + p.radius;
      return true;
    }
    return false;
  }
}
