import * as THREE from 'three/webgpu';
import { LooseRod, Ragdoll } from '../../engine/view/index.ts';
import type { Cast, RigBones } from '../../engine/view/index.ts';

/** The death clip plays for this time (seconds), so that the fall starts with a motion of a living person. */
const CLIP_SECONDS = 0.14;
/** Speed that a strike gives to the body: for each strike, and for each metre per second of its push in the simulation. */
const PUSH = 1.0;
const PUSH_OF_KNOCK = 0.36;
const LIFT_OF_KNOCK = 0.16;
/** The hips are this near to the ground when the body lies on it (metres). */
const DOWN = 0.4;
/** A weapon that nobody can take lies there for `LIES` seconds and then goes into the ground in `SINKS` seconds. */
const LIES = 20;
const SINKS = 2.5;
const SINK_DEPTH = 0.12;

/** The last strike that a person took: its direction over the ground, its height, and the push of the simulation. */
export interface LastHit { dx: number; dz: number; height: number }

/**
 * Fall of a dead person: the start of the death clip, then a body without muscles. The weapon falls out of the hand.
 * `low`: the person lay on the ground (with the body that fell there) or was on the way up.
 */
export class Fall {
  private readonly ragdoll: Ragdoll;
  private readonly hit: LastHit;
  private readonly knock: number;
  private readonly weapon: THREE.Object3D | undefined;
  private readonly scene: THREE.Object3D;
  private readonly onRelease: () => void;
  /** Gets the place of the hips near the ground. False = there is no ground below them. */
  private readonly onLand: (place: THREE.Vector3) => boolean;
  private rod: LooseRod | undefined;
  /** Time of the death clip before the fall. A person on the ground has none. */
  private readonly clipSeconds: number;
  private time = 0;
  private sunk = 0;
  private landed = false;
  private released = false;
  private readonly place = new THREE.Vector3();

  constructor(
    root: THREE.Object3D, rig: RigBones, height: number, hit: LastHit, knock: number, weapon: THREE.Object3D | undefined,
    scene: THREE.Object3D, onRelease: () => void, onLand: (place: THREE.Vector3) => boolean,
    low?: { ragdoll?: Ragdoll },
  ) {
    this.ragdoll = low?.ragdoll ?? new Ragdoll(root, rig, height);
    this.clipSeconds = low ? 0 : CLIP_SECONDS;
    this.hit = hit;
    this.knock = knock;
    this.weapon = weapon;
    this.scene = scene;
    this.onRelease = onRelease;
    this.onLand = onLand;
  }

  /** True when the death clip does not move the body any more. */
  get limp(): boolean {
    return this.ragdoll.released || this.clipSeconds === 0;
  }

  /** Keeps the ground tidy. */
  private sink(dt: number): void {
    const weapon = this.weapon;
    if (!weapon?.visible) return;
    const step = Math.min(1 - this.sunk, dt / SINKS);
    this.sunk += step;
    weapon.position.y -= step * SINK_DEPTH;
    weapon.visible = this.sunk < 1;
  }

  /** `floor` is the height where the person stood. */
  advance(dt: number, cast: Cast, floor: number): void {
    this.time += dt;
    if (!this.released) {
      if (this.time < this.clipSeconds) return;
      this.released = true;
      const { dx, dz, height } = this.hit;
      const speed = PUSH + this.knock * PUSH_OF_KNOCK;
      const push = new THREE.Vector3(dx * speed, 0.3 + this.knock * LIFT_OF_KNOCK, dz * speed);
      if (this.ragdoll.released) this.ragdoll.push(push, height);
      else this.ragdoll.release(this.time, push, height);
      if (this.weapon?.visible) this.rod = new LooseRod(this.weapon, this.scene, push.multiplyScalar(0.6));
      this.onRelease();
    }
    this.ragdoll.advance(dt, cast);
    this.rod?.advance(dt, cast);
    if (this.rod && this.time > this.clipSeconds + LIES) this.sink(dt);
    if (this.landed) return;
    this.ragdoll.centre(this.place);
    if (this.ragdoll.resting || this.place.y < floor + DOWN) this.landed = this.onLand(this.place) || this.ragdoll.resting;
  }
}
