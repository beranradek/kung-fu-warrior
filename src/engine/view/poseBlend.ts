import * as THREE from 'three/webgpu';

/**
 * Follow rate for a value that goes to its target: the part of the way in `dt` seconds. The same motion comes out at each
 * frame rate; `dt * rate` reaches the target in one picture when the pictures are long.
 */
export const approach = (dt: number, rate: number): number => 1 - Math.exp(-dt * rate);

const smooth = (v: number): number => v * v * (3 - 2 * v);

interface Node {
  object: THREE.Object3D;
  /** The pose without the blend, the pose that was shown last, and the difference that fades out. */
  rawQ: THREE.Quaternion;
  rawP: THREE.Vector3;
  shownQ: THREE.Quaternion;
  shownP: THREE.Vector3;
  gapQ: THREE.Quaternion;
  gapP: THREE.Vector3;
}

const _q = new THREE.Quaternion();
const _identity = new THREE.Quaternion();

/**
 * Smooth change to a new motion. The source of a pose (a clip, a row of key poses) can change at any moment and to any pose.
 * After `start` the first picture still shows the last pose; the difference to the new motion then fades out while the
 * new motion plays at its own time. It also works in the middle of an earlier change, when a cross-fade of clips would jump.
 *
 * Each frame: `restore`, write the new pose, `apply`.
 */
export class PoseBlend {
  private readonly nodes: Node[];
  private seconds = 0;
  private time = 0;
  private waiting = false;
  /** False until a pose was shown: the first pose has nothing to blend from. */
  private shown = false;

  constructor(objects: Iterable<THREE.Object3D>) {
    this.nodes = [...objects].map((object) => ({
      object,
      rawQ: object.quaternion.clone(), rawP: object.position.clone(),
      shownQ: object.quaternion.clone(), shownP: object.position.clone(),
      gapQ: new THREE.Quaternion(), gapP: new THREE.Vector3(),
    }));
  }

  /** The motion changes now. The next `apply` starts from the pose that is shown. */
  start(seconds: number): void {
    if (!this.shown || seconds <= 0) return;
    this.waiting = true;
    this.seconds = seconds;
  }

  /** Something else moved the objects: their pose of this moment is the one that is shown. */
  capture(): void {
    for (const n of this.nodes) {
      n.shownQ.copy(n.object.quaternion);
      n.shownP.copy(n.object.position);
    }
    this.shown = true;
  }

  /** Forgets the shown pose, for example when nobody saw the object for a time. */
  reset(): void {
    this.shown = false;
    this.waiting = false;
    this.seconds = 0;
  }

  /** Takes the blend back. An `AnimationMixer` writes a bone only when the value of the clip changes. */
  restore(): void {
    for (const n of this.nodes) {
      n.object.quaternion.copy(n.rawQ);
      n.object.position.copy(n.rawP);
    }
  }

  /** Adds what is left of the difference to the pose that the objects have now. `dt` is the time since the last picture. */
  apply(dt: number): void {
    const begins = this.waiting;
    if (begins) {
      this.waiting = false;
      this.time = 0;
    }
    this.time += dt;
    const left = this.time < this.seconds ? 1 - smooth(this.time / this.seconds) : 0;
    for (const n of this.nodes) {
      const { object } = n;
      n.rawQ.copy(object.quaternion);
      n.rawP.copy(object.position);
      if (begins) {
        n.gapQ.copy(n.shownQ).multiply(_q.copy(n.rawQ).invert());
        n.gapP.subVectors(n.shownP, n.rawP);
      }
      if (left > 0) {
        object.quaternion.premultiply(_q.copy(_identity).slerp(n.gapQ, left));
        object.position.addScaledVector(n.gapP, left);
      }
      n.shownQ.copy(object.quaternion);
      n.shownP.copy(object.position);
    }
    this.shown = true;
  }
}

/**
 * Mix of two rotations that both move. A plain `slerp` always takes the short way: when the two get half a turn apart, the
 * short way changes its side and the result jumps. This one keeps its side as long as the mix lasts. One object per use.
 */
export class SteadySlerp {
  private readonly turn = new THREE.Quaternion();
  private readonly last = new THREE.Quaternion();
  private active = false;

  /** The mix is over: the next one can take the short way again. */
  release(): void {
    this.active = false;
  }

  /** `out` = `from` turned by the part `weight` (0..1) of the way to `to`. `out` can be `from` or `to`. */
  mix(from: THREE.Quaternion, to: THREE.Quaternion, weight: number, out: THREE.Quaternion): void {
    const { turn, last } = this;
    if (weight <= 0 || weight >= 1) {
      // The way does not matter at the ends.
      this.release();
      out.copy(weight <= 0 ? from : to);
      return;
    }
    turn.copy(to).multiply(_q.copy(from).invert());
    if (this.active ? turn.dot(last) < 0 : turn.w < 0) turn.set(-turn.x, -turn.y, -turn.z, -turn.w);
    this.active = true;
    last.copy(turn);
    const sine = Math.hypot(turn.x, turn.y, turn.z);
    const half = Math.atan2(sine, turn.w) * weight;
    const k = sine > 1e-6 ? Math.sin(half) / sine : 0;
    turn.set(turn.x * k, turn.y * k, turn.z * k, Math.cos(half));
    out.copy(turn.multiply(_q.copy(from)));
  }
}

/** Objects below `root` that the clips move. */
export function animatedObjects(root: THREE.Object3D, clips: Iterable<THREE.AnimationClip>): THREE.Object3D[] {
  const names = new Set<string>();
  for (const clip of clips) for (const track of clip.tracks) names.add(track.name.slice(0, track.name.lastIndexOf('.')));
  const out: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (names.has(o.name)) out.push(o);
  });
  return out;
}

/** Part of a loop at its end that changes, so that the last pose is the first one. */
const LOOP_END = 0.3;

/** Copy of a clip that loops without a jump: its last part goes to the first pose. */
export function closeLoop(clip: THREE.AnimationClip): THREE.AnimationClip {
  const out = clip.clone();
  const first = new THREE.Quaternion();
  const last = new THREE.Quaternion();
  const key = new THREE.Quaternion();
  for (const track of out.tracks) {
    const { times, values } = track;
    const size = track.getValueSize();
    const end = times.length - 1;
    if (end < 1) continue;
    const from = clip.duration * (1 - LOOP_END);
    const share = (i: number): number => smooth(Math.min(1, Math.max(0, (times[i]! - from) / (times[end]! - from || 1))));
    if (track instanceof THREE.QuaternionKeyframeTrack) {
      first.fromArray(values, 0);
      last.fromArray(values, end * 4);
      const gap = first.multiply(last.invert());
      for (let i = 0; i <= end; i++) {
        const k = share(i);
        if (k > 0) key.fromArray(values, i * 4).premultiply(_q.copy(_identity).slerp(gap, k)).toArray(values, i * 4);
      }
    } else {
      for (let v = 0; v < size; v++) {
        const gap = values[v]! - values[end * size + v]!;
        for (let i = 0; i <= end; i++) values[i * size + v]! += gap * share(i);
      }
    }
  }
  return out;
}
