import { describe, expect, it } from 'vitest';
import { idleAction } from './actions.ts';
import type { ActionFrame } from './actions.ts';
import { CEnemy, CHealth, CPlayer, CProjectile, CTransform } from './components.ts';
import type { StrikeKind } from './components.ts';
import { Game } from './game.ts';
import { arena } from './levels/index.ts';
import { EnemyKinds, Tuning } from './tuning.ts';

const fists = (extra: Partial<ActionFrame> = {}): ActionFrame => ({ ...idleAction(), weapon: 'fists', ...extra });

/** Runs the game and returns the strikes that started. */
function strikes(game: Game, ticks: number, action: (tick: number) => ActionFrame): StrikeKind[] {
  const out: StrikeKind[] = [];
  for (let i = 0; i < ticks; i++) {
    game.step(action(i));
    for (const e of game.events.all) if (e.type === 'melee-swing') out.push(e.strike);
  }
  return out;
}

describe('Unarmed combat', () => {
  it('makes two rows of hand strikes in turn, with the elbow and the uppercut at their ends', async () => {
    const game = await Game.create({ level: arena });
    const row = strikes(game, (13 * 3 + 32) * 2 + 1, () => fists({ attack: true }));
    expect(row).toEqual(['jab', 'cross', 'palms', 'elbow', 'backfist', 'cross', 'hook', 'uppercut', 'jab']);
  });

  it('starts the row again after a pause', async () => {
    const game = await Game.create({ level: arena });
    expect(strikes(game, 20, () => fists({ attack: true }))).toEqual(['jab', 'cross']);
    strikes(game, Tuning.fists.comboTicks + 20, () => fists());
    expect(strikes(game, 2, () => fists({ attack: true }))).toEqual(['jab']);
  });

  it('uses the katana when the weapon is the katana', async () => {
    const game = await Game.create({ level: arena });
    expect(strikes(game, 2, () => ({ ...idleAction(), attack: true }))).toEqual(['katana']);
    expect(game.summary().player.weapon).toBe('katana');
  });

  it('makes fast nunchaku strikes in a row that ends with a spin', async () => {
    const game = await Game.create({ level: arena });
    const n = Tuning.nunchaku;
    const row = strikes(game, n.cooldown * 3 + n.finisherCooldown + 3, () => ({ ...idleAction(), weapon: 'nunchaku', attack: true }));
    expect(row).toEqual(['nunchaku', 'nunchaku', 'nunchaku', 'spin', 'nunchaku']);
    expect(n.cooldown).toBeLessThan(Tuning.katana.cooldown);
    expect(n.damage).toBeLessThan(Tuning.katana.damage);
  });

  it('hits an enemy behind the player only with the spin of the nunchaku', async () => {
    const game = await Game.create({ level: arena });
    const n = Tuning.nunchaku;
    const back = game.spawnEnemy('brute', 0, 0, 9.6);
    const hp = (): number => game.world.need(back, CHealth).hp;
    const full = hp();
    strikes(game, n.cooldown * 3, () => ({ ...idleAction(), weapon: 'nunchaku', attack: true }));
    expect(hp()).toBe(full);
    strikes(game, n.finisherWindup + 1, () => ({ ...idleAction(), weapon: 'nunchaku', attack: true }));
    expect(hp()).toBe(full - n.finisherDamage);
  });

  it('throws a shuriken with the attack only when the stars are the weapon', async () => {
    const game = await Game.create({ level: arena });
    const stars = (): number => game.summary().player.shurikens;
    const before = stars();
    expect(strikes(game, 3, () => ({ ...idleAction(), weapon: 'shuriken', attack: true }))).toEqual([]);
    expect(stars()).toBe(before - 1);
    expect([...game.world.each(CProjectile)].length).toBe(1);
    strikes(game, 40, () => ({ ...idleAction(), weapon: 'katana', attack: true }));
    expect(stars()).toBe(before - 1);
    // A kick is possible with the stars in the hand.
    expect(strikes(game, 40, () => ({ ...idleAction(), weapon: 'shuriken', kick: true }))[0]).toBe('front');
  });

  it('starts a new row of strikes after a change of the weapon', async () => {
    const game = await Game.create({ level: arena });
    strikes(game, 20, () => fists({ attack: true }));
    expect(strikes(game, 40, (i) => ({ ...idleAction(), weapon: 'nunchaku', attack: i > 30 }))).toEqual(['nunchaku']);
    expect(strikes(game, 12, (i) => fists({ attack: i > 2 }))).toEqual(['jab']);
  });

  it('damages with each hand strike and pushes the enemy away with the elbow', async () => {
    const game = await Game.create({ level: arena });
    const enemy = game.spawnEnemy('guard', 0, 0, 6.7);
    // Three strikes: 3 x 18 damage, a small push from the palms only.
    strikes(game, 13 * 3, () => fists({ attack: true }));
    expect(game.world.need(enemy, CHealth).hp).toBe(100 - 3 * Tuning.fists.damage);
    const before = game.world.need(enemy, CTransform).z;
    strikes(game, 30, () => fists({ attack: true }));
    expect(game.world.need(enemy, CHealth).hp).toBe(100 - 3 * Tuning.fists.damage - Tuning.fists.finisherDamage);
    expect(game.world.need(enemy, CTransform).z).toBeLessThan(before - 0.5);
  });

  it('makes six different kicks in turn, with the katana in the hand also', async () => {
    const game = await Game.create({ level: arena });
    const row = strikes(game, Tuning.kick.cooldown * 6 + 1, () => ({ ...idleAction(), kick: true }));
    expect(row).toEqual(['front', 'roundhouse', 'side', 'crescent', 'axe', 'back', 'front']);
  });

  it('makes a sweep from a crouch and a flying kick in the air', async () => {
    const game = await Game.create({ level: arena });
    strikes(game, 12, () => idleAction());
    strikes(game, 12, () => ({ ...idleAction(), crouch: true }));
    expect(strikes(game, 1, () => ({ ...idleAction(), crouch: true, kick: true }))).toEqual(['sweep']);
    // No jump before the sweep is over.
    strikes(game, 40, () => ({ ...idleAction(), jump: true }));
    expect(game.world.need(game.player, CPlayer).grounded).toBe(true);
    strikes(game, Tuning.sweep.cooldown + Tuning.sweep.missTicks - 40, () => idleAction());
    game.step({ ...idleAction(), jump: true });
    strikes(game, 5, () => idleAction());
    expect(strikes(game, 1, () => ({ ...idleAction(), kick: true }))).toEqual(['flying']);
  });

  it('hits harder with a flying kick than with a front kick', async () => {
    const damage = async (jump: boolean): Promise<number> => {
      const game = await Game.create({ level: arena });
      const enemy = game.spawnEnemy('brute', 0, 0, 6.2);
      strikes(game, 12, () => idleAction());
      if (jump) game.step({ ...idleAction(), jump: true });
      game.step({ ...idleAction(), kick: true });
      strikes(game, Tuning.kick.windup + 2, () => idleAction());
      return EnemyKinds.brute!.hp - game.world.need(enemy, CHealth).hp;
    };
    expect(await damage(false)).toBe(Tuning.kick.damage);
    expect(await damage(true)).toBe(Tuning.kick.damage * Tuning.kick.flyingFactor);
  });
});

