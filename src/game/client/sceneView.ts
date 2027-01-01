import * as THREE from 'three/webgpu';
import { Layer, lerp, lerpAngle, lookDirection, TICK_DT } from '../../engine/sim/index.ts';
import type { Entity, RayHit, Vec3 } from '../../engine/sim/index.ts';
import {
  Animator, ColliderDebugView, createEnvironmentMap, createSkeletonHelpers, findBone, FramePipeline, LampField, readRenderStats,
} from '../../engine/view/index.ts';
import type {
  CharacterTemplate, ClipName, GroundProbe, GroundSample, Lamp, ModelTemplate, RendererHandle, RenderStats,
} from '../../engine/view/index.ts';
import {
  activeGuard, CBreakable, CEnemy, CGround, CPlayer, CProjectile, CProp, CRenderable, CTransform, CVillager, enemyKind, eyeHeight, isLow,
  gradeAlong, groundBelow, slopeSpeed, Tuning,
} from '../sim/index.ts';
import type {
  Enemy, EnemyState, EnvironmentDef, Game, GameEvent, GroundHit, Guard, PickupKind, Renderable, ScoreReason, Transform, Villager,
  VillagerState, WeaponDrop,
} from '../sim/index.ts';
import { Rain } from './rain.ts';
import { buildStaticLevel, materialFor } from './staticGeometry.ts';
import { TILE_METRES } from './textures.ts';
import { Sea, SEA_RANGE } from './world/sea/sea.ts';
import { getTexture } from './textures.ts';
import { HitEffects } from './effects.ts';
import { Fall } from './fall.ts';
import type { LastHit } from './fall.ts';
import { Knockdown } from './knockdown.ts';
import { bake } from './shapes.ts';
import { surfaceOf } from './surfaces.ts';
import { KICK_FEEL, KickOffset, kickWeight } from './kickFeel.ts';
import { HeroView, SHADOW_ONLY } from './heroView.ts';
import { enemyGear } from './characters.ts';
import { HAND_POSES } from './hand.ts';
import { fitHands } from './handRig.ts';
import type { Quality } from './quality.ts';
import { isKick, newAttackState } from './strikes.ts';
import { Nunchaku } from './nunchaku.ts';
import { animatePickup, createPickup, dropFrom } from './pickups.ts';
import { createArrow, createWeapon, hold } from './weapons.ts';
import { PlayerMotion } from './playerMotion.ts';
import { addBones, addPoint } from './poseTrack.ts';
import type { PointSet } from './poseTrack.ts';
import type { SceneSounds } from './sound/sound.ts';
import { FootContact } from './sound/steps.ts';
import { createShurikenGeometry, ViewModel } from './viewModel.ts';
import { Ghost } from './ghost.ts';
import { LanternShadows, markLanternCasters } from './lanternShadows.ts';
import { Halos, Petals, Shafts } from './world/air.ts';
import { Woodwork } from './woodwork.ts';
import { FILLS_BOX } from './world/furniture.ts';
import { viewClock } from './world/noise.ts';
import { buildScenery } from './world/scenery.ts';
import { Sky } from './world/sky.ts';
import { Waters } from './world/water.ts';

export interface CameraOverride {
  pos: [number, number, number];
  target: [number, number, number];
  fov?: number;
}

export interface DebugFlags {
  colliders: boolean;
  skeleton: boolean;
  wireframe: boolean;
}

interface EntityView {
  entity: Entity;
  object: THREE.Object3D;
  kind: Renderable['kind'];
  prev: Transform;
  curr: Transform;
  animator?: Animator;
  /** The weapon in the hand of an enemy. */
  weapon?: THREE.Object3D;
  /** Nunchaku in the hand: its free stick swings until the fighter falls. */
  chain?: Nunchaku;
  /** View time that the free stick did not move yet, in seconds. */
  swing: number;
  /** Opens the hand that holds the weapon. */
  letGo?: () => void;
  lastHit?: LastHit;
  /** Fall of a dead body without muscles. */
  fall?: Fall;
  /** From a sweep of the legs until the enemy stands again. */
  knock?: Knockdown;
  /** 0 = stands, 1 = lies on the ground (dead): the body then tilts with the slope below it. */
  lying: number;
  spin: number;
  feet: Foot[];
}

/** A foot bone, and what finds its steps for the sound. */
interface Foot { bone: THREE.Object3D; contact: FootContact }
const footOf = (bone: THREE.Object3D): Foot => ({ bone, contact: new FootContact() });

const DOWN = new THREE.Vector3(0, -1, 0);
const WEAPON_DROPS: ReadonlySet<PickupKind> = new Set<WeaponDrop>(['katana', 'nunchaku', 'staff']);

/** The weapon of a fighter who falls: one stiff thing. */
function looseWeapon(view: EntityView): THREE.Object3D | undefined {
  if (view.chain) {
    view.weapon = view.chain.freeze();
    view.chain = undefined;
  }
  return view.weapon;
}

const STATE_CLIP: Record<EnemyState, ClipName> = {
  idle: 'idle', patrol: 'walk', chase: 'run', windup: 'attack', recover: 'idle', stagger: 'hit', guard: 'idle', search: 'walk',
  down: 'death', rise: 'idle', dead: 'death',
};
const VILLAGER_CLIP: Record<VillagerState, ClipName> = {
  idle: 'idle', walk: 'walk', flee: 'run', cower: 'cower', hurt: 'hit', dead: 'death',
};
/** A villager talks to the player who is nearer than this. */
const TALK_DISTANCE = 4;
/** Attack clips: of the moves of a boss, in the order of `EnemyKindDef.moves`, or of the one attack of another enemy, in turn. */
const MOVE_CLIPS: ClipName[] = ['attack', 'attack2', 'attack3', 'attack4'];
/** Clips of each guard. More than one: they come in turn. The two steps of a dodge go to the side of `raiseGuards`. */
const GUARD_CLIPS: Record<Guard['act'], ClipName[]> = {
  block: ['block', 'block2', 'block3'], blockLow: ['blockLow'], dodge: ['dodge', 'dodge2'], duck: ['duck', 'duck2'],
};
/** An enemy this near to the dead player shows that it won (metres). */
const TAUNT_DISTANCE = 9;
/** The shadow map covers this half size around a point in front of the camera, in metres. */
const SHADOW_HALF = 30;
const SHADOW_AHEAD = 14;
/** Time of the exit door to slide open, in seconds. */
const DOOR_SECONDS = 1.6;
/** The kick and the enemy stop for this time when the foot lands (seconds). */
const KICK_STALL = 0.05;
/**
 * How far a sweep takes the feet away from the player, against the way to the side. To the player: the enemy falls on the back;
 * away: on the belly. In turn, so that two falls are not the same.
 */
const FEET_AWAY = [-0.75, -0.3, 0.45];
/** Speed of a body on the ground from a strike (metres per second). */
const LYING_PUSH = 1.1;
const FORWARD = new THREE.Vector3(0, 0, -1);
const UP_AXIS = new THREE.Vector3(0, 1, 0);
/** Farther from the camera than this, the feet of an enemy follow the clip only. */
const FOOTING_DISTANCE = 45;
/** Steps from farther away than this make no sound (metres), and a person slower than this makes no steps (metres per second). */
const STEP_DISTANCE = 22;
const STEP_SPEED = 0.5;

/** Camera behind the player: distance along the view, and the offset up and to the right, in metres. */
const CHASE_DISTANCE = 3.1;
const CHASE_UP = 0.35;
const CHASE_SIDE = 0.45;

/** Light that a white surface gives back in the open: the ambient light and about half of the sun or the moon. */
function lightOnWhite({ ambient, key }: EnvironmentDef): THREE.Color {
  return new THREE.Color(ambient.sky).multiplyScalar(ambient.intensity)
    .add(new THREE.Color(key.color).multiplyScalar(key.intensity * 0.5)).multiplyScalar(1.2 / Math.PI);
}

/** Smallest side of the picture in pixels. */
const MIN_SIDE = 64;

