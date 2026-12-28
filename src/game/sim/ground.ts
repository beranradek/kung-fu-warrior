import { clamp, Layer } from '../../engine/sim/index.ts';
import type { Entity, PhysicsWorld, World } from '../../engine/sim/index.ts';
import { CGround, CStairs } from './components.ts';
import type { Ground } from './components.ts';
import { stepHeight } from './stairs.ts';
import { Tuning } from './tuning.ts';

const DOWN = { x: 0, y: -1, z: 0 };
const origin = { x: 0, y: 0, z: 0 };

/** What is below a point. `y` is the walk surface of the physics; `stepY` is the visible surface (the step of a flight of stairs). */
export interface GroundHit {
  y: number;
  stepY: number;
  /** Slope: metres of height per metre along X and Z. */
  gx: number;
  gz: number;
  stairs: boolean;
}

/**
 * Looks for the static ground below (x, z), from `up` metres above `y` to `down` metres below it.
 * It reads the world only. The view uses it to put feet on slopes and steps.
 */
export function groundBelow(
  world: World, physics: PhysicsWorld, x: number, y: number, z: number, out: GroundHit, up = 0.7, down = 1.6,
): boolean {
  origin.x = x;
  origin.y = y + up;
  origin.z = z;
  const hit = physics.raycast(origin, DOWN, up + down, undefined, Layer.World);
  if (!hit) return false;
  const ny = Math.max(hit.normal.y, 0.2);
  out.y = hit.point.y;
  out.gx = -hit.normal.x / ny;
  out.gz = -hit.normal.z / ny;
  const stairs = world.get(hit.entity, CStairs);
  out.stairs = stairs !== undefined;
  out.stepY = stairs ? stepHeight(stairs, x, z) : hit.point.y;
  return true;
}

const scratchHit: GroundHit = { y: 0, stepY: 0, gx: 0, gz: 0, stairs: false };

/** Reads the ground below a character into its `CGround`. Without ground (in the air) the last slope fades out. */
export function updateGround(world: World, physics: PhysicsWorld, entity: Entity, x: number, y: number, z: number): Ground {
  let ground = world.get(entity, CGround);
  if (!ground) {
    ground = { gx: 0, gz: 0, stairs: false, y: NaN };
    world.add(entity, CGround, ground);
  }
  if (groundBelow(world, physics, x, y, z, scratchHit, 0.5, 0.6)) {
    ground.gx = scratchHit.gx;
    ground.gz = scratchHit.gz;
    ground.stairs = scratchHit.stairs;
    ground.y = scratchHit.y;
  } else {
    ground.y = NaN;
    ground.gx = 0;
    ground.gz = 0;
    ground.stairs = false;
  }
  return ground;
}

/** Gap that the character controller keeps between a character and the ground, in metres (see `PhysicsWorld`). */
const CONTROLLER_GAP = 0.02;
/** Step down per tick of a character that rests on the ground, in metres. */
const GROUND_PUSH = 0.001;

/**
 * Vertical step of one tick for a character with the fall speed `velY`.
 * A character that rests on the ground gets only a small push down: the full fall step of a tick makes the character
 * controller lose a step of the walk now and then. A character that is in the ground or above it (start of a level,
 * end of a crouch, edge of a slope) gets the full step until it rests.
 */
export function verticalStep(ground: Ground, feetY: number, radius: number, grounded: boolean, velY: number, dt: number): number {
  if (!grounded || velY > 0 || Number.isNaN(ground.y)) return velY * dt;
  // The round bottom of the capsule touches a slope beside its middle, so the middle is higher there.
  const rest = CONTROLLER_GAP + radius * (Math.sqrt(1 + ground.gx * ground.gx + ground.gz * ground.gz) - 1);
  return Math.abs(feetY - ground.y - rest) < 0.012 ? -GROUND_PUSH : velY * dt;
}

/** Rise of the ground per metre in the direction (dx, dz); the direction does not need to be a unit vector. Positive = uphill. */
export function gradeAlong(ground: Ground, dx: number, dz: number): number {
  const len = Math.hypot(dx, dz);
  return len < 1e-6 ? 0 : (ground.gx * dx + ground.gz * dz) / len;
}

/** Part of the full speed that a character keeps on a slope: uphill costs more than downhill. */
export function slopeSpeed(grade: number): number {
  const cfg = Tuning.slope;
  return grade >= 0 ? 1 - cfg.uphill * clamp(grade, 0, 1) : 1 - cfg.downhill * clamp(-grade, 0, 1);
}
