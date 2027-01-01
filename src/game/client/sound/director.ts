import { Layer, TICK_DT } from '../../../engine/sim/index.ts';
import type { Entity, Vec3 } from '../../../engine/sim/index.ts';
import {
  CEnemy, CPlayer, CProjectile, CRenderable, CTransform, CVillager, enemyKind, strikeWindup,
} from '../../sim/index.ts';
import type { AttackMove, Enemy, Game, GameEvent, LevelDef, StrikeKind, Weapon } from '../../sim/index.ts';
import { enemyGear } from '../characters.ts';
import { isKick } from '../strikes.ts';
import type { SoundId } from './bank.ts';
import { WHOOSH_PEAK } from './recipes.ts';
import { groundOf } from './steps.ts';
import type { Ground } from './steps.ts';

/** One sound to play now. Without `at` and `follow` it is at the player. */
export interface Cue {
  sound: SoundId;
  at?: Vec3;
  /** The sound goes along with this thing. */
  follow?: Entity;
  /** Decibels against the plan of the sound. */
  level?: number;
  rate?: number;
  /** Seconds. */
  delay?: number;
  /** Seconds of the start of the sound that are left out. */
  skip?: number;
  /** The sound ends early when this is false. */
  while?: () => boolean;
}

/** What a weapon is made of: which sound it gives in a strike, a hit and a block. */
type Arm = 'blade' | 'staff' | 'chain' | 'hammer' | 'bow' | 'great' | 'hand';
const ARMS: Record<string, Arm> = {
  katana: 'blade', sword: 'blade', staff: 'staff', nunchaku: 'chain', hammer: 'hammer', bow: 'bow', greatsword: 'great',
};
const armOf = (kind: string): Arm => ARMS[enemyGear[kind]?.weapon ?? 'none'] ?? 'hand';

const ENEMY_SWING: Record<Arm, SoundId | undefined> = {
  blade: 'swing-blade', staff: 'swing-staff', chain: 'swing-chain', hammer: 'swing-hammer', great: 'boss-swing', hand: 'swing-hand',
  bow: undefined,
};
const ENEMY_HIT: Record<Arm, SoundId> = {
  blade: 'hit-blade', staff: 'hit-staff', chain: 'hit-chain', hammer: 'hit-hammer', great: 'hit-blade-heavy', hand: 'hit-hand',
  bow: 'hit-hand',
};
const DROPS: Partial<Record<string, SoundId>> = { katana: 'weapon-drop-steel', staff: 'weapon-drop-wood', nunchaku: 'weapon-drop-wood' };
const DRAWS: Record<Weapon, SoundId> = {
  fists: 'weapon-hands', katana: 'weapon-steel', nunchaku: 'weapon-chain', shuriken: 'weapon-steel', staff: 'weapon-wood',
};

/** Strikes of the player that are not the usual one of the weapon. */
const SWINGS: Partial<Record<StrikeKind, SoundId>> = {
  cleave: 'swing-blade-heavy', thrust: 'swing-staff-heavy', whirl: 'swing-staff-turn', spin: 'swing-chain-turn', palms: 'swing-hand-heavy',
  elbow: 'swing-hand-heavy', uppercut: 'swing-hand-heavy', sweep: 'swing-sweep', back: 'swing-kick-turn', roundhouse: 'swing-kick-turn',
  crescent: 'swing-kick-turn', flying: 'swing-kick-turn',
};
const PLAIN_SWING: Record<Weapon, SoundId> = {
  fists: 'swing-hand', katana: 'swing-blade', nunchaku: 'swing-chain', staff: 'swing-staff', shuriken: 'swing-hand',
};
/** A strike out of a run or down from a jump has more weight. */
const HEAVY_SWING: Partial<Record<Weapon, SoundId>> = { katana: 'swing-blade-heavy', staff: 'swing-staff-heavy', nunchaku: 'swing-chain' };

const HEAVY = new Set<StrikeKind>(['dash', 'plunge']);

