import { EventBuffer, hashState, initPhysics, PhysicsWorld, Rng, World } from '../../engine/sim/index.ts';
import type { BodyPose, Entity } from '../../engine/sim/index.ts';
import type { ActionFrame } from './actions.ts';
import { CBreakable, CEnemy, CHealth, CPlayer, CProjectile, CProp, CRenderable, CTransform, transform } from './components.ts';
import type { GameContext, GameStatus, System } from './context.ts';
import type { GameEvent } from './events.ts';
import type { LevelDef } from './level.ts';
import { applyDamage } from './systems/damage.ts';
import { allEnemiesDead, enemySystem } from './systems/enemy.ts';
import { meleeSystem, playerMoveSystem, projectileSystem, throwSystem } from './systems/player.ts';
import { Tuning } from './tuning.ts';

export interface GameOptions {
  level: LevelDef;
  seed?: number;
}

/** Short, serialisable summary for the HUD, the CLI and tests. */
export interface GameSummary {
  tick: number;
  status: GameStatus;
  level: string;
  player: { x: number; y: number; z: number; yaw: number; pitch: number; hp: number; shurikens: number; grounded: boolean; crouch: number };
  enemies: { id: Entity; kind: string; state: string; hp: number; x: number; y: number; z: number }[];
  projectiles: number;
  hash: string;
}

const SYSTEMS: readonly System[] = [playerMoveSystem, meleeSystem, throwSystem, enemySystem, projectileSystem];

/**
 * The whole simulation. Inputs are the level, the seed and one ActionFrame per tick, nothing else.
 * It has no knowledge of rendering; the view reads `world` and `events` after each step.
 */
