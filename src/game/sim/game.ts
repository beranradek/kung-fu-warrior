import { EventBuffer, hashState, initPhysics, PhysicsWorld, Rng, World } from '../../engine/sim/index.ts';
import type { BodyPose, Entity } from '../../engine/sim/index.ts';
import { WEAPONS } from './actions.ts';
import type { ActionFrame, Weapon } from './actions.ts';
import {
  CBreakable, CEnemy, CHealth, CPickup, CPlayer, CProjectile, CProp, CRenderable, CStairs, CTransform, CVillager, transform,
} from './components.ts';
import type { GameContext, GameStatus, System } from './context.ts';
import type { GameEvent } from './events.ts';
import type { BlockerDef, EnemyPlaceDef, LevelDef, StairsDef } from './level.ts';
import { placeScatter } from './levels/scatter.ts';
import { stairsColliders, stairsShape } from './stairs.ts';
import { applyDamage } from './systems/damage.ts';
import { blockSystem } from './systems/block.ts';
import { allEnemiesDead, enemySystem } from './systems/enemy.ts';
import { createPickup, pickupSystem } from './systems/pickup.ts';
import { meleeSystem, playerMoveSystem, projectileSystem, throwSystem } from './systems/player.ts';
import { stealthSystem } from './systems/stealth.ts';
import { villagerSystem } from './systems/villager.ts';
import { enemyKind, Tuning } from './tuning.ts';

export interface GameOptions {
  level: LevelDef;
  seed?: number;
  /** State that the player brings from the level before. */
  player?: { hp?: number; shurikens?: number; weapons?: readonly Weapon[]; score?: number; stealthCooldown?: number };
}

/** Short, serialisable summary for the HUD, the CLI and tests. */
export type GameOverview = Omit<GameSummary, 'hash'>;

export interface GameSummary {
  tick: number;
  status: GameStatus;
  level: string;
  /** True when the door to the next level is open. */
  exitOpen: boolean;
  player: { x: number; y: number; z: number; yaw: number; pitch: number; hp: number; shurikens: number; grounded: boolean; crouch: number;
    weapon: Weapon; weapons: Weapon[]; block: number; score: number;
    /** Ticks that the player stays hidden, and ticks until the player can hide again. */
    stealth: number; stealthCooldown: number;
  };
  /** The boss of the level, from the moment when it knows the player. */
  boss?: { name: string; hp: number; max: number };
  villagers: { id: Entity; kind: string; state: string; hp: number; x: number; y: number; z: number }[];
  enemies: { id: Entity; kind: string; state: string; hp: number; x: number; y: number; z: number }[];
  /** Things on the ground that the player can take. */
  pickups: { kind: string; x: number; y: number; z: number }[];
  projectiles: number;
  hash: string;
}

const SCATTER_STREAM = 11;