export function swingSound(strike: StrikeKind, weapon: Weapon): SoundId {
  return SWINGS[strike] ?? (isKick(strike) ? 'swing-kick' : (HEAVY.has(strike) ? HEAVY_SWING[weapon] : undefined) ?? PLAIN_SWING[weapon]);
}

/** Sound of a strike of the player on a body. */
export function hitSound(strike: StrikeKind, weapon: Weapon): SoundId {
  if (strike === 'sweep') return 'hit-sweep';
  if (isKick(strike)) return 'hit-foot';
  switch (weapon) {
    case 'katana': return strike === 'katana' ? 'hit-blade' : 'hit-blade-heavy';
    case 'staff': return 'hit-staff';
    case 'nunchaku': return 'hit-chain';
    default: return strike === 'palms' || strike === 'elbow' || strike === 'uppercut' ? 'hit-hand-heavy' : 'hit-hand';
  }
}

/** Two things that meet in a block: steel on steel rings, else the softer one gives the sound. */
export function blockSound(mine: Weapon, other: Arm): SoundId {
  if (mine === 'fists' || mine === 'shuriken' || other === 'hand') return 'block-arms';
  const steel = other === 'blade' || other === 'great';
  if (mine === 'katana' && steel) return 'block-steel';
  return mine === 'nunchaku' || other === 'chain' ? 'block-chain' : 'block-wood';
}

const SOFT = new Set<Ground>(['earth', 'sand']);

/** Sound of a strike or a star on a dead thing. */
export function impactSound(by: 'blade' | 'point' | 'blunt', material: string | undefined): SoundId {
  if (material === 'glass' || material === 'vase') return 'strike-glass';
  const ground = groundOf(material);
  if (SOFT.has(ground) || ground === 'water') return 'strike-soft';
  if (by === 'blunt') return ground === 'wood' ? 'strike-blunt' : 'strike-blunt-stone';
  return ground === 'wood' ? 'strike-wood' : 'strike-stone';
}

/** The wind-up of the blow on the ground without rage: the warning is as long as this. */
const WARNING_TICKS = 58;
/** The death clip of the boss, and the fall of the camera of the dead player: time until the body is down (seconds). */
const BOSS_FALLS = 1.15;
const PLAYER_FALLS = 0.6;
/** A weapon from a dead hand needs this time to the ground. */
const WEAPON_FALLS = 0.4;
/** A landing is heard from this speed downward (metres per second). */
const LANDING_SPEED = 2;
const WET = 0.5;
const DOWN: Vec3 = { x: 0, y: -1, z: 0 };

/** Thin decoration that a person walks on. */
interface Cover { x: number; z: number; hx: number; hz: number; top: number; round: boolean; sin: number; cos: number; material: string }
/** Decoration up to this height is a floor; a foot this near to its top stands on it (metres). */
const COVER_HEIGHT = 0.12;
const COVER_GAP = 0.2;

/** The highest one first. */
function coversOf(level: LevelDef): Cover[] {
  return level.decor.flatMap(({ shape, pos: [x, y, z], size: [sx, sy, sz], material, yaw = 0, pitch, roll }): Cover[] => {
    if (!material || sy > COVER_HEIGHT || sx * sz < 1 || pitch || roll || (shape !== 'box' && shape !== 'cylinder')) return [];
    const turn = { sin: Math.sin(yaw), cos: Math.cos(yaw) };
    return [{ x, z, hx: sx / 2, hz: sz / 2, top: y + sy / 2, round: shape === 'cylinder', ...turn, material }];
  }).sort((a, b) => b.top - a.top);
}

/**
 * Turns the facts of the game into sounds. It reads the simulation and gives cues; it plays nothing. Call `event` for each event of a
 * tick and then `tick`.
 */
export class SoundDirector {
  private readonly game: Game;
  private readonly cue: (cue: Cue) => void;
  private owned: readonly Weapon[];
  private weapon: Weapon;
  private readonly covers: Cover[];
  private grounded = true;
  private fallSpeed = 0;
  /** Enemies whose whoosh of this attack is out. */
  private readonly swung = new Set<Entity>();

