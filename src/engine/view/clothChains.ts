/**
 * Loose cloth as hanging chains of two links (skirt of a coat, ends of a sash). The top of each chain is fixed to the body; the middle
 * and the end fall, follow with a delay, lie on the legs and stay near their neighbours. Position-based dynamics with small steps.
 * View only: the simulation does not know about it. All places are in world space (metres).
 */

export interface Vec { x: number; y: number; z: number }

/** A limb or the trunk: a line with a radius at each end. */
export interface ClothBody {
  a: Vec; b: Vec; ra: number; rb: number;
  /** For each chain the side of the body on which the cloth lies (unit vector). The cloth never goes through to the other side. */
  outside: Vec[];
}

/** What the cloth hangs on, in this picture. `middle` and `end` are the places of the cloth in the cut of the coat, without any force. */
export interface ClothFrame {
  top: Vec[]; middle: Vec[]; end: Vec[]; bodies: ClothBody[]; ground: number;
  /** Up of the body (unit vector). The cut of the coat is the shape in which it hangs on an upright body. */
  up: Vec;
}

/** Two chains of one piece of cloth: they cannot go far apart. */
export type ClothTie = readonly [number, number];

const STEP = 1 / 120;
const MAX_STEPS = 6;
const ITERATIONS = 5;
const GRAVITY = 9.8;
/** Pull to the cut of the coat for the middle and the end (1/s2): the cloth is stiff at the belt and soft at the hem. */
const SHAPE = [110, 48];
/** Loss of speed against the body (1/s), and the part of the speed of the body that the air around the cloth has. */
const DRAG = 10;
const CARRIED = 0.9;
/** Largest speed against the body (metres per second). */
const MAX_SPEED = 3;
/** A leg can push the cloth to this speed in one step: a part that is free plus a factor of the speed before (metres per second). */
const PUSH = 2;
const PUSH_GROWTH = 1.2;
/** Distance of two neighbours against the cut of the coat. */
const NARROW = 0.45;
const WIDE = 1.22;
/** A larger step of the body in one picture is a change of place, not motion. */
const TELEPORT = 0.7;
const THICKNESS = 0.012;
/** The coat is round: between two chains it is this far outside of the straight line (metres). */
const BOW = 0.05;

const copy = (to: Vec, from: Vec): void => { to.x = from.x; to.y = from.y; to.z = from.z; };
const distance = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** `speed`: against the body, in the step before. */
interface Point { now: Vec; before: Vec; v: Vec; speed: number }

export class ClothChains {
  /** Middle and end of each chain: `points[2 * chain]`, `points[2 * chain + 1]`. */
  readonly points: readonly Point[];
  /** For each chain: middle and end. For each tie: the middles, the ends, and all four points. */
  private readonly links: readonly (readonly Vec[])[];
  private readonly panels: readonly (readonly (readonly Vec[])[])[];
  private readonly lengths: number[] = [];
  private readonly ties: readonly ClothTie[];
  private readonly widths: number[] = [];
  private readonly lastTop: Vec[];
  private readonly base: Vec = { x: 0, y: 0, z: 0 };
  private readonly probe: Vec = { x: 0, y: 0, z: 0 };
  private readonly side: Vec = { x: 0, y: 0, z: 0 };
  private fresh = true;

  /** `cut`: a frame in the rest pose. It gives the lengths of the links and the widths between the chains. */
  constructor(cut: ClothFrame, ties: readonly ClothTie[]) {
    const point = (): Point => ({ now: { x: 0, y: 0, z: 0 }, before: { x: 0, y: 0, z: 0 }, v: { x: 0, y: 0, z: 0 }, speed: 0 });
    this.points = cut.top.flatMap(() => [point(), point()]);
    this.lastTop = cut.top.map((p) => ({ ...p }));
    cut.top.forEach((top, i) => this.lengths.push(distance(top, cut.middle[i]!), distance(cut.middle[i]!, cut.end[i]!)));
    this.ties = ties;
    const place = (i: number): Vec => this.points[i]!.now;
    this.links = cut.top.map((_, i) => [place(2 * i), place(2 * i + 1)]);
    this.panels = ties.map(([a, b]) => {
      const middles = [place(2 * a), place(2 * b)];
      const ends = [place(2 * a + 1), place(2 * b + 1)];
      return [middles, ends, [...middles, ...ends]];
    });
    for (const [a, b] of ties) this.widths.push(distance(cut.middle[a]!, cut.middle[b]!), distance(cut.end[a]!, cut.end[b]!));
  }

  /** The cloth starts again in its cut at the next `advance`. */
  reset(): void {
    this.fresh = true;
  }