describe('Enemy kinds', () => {
  it('gives each kind its own health', async () => {
    const game = await Game.create({ level: arena });
    for (const [kind, def] of Object.entries(EnemyKinds)) {
      const e = game.spawnEnemy(kind, 20, 0, -20);
      expect(game.world.need(e, CHealth).max).toBe(def.hp);
    }
  });

  it('makes the ninja reach the player before the guard', async () => {
    const reach = async (kind: string): Promise<number> => {
      const game = await Game.create({ level: arena });
      const e = game.spawnEnemy(kind, 0, 0, -6);
      for (let i = 0; i < 600; i++) {
        game.step(idleAction());
        if (game.world.need(e, CEnemy).state === 'windup') return i;
      }
      return Infinity;
    };
    expect(await reach('ninja')).toBeLessThan((await reach('guard')) - 30);
  });

  it('lets the brawler hit more often than the guard, each time with less damage', async () => {
    const attacks = async (kind: string): Promise<number> => {
      const game = await Game.create({ level: arena });
      const e = game.spawnEnemy(kind, 0, 0, 6.6);
      for (let i = 0; i < 240; i++) game.step(idleAction());
      return game.world.need(e, CEnemy).attacks;
    };
    expect(await attacks('brawler')).toBeGreaterThan((await attacks('guard')) + 1);
    expect(EnemyKinds.brawler!.damage).toBeLessThan(EnemyKinds.guard!.damage);
  });

  it('does not stop the brute with a hand strike, but stops it with the katana', async () => {
    const stateAfter = async (weapon: 'katana' | 'fists'): Promise<string[]> => {
      const game = await Game.create({ level: arena });
      game.spawnEnemy('brute', 0, 0, 6.4);
      const states: string[] = [];
      for (let i = 0; i < 12; i++) {
        game.step({ ...idleAction(), weapon, attack: true });
        for (const e of game.events.all) if (e.type === 'enemy-state') states.push(e.state);
      }
      return states;
    };
    expect(await stateAfter('fists')).not.toContain('stagger');
    expect(await stateAfter('katana')).toContain('stagger');
  });

  it('lets the archer shoot arrows that hurt the player from far away', async () => {
    const game = await Game.create({ level: arena });
    const archer = game.spawnEnemy('archer', 0, 0, -4);
    let shots = 0;
    for (let i = 0; i < 60 * 6; i++) {
      game.step(idleAction());
      for (const e of game.events.all) if (e.type === 'arrow-shot') shots++;
    }
    expect(shots).toBeGreaterThan(0);
    expect(game.summary().player.hp).toBeLessThan(100);
    // The archer keeps its distance: it does not come into the range of a staff.
    const t = game.world.need(archer, CTransform);
    expect(Math.hypot(t.x, t.z - 8)).toBeGreaterThan(8);
  });

  it('does not hurt an enemy with the arrow of another enemy', async () => {
    const game = await Game.create({ level: arena });
    game.spawnEnemy('archer', 0, 0, -4);
    const brute = game.spawnEnemy('brute', 0, 0, 2, Math.PI);
    for (let i = 0; i < 60 * 3; i++) game.step(idleAction());
    expect(game.world.need(brute, CHealth).hp).toBe(EnemyKinds.brute!.hp);
  });

  it('lets an arrow fall and stick in the ground', async () => {
    const game = await Game.create({ level: arena });
    game.spawnEnemy('archer', 0, 0, -4);
    let arrow: number | undefined;
    for (let i = 0; i < 60 * 3 && arrow === undefined; i++) {
      game.step(idleAction());
      for (const e of game.events.all) if (e.type === 'arrow-shot') arrow = e.projectile;
    }
    expect(arrow).toBeDefined();
    // The player steps aside; the arrow flies on and comes down.
    for (let i = 0; i < 90; i++) game.step({ ...idleAction(), moveX: 1 });
    const proj = game.world.get(arrow!, CProjectile);
    expect(proj === undefined || proj.stuck).toBe(true);
  });
});