  constructor(game: Game, cue: (cue: Cue) => void) {
    this.game = game;
    this.cue = cue;
    const player = game.world.need(game.player, CPlayer);
    this.owned = [...player.weapons];
    this.weapon = player.weapon;
    this.covers = coversOf(game.level);
  }

  private place(entity: Entity, up = 1.1): Vec3 | undefined {
    const t = this.game.world.get(entity, CTransform);
    return t && { x: t.x, y: t.y + up, z: t.z };
  }

  private armOfEntity(entity: Entity): Arm {
    const enemy = this.game.world.get(entity, CEnemy);
    return enemy ? armOf(enemy.kind) : 'hand';
  }

  private isBoss(entity: Entity): boolean {
    const enemy = this.game.world.get(entity, CEnemy);
    return enemy !== undefined && enemyKind(enemy.kind).boss !== undefined;
  }

  event(event: GameEvent): void {
    const { game, cue } = this;
    const player = game.world.need(game.player, CPlayer);
    switch (event.type) {
      case 'melee-swing': {
        // The loudest moment of the whoosh is the moment of the hit.
        // This tick is the first one of the wind-up. A fast strike has less time than the whoosh needs: its start is left out.
        const wait = (strikeWindup(event.strike, event.weapon) - 1) * TICK_DT - WHOOSH_PEAK;
        cue({ sound: swingSound(event.strike, event.weapon), delay: Math.max(0, wait), skip: Math.max(0, -wait) });
        break;
      }
      case 'shuriken-thrown':
        cue({ sound: 'star-throw' });
        this.fly('star-fly', event.projectile);
        break;
      case 'arrow-shot':
        cue({ sound: 'bow-shot', at: this.place(event.entity, 1.4) });
        this.fly('arrow-fly', event.projectile);
        break;
      case 'damage':
        // A guard has its own sound.
        if (event.blocked) break;
        if (event.target === game.player) {
          // The wave of the blow on the ground has the sound of the blow.
          if (event.source !== game.player && (event.thrown || !this.moveOf(event.source)?.ground)) {
            cue({ sound: event.thrown ? 'hit-arrow' : ENEMY_HIT[this.armOfEntity(event.source)] });
          }
          cue({ sound: 'player-hurt' });
        } else if (event.source === game.player) {
          cue({ sound: event.thrown ? 'hit-star' : hitSound(player.strike, player.strikeWeapon), at: event.point });
          if (this.isBoss(event.target)) cue({ sound: 'boss-hit', at: event.point });
        }
        break;
      case 'blocked':
        if (event.act === 'dodge' || event.act === 'duck') cue({ sound: 'dodge', at: event.point });
        else {
          const sound = isKick(player.strike) ? 'block-arms' : blockSound(player.strikeWeapon, this.armOfEntity(event.entity));
          cue({ sound, at: event.point });
        }
        break;
      case 'player-blocked': {
        const arm = this.armOfEntity(event.source);
        cue({ sound: blockSound(event.weapon, arm === 'bow' ? 'staff' : arm), level: event.parry ? -4 : 0 });
        if (event.parry) cue({ sound: 'parry' });
        break;
      }
      case 'died':
        if (this.isBoss(event.entity)) cue({ sound: 'boss-fall', at: this.place(event.entity, 0.3), delay: BOSS_FALLS });
        break;
      case 'impact':
        cue({ sound: impactSound(event.by, event.material), at: event.point });
        break;
      case 'prop-hit': {
        const vase = event.material === 'vase';
        // A large thing sounds deeper than a stool.
        const rate = Math.min(1.25, Math.max(0.8, 1.05 / Math.max(...event.size) ** 0.35));
        if (event.broken) cue({ sound: vase ? 'vase-break' : 'wood-break', at: event.centre, rate });
        else cue({ sound: vase ? 'strike-glass' : event.by === 'blade' ? 'wood-cut' : 'wood-hit', at: event.point, rate });
        break;
      }
      case 'pickup-dropped': {
        const sound = DROPS[event.kind];
        if (sound) cue({ sound, at: this.place(event.entity, 0), delay: WEAPON_FALLS });
        break;
      }
      case 'pickup-taken':
        this.take(event.kind, player.weapons);
        break;
      case 'score':
        if (event.reason === 'kill') cue({ sound: 'points-won', delay: 0.2 });
        else cue({ sound: 'points-lost' });
        break;
      case 'stealth':
        cue({ sound: event.state === 'on' ? 'stealth-on' : event.state === 'off' ? 'stealth-off' : 'stealth-ready' });
        break;
      case 'slam':
        cue({ sound: 'boss-slam', at: event.point });
        break;
      case 'rage':
        cue({ sound: 'boss-rage', at: this.place(event.entity) });
        break;
      case 'enemy-state': {
        const enemy = game.world.get(event.entity, CEnemy);
        if (enemy && event.state === 'windup') this.windup(event.entity, enemy);
        if (event.state === 'rise') cue({ sound: 'get-up', at: this.place(event.entity, 0.4), delay: 0.25 });
        break;
      }
      case 'jumped':
        cue({ sound: 'jump' });
        break;
      case 'exit-open':
        cue({ sound: 'door-open', at: event.centre });
        break;
      case 'game-over':
        if (event.result === 'dead') {
          cue({ sound: 'death', delay: 0.25 });
          cue({ sound: 'body-fall', delay: PLAYER_FALLS });
        } else cue({ sound: game.level.exit?.next === undefined ? 'victory' : 'level-clear' });
        break;
      // The view shows nothing for these, or another event has the sound.
      case 'villager-state':
      case 'out-of-bounds':
        break;
    }
  }