  advance(dt: number, frame: ClothFrame): void {
    const { top } = frame;
    if (this.fresh || distance(top[0]!, this.lastTop[0]!) > TELEPORT) this.start(frame);
    if (dt <= 0) return;
    const steps = Math.min(MAX_STEPS, Math.ceil(dt / STEP - 1e-6));
    // A long picture (a hitch): the body makes its whole way in the time that the steps cover, so that the cloth does not stay behind.
    const h = Math.min(dt, steps * STEP) / steps;
    for (let n = 1; n <= steps; n++) this.step(h, n / steps, h * steps, frame);
    top.forEach((p, i) => copy(this.lastTop[i]!, p));
  }

  private start(frame: ClothFrame): void {
    this.fresh = false;
    frame.top.forEach((top, i) => {
      copy(this.lastTop[i]!, top);
      copy(this.points[2 * i]!.now, frame.middle[i]!);
      copy(this.points[2 * i + 1]!.now, frame.end[i]!);
    });
    for (const p of this.points) p.v.x = p.v.y = p.v.z = p.speed = 0;
    for (let n = 0; n < ITERATIONS; n++) this.hold(frame, 1);
  }

  private step(h: number, part: number, dt: number, frame: ClothFrame): void {
    const keep = Math.exp(-DRAG * h);
    const weight = GRAVITY * h;
    const { up } = frame;
    frame.top.forEach((top, i) => {
      const last = this.lastTop[i]!;
      // Place of the cut at the time of this step.
      const [bx, by, bz] = [top.x - last.x, top.y - last.y, top.z - last.z];
      const [vx, vy, vz] = [(bx / dt) * CARRIED, (by / dt) * CARRIED, (bz / dt) * CARRIED];
      for (let k = 0; k < 2; k++) {
        const { now, before, v } = this.points[2 * i + k]!;
        const cut = (k === 0 ? frame.middle : frame.end)[i]!;
        const pull = SHAPE[k]! * h;
        v.x += (cut.x - bx * (1 - part) - now.x) * pull + up.x * weight;
        v.y += (cut.y - by * (1 - part) - now.y) * pull + (up.y - 1) * weight;
        v.z += (cut.z - bz * (1 - part) - now.z) * pull + up.z * weight;
        v.x = vx + (v.x - vx) * keep;
        v.y = vy + (v.y - vy) * keep;
        v.z = vz + (v.z - vz) * keep;
        copy(before, now);
        now.x += v.x * h;
        now.y += v.y * h;
        now.z += v.z * h;
      }
    });
    for (let n = 0; n < ITERATIONS; n++) this.hold(frame, part);
    this.slow(h, part, part - h / dt, frame);
    frame.top.forEach((top, i) => {
      const last = this.lastTop[i]!;
      const [bx, by, bz] = [(top.x - last.x) / dt, (top.y - last.y) / dt, (top.z - last.z) / dt];
      for (let k = 0; k < 2; k++) {
        const { now, before, v } = this.points[2 * i + k]!;
        v.x = (now.x - before.x) / h - bx;
        v.y = (now.y - before.y) / h - by;
        v.z = (now.z - before.z) / h - bz;
        const speed = Math.hypot(v.x, v.y, v.z);
        const limit = speed > MAX_SPEED ? MAX_SPEED / speed : 1;
        v.x = v.x * limit + bx;
        v.y = v.y * limit + by;
        v.z = v.z * limit + bz;
      }
    });
  }

  /** A leg that comes into the cloth does not throw it in one step: the cloth gets its speed in some steps, without a jump. */
  private slow(h: number, part: number, before: number, frame: ClothFrame): void {
    const k = part - before;
    frame.top.forEach((top, i) => {
      const last = this.lastTop[i]!;
      let from = this.hook(top, last, part);
      for (let j = 0; j < 2; j++) {
        const point = this.points[2 * i + j]!;
        const { now, before: was } = point;
        const most = (PUSH + PUSH_GROWTH * point.speed) * h;
        const [x, y, z] = [was.x + (top.x - last.x) * k, was.y + (top.y - last.y) * k, was.z + (top.z - last.z) * k];
        const way = distance(now, { x, y, z });
        if (way > most) {
          now.x = x + ((now.x - x) * most) / way;
          now.y = y + ((now.y - y) * most) / way;
          now.z = z + ((now.z - z) * most) / way;
        }
        point.speed = Math.min(MAX_SPEED, way / h, most / h);
        // The bones cannot stretch.
        reach(from, now, this.lengths[2 * i + j]!);
        from = now;
      }
    });
  }

  /** Place of the top of a chain at the time of a step (`part` of the picture). */
  private hook(top: Vec, last: Vec, part: number): Vec {
    const { base } = this;
    base.x = last.x + (top.x - last.x) * part;
    base.y = last.y + (top.y - last.y) * part;
    base.z = last.z + (top.z - last.z) * part;
    return base;
  }

