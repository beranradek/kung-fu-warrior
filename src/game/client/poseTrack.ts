import * as THREE from 'three/webgpu';
import { FixedStepper } from '../../engine/sim/index.ts';
import type { ActionFrame } from '../sim/index.ts';

/** Turns that move no bone (a twist of the wrist) show in this point beside each hand and weapon (metres). */
const SIDE = 0.12;

/** Places of bones, hands and weapon tips by name, each in the space of its owner: the character, or the camera. */
export type PointSet = Map<string, THREE.Vector3>;

const _inverse = new THREE.Matrix4();

/** Adds the place of the point `local` of `object`, seen from `space` (the owner). World matrices must be up to date. */
export function addPoint(
  out: PointSet, name: string, object: THREE.Object3D, space: THREE.Object3D, local: [number, number, number] = [0, 0, 0],
): void {
  _inverse.copy(space.matrixWorld).invert();
  out.set(name, new THREE.Vector3(...local).applyMatrix4(object.matrixWorld).applyMatrix4(_inverse));
}

/** Adds all bones below `root`, and a side point for each hand. `space`: see `addPoint`. */
export function addBones(out: PointSet, owner: string, root: THREE.Object3D, space = root): void {
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!(o as THREE.Bone).isBone) return;
    const name = o.name.replace('mixamorig', '');
    addPoint(out, `${owner}:${name}`, o, space);
    if (!/Hand$/.test(name)) return;
    // The scale of the bones is not 1: give the side point in metres.
    const size = SIDE / o.getWorldScale(new THREE.Vector3()).x;
    addPoint(out, `${owner}:${name}-side`, o, space, [size, 0, 0]);
  });
}

/**
 * One input that is held for some ticks. `stays`: the hips of the hero may go only so far (metres) from the place of the hero in
 * the game: the clip of a walk must not carry the body away.
 */
export interface TrackPart { label: string; ticks: number; action: Partial<ActionFrame>; stays?: number }

/**
 * One step of a point between two pictures. `before`: the longer one of the two steps before it. `back`: distance from the place
 * before this step to the place after the next one.
 */
export interface TrackStep { point: string; metres: number; before: number; after: number; back: number }

/** The largest step of a point in one part; a step that is a jump comes before a longer one that is not. */
export interface TrackJump extends TrackStep { label: string; at: number; jump: boolean }

/** Longest way of a bone and of the tip of a weapon between two pictures at 240 per second, in metres (0.25 m: 60 m/s). */
const MAX_BONE = 0.25;
const MAX_TIP = 0.42;
/** A step from this length on that is so many times longer than the step before it and the step after it is a jump. */
const JUMP = 0.03;
const JUMP_FACTOR = 2.5;
/** Two such steps that end nearly where they began (this part of the way): the pose was wrong for one picture. */
const FLICKER = 0.5;
/** True when a step at 240 pictures per second is a jump of the pose and not a fast motion. */
export function isJump(s: TrackStep): boolean {
  if (s.metres > (s.point.endsWith('-tip') ? MAX_TIP : MAX_BONE)) return true;
  if (s.metres <= JUMP) return false;
  return s.metres > JUMP_FACTOR * Math.max(s.before, s.after) || (s.after > JUMP && s.back < FLICKER * Math.min(s.metres, s.after));
}

export interface TrackHooks {
  step(action: Partial<ActionFrame>): void;
  /** One picture: advances the view time by `dt` seconds and puts all in place. */
  frame(dt: number, alpha: number): void;
  points(out: PointSet): void;
}

/**
 * Plays inputs with the loop of the real game at a given frame time and measures how far each point goes between two
 * pictures. With a very short frame time a fast strike makes small steps, and only a real jump of the pose stays large.
 * Each step is checked (`isJump`). Returns the worst step of each point in each part, `top` of them per part.
 */
export function trackPoses(parts: TrackPart[], frameSeconds: number, hooks: TrackHooks, top = 3, minimum = 0): TrackJump[] {
  const stepper = new FixedStepper();
  let last: PointSet = new Map();
  hooks.points(last);
  const out: TrackJump[] = [];
  let time = 0;
  const series = new Map<string, { label: string; at: number; metres: number; place: THREE.Vector3; left: boolean }[]>();
  for (const part of parts) {
    let left = part.ticks;
    while (left > 0) {
      const alpha = stepper.advance(frameSeconds, () => {
        hooks.step(part.action);
        left--;
      });
      hooks.frame(frameSeconds, alpha);
      time += frameSeconds;
      const now: PointSet = new Map();
      hooks.points(now);
      for (const [name, p] of now) {
        const before = last.get(name);
        let list = series.get(name);
        if (!list) series.set(name, list = []);
        const left = name === 'hero:Hips' && Math.hypot(p.x, p.z) > (part.stays ?? Infinity);
        list.push({ label: part.label, at: time, metres: before ? p.distanceTo(before) : 0, place: p, left });
      }
      last = now;
    }
  }
  const byPart = new Map<string, TrackJump[]>();
  for (const [point, list] of series) {
    const best = new Map<string, TrackJump>();
    list.forEach(({ label, at, metres, left }, i) => {
      if (metres < minimum && !left) return;
      const next = list[i + 1];
      const back = next && i > 0 ? next.place.distanceTo(list[i - 1]!.place) : metres;
      // `PoseBlend` holds the pose for one picture at a change: the speed of the picture before it counts too.
      const before = Math.max(list[i - 1]?.metres ?? 0, list[i - 2]?.metres ?? 0);
      const step = { point, metres, before, after: next?.metres ?? 0, back };
      const jump = left || isJump(step);
      const old = best.get(label);
      if (!old || (jump === old.jump ? metres > old.metres : jump)) best.set(label, { ...step, label, at, jump });
    });
    for (const [label, jump] of best) byPart.set(label, [...(byPart.get(label) ?? []), jump]);
  }
  const worstFirst = (a: TrackJump, b: TrackJump): number => Number(b.jump) - Number(a.jump) || b.metres - a.metres;
  for (const list of byPart.values()) out.push(...list.sort(worstFirst).slice(0, top));
  const round = (v: number): number => Math.round(v * 1000) / 1000;
  return out.map((j) => (
    { ...j, at: round(j.at), metres: round(j.metres), before: round(j.before), after: round(j.after), back: round(j.back) }
  ));
}