  /** What has no event: whooshes of the enemies just before their hit, the change of the weapon, the landing. */
  tick(): void {
    const { game, cue } = this;
    for (const [entity, enemy] of game.world.each(CEnemy)) {
      if (enemy.state !== 'windup') {
        this.swung.delete(entity);
        continue;
      }
      const sound = ENEMY_SWING[armOf(enemy.kind)];
      const left = this.windupTicks(enemy) - enemy.stateTicks;
      // The rage of the boss makes the time shorter in the middle of a wind-up, so a fixed tick could be left out.
      if (!sound || left > Math.round(WHOOSH_PEAK / TICK_DT) || this.swung.has(entity)) continue;
      this.swung.add(entity);
      cue({ sound, at: this.place(entity, 1.2) });
    }
    const player = game.world.need(game.player, CPlayer);
    if (player.weapon !== this.weapon) {
      this.weapon = player.weapon;
      cue({ sound: DRAWS[player.weapon] });
    }
    if (player.grounded && !this.grounded && this.fallSpeed > LANDING_SPEED) {
      // 5 m/s is the landing after a jump on the spot.
      const level = Math.min(4, (this.fallSpeed - 5) * 1.2);
      cue({ sound: 'land-hard', level });
      this.step(game.player, undefined, level + 5);
    }
    this.grounded = player.grounded;
    this.fallSpeed = -player.velY;
  }

  /** A foot of a person is on the ground. `at` is the foot; without it, it is the place of the person. `level` in decibels. */
  step(entity: Entity, at = this.place(entity, 0), level = 0): void {
    if (!at) return;
    const own = entity === this.game.player;
    const where = own ? undefined : at;
    if (this.isBoss(entity)) {
      this.cue({ sound: 'boss-step', at: where, level });
      return;
    }
    const ground = this.groundAt(at);
    // An enemy that comes from behind must be heard: its steps are louder than the own ones.
    const loud = level + (own ? 0 : this.game.world.has(entity, CVillager) ? 1 : 4);
    this.cue({ sound: `step-${ground}`, at: where, level: loud });
    const { environment } = this.game.level;
    if (environment.wetness > WET && ground === 'stone') this.cue({ sound: 'step-water', at: where, level: loud - 7 });
    if (environment.petals && ground === 'earth') this.cue({ sound: 'step-leaves', at: where, level: loud - 3 });
  }

