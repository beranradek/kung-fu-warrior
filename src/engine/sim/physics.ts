import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import type { Entity } from './world.ts';
import type { Vec3 } from './math.ts';
import { TICK_DT } from './stepper.ts';

/** Collision layers. Membership bits are the high 16 bits of a Rapier interaction group, filter bits the low 16. */
export const Layer = {
  World: 0x0001,
  Prop: 0x0002,
  Character: 0x0004,
  All: 0xffff,
} as const;

const groups = (membership: number, filter: number): number => ((membership & 0xffff) << 16) | (filter & 0xffff);

export interface RayHit {
  entity: Entity;
  distance: number;
  point: Vec3;
  normal: Vec3;
}

export interface BodyPose {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

interface CharacterRecord {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  halfHeight: number;
  radius: number;
}

let initPromise: Promise<void> | undefined;

/** Loads the Rapier WASM module once. Call before `new PhysicsWorld()`. */
export function initPhysics(): Promise<void> {
  initPromise ??= RAPIER.init();
  return initPromise;
}

/**
 * Thin wrapper over Rapier. Game code uses entities and plain vectors only,
 * so the physics library can be replaced without changes in game systems.
 * Character positions are FEET positions (bottom centre of the capsule).
 */
export class PhysicsWorld {
  private readonly world: RAPIER.World;
  private readonly controller: RAPIER.KinematicCharacterController;
  private readonly bodies = new Map<Entity, RAPIER.RigidBody>();
  private readonly characters = new Map<Entity, CharacterRecord>();
  private readonly colliderEntity = new Map<number, Entity>();
  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  private readonly scratch = { x: 0, y: 0, z: 0 };

  constructor(gravity = -22) {
    this.world = new RAPIER.World({ x: 0, y: gravity, z: 0 });
    this.world.timestep = TICK_DT;
    this.controller = this.world.createCharacterController(0.02);
    this.controller.enableAutostep(0.35, 0.2, true);
    this.controller.enableSnapToGround(0.3);
    this.controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    // A character that stands on a street or on stairs must not slide down.
    this.controller.setMinSlopeSlideAngle((50 * Math.PI) / 180);
    this.controller.setApplyImpulsesToDynamicBodies(true);
    this.controller.setCharacterMass(70);
  }

  /** `pitch` tilts the box around its local X axis after the yaw: a positive value lowers the +Z end. */
  addStaticBox(entity: Entity, center: Vec3, size: Vec3, yaw = 0, pitch = 0): void {
    const desc = RAPIER.RigidBodyDesc.fixed().setTranslation(center.x, center.y, center.z).setRotation(yawPitchQuat(yaw, pitch));
    this.attach(entity, desc, RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2), Layer.World);
  }