  /** Widths, legs, ground and lengths. The lengths come last: the bones cannot stretch. */
  private hold(frame: ClothFrame, part: number): void {
    this.ties.forEach(([a, b], t) => {
      for (let k = 0; k < 2; k++) this.tie(this.points[2 * a + k]!.now, this.points[2 * b + k]!.now, this.widths[2 * t + k]!);
    });
    for (const body of frame.bodies) {
      for (let t = 0; t < this.ties.length; t++) {
        const p = body.outside[this.ties[t]![0]]!;
        const q = body.outside[this.ties[t]![1]]!;
        const size = Math.hypot(p.x + q.x, p.y + q.y, p.z + q.z) || 1;
        const side = this.side;
        side.x = (p.x + q.x) / size;
        side.y = (p.y + q.y) / size;
        side.z = (p.z + q.z) / size;
        for (const points of this.panels[t]!) this.between(points, body, side, BOW);
      }
    }
    frame.top.forEach((top, i) => {
      const middle = this.points[2 * i]!.now;
      const end = this.points[2 * i + 1]!.now;
      const base = this.hook(top, this.lastTop[i]!, part);
      for (const body of frame.bodies) {
        const side = body.outside[i]!;
        pushOut(middle, body, side);
        pushOut(end, body, side);
        // Also the cloth between the points.
        this.between(this.links[i]!, body, side, 0);
      }
      for (const p of [middle, end]) p.y = Math.max(p.y, frame.ground + THICKNESS);
      reach(base, middle, this.lengths[2 * i]!);
      reach(middle, end, this.lengths[2 * i + 1]!);
    });
  }

  /** Keeps the cloth in the middle of some points out of a body. `bow`: the cloth goes this far out of the flat shape. */
  private between(points: readonly Vec[], body: ClothBody, side: Vec, bow: number): void {
    const probe = this.probe;
    let x = side.x * bow;
    let y = side.y * bow;
    let z = side.z * bow;
    for (const p of points) {
      x += p.x / points.length;
      y += p.y / points.length;
      z += p.z / points.length;
    }
    probe.x = x;
    probe.y = y;
    probe.z = z;
    if (!pushOut(probe, body, side)) return;
    for (const p of points) {
      p.x += probe.x - x;
      p.y += probe.y - y;
      p.z += probe.z - z;
    }
  }

  private tie(a: Vec, b: Vec, width: number): void {
    const d = distance(a, b);
    const wanted = Math.min(Math.max(d, width * NARROW), width * WIDE);
    if (d === wanted || d < 1e-6) return;
    const k = (d - wanted) / d / 2;
    const [x, y, z] = [(b.x - a.x) * k, (b.y - a.y) * k, (b.z - a.z) * k];
    a.x += x; a.y += y; a.z += z;
    b.x -= x; b.y -= y; b.z -= z;
  }
}

/** Puts `p` at the distance `length` from `from`. */
function reach(from: Vec, p: Vec, length: number): void {
  const d = distance(from, p);
  if (d < 1e-6) {
    p.y = from.y - length;
    return;
  }
  const k = length / d;
  p.x = from.x + (p.x - from.x) * k;
  p.y = from.y + (p.y - from.y) * k;
  p.z = from.z + (p.z - from.z) * k;
}

/** Moves a point out of a body, to the side on which the cloth lies. True if it was inside. */
export function pushOut(p: Vec, { a, b, ra, rb }: ClothBody, side: Vec): boolean {
  const ax = b.x - a.x;
  const ay = b.y - a.y;
  const az = b.z - a.z;
  const long = ax * ax + ay * ay + az * az;
  const t = long < 1e-9 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * ax + (p.y - a.y) * ay + (p.z - a.z) * az) / long));
  const r = ra + (rb - ra) * t;
  const x = p.x - a.x - ax * t;
  const y = p.y - a.y - ay * t;
  const z = p.z - a.z - az * t;
  const d2 = x * x + y * y + z * z;
  if (d2 >= r * r) return false;
  const d = Math.sqrt(d2);
  const far = d > 1e-5;
  const rx = far ? x / d : side.x;
  const ry = far ? y / d : side.y;
  const rz = far ? z / d : side.z;
  // A point that is over the middle already goes back to its own side; in between the two ways mix, so that nothing jumps.
  const facing = rx * side.x + ry * side.y + rz * side.z;
  const own = Math.min(1, Math.max(0, (0.5 - facing) / 0.8));
  let dx = rx + (side.x - rx) * own;
  let dy = ry + (side.y - ry) * own;
  let dz = rz + (side.z - rz) * own;
  const size = Math.hypot(dx, dy, dz);
  dx = size < 1e-5 ? side.x : dx / size;
  dy = size < 1e-5 ? side.y : dy / size;
  dz = size < 1e-5 ? side.z : dz / size;
  const along = x * dx + y * dy + z * dz;
  const way = -along + Math.sqrt(Math.max(0, along * along + r * r - d2));
  p.x += dx * way;
  p.y += dy * way;
  p.z += dz * way;
  return true;
}