export class Game implements GameContext {
  readonly world = new World();
  readonly physics: PhysicsWorld;
  readonly rng: Rng;
  readonly events = new EventBuffer<GameEvent>();
  readonly level: LevelDef;
  readonly player: Entity;
  tick = 0;
  status: GameStatus = 'playing';
  private readonly pose: BodyPose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };

  static async create(options: GameOptions): Promise<Game> {
    await initPhysics();
    return new Game(options);
  }

  private constructor(options: GameOptions) {
    this.level = options.level;
    this.rng = new Rng(options.seed ?? 1);
    this.physics = new PhysicsWorld();
    for (const box of this.level.boxes) this.addBox(box, false);
    for (const box of this.level.props) this.addBox(box, true);
    for (const box of this.level.breakables) this.addBox(box, false);
    for (const b of this.level.blockers) this.addBlocker(b.pos, b.size);
    this.player = this.addPlayer();
    for (const e of this.level.enemies) this.spawnEnemy(e.kind, e.pos[0], e.pos[1], e.pos[2], e.yaw, e.patrol);
    // One empty physics step so that queries see all colliders from tick 0.
    this.physics.step();
  }

  step(action: ActionFrame): void {
    this.events.clear();
    this.tick++;
    for (const system of SYSTEMS) system(this, action);
    this.physics.step();
    this.syncProps();
    this.keepInBounds();
    for (const e of this.world.flush()) this.physics.remove(e);
    if (this.status === 'playing' && allEnemiesDead(this)) {
      this.status = 'won';
      this.events.push({ type: 'game-over', result: 'won' });
    }
  }

  spawnEnemy(kind: string, x: number, y: number, z: number, yaw = 0, patrol: [number, number][] = []): Entity {
    const e = this.world.create();
    this.world.add(e, CTransform, transform(x, y, z, yaw));
    const state = patrol.length > 0 ? 'patrol' : 'idle';
    this.world.add(e, CEnemy, { kind, state, stateTicks: 0, velY: 0, patrol: patrol.map(([px, pz]) => [px, pz]), patrolIndex: 0 });
    this.world.add(e, CHealth, { hp: Tuning.enemy.hp, max: Tuning.enemy.hp });
    this.world.add(e, CRenderable, { kind: 'character', character: kind });
    this.physics.addCharacter(e, { x, y, z }, Tuning.enemy.radius, Tuning.enemy.height);
    return e;
  }

  teleportPlayer(x: number, y: number, z: number): void {
    const t = this.world.need(this.player, CTransform);
    t.x = x;
    t.y = y;
    t.z = z;
    this.world.need(this.player, CPlayer).velY = 0;
    this.physics.teleportCharacter(this.player, t);
    this.physics.step();
  }

  summary(): GameSummary {
    const t = this.world.need(this.player, CTransform);
    const p = this.world.need(this.player, CPlayer);
    const enemies: GameSummary['enemies'] = [];
    for (const [id, enemy] of this.world.each(CEnemy)) {
      const et = this.world.need(id, CTransform);
      enemies.push({
        id, kind: enemy.kind, state: enemy.state, hp: this.world.need(id, CHealth).hp, x: round(et.x), y: round(et.y), z: round(et.z),
      });
    }
    return {
      tick: this.tick,
      status: this.status,
      level: this.level.id,
      player: {
        x: round(t.x), y: round(t.y), z: round(t.z), yaw: round(t.yaw), pitch: round(t.pitch),
        hp: this.world.need(this.player, CHealth).hp, shurikens: p.shurikens, grounded: p.grounded, crouch: round(p.crouch),
      },
      enemies,
      projectiles: this.world.count(CProjectile),
      hash: this.hash(),
    };
  }

  /** Hash of the full simulation state. Same level + seed + actions must give the same hash. */
  hash(): string {
    return hashState({ tick: this.tick, status: this.status, rng: this.rng.state, world: this.world.snapshot() });
  }

  dispose(): void {
    this.physics.free();
  }

  private addPlayer(): Entity {
    const [x, y, z] = this.level.playerStart.pos;
    const e = this.world.create();
    this.world.add(e, CTransform, transform(x, y, z, this.level.playerStart.yaw));
    this.world.add(e, CPlayer, {
      velY: 0, grounded: false, meleeCooldown: 0, meleeHitIn: -1, throwCooldown: 0, shurikens: Tuning.player.shurikens, crouch: 0,
    });
    this.world.add(e, CHealth, { hp: Tuning.player.hp, max: Tuning.player.hp });
    this.physics.addCharacter(e, { x, y, z }, Tuning.player.radius, Tuning.player.height);
    return e;
  }

  /** Adds a box to the world. A box with `hp` is breakable. Levels use it at start; tests use it for obstacles. */
  addBox(box: LevelDef['boxes'][number], dynamic: boolean): Entity {
    const e = this.world.create();
    const [x, y, z] = box.pos;
    const [sx, sy, sz] = box.size;
    this.world.add(e, CTransform, transform(x, y, z, box.yaw ?? 0));
    this.world.add(e, CRenderable, { kind: 'box', sx, sy, sz, color: box.color, material: box.material ?? 'default' });
    this.world.add(e, CProp, { dynamic });
    if (dynamic) this.physics.addDynamicBox(e, { x, y, z }, { x: sx, y: sy, z: sz });
    else this.physics.addStaticBox(e, { x, y, z }, { x: sx, y: sy, z: sz }, box.yaw ?? 0);
    if (box.hp !== undefined) this.world.add(e, CBreakable, { hp: box.hp, size: [sx, sy, sz] });
    return e;
  }

  /** Invisible solid box. Levels use it for walls of the play area; tests use it for obstacles. */
  addBlocker(pos: [number, number, number], size: [number, number, number]): void {
    const e = this.world.create();
    this.world.add(e, CTransform, transform(pos[0], pos[1], pos[2]));
    this.world.add(e, CProp, { dynamic: false });
    this.physics.addStaticBox(e, { x: pos[0], y: pos[1], z: pos[2] }, { x: size[0], y: size[1], z: size[2] });
  }

  /** Safety net: a character outside the level bounds goes back to the player start (player) or dies (enemy). */
  private keepInBounds(): void {
    const { min, max } = this.level.bounds;
    const outside = (t: { x: number; y: number; z: number }): boolean =>
      t.x < min[0] || t.x > max[0] || t.y < min[1] || t.y > max[1] || t.z < min[2] || t.z > max[2];
    if (outside(this.world.need(this.player, CTransform))) {
      const [x, y, z] = this.level.playerStart.pos;
      this.teleportPlayer(x, y, z);
      this.events.push({ type: 'out-of-bounds', entity: this.player });
    }
    for (const [e, enemy] of this.world.each(CEnemy)) {
      if (enemy.state === 'dead' || !outside(this.world.need(e, CTransform))) continue;
      const t = this.world.need(e, CTransform);
      applyDamage(this, e, e, this.world.need(e, CHealth).hp, t);
      this.events.push({ type: 'out-of-bounds', entity: e });
    }
  }

  private syncProps(): void {
    for (const [e, prop] of this.world.each(CProp)) {
      if (!prop.dynamic || !this.physics.readPose(e, this.pose)) continue;
      const t = this.world.need(e, CTransform);
      t.x = this.pose.x;
      t.y = this.pose.y;
      t.z = this.pose.z;
      t.qx = this.pose.qx;
      t.qy = this.pose.qy;
      t.qz = this.pose.qz;
      t.qw = this.pose.qw;
    }
  }
}

const round = (v: number): number => Math.round(v * 1000) / 1000;
