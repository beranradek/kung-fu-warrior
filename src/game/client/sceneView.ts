import * as THREE from 'three/webgpu';
import { lerp, lerpAngle, TICK_DT } from '../../engine/sim/index.ts';
import type { Entity } from '../../engine/sim/index.ts';
import {
  Animator, ColliderDebugView, createEnvironmentMap, createSkeletonHelpers, FramePipeline, readRenderStats,
} from '../../engine/view/index.ts';
import type { CharacterTemplate, ClipName, ModelTemplate, RendererHandle, RenderStats } from '../../engine/view/index.ts';
import { CEnemy, CPlayer, CProjectile, CProp, CRenderable, CTransform, Tuning } from '../sim/index.ts';
import type { EnemyState, Game, GameEvent, Renderable, Transform } from '../sim/index.ts';
import { Rain } from './rain.ts';
import { buildStaticLevel } from './staticGeometry.ts';
import { getTexture } from './textures.ts';
import { createShurikenGeometry, ViewModel } from './viewModel.ts';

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
  spin: number;
}

const STATE_CLIP: Record<EnemyState, ClipName> = {
  idle: 'idle', chase: 'run', windup: 'attack', recover: 'idle', stagger: 'hit', dead: 'death',
};

const PUFF_SECONDS = 0.3;

/**
 * Presentation of one Game. It reads simulation state and events and never changes them.
 * Call order per frame: (beforeStep, game.step, afterStep)* -> advance(dt) -> render(alpha).
 */