  addDynamicBox(entity: Entity, center: Vec3, size: Vec3, yaw = 0, density = 300): void {
    const desc = RAPIER.RigidBodyDesc.dynamic().setTranslation(center.x, center.y, center.z).setRotation(yawPitchQuat(yaw, 0));
    const collider = RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2).setDensity(density).setFriction(0.8);
    this.attach(entity, desc, collider, Layer.Prop);
  }

  addCharacter(entity: Entity, feet: Vec3, radius: number, height: number): void {
    const halfHeight = height / 2;
    const desc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(feet.x, feet.y + halfHeight, feet.z);
    const body = this.world.createRigidBody(desc);
    const shape = RAPIER.ColliderDesc.capsule(Math.max(halfHeight - radius, 0.01), radius);
    shape.setCollisionGroups(groups(Layer.Character, Layer.All));
    const collider = this.world.createCollider(shape, body);
    this.bodies.set(entity, body);
    this.characters.set(entity, { body, collider, halfHeight, radius });
    this.colliderEntity.set(collider.handle, entity);
  }

  /**
   * Moves a character by `delta` with collision response (slide, step, snap to ground).
   * Writes the new feet position to `outFeet`. Returns true if the character stands on ground.
   */
  moveCharacter(entity: Entity, delta: Vec3, outFeet: Vec3): boolean {
    const c = this.characters.get(entity);
    if (!c) throw new Error(`Entity ${entity} is not a character`);
    this.controller.computeColliderMovement(c.collider, delta);
    const move = this.controller.computedMovement();
    const p = c.body.translation();
    this.scratch.x = p.x + move.x;
    this.scratch.y = p.y + move.y;
    this.scratch.z = p.z + move.z;
    c.body.setNextKinematicTranslation(this.scratch);
    outFeet.x = this.scratch.x;
    outFeet.y = this.scratch.y - c.halfHeight;
    outFeet.z = this.scratch.z;
    return this.controller.computedGrounded();
  }

  /**
   * Changes the height of a character capsule (crouch, stand up). The feet stay where they are.
   * Call it before `moveCharacter` in the same tick.
   */
  setCharacterHeight(entity: Entity, height: number): void {
    const c = this.characters.get(entity);
    if (!c) throw new Error(`Entity ${entity} is not a character`);
    const halfHeight = height / 2;
    if (Math.abs(halfHeight - c.halfHeight) < 1e-6) return;
    const p = c.body.translation();
    const centre = { x: p.x, y: p.y - c.halfHeight + halfHeight, z: p.z };
    c.collider.setShape(new RAPIER.Capsule(Math.max(halfHeight - c.radius, 0.01), c.radius));
    c.body.setTranslation(centre, true);
    // The character controller reads the collider position, which follows the body only at the next world step.
    this.world.propagateModifiedBodyPositionsToColliders();
    c.halfHeight = halfHeight;
  }

  teleportCharacter(entity: Entity, feet: Vec3): void {
    const c = this.characters.get(entity);
    if (!c) throw new Error(`Entity ${entity} is not a character`);
    c.body.setTranslation({ x: feet.x, y: feet.y + c.halfHeight, z: feet.z }, true);
  }

  remove(entity: Entity): void {
    const body = this.bodies.get(entity);
    if (!body) return;
    for (let i = 0; i < body.numColliders(); i++) this.colliderEntity.delete(body.collider(i).handle);
    this.world.removeRigidBody(body);
    this.bodies.delete(entity);
    this.characters.delete(entity);
  }

  has(entity: Entity): boolean {
    return this.bodies.has(entity);
  }

  /** Nearest hit of a ray. `direction` must be a unit vector. `exclude` is usually the entity that shoots. */
  raycast(origin: Vec3, direction: Vec3, maxDistance: number, exclude?: Entity, layerMask: number = Layer.All): RayHit | undefined {
    this.ray.origin = origin;
    this.ray.dir = direction;
    const excludeBody = exclude === undefined ? undefined : this.bodies.get(exclude);
    const hit = this.world.castRayAndGetNormal(
      this.ray, maxDistance, true, undefined, groups(Layer.All, layerMask), undefined, excludeBody,
    );
    if (!hit) return undefined;
    const entity = this.colliderEntity.get(hit.collider.handle);
    if (entity === undefined) return undefined;
    const d = hit.timeOfImpact;
    return {
      entity,
      distance: d,
      point: { x: origin.x + direction.x * d, y: origin.y + direction.y * d, z: origin.z + direction.z * d },
      normal: { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z },
    };
  }

  applyImpulse(entity: Entity, impulse: Vec3, at?: Vec3): void {
    const body = this.bodies.get(entity);
    if (!body || !body.isDynamic()) return;
    if (at) body.applyImpulseAtPoint(impulse, at, true);
    else body.applyImpulse(impulse, true);
  }

  /** Reads the pose of a body into `out`. Returns false if the entity has no body. */
  readPose(entity: Entity, out: BodyPose): boolean {
    const body = this.bodies.get(entity);
    if (!body) return false;
    const t = body.translation();
    const r = body.rotation();
    out.x = t.x;
    out.y = t.y;
    out.z = t.z;
    out.qx = r.x;
    out.qy = r.y;
    out.qz = r.z;
    out.qw = r.w;
    return true;
  }

  step(): void {
    this.world.step();
  }

  /** Line list (xyz pairs) + RGBA colours of all colliders, for the debug draw layer. */
  debugLines(): { vertices: Float32Array; colors: Float32Array } {
    return this.world.debugRender();
  }

  /** Bytes of the full physics state. Used in determinism checks. */
  snapshotBytes(): Uint8Array {
    return this.world.takeSnapshot();
  }

  free(): void {
    this.world.free();
  }

  private attach(entity: Entity, bodyDesc: RAPIER.RigidBodyDesc, colliderDesc: RAPIER.ColliderDesc, layer: number): void {
    const body = this.world.createRigidBody(bodyDesc);
    colliderDesc.setCollisionGroups(groups(layer, Layer.All));
    const collider = this.world.createCollider(colliderDesc, body);
    this.bodies.set(entity, body);
    this.colliderEntity.set(collider.handle, entity);
  }
}

/** Rotation by `pitch` around X, then by `yaw` around Y. */
function yawPitchQuat(yaw: number, pitch: number): { x: number; y: number; z: number; w: number } {
  const sy = Math.sin(yaw / 2);
  const cy = Math.cos(yaw / 2);
  const sx = Math.sin(pitch / 2);
  const cx = Math.cos(pitch / 2);
  return { x: cy * sx, y: sy * cx, z: -sy * sx, w: cy * cx };
}