const SYSTEMS: readonly System[] = [
  stealthSystem, blockSystem, playerMoveSystem, meleeSystem, throwSystem, enemySystem, projectileSystem, villagerSystem, pickupSystem,
];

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
  /** True after all enemies are dead in a level with an exit: the door is gone, the player can leave. */
  exitOpen = false;
  private exitDoor: Entity | undefined;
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
    // An own row of random numbers: the fights do not depend on the number of these things.
    for (const box of placeScatter(this.level, this.rng.fork(SCATTER_STREAM))) this.addBox(box, true);
    for (const b of this.level.blockers) this.addBlocker(b.pos, b.size, b);
    for (const s of this.level.stairs ?? []) this.addStairs(s);
    if (this.level.exit) this.exitDoor = this.addBox(this.level.exit.door, false);
    this.player = this.addPlayer(options.player);
    for (const e of this.level.enemies) this.spawnEnemy(e.kind, e.pos[0], e.pos[1], e.pos[2], e.yaw, e.patrol, e);
    for (const v of this.level.villagers ?? []) this.spawnVillager(v.kind, v.pos[0], v.pos[1], v.pos[2], v.yaw, v.patrol);
    for (const p of this.level.pickups ?? []) createPickup(this, p.kind, p.pos[0], p.pos[1], p.pos[2]);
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
    if (this.status !== 'playing') return;
    const exit = this.level.exit;
    // A level with an exit and without enemies is open from the start.
    const clear = allEnemiesDead(this) || (exit !== undefined && this.level.enemies.length === 0 && this.tick === 1);
    if (!this.exitOpen && clear) {
      if (!exit) return this.win();
      this.exitOpen = true;
      const [x, y, z] = exit.door.pos;
      this.events.push({ type: 'exit-open', centre: { x, y, z }, size: exit.door.size });
      if (this.exitDoor !== undefined) this.world.destroy(this.exitDoor);
    }
    if (this.exitOpen && exit) {
      const t = this.world.need(this.player, CTransform);
      const inside = [t.x, t.y + 0.9, t.z].every((v, i) => Math.abs(v - exit.zone.pos[i]!) <= exit.zone.size[i]! / 2);
      if (inside) this.win();
    }
  }

  private win(): void {
    this.status = 'won';
    this.events.push({ type: 'game-over', result: 'won' });
  }

  spawnEnemy(
    kind: string, x: number, y: number, z: number, yaw = 0, patrol: [number, number][] = [],
    { drop, waits }: Pick<EnemyPlaceDef, 'drop' | 'waits'> = {},
  ): Entity {
    const e = this.world.create();
    this.world.add(e, CTransform, transform(x, y, z, yaw));
    const state = patrol.length > 0 ? 'patrol' : 'idle';
    const def = enemyKind(kind);
    this.world.add(e, CEnemy, {
      kind, state, stateTicks: 0, velY: 0, grounded: false, patrol: patrol.map(([px, pz]) => [px, pz]), patrolIndex: 0, knockX: 0,
      knockZ: 0, attacks: 0, hits: 0, threats: 0, guard: 0, guards: 0, move: 0, raged: false, lastX: x, lastZ: z,
      around: 0, tries: 0, steady: 0,
      ...(drop && { drop }), ...(waits !== undefined && { waits }),
    });
    this.world.add(e, CHealth, { hp: def.hp, max: def.hp });
    this.world.add(e, CRenderable, { kind: 'character', character: kind });
    this.physics.addCharacter(e, { x, y, z }, def.radius, def.height);
    return e;
  }

  spawnVillager(kind: string, x: number, y: number, z: number, yaw = 0, patrol: [number, number][] = []): Entity {
    const e = this.world.create();
    const cfg = Tuning.villager;
    this.world.add(e, CTransform, transform(x, y, z, yaw));
    this.world.add(e, CVillager, {
      kind, state: 'idle', stateTicks: 0, velY: 0, grounded: false, patrol: patrol.map(([px, pz]) => [px, pz]), patrolIndex: 0,
      knockX: 0, knockZ: 0, stuck: 0,
    });
    this.world.add(e, CHealth, { hp: cfg.hp, max: cfg.hp });
    this.world.add(e, CRenderable, { kind: 'character', character: kind });
    this.physics.addCharacter(e, { x, y, z }, cfg.radius, cfg.height);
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

  /** State for tests and tools, with the hash. */
  summary(): GameSummary {
    return { ...this.overview(), hash: this.hash() };
  }

  /** State for the HUD in each frame: the hash is left out, because it reads the whole world. */
  overview(): GameOverview {
    const t = this.world.need(this.player, CTransform);
    const p = this.world.need(this.player, CPlayer);
    const enemies: GameSummary['enemies'] = [];
    let boss: GameSummary['boss'];
    for (const [id, enemy] of this.world.each(CEnemy)) {
      const name = enemyKind(enemy.kind).boss;
      const awake = enemy.state !== 'idle' && enemy.state !== 'patrol' && enemy.state !== 'dead';
      if (name !== undefined && (awake || enemy.hits > 0) && enemy.state !== 'dead') {
        const health = this.world.need(id, CHealth);
        boss = { name, hp: health.hp, max: health.max };
      }
      const et = this.world.need(id, CTransform);
      enemies.push({
        id, kind: enemy.kind, state: enemy.state, hp: this.world.need(id, CHealth).hp, x: round(et.x), y: round(et.y), z: round(et.z),
      });
    }
    const villagers: GameSummary['villagers'] = [];
    for (const [id, v] of this.world.each(CVillager)) {
      const vt = this.world.need(id, CTransform);
      villagers.push({
        id, kind: v.kind, state: v.state, hp: this.world.need(id, CHealth).hp, x: round(vt.x), y: round(vt.y), z: round(vt.z),
      });
    }
    const pickups: GameSummary['pickups'] = [];
    for (const [id, pickup] of this.world.each(CPickup)) {
      const pt = this.world.need(id, CTransform);
      pickups.push({ kind: pickup.kind, x: round(pt.x), y: round(pt.y), z: round(pt.z) });
    }
    return {
      tick: this.tick,
      status: this.status,
      level: this.level.id,
      exitOpen: this.exitOpen,
      player: {
        x: round(t.x), y: round(t.y), z: round(t.z), yaw: round(t.yaw), pitch: round(t.pitch),
        hp: this.world.need(this.player, CHealth).hp, shurikens: p.shurikens, grounded: p.grounded, crouch: round(p.crouch),
        weapon: p.weapon, weapons: [...p.weapons], block: p.block, score: p.score, stealth: p.stealth, stealthCooldown: p.stealthCooldown,
      },
      boss,
      villagers,
      enemies,
      pickups,
      projectiles: this.world.count(CProjectile),
    };
  }

  /** Hash of the full simulation state. Same level + seed + actions must give the same hash. */
  hash(): string {
    return hashState({ tick: this.tick, status: this.status, exitOpen: this.exitOpen, rng: this.rng.state, world: this.world.snapshot() });
  }

  dispose(): void {
    this.physics.free();
  }

  private addPlayer(carried: GameOptions['player'] = {}): Entity {
    const [x, y, z] = this.level.playerStart.pos;
    const e = this.world.create();
    // Bare hands are always there. Without a list: what a player has who comes from the level before.
    const has = carried.weapons ?? this.level.weapons ?? WEAPONS;
    const weapons = WEAPONS.filter((w) => w === 'fists' || has.includes(w));
    const weapon = weapons.includes('katana') ? 'katana' : 'fists';
    this.world.add(e, CTransform, transform(x, y, z, this.level.playerStart.yaw));
    this.world.add(e, CPlayer, {
      velY: 0, grounded: false, meleeCooldown: 0, meleeHitIn: -1, throwCooldown: 0, crouch: 0,
      shurikens: carried.shurikens ?? (weapons.includes('shuriken') ? Tuning.player.shurikens : 0), weapons,
      strike: 'katana', strikeWeapon: 'katana', block: 0, parryRest: 0, air: 0, run: 0,
      weapon, combo: 0, comboTicks: 10000, kicks: 0,
      score: carried.score ?? 0, stealth: 0, stealthCooldown: carried.stealthCooldown ?? 0,
    });
    this.world.add(e, CHealth, { hp: Math.min(Tuning.player.hp, carried.hp ?? Tuning.player.hp), max: Tuning.player.hp });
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
    if (dynamic) this.physics.addDynamicBox(e, { x, y, z }, { x: sx, y: sy, z: sz }, box.yaw);
    else this.physics.addStaticBox(e, { x, y, z }, { x: sx, y: sy, z: sz }, box.yaw ?? 0, box.pitch ?? 0);
    if (box.hp !== undefined) {
      this.world.add(e, CBreakable, { hp: box.hp, maxHp: box.hp, size: [sx, sy, sz], ...(box.drop && { drop: { ...box.drop } }) });
    }
    return e;
  }

  /** Invisible solid box. Levels use it for walls of the play area; tests use it for obstacles. */
  addBlocker(pos: [number, number, number], size: [number, number, number], turn: Pick<BlockerDef, 'yaw' | 'pitch'> = {}): Entity {
    const e = this.world.create();
    this.world.add(e, CTransform, transform(pos[0], pos[1], pos[2]));
    this.world.add(e, CProp, { dynamic: false });
    this.physics.addStaticBox(e, { x: pos[0], y: pos[1], z: pos[2] }, { x: size[0], y: size[1], z: size[2] }, turn.yaw, turn.pitch);
    return e;
  }

  /** A flight of stairs: a slope collider that knows its steps, and a flat cap at the top. The view draws the steps. */
  addStairs(def: StairsDef): void {
    const shape = stairsShape(def);
    const { slope, cap } = stairsColliders(shape);
    this.world.add(this.addBlocker(slope.pos, slope.size, slope), CStairs, shape);
    this.addBlocker(cap.pos, cap.size, cap);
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
    for (const [e, villager] of this.world.each(CVillager)) {
      if (villager.state === 'dead' || !outside(this.world.need(e, CTransform))) continue;
      applyDamage(this, e, e, Tuning.villager.hp, this.world.need(e, CTransform));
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