export class SceneView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 250);
  /** Set by the HUD owner to react to player damage. */
  onPlayerDamage: (() => void) | undefined;

  private readonly views = new Map<Entity, EntityView>();
  private readonly dynamicRoot = new THREE.Group();
  private readonly colliderDebug = new ColliderDebugView();
  private skeletonHelpers: THREE.SkeletonHelper[] = [];
  private readonly sharedMaterials: THREE.Material[] = [];
  private readonly debugFlags: DebugFlags = { colliders: false, skeleton: false, wireframe: false };
  private cameraOverride: CameraOverride | undefined;
  private readonly viewModel: ViewModel;
  private readonly pipeline: FramePipeline;
  private readonly rain: Rain;
  private readonly puffs: { mesh: THREE.Mesh; life: number }[] = [];
  private nextPuff = 0;
  private readonly shurikenGeometry = createShurikenGeometry();
  private readonly shurikenMaterial = new THREE.MeshStandardMaterial({ color: 0xd5dae2, metalness: 0.35, roughness: 0.35 });
  private readonly unitBox = new THREE.BoxGeometry(1, 1, 1);
  private readonly quatA = new THREE.Quaternion();
  private readonly quatB = new THREE.Quaternion();
  private readonly lookTarget = new THREE.Vector3();

  private readonly handle: RendererHandle;
  private readonly game: Game;
  private readonly characters: Map<string, CharacterTemplate>;

  private readonly models: Map<string, ModelTemplate>;

  constructor(handle: RendererHandle, game: Game, characters: Map<string, CharacterTemplate>, models: Map<string, ModelTemplate>) {
    this.handle = handle;
    this.models = models;
    this.game = game;
    this.characters = characters;
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera, this.dynamicRoot, this.colliderDebug.object);
    this.viewModel = new ViewModel(this.shurikenGeometry, this.shurikenMaterial);
    this.camera.add(this.viewModel.root);
    this.buildEnvironment();
    this.buildStaticLevel();
    this.buildPuffs();
    const env = game.level.environment;
    this.rain = new Rain(env.rain);
    this.scene.add(this.rain.object);
    this.pipeline = new FramePipeline(handle.renderer, this.scene, this.camera, {
      bloomStrength: env.bloom.strength, bloomRadius: env.bloom.radius, bloomThreshold: env.bloom.threshold,
    });
    this.afterStep();
    for (const v of this.views.values()) copyTransform(v.prev, v.curr);
  }

  /** Keeps the state before a simulation step, for interpolation. */
  beforeStep(): void {
    for (const v of this.views.values()) copyTransform(v.prev, v.curr);
  }

  /** Reads the state after a simulation step: new and removed entities, transforms, events. */
  afterStep(): void {
    const world = this.game.world;
    for (const [entity, renderable] of world.each(CRenderable)) {
      if (renderable.kind === 'box' && !this.isDynamicBox(entity)) continue;
      let view = this.views.get(entity);
      const t = world.need(entity, CTransform);
      if (!view) {
        view = this.createView(entity, renderable, t);
        this.views.set(entity, view);
      }
      copyTransform(view.curr, t);
      const enemy = world.get(entity, CEnemy);
      if (enemy && view.animator) view.animator.play(STATE_CLIP[enemy.state], enemy.state === 'dead' ? 0.08 : 0.15);
    }
    for (const [entity, view] of this.views) {
      if (world.isAlive(entity)) continue;
      this.dynamicRoot.remove(view.object);
      view.animator?.dispose();
      this.views.delete(entity);
    }
    for (const event of this.game.events.all) this.onEvent(event);
  }

  /** Advances view-only time: character animation, weapon swing, effects. */
  advance(dt: number): void {
    for (const view of this.views.values()) {
      view.animator?.update(dt);
      if (view.kind === 'shuriken') {
        const stuck = this.game.world.get(view.entity, CProjectile)?.stuck ?? true;
        if (!stuck) view.spin += dt * 40;
      }
    }
    const pv = this.game.world.need(this.game.player, CPlayer);
    const pt = this.game.world.need(this.game.player, CTransform);
    this.rain.advance(dt);
    this.viewModel.advance(dt, pv.grounded && this.playerSpeed(pt) > 0.5);
    for (const puff of this.puffs) {
      if (puff.life <= 0) continue;
      puff.life -= dt;
      const k = Math.max(0, puff.life / PUFF_SECONDS);
      puff.mesh.scale.setScalar(0.05 + (1 - k) * 0.22);
      puff.mesh.visible = puff.life > 0;
    }
  }

  /** Draws one frame. `alpha` (0..1) blends the last two simulation states. */
  render(alpha: number): RenderStats {
    for (const view of this.views.values()) this.applyTransform(view, alpha);
    this.updateCamera(alpha);
    this.viewModel.update();
    if (this.debugFlags.colliders) this.colliderDebug.update(this.game.physics.debugLines());
    this.rain.update(this.camera.position);
    this.pipeline.render();
    return readRenderStats(this.handle.renderer);
  }

  resize(width: number, height: number): void {
    this.handle.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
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
    await this.handle.renderer.compileAsync(this.scene, this.camera);
  }

  private onEvent(event: GameEvent): void {
    switch (event.type) {
      case 'melee-swing':
        this.viewModel.swing();
        break;
      case 'shuriken-thrown':
        this.viewModel.throwStar();
        break;
      case 'impact':
        this.spawnPuff(event.point.x, event.point.y, event.point.z, 0xf2e2c0);
        break;
      case 'damage': {
        this.spawnPuff(event.point.x, event.point.y, event.point.z, 0xb3140a);
        if (event.target === this.game.player) this.onPlayerDamage?.();
        const view = this.views.get(event.target);
        if (view?.animator && this.game.world.get(event.target, CEnemy)?.state === 'stagger') view.animator.play('hit', 0.05, true);
        break;
      }
      default:
        break;
    }
  }

  private isDynamicBox(entity: Entity): boolean {
    return this.game.world.get(entity, CProp)?.dynamic === true;
  }

  private createView(entity: Entity, renderable: Renderable, t: Transform): EntityView {
    let object: THREE.Object3D;
    let animator: Animator | undefined;
    if (renderable.kind === 'character') {
      const template = this.characters.get(renderable.character);
      if (!template) throw new Error(`Character "${renderable.character}" is not loaded`);
      animator = new Animator(template);
      animator.play('idle', 0);
      object = animator.root;
    } else if (renderable.kind === 'shuriken') {
      object = new THREE.Mesh(this.shurikenGeometry, this.shurikenMaterial);
      object.castShadow = true;
    } else {
      const model = this.models.get(renderable.material);
      if (model) {
        // The physics body is a box around its centre; the model stands on its bottom, so shift it down by half the height.
        const fitted = model.instantiate(new THREE.Vector3(renderable.sx, renderable.sy, renderable.sz));
        fitted.position.y = -renderable.sy / 2;
        object = new THREE.Group().add(fitted);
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
    this.dynamicRoot.add(object);
    if (this.debugFlags.skeleton && animator) this.setDebug({});
    return { entity, object, kind: renderable.kind, prev: { ...t }, curr: { ...t }, animator, spin: 0 };
  }

  private applyTransform(view: EntityView, alpha: number): void {
    const { prev, curr, object } = view;
    object.position.set(lerp(prev.x, curr.x, alpha), lerp(prev.y, curr.y, alpha), lerp(prev.z, curr.z, alpha));
    if (view.kind === 'character') {
      // Models face +Z; simulation yaw 0 looks along -Z.
      object.rotation.y = lerpAngle(prev.yaw, curr.yaw, alpha) + Math.PI;
    } else if (view.kind === 'shuriken') {
      object.rotation.set(0.25, curr.yaw + view.spin, 0, 'YXZ');
    } else {
      this.quatA.set(prev.qx, prev.qy, prev.qz, prev.qw);
      this.quatB.set(curr.qx, curr.qy, curr.qz, curr.qw);
      object.quaternion.slerpQuaternions(this.quatA, this.quatB, alpha);
    }
  }

  private updateCamera(alpha: number): void {
    const o = this.cameraOverride;
    this.viewModel.root.visible = !o && this.game.status !== 'dead';
    if (o) {
      this.camera.position.set(...o.pos);
      this.camera.lookAt(this.lookTarget.set(...o.target));
      return;
    }
    const world = this.game.world;
    const t = world.need(this.game.player, CTransform);
    const prev = this.playerPrev ?? t;
    const dead = this.game.status === 'dead';
    const bob = this.viewModel.cameraBob;
    this.camera.position.set(
      lerp(prev.x, t.x, alpha),
      lerp(prev.y, t.y, alpha) + (dead ? 0.4 : Tuning.player.eyeHeight + bob),
      lerp(prev.z, t.z, alpha),
    );
    this.camera.rotation.set(lerp(prev.pitch, t.pitch, alpha), lerpAngle(prev.yaw, t.yaw, alpha), dead ? 0.6 : 0);
  }

  private playerPrev: Transform | undefined;
  private playerCurr: Transform | undefined;

  /** Call around the simulation step in the same way as beforeStep/afterStep; kept separate because the player has no entity view. */
  trackPlayer(): void {
    const t = this.game.world.need(this.game.player, CTransform);
    this.playerPrev = this.playerCurr ? { ...this.playerCurr } : { ...t };
    this.playerCurr = { ...t };
  }

  private playerSpeed(t: Transform): number {
    const p = this.playerPrev;
    return p ? Math.hypot(t.x - p.x, t.z - p.z) / TICK_DT : 0;
  }

  private spawnPuff(x: number, y: number, z: number, color: number): void {
    const puff = this.puffs[this.nextPuff]!;
    this.nextPuff = (this.nextPuff + 1) % this.puffs.length;
    puff.life = PUFF_SECONDS;
    puff.mesh.position.set(x, y, z);
    (puff.mesh.material as THREE.MeshBasicMaterial).color.setHex(color);
    puff.mesh.visible = true;
  }

  private buildPuffs(): void {
    const geometry = new THREE.IcosahedronGeometry(1, 0);
    for (let i = 0; i < 16; i++) {
      const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0xffffff }));
      mesh.visible = false;
      this.scene.add(mesh);
      this.puffs.push({ mesh, life: 0 });
    }
  }

  private buildEnvironment(): void {
    const env = this.game.level.environment;
    const renderer = this.handle.renderer;
    renderer.toneMappingExposure = env.exposure;
    this.scene.background = new THREE.Color(env.sky.horizon);
    this.scene.add(createSkyDome(env.sky));
    this.scene.fog = new THREE.FogExp2(env.fog.color, env.fog.density);

    // Reflections come from a copy of the sky with a warm band near the horizon (the glow of the lanterns).
    const skyScene = new THREE.Scene();
    skyScene.add(createSkyDome(env.sky));
    const warm = new THREE.Mesh(
      new THREE.CylinderGeometry(60, 60, 14, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(env.glow.color).multiplyScalar(0.5), side: THREE.BackSide, fog: false }),
    );
    warm.position.y = 4;
    skyScene.add(warm);
    this.scene.environment = createEnvironmentMap(renderer, skyScene);
    this.scene.environmentIntensity = env.reflections;

    this.scene.add(new THREE.HemisphereLight(env.ambient.sky, env.ambient.ground, env.ambient.intensity));
    const key = new THREE.DirectionalLight(env.key.color, env.key.intensity);
    key.position.set(...env.key.pos);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const cam = key.shadow.camera;
    cam.left = cam.bottom = -30;
    cam.right = cam.top = 30;
    cam.near = 1;
    cam.far = 90;
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.03;
    this.scene.add(key, key.target);
  }

  /** Static level geometry is batched per material. Glowing boxes also get a point light. */
  private buildStaticLevel(): void {
    const built = buildStaticLevel(this.game.level);
    this.scene.add(...built.meshes);
    for (const def of this.game.level.models) {
      const template = this.models.get(def.model);
      if (!template) throw new Error(`Prop model "${def.model}" is not loaded`);
      const object = template.instantiate(def.height);
      object.position.set(...def.pos);
      object.rotation.y = def.yaw ?? 0;
      this.scene.add(object);
    }
    this.sharedMaterials.push(...built.materials);
    for (const [x, y, z] of built.glowPoints) {
      const glow = this.game.level.environment.glow;
      const light = new THREE.PointLight(glow.color, glow.intensity, glow.range, 2);
      light.position.set(x, y, z);
      this.scene.add(light);
    }
  }
}

/** Sky gradient on a large inside-out sphere. Fog does not change it. */
function createSkyDome(sky: { horizon: number; mid: number; zenith: number }): THREE.Mesh {
  const geometry = new THREE.SphereGeometry(200, 24, 12);
  const position = geometry.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  const low = new THREE.Color(sky.horizon);
  const mid = new THREE.Color(sky.mid);
  const high = new THREE.Color(sky.zenith);
  const c = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const h = Math.max(0, position.getY(i) / 200);
    if (h < 0.25) c.lerpColors(low, mid, h / 0.25);
    else c.lerpColors(mid, high, Math.min(1, (h - 0.25) / 0.55));
    c.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return mesh;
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
