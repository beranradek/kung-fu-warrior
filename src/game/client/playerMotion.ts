import { TICK_DT } from '../../engine/sim/index.ts';
import { approach } from '../../engine/view/poseBlend.ts';
import { Tuning } from '../sim/index.ts';
import type { Transform } from '../sim/index.ts';

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

/** Longest step of the landing spring, in seconds. */
const SPRING_STEP = 1 / 120;

function angleDelta(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * View-only body motion of the player: stride, weight shift, turn lag, landing, hit reaction, breathing, death fall.
 * The camera, the first-person hands and the body model read it, so that they move as one person.
 * It reads the simulation and never changes it.
 */
export class PlayerMotion {
  /** Phase of the walk cycle in radians; one full turn is two steps. */
  stridePhase = 0;
  /** 0 = stands, 1 = walks at full speed. */
  stride = 0;
  /** Smoothed velocity in the body frame, as a fraction of the full speed (-1..1). */
  strafe = 0;
  forward = 0;
  /** Smoothed turn rates in radians per second. The hands lag behind the view by these. */
  turnYaw = 0;
  turnPitch = 0;
  velY = 0;
  grounded = true;
  /** 0 = on the ground, 1 = in the air (smoothed). */
  air = 0;
  /** How much the hands float up in a fall and sink in a rise, in metres (smoothed, also at the landing). */
  float = 0;
  /** Vertical offset of the head after a landing, in metres (negative = down). A damped spring. */
  landing = 0;
  /** Head rotation from a hit, in radians. */
  kickPitch = 0;
  kickRoll = 0;
  /** Phase of the breathing cycle in radians. */
  breath = 0;
  /** 0 = stands, 1 = full crouch (eased). */
  crouch = 0;
  /** 0 = alive, 1 = lies on the ground. */
  death = 0;
  /** Rise of the ground per metre along the way of the player (smoothed): positive = uphill, negative = downhill. */
  grade = 0;
  /** 0 = level ground or a slope, 1 = on a flight of stairs (smoothed). */
  stairs = 0;

  private rawCrouch = 0;
  private rawStrafe = 0;
  private rawForward = 0;
  private rawTurnYaw = 0;
  private rawTurnPitch = 0;
  private landingSpeed = 0;
  private kickSide = 1;
  private rawGrade = 0;
  private onStairs = false;

  /** Call one time per simulation tick with the player state before and after the step. */
  step(prev: Transform, curr: Transform, grounded: boolean, velY: number, crouch: number, stairs = false): void {
    const metres = Math.hypot(curr.x - prev.x, curr.z - prev.z);
    this.rawGrade = grounded && this.grounded && metres > 0.01 && metres < 1 ? clamp((curr.y - prev.y) / metres, -1, 1) : 0;
    this.onStairs = stairs && grounded;
    // The simulation value is linear; ease its two ends, as a body that starts and stops to move.
    this.rawCrouch = crouch * crouch * (3 - 2 * crouch);
    const scale = 1 / (TICK_DT * Tuning.player.speed);
    const dx = (curr.x - prev.x) * scale;
    const dz = (curr.z - prev.z) * scale;
    const sin = Math.sin(curr.yaw);
    const cos = Math.cos(curr.yaw);
    // Yaw 0 looks along -Z. The limits hide teleports.
    this.rawForward = clamp(-dx * sin - dz * cos, -1.2, 1.2);
    this.rawStrafe = clamp(dx * cos - dz * sin, -1.2, 1.2);
    this.rawTurnYaw = clamp(angleDelta(curr.yaw, prev.yaw) / TICK_DT, -10, 10);
    this.rawTurnPitch = clamp((curr.pitch - prev.pitch) / TICK_DT, -10, 10);
    // A landing pushes the head down in proportion to the fall speed.
    if (grounded && !this.grounded) this.landingSpeed -= clamp(-this.velY * 0.11, 0.25, 1.6);
    this.grounded = grounded;
    this.velY = velY;
  }

  /** The player took a hit: the head snaps back and to one side. */
  hit(): void {
    this.kickSide = -this.kickSide;
    this.kickPitch += 0.075;
    this.kickRoll += 0.06 * this.kickSide;
  }

  advance(dt: number, dead: boolean): void {
    const follow = Math.min(1, dt * 12);
    // The simulation changes it in steps, one per tick.
    this.crouch += (this.rawCrouch - this.crouch) * approach(dt, 28);
    this.strafe += (this.rawStrafe - this.strafe) * follow;
    this.forward += (this.rawForward - this.forward) * follow;
    this.turnYaw += (this.rawTurnYaw - this.turnYaw) * follow;
    this.turnPitch += (this.rawTurnPitch - this.turnPitch) * follow;
    this.air += ((this.grounded ? 0 : 1) - this.air) * Math.min(1, dt * 9);
    this.float += ((this.grounded ? 0 : clamp(-this.velY * 0.004, -0.03, 0.03)) - this.float) * Math.min(1, dt * 12);
    this.grade += (this.rawGrade - this.grade) * Math.min(1, dt * 7);
    this.stairs += ((this.onStairs ? 1 : 0) - this.stairs) * Math.min(1, dt * 8);

    // A crouched walk is slow but still a full stride, with shorter steps.
    const speed = Math.min(1, Math.hypot(this.rawStrafe, this.rawForward) * (1 + this.crouch));
    const target = this.grounded && !dead && speed > 0.08 ? speed : 0;
    this.stride += (target - this.stride) * Math.min(1, dt * 10);
    this.stridePhase += dt * 11 * this.stride;
    this.breath += dt * (1.7 + this.stride * 1.6);

    // Damped spring for the landing dip. Small steps keep it stable: with one step per frame it swings without end
    // when a frame is longer than about 0.1 s.
    const steps = Math.ceil(dt / SPRING_STEP);
    const h = dt / Math.max(1, steps);
    for (let i = 0; i < steps; i++) {
      this.landingSpeed += (-190 * this.landing - 17 * this.landingSpeed) * h;
      const next = this.landing + this.landingSpeed * h;
      this.landing = clamp(next, -0.22, 0.05);
      // At a limit the head stops: it does not keep the speed for a bounce.
      if (this.landing !== next) this.landingSpeed = 0;
    }
    const decay = Math.exp(-dt * 7);
    this.kickPitch *= decay;
    this.kickRoll *= decay;
    this.death = dead ? Math.min(1, this.death + dt / 0.85) : 0;
  }

  /** Vertical head bob of the walk in metres: lowest when a foot takes the weight. Each step of a stair is a harder push. */
  get bobY(): number {
    return Math.sin(this.stridePhase * 2) * (0.03 + 0.022 * this.stairs + 0.012 * Math.min(1, Math.abs(this.grade) * 4)) * this.stride;
  }

  /** Lean of the back in radians for the slope: forward on the way up, a little back on the way down. */
  get lean(): number {
    const g = clamp(this.grade, -0.7, 0.7);
    return (g > 0 ? g * 0.26 : g * 0.14) * this.stride;
  }

  /** Side shift of the head toward the foot that carries the weight, in metres. */
  get bobX(): number {
    return Math.cos(this.stridePhase) * 0.016 * this.stride;
  }

  /** Slow rise and fall of the chest, -1..1. */
  get breathWave(): number {
    return Math.sin(this.breath);
  }
}