/**
 * Presentation of one Game. It reads simulation state and events and never changes them.
 * Call order per frame: (beforeStep, game.step, afterStep)* -> advance(dt) -> render(alpha).
 */
export class SceneView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 900);
  /** Set by the HUD owner to react to player damage. */
  onPlayerDamage: (() => void) | undefined;
  /** Set by the HUD owner: the player took a thing from the ground. */
  onPickup: ((kind: PickupKind, amount: number) => void) | undefined;

  onScore: ((amount: number, reason: ScoreReason, hits: number) => void) | undefined;
  onStealthReady: (() => void) | undefined;
  onRage: (() => void) | undefined;
  /** Gets all that can be heard. */
  sounds: SceneSounds | undefined;

  private readonly views = new Map<Entity, EntityView>();
  private readonly dynamicRoot = new THREE.Group();
  private readonly colliderDebug = new ColliderDebugView();
  private skeletonHelpers: THREE.SkeletonHelper[] = [];
  private readonly sharedMaterials: THREE.Material[] = [];
  private readonly debugFlags: DebugFlags = { colliders: false, skeleton: false, wireframe: false };
  private cameraOverride: CameraOverride | undefined;
  private readonly viewModel: ViewModel;
  private readonly motion = new PlayerMotion();
  /** The hero model, for the camera behind the player and outside cameras. Missing only if the character is not loaded. */
  private readonly hero: HeroView | undefined;
  private readonly attack = newAttackState();
  private thirdPerson = false;
  private chaseLength = CHASE_DISTANCE;
  private readonly chaseDir = { x: 0, y: 0, z: 0 };
  private readonly chasePivot = { x: 0, y: 0, z: 0 };
  private readonly chaseBack = { x: 0, y: 0, z: 0 };
  private pipeline: FramePipeline;
  private quality: Quality;
  /** The lanterns of the level (`level.lights`, same order) and the light behind the exit door at the end. */
  private readonly lamps: Lamp[] = [];
  private readonly exitLight: Lamp = {
    position: new THREE.Vector3(), color: new THREE.Color(0xffc27a), intensity: 0, range: 14, decay: 1.6,
  };
  private lampField!: LampField;
  private lanternShadows!: LanternShadows;
  private readonly focus = new THREE.Vector3();
  private viewTime = 0;
  /** The two leaves of the exit door, the progress of their opening (-1 = shut) and the light behind them. */
  private readonly doorLeaves: THREE.Mesh[] = [];
  private doorOpening = -1;
  private readonly rain: Rain;
  private readonly sky: Sky;
  private readonly petals: Petals | undefined;
  private readonly halos: Halos;
  private readonly shafts: Shafts;
  private readonly waters: Waters;
  private sea: Sea | undefined;
  private readonly key: THREE.DirectionalLight;
  /** Axes of the key light, to move the shadow map in steps of whole pixels. */
  private readonly keyAxes = { dir: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() };
  private readonly shadowCentre = new THREE.Vector3();
  /** See-through copy of the materials of the player, while the player is hidden. */
  private readonly ghost = new Ghost();
  /** Shake of the camera after a strike on the ground, 0..1. */
  private shake = 0;
  private readonly effects: HitEffects;
  private readonly woodwork: Woodwork;
  private readonly shurikenGeometry = createShurikenGeometry();
  private readonly shurikenMaterial = new THREE.MeshStandardMaterial({ color: 0xc8ced8, metalness: 0.7, roughness: 0.3 });
  private readonly unitBox = new THREE.BoxGeometry(1, 1, 1);
  private readonly quatA = new THREE.Quaternion();
  private readonly quatB = new THREE.Quaternion();
  private readonly lookTarget = new THREE.Vector3();
  private readonly lookPoint = { x: 0, y: 0, z: 0 };

  private readonly handle: RendererHandle;
  private readonly game: Game;
  private readonly characters: Map<string, CharacterTemplate>;

  private readonly models: Map<string, ModelTemplate>;

  constructor(
    handle: RendererHandle, game: Game, characters: Map<string, CharacterTemplate>, models: Map<string, ModelTemplate>, quality: Quality,
  ) {
    this.handle = handle;
    this.quality = quality;
    this.models = models;
    this.game = game;
    this.characters = characters;
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera, this.dynamicRoot, this.colliderDebug.object);
    this.viewModel = new ViewModel(this.shurikenGeometry, this.shurikenMaterial, this.motion);
    this.viewModel.setWeapon(game.world.need(game.player, CPlayer).weapon, true);
    this.camera.add(this.viewModel.root);
    const heroTemplate = characters.get('hero');
    if (heroTemplate) {
      this.hero = new HeroView(heroTemplate, this.shurikenGeometry, this.shurikenMaterial);
      this.scene.add(this.hero.root);
      // People and loose things only: they move. The level and the plants have most of the triangles.
      markLanternCasters(this.hero.root);
    }
    this.sky = new Sky(game.level.environment);
    this.key = this.buildEnvironment();
    this.buildStaticLevel();
    this.buildExit();
    this.effects = new HitEffects(lightOnWhite(game.level.environment));
    this.woodwork = new Woodwork(this.effects, this.castSolid, (place, fallback) => this.groundUnder(place, fallback),
      (piece, speed, kind, size) => this.sounds?.pieceLands({ x: piece.x, y: piece.y, z: piece.z }, speed, kind, size));
    this.scene.add(this.effects.object, this.woodwork.root);
    const env = game.level.environment;
    this.rain = new Rain(env.rain);
    this.scene.add(this.rain.object);
    this.halos = new Halos(game.level.lights);
    this.shafts = new Shafts(game.level.shafts ?? []);
    this.waters = new Waters(game.level);
    this.scene.add(this.sky.object, this.halos.object, this.shafts.object, this.waters.object);
    if (game.level.sea) {
      const material = materialFor('sand', 0.5, env.sky.horizon) as THREE.MeshStandardNodeMaterial;
      this.sea = new Sea(game.level.sea, env, { material, tile: TILE_METRES.sand ?? 2 }, quality.sea);
      this.scene.add(this.sea.object);
      this.camera.far = SEA_RANGE;
      this.camera.updateProjectionMatrix();
    }
    if (env.petals) {
      this.petals = new Petals(env.petals);
      this.scene.add(this.petals.object);
    }
    this.pipeline = this.createPipeline();
    this.applyQuality();
    this.afterStep();
    for (const v of this.views.values()) copyTransform(v.prev, v.curr);
  }

  private createPipeline(): FramePipeline {
    const env = this.game.level.environment;
    return new FramePipeline(this.handle.renderer, this.scene, this.camera, {
      bloomStrength: env.bloom.strength, bloomRadius: env.bloom.radius, bloomThreshold: env.bloom.threshold,
      reflections: env.screenReflections,
      occlusion: env.ambientOcclusion,
    }, this.quality);
  }

  /** Changes the picture quality while the game runs. The caller sets the size of the picture again (`resize`). */
  setQuality(quality: Quality): void {
    this.quality = quality;
    this.pipeline.dispose();
    this.pipeline = this.createPipeline();
    this.applyQuality();
  }

  private applyQuality(): void {
    if (this.lampField) {
      this.scene.remove(this.lampField);
      this.lampField.dispose();
    }
    this.lanternShadows = new LanternShadows(this.lamps.slice(0, this.game.level.lights.length), this.quality.lanternShadows);
    this.lampField = new LampField(this.lamps, this.lanternShadows.shadows);
    this.scene.add(this.lampField);
    this.key.shadow.mapSize.set(this.quality.shadowMap, this.quality.shadowMap);
    this.rain.setAmount(this.quality.particles);
    this.sea?.setDetail(this.quality.sea);
    if (this.petals) this.petals.object.count = Math.round(this.game.level.environment.petals!.count * this.quality.particles);
  }

  /** Keeps the state before a simulation step, for interpolation. */
  beforeStep(): void {
    for (const v of this.views.values()) copyTransform(v.prev, v.curr);
  }

  /** Reads the state after a simulation step: new and removed entities, transforms, events. */
  afterStep(): void {
    const world = this.game.world;
    for (const [entity, renderable] of world.each(CRenderable)) {
      if (renderable.kind === 'box' && !this.isDynamicBox(entity) && !world.has(entity, CBreakable)) continue;
      let view = this.views.get(entity);
      const t = world.need(entity, CTransform);
      if (!view) {
        view = this.createView(entity, renderable, t);
        this.views.set(entity, view);
      }
      copyTransform(view.curr, t);
      if (view.kind === 'arrow') {
        // An arrow looks along its flight. A stuck arrow keeps its last direction.
        const proj = world.get(entity, CProjectile);
        if (proj && !proj.stuck) {
          view.object.quaternion.setFromUnitVectors(FORWARD, this.lookTarget.set(proj.vx, proj.vy, proj.vz).normalize());
        }
      }
      const enemy = world.get(entity, CEnemy);
      if (enemy && view.animator) this.animateEnemy(enemy, t, view.animator);
      const villager = world.get(entity, CVillager);
      if (villager && view.animator) this.animateVillager(villager, t, view.animator);
    }
    // The events need the views of the things that broke in this step.
    for (const event of this.game.events.all) {
      this.onEvent(event);
      this.sounds?.event(event);
    }
    this.sounds?.tick();
    for (const [entity, view] of this.views) {
      if (world.isAlive(entity)) continue;
      this.dynamicRoot.remove(view.object);
      view.weapon?.removeFromParent();
      view.animator?.dispose();
      this.views.delete(entity);
    }
  }

  /** Characters that made their gesture (`taunt`, `bow`). */
  private readonly gestured = new WeakSet<Animator>();

  /** True while a gesture must play: from the first call to the end of its clip, one time for each character. */
  private once(gesture: ClipName, animator: Animator): boolean {
    if (animator.clip === gesture && animator.finished) this.gestured.add(animator);
    return animator.has(gesture) && !this.gestured.has(animator);
  }

  private animateEnemy(enemy: Enemy, t: Transform, animator: Animator): void {
    // The body lies, or gets up with a clip that it has already (`Knockdown`).
    if (isLow(enemy) && animator.has('upBack')) {
      animator.lookAt(null);
      return;
    }
    const kind = enemyKind(enemy.kind);
    // In a fight some kinds have a stance of their own.
    const rest: ClipName = animator.has('ready') ? 'ready' : 'idle';
    let clip = STATE_CLIP[enemy.state];
    const guard = activeGuard(enemy);
    if (guard) {
      const clips = GUARD_CLIPS[guard.act];
      clip = clips[(enemy.guards - 1) % clips.length]!;
    }
    // At the last known place of the player the enemy stands and looks around.
    if (enemy.state === 'search' && Math.hypot(enemy.lastX - t.x, enemy.lastZ - t.z) <= 0.8 && animator.has('look')) clip = 'look';
    if (enemy.state === 'idle' && enemy.attacks > 0 && this.game.status === 'dead' && animator.has('taunt')) {
      const pt = this.game.world.need(this.game.player, CTransform);
      if (Math.hypot(pt.x - t.x, pt.z - t.z) < TAUNT_DISTANCE && this.once('taunt', animator)) clip = 'taunt';
    }
    animator.rate = 1;
    // The attack clips of a kind come in turn. The follow-through plays on in `recover`.
    if (enemy.state === 'windup' || enemy.state === 'recover') {
      const move = kind.moves?.[enemy.move];
      const count = MOVE_CLIPS.filter((name) => animator.has(name)).length;
      const attack = MOVE_CLIPS[move ? enemy.move : (enemy.attacks + count - 1) % count]!;
      clip = enemy.state === 'windup' || (animator.clip === attack && !animator.finished) ? attack : rest;
      const time = enemy.raged ? (kind.rage?.time ?? 1) : 1;
      animator.rate = 1 / time;
      // Before a charge the knight crouches and holds the pose: the player gets a sign.
      if (move?.lunge && enemy.state === 'windup'
        && enemy.stateTicks < Math.round(move.windup * time) - move.lunge.ticks) animator.rate = 0.12;
    } else if (enemy.raged && enemy.state === 'chase') animator.rate = kind.rage?.speed ?? 1;
    animator.play(clip, enemy.state === 'dead' ? 0.08 : 0.15);
    // An enemy that knows about the player keeps its eyes on the player.
    const aware = enemy.state === 'chase' || enemy.state === 'windup' || enemy.state === 'recover' || enemy.state === 'guard';
    animator.lookAt(aware ? this.playerHead() : null);
  }

  private animateVillager(villager: Villager, t: Transform, animator: Animator): void {
    const pt = this.game.world.need(this.game.player, CTransform);
    const player = this.game.world.need(this.game.player, CPlayer);
    const near = player.stealth <= 0 && Math.hypot(pt.x - t.x, pt.z - t.z) < TALK_DISTANCE && Math.abs(pt.y - t.y) < 2;
    const talks = near && villager.state === 'idle';
    // After the fight a villager bows once to the player, then talks.
    const thanks = talks && (this.game.exitOpen || this.game.status === 'won') && this.once('bow', animator);
    animator.play(thanks ? 'bow' : talks ? 'talk' : VILLAGER_CLIP[villager.state], villager.state === 'dead' ? 0.08 : 0.25);
    animator.lookAt(talks ? this.playerHead() : null);
  }

  private playerHead(): { x: number; y: number; z: number } {
    const pt = this.game.world.need(this.game.player, CTransform);
    this.lookPoint.x = pt.x;
    this.lookPoint.y = pt.y + eyeHeight(this.game.world.need(this.game.player, CPlayer).crouch);
    this.lookPoint.z = pt.z;
    return this.lookPoint;
  }

  /** Advances view-only time: character animation, weapon swing, effects. */
  advance(dt: number): void {
    this.ghost.update();
    this.frameDt = dt;
    if (this.sounds) this.listenToFeet(dt, this.sounds);
    for (const view of this.views.values()) {
      if (!view.fall?.limp && !view.knock?.limp) view.animator?.update(dt);
      if (view.knock && !view.fall) {
        view.knock.advance(dt, this.castSolid);
        if (view.knock.landsNow(view.curr.y)) {
          this.dustOnGround(view.curr.x, view.curr.y, view.curr.z, 0.9);
          this.sounds?.bodyLands(view.curr);
        }
      }
      view.fall?.advance(dt, this.castSolid, view.curr.y);
      view.swing += dt;
      if (view.kind === 'shuriken') {
        const stuck = this.game.world.get(view.entity, CProjectile)?.stuck ?? true;
        if (!stuck) view.spin += dt * 40;
      }
    }
    const pv = this.game.world.need(this.game.player, CPlayer);
    this.rain.advance(dt);
    // Flame flicker: two sine waves of different speed per light, so that the lights do not pulse together.
    this.viewTime += dt;
    viewClock.value = this.viewTime;
    this.shake = Math.max(0, this.shake - dt * 1.9);
    this.game.level.lights.forEach((def, i) => {
      const phase = i * 1.7;
      const wave = Math.sin(this.viewTime * 11 + phase) * 0.6 + Math.sin(this.viewTime * 23.7 + phase * 2.3) * 0.4;
      this.lamps[i]!.intensity = def.intensity * (1 + wave * 0.18 * (def.flicker ?? 0));
    });
    const player = this.game.world.need(this.game.player, CTransform);
    this.lanternShadows.update(this.focus.set(player.x, player.y, player.z), dt);
    if (this.doorOpening >= 0 && this.doorOpening < 1) {
      this.doorOpening = Math.min(1, this.doorOpening + dt / DOOR_SECONDS);
      const k = this.doorOpening * this.doorOpening * (3 - 2 * this.doorOpening);
      this.doorLeaves.forEach((leaf, i) => (leaf.position.x = leaf.userData.shut + (i === 0 ? -1 : 1) * leaf.userData.width * 0.96 * k));
    }
    this.viewModel.setWeapon(pv.weapon);
    this.viewModel.setBlock(pv.block > 0);
    this.attack.weapon = pv.weapon;
    this.motion.advance(dt, this.game.status === 'dead');
    this.viewModel.advance(dt, pv.shurikens);
    this.readAttack(pv.shurikens);
    this.hero?.advance(dt, this.motion, this.game.status === 'dead', this.attack);
    this.effects.advance(dt);
    this.woodwork.advance(dt);
  }

  /**
   * Puts all objects and the camera in their place for a frame, without a draw. `render` calls it. The test harness
   * also calls it after each tick, so that motion that is smoothed per frame is the same as in the real-time loop.
   */
  pose(alpha: number): void {
    for (const view of this.views.values()) {
      if (!view.knock?.limp) {
        this.applyTransform(view, alpha);
        view.knock?.place();
      }
      if (view.animator && !view.fall && !view.knock?.limp) this.standOnGround(view, view.animator);
      if (view.chain) {
        view.chain.step(view.swing, DOWN);
        view.swing = 0;
      }
    }
    this.updateCamera(alpha);
  }

  private readonly heroFeet: Foot[] = [];
  private readonly footPlace = new THREE.Vector3();

  /** Steps of the persons near the camera. It reads the feet as the last picture showed them. */
  private listenToFeet(dt: number, sounds: SceneSounds): void {
    const walk = (entity: Entity, root: THREE.Object3D, feet: readonly Foot[], on: boolean, prev: Transform, curr: Transform): void => {
      const moves = Math.hypot(curr.x - prev.x, curr.z - prev.z) > STEP_SPEED * TICK_DT;
      for (const { bone, contact } of feet) {
        if (!on) {
          contact.rest();
          continue;
        }
        const { x, y, z } = bone.getWorldPosition(this.footPlace);
        if (contact.update(y - root.position.y, dt, moves)) sounds.step(entity, { x, y: root.position.y, z });
      }
    };
    for (const view of this.views.values()) {
      if (view.feet.length === 0 || view.fall) continue;
      const near = view.object.position.distanceToSquared(this.camera.position) < STEP_DISTANCE * STEP_DISTANCE;
      walk(view.entity, view.object, view.feet, near && !view.knock, view.prev, view.curr);
    }
    if (!this.hero || !this.playerPrev || !this.playerCurr) return;
    if (this.heroFeet.length === 0) this.heroFeet.push(...this.hero.feet.map(footOf));
    const { grounded } = this.game.world.need(this.game.player, CPlayer);
    walk(this.game.player, this.hero.root, this.heroFeet, grounded && this.game.status !== 'dead', this.playerPrev, this.playerCurr);
  }

  /** Places of all bones, hands and weapon tips that the picture shows, for the check of smooth moves (`trackPoses`). */
  points(out: PointSet): void {
    this.hero?.points(out);
    if (!this.thirdPerson) {
      this.viewModel.update();
      this.viewModel.points(out);
      // The camera and the body below it: a jump of these moves all of the picture.
      this.camera.updateMatrixWorld();
      addPoint(out, 'camera:eye', this.camera, this.dynamicRoot);
      addPoint(out, 'camera:view', this.camera, this.dynamicRoot, [0, 0, -1]);
      if (this.hero) addPoint(out, 'camera:body', this.hero.root, this.dynamicRoot);
    }
    for (const view of this.views.values()) {
      if (view.kind !== 'character' || view.fall) continue;
      // The root of a body on the ground changes its place when it starts to get up; the body must not.
      if (view.knock) addBones(out, `low${view.entity}`, view.object, this.dynamicRoot);
      else addBones(out, `person${view.entity}`, view.object);
    }
  }

  /** Draws one frame. `alpha` (0..1) blends the last two simulation states. */
  render(alpha: number): RenderStats {
    this.pose(alpha);
    this.viewModel.update();
    if (this.debugFlags.colliders) this.colliderDebug.update(this.game.physics.debugLines());
    this.camera.updateMatrixWorld();
    this.rain.update(this.camera.position);
    this.sky.update(this.camera.position, this.viewTime);
    this.petals?.update(this.camera.position, this.viewTime);
    this.halos.update(this.camera, this.lightLevel);
    this.shafts.update(this.camera.position, this.viewTime);
    this.waters.update(this.viewTime);
    this.sea?.update(this.camera.position, this.viewTime);
    this.updateShadows();
    this.pipeline.render();
    return readRenderStats(this.handle.renderer);
  }

  private readonly lightLevel = (i: number): number => {
    const base = this.game.level.lights[i]!.intensity;
    return base > 0 ? this.lamps[i]!.intensity / base : 1;
  };

  /** The shadow map goes along with the camera, in steps of whole pixels of the map: the edges of the shadows stay still. */
  private updateShadows(): void {
    const { dir, right, up } = this.keyAxes;
    const c = this.shadowCentre;
    this.camera.getWorldDirection(c);
    c.y = 0;
    c.multiplyScalar(SHADOW_AHEAD / Math.max(0.2, c.length())).add(this.camera.position);
    const step = (SHADOW_HALF * 2) / this.quality.shadowMap;
    const across = Math.round(c.dot(right) / step) * step;
    const along = Math.round(c.dot(up) / step) * step;
    const depth = c.dot(dir);
    c.copy(right).multiplyScalar(across).addScaledVector(up, along).addScaledVector(dir, depth);
    this.key.target.position.copy(c);
    this.key.position.copy(c).addScaledVector(dir, 60);
  }

  /** Size of the canvas in CSS pixels, and device pixels per CSS pixel. */
  resize(width: number, height: number, ratio: number): void {
    this.handle.renderer.setPixelRatio(ratio);
    // The reflections need some mip levels: a window of a few pixels gives GPU errors.
    this.handle.renderer.setSize(Math.max(MIN_SIDE, width), Math.max(MIN_SIDE, height), false);
    this.camera.aspect = Math.max(1, width) / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  /** Free camera for tests and screenshots. `undefined` gives the first-person camera back. */
  setCamera(override: CameraOverride | undefined): void {
    this.cameraOverride = override;
    this.camera.fov = override?.fov ?? 75;
    this.camera.updateProjectionMatrix();
  }

  setDebug(flags: Partial<DebugFlags>): DebugFlags {
    Object.assign(this.debugFlags, flags);
    this.colliderDebug.object.visible = this.debugFlags.colliders;
    for (const h of this.skeletonHelpers) this.scene.remove(h);
    this.skeletonHelpers = this.debugFlags.skeleton ? createSkeletonHelpers(this.dynamicRoot) : [];
    for (const h of this.skeletonHelpers) this.scene.add(h);
    for (const m of this.sharedMaterials) (m as THREE.MeshStandardMaterial).wireframe = this.debugFlags.wireframe;
    return { ...this.debugFlags };
  }

  /** Compiles all shaders before the first frame, so that the first frames do not stutter. */
  async precompile(): Promise<void> {
    const restore = this.showAll();
    await this.pipeline.compile(this.handle.renderer);
    // Also the see-through player, or the game stops for a moment at the first use of stealth.
    this.ghost.show(this.playerRoots());
    await this.pipeline.compile(this.handle.renderer);
    this.ghost.hide();
    restore();
    // The first frame builds the shadow map and the effects: do it before the game starts.
    this.render(1);
  }

  /** Shows hidden things (weapons, the hero, effects) and things outside of the picture, for `precompile`. Returns the way back. */
  private showAll(): () => void {
    const changed: { object: THREE.Object3D; visible: boolean; culled: boolean }[] = [];
    this.scene.traverse((object) => {
      let keep = false;
      if (!object.visible) {
        // The number of lights is a part of each program: a hidden light stays hidden. An empty shape has nothing to build.
        object.traverse((o) => {
          const { isLight, geometry } = o as THREE.Light & THREE.Mesh;
          keep ||= isLight === true || (geometry !== undefined && geometry.getAttribute('position') === undefined);
        });
      }
      changed.push({ object, visible: object.visible, culled: object.frustumCulled });
      object.visible ||= !keep;
      object.frustumCulled = false;
    });
    return () => {
      for (const { object, visible, culled } of changed) {
        object.visible = visible;
        object.frustumCulled = culled;
      }
    };
  }

  private playerRoots(): THREE.Object3D[] {
    return [this.viewModel.root, ...(this.hero ? [this.hero.root] : [])];
  }

  private onEvent(event: GameEvent): void {
    switch (event.type) {
      case 'melee-swing':
        this.viewModel.swing(event.strike, event.weapon);
        if (event.strike === 'sweep') this.dustAt(this.game.player, 0.8);
        break;
      case 'enemy-state': {
        const enemy = event.state === 'guard' ? this.game.world.get(event.entity, CEnemy) : undefined;
        if (activeGuard(enemy)?.act === 'dodge') this.dustAt(event.entity, 0.5);
        this.knockDown(event.entity, event.state);
        break;
      }
      case 'exit-open':
        this.doorOpening = 0;
        this.exitLight.intensity = 26;
        break;
      case 'shuriken-thrown':
        this.viewModel.throwStar();
        break;
      case 'impact':
        this.strikeSurface(event);
        break;
      case 'damage': {
        if (event.target === this.game.player) {
          // A block takes the push.
          if (!event.blocked) {
            this.motion.hit();
            this.hero?.hit();
          }
          this.onPlayerDamage?.();
        } else if (!event.blocked) this.bleed(event.target, event.source, event.amount, event.point);
        const view = this.views.get(event.target);
        if (view) view.lastHit = this.hitOf(event.source, event.point);
        if (view?.knock?.limp && view.lastHit && this.game.world.get(event.target, CEnemy)?.state === 'down') {
          const { dx, dz, height } = view.lastHit;
          // Not the hit of the sweep itself: the fall has its own push.
          if (view.knock.lies) view.knock.ragdoll.push(this.lookTarget.set(dx * LYING_PUSH, 0.5, dz * LYING_PUSH), height);
        }
        if (event.source === this.game.player) this.feelKick(view);
        const staggers = this.game.world.get(event.target, CEnemy)?.state === 'stagger'
          || this.game.world.get(event.target, CVillager)?.state === 'hurt';
        if (view?.animator && staggers) view.animator.play('hit', 0.09, true);
        break;
      }
      case 'prop-hit':
        this.woodwork.hit(event, this.views.get(event.entity)?.object);
        break;
      case 'blocked': {
        // A dodge leaves nothing in the way of the strike.
        if (event.act !== 'block' && event.act !== 'blockLow') break;
        const t = this.game.world.need(this.game.player, CTransform);
        const flat = Math.hypot(t.x - event.point.x, t.z - event.point.z) || 1;
        this.effects.guardHit(event.point.x, event.point.y, event.point.z, (t.x - event.point.x) / flat, (t.z - event.point.z) / flat);
        break;
      }
      case 'player-blocked': {
        this.viewModel.joltBlock();
        const t = this.game.world.need(this.game.player, CTransform);
        const from = this.game.world.get(event.source, CTransform) ?? t;
        const flat = Math.hypot(from.x - t.x, from.z - t.z) || 1;
        const [dx, dz] = [(from.x - t.x) / flat, (from.z - t.z) / flat];
        const [x, y, z] = [t.x + dx * 0.62, t.y + 1.42 - 0.6 * this.motion.crouch, t.z + dz * 0.62];
        // Steel gives sparks, a parry more of them; wood and arms give a puff.
        if (event.weapon === 'katana' || event.parry) this.effects.sparkBurst(x, y, z, -dx, 0.3, -dz);
        if (event.parry) this.effects.sparkBurst(x, y, z, dx, 0.6, dz);
        else this.effects.guardHit(t.x, y - 0.2, t.z, dx, dz);
        break;
      }
      case 'slam': {
        this.effects.shockWave(event.point.x, event.point.y, event.point.z, event.radius);
        const t = this.game.world.need(this.game.player, CTransform);
        this.shake = Math.max(this.shake, 1 - Math.hypot(t.x - event.point.x, t.z - event.point.z) / 16);
        break;
      }
      case 'rage':
        this.enrage(event.entity);
        this.onRage?.();
        break;
      case 'stealth':
        if (event.state === 'on') this.ghost.show(this.playerRoots());
        if (event.state === 'off') this.ghost.hide();
        if (event.state === 'ready') this.onStealthReady?.();
        break;
      case 'score':
        this.onScore?.(event.amount, event.reason, event.hits);
        break;
      case 'died': {
        const t = this.game.world.get(event.entity, CTransform);
        if (this.startFall(event.entity)) break;
        // The body falls on its back: the pool is below the chest, behind the feet.
        if (t && event.entity !== this.game.player) this.effects.pool(t.x + Math.sin(t.yaw) * 0.8, t.y, t.z + Math.cos(t.yaw) * 0.8);
        break;
      }
      case 'pickup-dropped': {
        // The weapon on the ground is the one of the fighter: it falls out of the hand, which is empty now.
        const from = this.views.get(event.from);
        const pickup = this.views.get(event.entity);
        const weapon = WEAPON_DROPS.has(event.kind) && from ? looseWeapon(from) : undefined;
        if (!weapon || !pickup) break;
        dropFrom(pickup.object, weapon, pickup.curr, this.viewTime);
        weapon.visible = false;
        break;
      }
      case 'pickup-taken':
        this.onPickup?.(event.kind, event.amount);
        break;
      default:
        break;
    }
  }

  /** The kick of the player landed: the leg and the enemy stop for a moment, then the back of the enemy goes with the kick. */
  private feelKick(view: EntityView | undefined): void {
    const strike = this.viewModel.strikeKind;
    // Not a star that lands while the leg is on its way.
    const late = this.viewModel.strikeSeconds - Tuning.kick.windup * TICK_DT;
    if (!isKick(strike) || !view?.lastHit || Math.abs(late) > 0.05) return;
    this.viewModel.stall(KICK_STALL);
    const { bend, side } = KICK_FEEL[strike];
    const { dx, dz, height } = view.lastHit;
    const [cos, sin] = [Math.cos(side), Math.sin(side)];
    view.animator?.flinch(dx * cos + dz * sin, dz * cos - dx * sin, bend, KICK_STALL);
    const { x, z } = view.object.position;
    this.effects.guardHit(x, height, z, -dx, -dz);
  }

  /**
   * Door of the level exit: two leaves that slide into the walls when the level is clear. The collider is a part of
   * the simulation; here is only the look. A warm light behind the door shows the way.
   */
  private buildExit(): void {
    const exit = this.game.level.exit;
    if (!exit) return;
    const [x, y, z] = exit.door.pos;
    const [sx, sy, sz] = exit.door.size;
    const material = new THREE.MeshStandardMaterial({ color: exit.door.color, map: getTexture('door') ?? null, roughness: 0.75 });
    const iron = new THREE.MeshStandardMaterial({ color: 0x24242a, metalness: 0.7, roughness: 0.5 });
    this.sharedMaterials.push(material);
    for (const side of [-1, 1]) {
      const leaf = new THREE.Mesh(this.unitBox, material);
      leaf.scale.set(sx / 2, sy, sz);
      leaf.position.set(x + (side * sx) / 4, y, z);
      leaf.userData = { shut: leaf.position.x, width: sx / 2 };
      leaf.castShadow = true;
      leaf.receiveShadow = true;
      // Iron bands and a ring, on the two faces. One mesh for all of it.
      const fittings = new THREE.Group();
      for (const h of [-0.32, 0.32]) {
        const band = new THREE.Mesh(this.unitBox, iron);
        band.scale.set(0.96, 0.05, 1.25);
        band.position.y = h;
        fittings.add(band);
      }
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.014, 6, 16), iron);
      ring.scale.set(1 / leaf.scale.x, 1 / leaf.scale.y, 1 / leaf.scale.z);
      for (const face of [-1, 1]) {
        const r = ring.clone();
        r.position.set(-side * 0.36, -0.06, face * 0.62);
        fittings.add(r);
      }
      bake(fittings);
      leaf.add(fittings);
      this.doorLeaves.push(leaf);
      this.scene.add(leaf);
    }
    this.exitLight.position.set(exit.zone.pos[0], y + 0.4, exit.zone.pos[2]);
    if (this.game.exitOpen) {
      this.doorOpening = 0.999;
      this.exitLight.intensity = 26;
    }
  }

  /** A raging boss glows from inside its armour. The material is a copy: other models of the kind keep theirs. */
  private enrage(entity: Entity): void {
    const view = this.views.get(entity);
    view?.object.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      const material = (mesh.material as THREE.MeshStandardMaterial).clone();
      material.emissive.setHex(0xff2a10);
      material.emissiveMap = material.map;
      material.emissiveIntensity = 1.5;
      mesh.material = material;
    });
  }

  /** Blood from an enemy wound. The spray goes away from the attacker; a katana cut also marks the blade. */
  private bleed(target: Entity, source: Entity, amount: number, point: { x: number; y: number; z: number }): void {
    const world = this.game.world;
    const from = world.get(source, CTransform) ?? world.need(this.game.player, CTransform);
    const floorY = world.get(target, CTransform)?.y ?? 0;
    let dx = point.x - from.x;
    let dz = point.z - from.z;
    const length = Math.hypot(dx, dz) || 1;
    dx /= length;
    dz /= length;
    const strength = Math.min(1, amount / 50);
    this.effects.blood(point.x, point.y, point.z, dx, dz, floorY, strength);
    if (source === this.game.player && this.viewModel.cutting) this.viewModel.bloody();
  }

  /** Direction of a strike over the ground, and its height. */
  private hitOf(source: Entity, point: { x: number; y: number; z: number }): LastHit {
    const from = this.game.world.get(source, CTransform);
    const x = from ? point.x - from.x : 0;
    const z = from ? point.z - from.z : 0;
    const length = Math.hypot(x, z) || 1;
    return { dx: x / length, dz: z / length, height: point.y };
  }

  private knocks = 0;
  private readonly kickHead = new KickOffset(5);

  /** Fall, get-up and end of an enemy whose legs a sweep took away. */
  private knockDown(entity: Entity, state: EnemyState): void {
    const view = this.views.get(entity);
    const template = this.templateOf(entity);
    const rig = template?.def.source === 'glb' ? template.def.rig : undefined;
    if (!view?.animator || !template || !rig || state === 'dead') return;
    if (state === 'down' && view.animator.has('upBack')) {
      // The leg goes from the left of the player to the right and takes the feet along.
      const { yaw } = this.game.world.need(this.game.player, CTransform);
      const away = FEET_AWAY[(entity + this.knocks++) % FEET_AWAY.length]!;
      const dx = Math.cos(yaw) * 0.9 - Math.sin(yaw) * away;
      const dz = -Math.sin(yaw) * 0.9 - Math.cos(yaw) * away;
      view.knock = new Knockdown(view.animator, template, rig, enemyKind(this.game.world.need(entity, CEnemy).kind).height, dx, dz);
    } else if (state === 'rise') view.knock?.rise(view.curr.x, view.curr.y, view.curr.z, view.curr.yaw + Math.PI);
    else view.knock = undefined;
  }

  private templateOf(entity: Entity): CharacterTemplate | undefined {
    const look = this.game.world.get(entity, CRenderable);
    return look?.kind === 'character' ? this.characters.get(look.character) : undefined;
  }

  /** A dead person falls as a body without muscles. The boss keeps its own death clip. */
  private startFall(entity: Entity): boolean {
    const world = this.game.world;
    const view = this.views.get(entity);
    const enemy = world.get(entity, CEnemy);
    const being = enemy ?? world.get(entity, CVillager);
    const kind = enemy ? enemyKind(enemy.kind) : undefined;
    const def = this.templateOf(entity)?.def;
    if (!view || !being || kind?.boss || def?.source !== 'glb' || !def.rig || !view.lastHit) return false;
    view.fall = new Fall(
      view.object, def.rig, kind?.height ?? Tuning.villager.height, view.lastHit, Math.hypot(being.knockX, being.knockZ), looseWeapon(view),
      this.dynamicRoot, () => view.letGo?.(), (place) => {
        const hit = this.groundHit;
        if (!groundBelow(world, this.game.physics, place.x, place.y, place.z, hit, 0.3, 0.7)) return false;
        this.effects.pool(place.x, hit.stepY, place.z);
        this.dustOnGround(place.x, place.y, place.z, 1);
        this.sounds?.bodyLands({ x: place.x, y: place.y, z: place.z });
        return true;
      }, view.knock && { ragdoll: view.knock.limp ? view.knock.ragdoll : undefined },
    );
    return true;
  }

  private readonly castSolid = (from: Vec3, direction: Vec3, length: number): RayHit | undefined =>
    this.game.physics.raycast(from, direction, length, undefined, Layer.World | Layer.Prop);

  /** Height of the ground below a place, or `fallback`. */
  private groundUnder(place: { x: number; y: number; z: number }, fallback: number): number {
    return groundBelow(this.game.world, this.game.physics, place.x, place.y, place.z, this.groundHit) ? this.groundHit.stepY : fallback;
  }

  private dustAt(entity: Entity, strength: number): void {
    const t = this.game.world.get(entity, CTransform);
    if (t) this.dustOnGround(t.x, t.y, t.z, strength);
  }

  /** Dust (or spray on wet ground) where something hits the ground below (x, y, z). */
  private dustOnGround(x: number, y: number, z: number, strength: number): void {
    const hit = this.game.physics.raycast({ x, y: y + 0.4, z }, { x: 0, y: -1, z: 0 }, 1.6, undefined, Layer.World);
    if (!hit) return;
    const look = this.game.world.get(hit.entity, CRenderable);
    const surface = surfaceOf(look?.kind === 'box' ? look.material : undefined, this.game.level.environment.wetness);
    const { point: p, normal: n } = hit;
    this.effects.dust(p.x, this.groundUnder({ x, y, z }, p.y), p.z, n.x, n.y, n.z, surface.dust, surface.amount * strength);
  }

  /** A strike at a wall or at the ground: dust, and from a blade a mark and sparks. */
  private strikeSurface({ point: p, normal: n, by, material, fixed }: GameEvent & { type: 'impact' }): void {
    const surface = surfaceOf(material, n.y > 0.5 ? this.game.level.environment.wetness : 0);
    const sharp = by !== 'blunt';
    if (sharp && surface.sparks) this.effects.sparkBurst(p.x, p.y, p.z, n.x, n.y, n.z);
    this.effects.dust(p.x, p.y, p.z, n.x, n.y, n.z, surface.dust, surface.amount * (sharp ? 0.45 : 0.7));
    // Other solid things than boxes have a different visible form: a mark would hang in the air.
    if (sharp && material && fixed && surface.mark !== undefined) this.effects.mark(p, n, surface.mark, by === 'blade' ? 0.42 : 0.1);
  }

  private isDynamicBox(entity: Entity): boolean {
    return this.game.world.get(entity, CProp)?.dynamic === true;
  }

  private createView(entity: Entity, renderable: Renderable, t: Transform): EntityView {
    let object: THREE.Object3D;
    let animator: Animator | undefined;
    let weapon: THREE.Object3D | undefined;
    let chain: Nunchaku | undefined;
    let letGo: (() => void) | undefined;
    let feet: Foot[] = [];
    if (renderable.kind === 'character') {
      const template = this.characters.get(renderable.character);
      if (!template) throw new Error(`Character "${renderable.character}" is not loaded`);
      animator = new Animator(template);
      if (template.def.source === 'glb' && template.def.rig) Knockdown.prepare(template, template.def.rig);
      object = animator.root;
      if (template.def.source === 'glb' && template.def.rig) {
        const root = object;
        feet = template.def.rig.legs.map(([, , foot]) => footOf(findBone(root, foot)));
      }
      // Hands with fingers and the weapon of the kind. The model is in its rest pose here.
      const gear = enemyGear[renderable.character];
      if (gear) {
        const tint = new THREE.Color().setRGB(...gear.tint, THREE.LinearSRGBColorSpace);
        const hands = fitHands(object, { tint, cloth: gear.cloth, size: gear.size });
        const armed = gear.weaponHand > 0 ? hands.right : hands.left;
        const other = gear.weaponHand > 0 ? hands.left : hands.right;
        letGo = () => armed.pose(HAND_POSES.relaxed);
        armed.pose(gear.weapon === 'none' ? HAND_POSES.fist : HAND_POSES.grip);
        other.pose(HAND_POSES[gear.other]);
        if (gear.weapon !== 'none') {
          chain = gear.weapon === 'nunchaku' ? new Nunchaku() : undefined;
          const model = chain?.held ?? createWeapon(gear.weapon);
          weapon = model;
          hold(armed, gear.weaponHand, model, gear.turn);
          if (chain) object.add(chain.loose);
        }
      }
      animator.play('idle', 0);
    } else if (renderable.kind === 'shuriken') {
      object = new THREE.Mesh(this.shurikenGeometry, this.shurikenMaterial);
      object.castShadow = true;
    } else if (renderable.kind === 'arrow') {
      object = createArrow();
    } else if (renderable.kind === 'pickup') {
      object = createPickup(renderable.pickup, this.shurikenGeometry);
    } else {
      const model = this.models.get(renderable.material);
      if (model) {
        // The physics body is a box around its centre; the model stands on its bottom, so shift it down by half the height.
        // Crates and furniture fill their box; other models (barrel, training post) keep their proportions at its height.
        const fitted = model.instantiate(
          FILLS_BOX.has(renderable.material) ? new THREE.Vector3(renderable.sx, renderable.sy, renderable.sz) : renderable.sy,
        );
        fitted.position.y = -renderable.sy / 2;
        object = new THREE.Group().add(fitted);
        const thing = this.game.world.get(entity, CBreakable);
        if (thing) this.woodwork.prepare(renderable.material, thing.size, fitted);
      } else {
        const map = getTexture(renderable.material) ?? null;
        const material = new THREE.MeshStandardMaterial({ color: renderable.color, map, roughness: 0.8 });
        this.sharedMaterials.push(material);
        object = new THREE.Mesh(this.unitBox, material);
        object.scale.set(renderable.sx, renderable.sy, renderable.sz);
        object.castShadow = true;
        object.receiveShadow = true;
      }
    }
    markLanternCasters(object);
    this.dynamicRoot.add(object);
    if (this.debugFlags.skeleton && animator) this.setDebug({});
    return { entity, object, kind: renderable.kind, prev: { ...t }, curr: { ...t }, animator, weapon, chain, swing: 0, letGo,
      spin: 0, lying: 0, feet,
    };
  }

  private applyTransform(view: EntityView, alpha: number): void {
    const { prev, curr, object } = view;
    object.position.set(lerp(prev.x, curr.x, alpha), lerp(prev.y, curr.y, alpha), lerp(prev.z, curr.z, alpha));
    if (view.kind === 'character') {
      // Models face +Z; simulation yaw 0 looks along -Z.
      object.rotation.set(0, lerpAngle(prev.yaw, curr.yaw, alpha) + Math.PI + (view.animator?.yaw ?? 0), 0);
    } else if (view.kind === 'shuriken') {
      object.rotation.set(0.25, curr.yaw + view.spin, 0, 'YXZ');
    } else if (view.kind === 'pickup') {
      animatePickup(object, this.viewTime, curr.yaw);
    } else if (view.kind === 'arrow') {
      // The direction is set in `afterStep`.
    } else {
      this.quatA.set(prev.qx, prev.qy, prev.qz, prev.qw);
      this.quatB.set(curr.qx, curr.qy, curr.qz, curr.qw);
      object.quaternion.slerpQuaternions(this.quatA, this.quatB, alpha);
    }
  }

  /**
   * Visible ground below a point near `probeY`: the step of a flight of stairs, or the slope. The feet of the
   * characters stand on it (`Footing`).
   */
  private readonly groundProbe: GroundProbe = (x: number, z: number, out: GroundSample): boolean => {
    const hit = this.groundHit;
    if (!groundBelow(this.game.world, this.game.physics, x, this.probeY, z, hit, 0.7, 1.3)) return false;
    out.y = hit.stepY;
    // A step is level; the slope below it is only for the physics.
    out.gx = hit.stairs ? 0 : hit.gx;
    out.gz = hit.stairs ? 0 : hit.gz;
    return true;
  };

  /** Feet of a person on slopes and steps, lean of its back, pace of its walk; a dead body lies along the slope. */
  private standOnGround(view: EntityView, animator: Animator): void {
    const world = this.game.world;
    const being = world.get(view.entity, CEnemy) ?? world.get(view.entity, CVillager);
    if (!being) return;
    const ground = world.get(view.entity, CGround);
    const state = being.state;
    const dead = state === 'dead';
    const moves = state === 'patrol' || state === 'chase' || state === 'search' || state === 'walk' || state === 'flee';
    const yaw = view.curr.yaw;
    const grade = ground && moves ? gradeAlong(ground, -Math.sin(yaw), -Math.cos(yaw)) : 0;
    animator.pace = slopeSpeed(grade) * (state === 'search' ? Tuning.stealth.searchSpeed : 1);
    const g = Math.max(-0.7, Math.min(0.7, grade));
    this.probeY = view.object.position.y;
    // Level ground needs no change of the clip, and a far enemy is too small to see it: this saves the work for most enemies.
    const uneven = ground !== undefined && (ground.stairs || Math.abs(ground.gx) + Math.abs(ground.gz) > 0.02);
    const near = view.object.position.distanceToSquared(this.camera.position) < FOOTING_DISTANCE * FOOTING_DISTANCE;
    animator.stand({
      base: this.probeY, probe: this.groundProbe, weight: !dead && being.grounded && uneven && near ? 1 : 0,
      lean: g > 0 ? g * 0.2 : g * 0.14, dt: this.frameDt,
    });
    view.lying += ((dead ? 1 : 0) - view.lying) * Math.min(1, this.frameDt * 5);
    if (view.lying > 0.002 && ground) {
      this.lookTarget.set(-ground.gx, 1, -ground.gz).normalize();
      this.quatA.setFromUnitVectors(UP_AXIS, this.lookTarget);
      view.object.quaternion.premultiply(this.quatB.identity().slerp(this.quatA, view.lying));
    }
  }

  private readAttack(ammo: number): void {
    this.attack.swing = this.viewModel.swingProgress;
    this.attack.cut = this.viewModel.cutIndex;
    this.attack.strike = this.viewModel.strikeKind;
    this.attack.seconds = this.viewModel.strikeSeconds;
    this.attack.blend = this.viewModel.strikeBlend;
    this.attack.shown = this.viewModel.shownWeapon;
    this.attack.holder = this.viewModel.nunchakuHolder;
    this.attack.both = this.viewModel.bothHands;
    this.attack.block = this.viewModel.block;
    this.attack.throw = this.viewModel.throwProgress;
    this.attack.ammo = ammo;
    this.attack.owned = this.game.world.need(this.game.player, CPlayer).weapons;
  }

  /** Switches between the first-person view and the camera behind the player. */
  setThirdPerson(on: boolean): void {
    this.thirdPerson = on;
  }

  get isThirdPerson(): boolean {
    return this.thirdPerson;
  }

  private updateCamera(alpha: number): void {
    const o = this.cameraOverride;
    const m = this.motion;
    const firstPerson = !o && !this.thirdPerson;
    this.viewModel.root.visible = firstPerson && this.game.status !== 'dead';
    const world = this.game.world;
    const t = world.need(this.game.player, CTransform);
    const prev = this.playerPrev ?? t;
    const x = lerp(prev.x, t.x, alpha);
    const y = lerp(prev.y, t.y, alpha);
    const z = lerp(prev.z, t.z, alpha);
    const yaw = lerpAngle(prev.yaw, t.yaw, alpha);
    const pitch = lerp(prev.pitch, t.pitch, alpha);
    this.readAttack(world.need(this.game.player, CPlayer).shurikens);
    // First person: the same body, but the camera sees only its legs. At death the camera lies on the ground, where the body is.
    if (this.hero) {
      this.hero.setFirstPerson(firstPerson);
      this.hero.root.visible = !(firstPerson && m.death > 0);
      this.probeY = y;
      this.hero.update(m, x, y, z, yaw, pitch, this.attack, this.groundProbe, this.frameDt);
    }
    if (o) {
      this.camera.position.set(...o.pos);
      this.camera.lookAt(this.lookTarget.set(...o.target));
      return;
    }
    const standing = eyeHeight(lerp(this.crouchPrev, world.need(this.game.player, CPlayer).crouch, alpha));
    if (this.thirdPerson) {
      this.updateChaseCamera(x, y + standing, z, yaw, pitch);
      this.shakeCamera();
      return;
    }
    // The head moves with the body: step bob and weight shift, landing dip, breath. At death it falls to the ground.
    const fall = m.death * m.death * (3 - 2 * m.death);
    const alive = 1 - fall;
    // In a kick the head goes with the body, a little and different for each kind.
    const { strike } = this.attack;
    const k = isKick(strike) ? kickWeight(strike, this.attack.seconds) * alive : 0;
    const { head } = KICK_FEEL[isKick(strike) ? strike : 'front'];
    const [up, ahead, headPitch, headYaw, headRoll] = this.kickHead.update(
      this.attack.seconds, [head.up * k, head.forward * k, head.pitch * k, head.yaw * k, head.roll * k], this.frameDt,
    ) as [number, number, number, number, number];
    const eye = up + lerp(standing + (m.bobY + m.landing + m.breathWave * 0.003) * alive, 0.3, fall);
    const side = m.bobX * alive;
    this.camera.position.set(x + Math.cos(yaw) * side - Math.sin(yaw) * ahead, y + eye, z - Math.sin(yaw) * side - Math.cos(yaw) * ahead);
    this.camera.rotation.set(
      pitch + m.kickPitch + m.landing * 0.12 * alive + fall * 0.3 + headPitch,
      yaw + headYaw,
      // Lean into a side step, sway with the steps, roll over at death.
      (-m.strafe * 0.022 + Math.cos(m.stridePhase) * 0.004 * m.stride) * alive + m.kickRoll + fall * 1.15 + headRoll,
    );
    this.shakeCamera();
  }

  private shakeCamera(): void {
    if (this.shake <= 0) return;
    const k = this.shake * this.shake * 0.035;
    this.camera.rotation.x += Math.sin(this.viewTime * 61) * k;
    this.camera.rotation.z += Math.sin(this.viewTime * 47 + 1) * k;
  }

  /**
   * Camera behind the right shoulder of the player. It looks along the view direction of the player, so that the
   * centre of the screen stays the aim point. A ray from the head to the camera keeps the camera out of walls.
   */
  private updateChaseCamera(x: number, eyeY: number, z: number, yaw: number, pitch: number): void {
    const m = this.motion;
    const dir = lookDirection(yaw, Math.max(-1.1, Math.min(0.9, pitch)), this.chaseDir);
    const pivot = this.chasePivot;
    pivot.x = x;
    pivot.y = eyeY + 0.1 + m.landing * 0.5;
    pivot.z = z;
    // From the head: back along the view, a little up and to the right.
    const back = this.chaseBack;
    back.x = -dir.x * CHASE_DISTANCE + Math.cos(yaw) * CHASE_SIDE;
    back.y = -dir.y * CHASE_DISTANCE + CHASE_UP;
    back.z = -dir.z * CHASE_DISTANCE - Math.sin(yaw) * CHASE_SIDE;
    const length = Math.hypot(back.x, back.y, back.z);
    back.x /= length;
    back.y /= length;
    back.z /= length;
    const hit = this.game.physics.raycast(pivot, back, length + 0.3, this.game.player, Layer.World | Layer.Prop);
    const target = hit ? Math.max(0.45, hit.distance - 0.3) : length;
    // Move in at once (never show the inside of a wall), move out slowly.
    this.chaseLength = target < this.chaseLength ? target : Math.min(target, this.chaseLength + 0.12);
    const d = this.chaseLength;
    this.camera.position.set(pivot.x + back.x * d, Math.max(pivot.y + back.y * d, eyeY - 1.4), pivot.z + back.z * d);
    this.camera.rotation.set(pitch + m.kickPitch * 0.5, yaw, m.kickRoll * 0.5 - m.strafe * 0.01);
  }

  private playerPrev: Transform | undefined;
  private playerCurr: Transform | undefined;
  private crouchPrev = 0;
  private crouchCurr = 0;
  private frameDt = 1 / 60;
  private probeY = 0;
  private readonly groundHit: GroundHit = { y: 0, stepY: 0, gx: 0, gz: 0, stairs: false };

  /** Call around the simulation step in the same way as beforeStep/afterStep; kept separate because the player has no entity view. */
  trackPlayer(): void {
    const t = this.game.world.need(this.game.player, CTransform);
    this.playerPrev = this.playerCurr ? { ...this.playerCurr } : { ...t };
    this.playerCurr = { ...t };
    const pv = this.game.world.need(this.game.player, CPlayer);
    this.crouchPrev = this.crouchCurr;
    this.crouchCurr = pv.crouch;
    const stairs = this.game.world.get(this.game.player, CGround)?.stairs ?? false;
    // A real fall, not a small step down.
    if (pv.grounded && !this.motion.grounded && this.motion.velY < -2) this.dustAt(this.game.player, 0.8);
    this.motion.step(this.playerPrev, this.playerCurr, pv.grounded, pv.velY, pv.crouch, stairs);
  }

  private buildEnvironment(): THREE.DirectionalLight {
    const env = this.game.level.environment;
    const renderer = this.handle.renderer;
    renderer.toneMappingExposure = env.exposure;
    this.scene.background = new THREE.Color(env.sky.horizon);
    this.scene.fog = new THREE.FogExp2(env.fog.color, env.fog.density);

    // Reflections come from a copy of the sky with a warm band near the horizon (the glow of the lanterns).
    const skyScene = new THREE.Scene();
    // The gradient only: a sun in this small map would give bright spots on all smooth surfaces.
    skyScene.add(new Sky({ ...env, heaven: undefined }).object);
    const warm = new THREE.Mesh(
      new THREE.CylinderGeometry(60, 60, 14, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(env.glowColor).multiplyScalar(0.5), side: THREE.BackSide, fog: false }),
    );
    warm.position.y = 4;
    skyScene.add(warm);
    this.scene.environment = createEnvironmentMap(renderer, skyScene);
    this.scene.environmentIntensity = env.reflections;

    this.scene.add(new THREE.HemisphereLight(env.ambient.sky, env.ambient.ground, env.ambient.intensity));
    const key = new THREE.DirectionalLight(env.key.color, env.key.intensity);
    const { dir, right, up } = this.keyAxes;
    dir.set(...env.key.pos).normalize();
    right.crossVectors(UP_AXIS, dir).normalize();
    up.crossVectors(dir, right);
    key.castShadow = true;
    const cam = key.shadow.camera;
    cam.left = cam.bottom = -SHADOW_HALF;
    cam.right = cam.top = SHADOW_HALF;
    cam.near = 1;
    cam.far = 130;
    cam.layers.enable(SHADOW_ONLY);
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.03;
    this.scene.add(key, key.target);
    return key;
  }

  /** Static level geometry is batched per material. Glowing boxes also get a point light. */
  private buildStaticLevel(): void {
    const built = buildStaticLevel(this.game.level);
    this.scene.add(...built.meshes);
    this.scene.add(buildScenery(this.game.level.models, this.models));
    this.sharedMaterials.push(...built.materials);
    for (const { pos, color, intensity, range } of this.game.level.lights) {
      this.lamps.push({ position: new THREE.Vector3(...pos), color: new THREE.Color(color), intensity, range, decay: 2 });
    }
    this.lamps.push(this.exitLight);
  }
}

function copyTransform(to: Transform, from: Transform): void {
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
  to.yaw = from.yaw;
  to.pitch = from.pitch;
  to.qx = from.qx;
  to.qy = from.qy;
  to.qz = from.qz;
  to.qw = from.qw;
}