  /** A body without muscles comes to the ground. */
  bodyLands(at: Vec3): void {
    this.cue({ sound: 'body-fall', at });
  }

  /** A piece of a broken thing hits the ground with this speed (metres per second). */
  pieceLands(at: Vec3, speed: number, kind: 'small' | 'board' | 'iron', size: number): void {
    const sound = kind === 'iron' ? 'piece-iron' : kind === 'board' ? 'piece-board' : 'piece-wood';
    const rate = Math.min(1.5, Math.max(0.75, 0.9 * (0.5 / Math.max(size, 0.1)) ** 0.3));
    this.cue({ sound, at, level: Math.min(3, (speed - 3) * 3), rate });
  }

  groundAt({ x, y, z }: Vec3): Ground {
    const hit = this.game.physics.raycast({ x, y: y + 0.5, z }, DOWN, 1.5, undefined, Layer.World);
    const look = hit && this.game.world.get(hit.entity, CRenderable);
    // Paving and paths can be thin decoration on the solid ground.
    const cover = this.covers.find((c) => Math.abs(c.top - y) < COVER_GAP && (c.round
      ? ((x - c.x) / c.hx) ** 2 + ((z - c.z) / c.hz) ** 2 < 1
      : Math.abs(c.cos * (x - c.x) - c.sin * (z - c.z)) < c.hx && Math.abs(c.sin * (x - c.x) + c.cos * (z - c.z)) < c.hz));
    return groundOf(cover?.material ?? (look?.kind === 'box' ? look.material : undefined));
  }

  private take(kind: string, weapons: readonly Weapon[]): void {
    const fresh = weapons.find((w) => !this.owned.includes(w));
    this.owned = [...weapons];
    if (kind === 'health' || kind === 'potion') {
      if (kind === 'potion') this.cue({ sound: 'take-potion' });
      this.cue({ sound: 'heal', delay: kind === 'potion' ? 0.25 : 0 });
      return;
    }
    this.cue({ sound: kind === 'shurikens' ? 'take-stars' : 'take-weapon' });
    if (fresh) this.cue({ sound: 'new-weapon', delay: 0.15 });
  }

  /** A star or an arrow sounds until it hits. */
  private fly(sound: SoundId, projectile: Entity): void {
    const { world } = this.game;
    const flies = (): boolean => world.get(projectile, CProjectile)?.stuck === false;
    this.cue({ sound, follow: projectile, at: this.place(projectile, 0), while: flies });
  }

  private moveOf(entity: Entity): AttackMove | undefined {
    const enemy = this.game.world.get(entity, CEnemy);
    return enemy && enemyKind(enemy.kind).moves?.[enemy.move];
  }

  /** Ticks from the start of an attack to its hit. */
  private windupTicks(enemy: Enemy): number {
    const kind = enemyKind(enemy.kind);
    const time = enemy.raged ? (kind.rage?.time ?? 1) : 1;
    return Math.round((kind.moves?.[enemy.move]?.windup ?? kind.windup) * time);
  }

  private windup(entity: Entity, enemy: Enemy): void {
    const at = this.place(entity, 1.3);
    const move = enemyKind(enemy.kind).moves?.[enemy.move];
    // No block stops this one: its warning is like no other sound, and it ends with the blow.
    if (move?.ground) {
      const rate = WARNING_TICKS / this.windupTicks(enemy);
      this.cue({ sound: 'boss-warning', at, rate, while: () => enemy.state === 'windup' });
    } else if (move?.lunge) this.cue({ sound: 'boss-charge', at });
    else if (armOf(enemy.kind) === 'bow') this.cue({ sound: 'bow-draw', at });
  }
}