describe('A thing between two fighters', () => {
  /** An enemy that hunts the player from the other side of a wall of this width. 0 = no wall. */
  const fight = async (width: number, ticks: number): Promise<{ hp: number; turns: number }> => {
    const wall = { pos: [0, 1.5, 7.35] as [number, number, number], size: [width, 3, 0.3] as [number, number, number], color: 0 };
    const game = await Game.create({ level: { ...arena, boxes: width > 0 ? [...arena.boxes, wall] : arena.boxes } });
    const id = game.spawnEnemy('recruit', 0, 0, 6.9);
    game.teleportPlayer(0, 0, 7.9);
    game.world.need(id, CEnemy).state = 'chase';
    let turns = 0;
    let yaw = game.world.need(id, CTransform).yaw;
    for (let i = 0; i < ticks; i++) {
      game.step(idleAction());
      const now = game.world.need(id, CTransform).yaw;
      if (Math.abs(Math.sin((now - yaw) / 2)) > 0.38) turns++;
      yaw = now;
    }
    return { hp: game.summary().player.hp, turns };
  };

  it('stops the strike of an enemy, as it stops the strike of the player', async () => {
    expect((await fight(0, 60)).hp).toBeLessThan(100);
    expect((await fight(6, 60)).hp).toBe(100);
  });

  it.each([0.5, 1.5, 3, 5])('a wall of %s m: the enemy walks round it and hits, without a shake', async (width) => {
    const { hp, turns } = await fight(width, 60 * 15);
    expect(hp).toBeLessThan(100);
    expect(turns).toBeLessThan(6);
  });
});
