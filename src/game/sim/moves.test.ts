import { describe, expect, it } from 'vitest';
import { idleAction } from './actions.ts';
import type { ActionFrame, Weapon } from './actions.ts';
import { CEnemy, CHealth, CTransform } from './components.ts';
import type { StrikeKind } from './components.ts';
import { Game } from './game.ts';
import { arena } from './levels/index.ts';
import { EnemyKinds, Tuning } from './tuning.ts';

const act = (weapon: Weapon, extra: Partial<ActionFrame> = {}): ActionFrame => ({ ...idleAction(), weapon, ...extra });
/** The player of the arena stands at (0, 0, 8) and looks along -Z. */
const start = (staff = false): Promise<Game> => Game.create({ level: arena, player: { staff } });

function strikes(game: Game, ticks: number, action: (tick: number) => ActionFrame): StrikeKind[] {
  const out: StrikeKind[] = [];
  for (let i = 0; i < ticks; i++) {
    game.step(action(i));
    for (const e of game.events.all) if (e.type === 'melee-swing') out.push(e.strike);
  }
  return out;
}
/** A brute that does nothing: it has enough health to measure a strike, and no guard. */
function target(game: Game, z: number, x = 0): number {
  const id = game.spawnEnemy('brute', x, 0, z);
  game.world.need(id, CEnemy).state = 'idle';
  return id;
}
const lost = (game: Game, id: number): number => EnemyKinds.brute!.hp - game.world.need(id, CHealth).hp;

describe('Strikes of the weapons', () => {
  it('ends a row of three cuts with a heavy cut that hits harder and throws back', async () => {
    const game = await start();
    const { katana, cleave } = Tuning;
    const row = strikes(game, katana.cooldown * 3 + cleave.cooldown + 1, () => act('katana', { attack: true }));
    expect(row).toEqual(['katana', 'katana', 'katana', 'cleave', 'katana']);
    expect(cleave.damage).toBeGreaterThan(katana.damage);
    strikes(game, katana.comboTicks + katana.cooldown + 5, () => act('katana'));
    expect(strikes(game, 2, () => act('katana', { attack: true }))).toEqual(['katana']);
  });

  it('has a long row for the staff, with a thrust and then a full turn at the ends', async () => {
    const game = await start(true);
    const row = strikes(game, 22 * 4 + 30 + 40 + 1, () => act('staff', { attack: true }));
    expect(row).toEqual(['staff', 'staff', 'thrust', 'staff', 'staff', 'whirl', 'staff']);
  });

  it('hits an enemy behind the player with the full turn of the staff', async () => {
    const game = await start(true);
    strikes(game, 22 * 4 + 30, () => act('staff', { attack: true }));
    const behind = target(game, 9.6);
    strikes(game, Tuning.whirl.windup + 1, () => act('staff', { attack: true }));
    expect(lost(game, behind)).toBe(Tuning.whirl.damage);
  });

  it('opens with a far strike out of a run, with the katana and the staff only', async () => {
    const first = async (weapon: Weapon, ticks: number, forward = 1): Promise<StrikeKind | undefined> => {
      const game = await start(true);
      return strikes(game, ticks + 1, (i) => act(weapon, { moveZ: forward, attack: i === ticks }))[0];
    };
    expect(await first('katana', 40)).toBe('dash');
    expect(await first('staff', 40)).toBe('dash');
    expect(await first('nunchaku', 40)).toBe('nunchaku');
    expect(await first('fists', 40)).toBe('jab');
    // Too short a run, or a run back.
    expect(await first('katana', 10)).toBe('katana');
    expect(await first('katana', 40, -1)).toBe('katana');
  });

  it('reaches farther with the strike out of a run, but does not repeat it in the row', async () => {
    const game = await start();
    const row = strikes(game, 40 + Tuning.dash.cooldown + 2, (i) => act('katana', { moveZ: 1, attack: i >= 40 }));
    expect(row).toEqual(['dash', 'katana']);
    expect(Tuning.katana.range + Tuning.dash.extraRange).toBeGreaterThan(Tuning.staff.range);
  });

  it.each([['katana', 75], ['staff', 52], ['nunchaku', 42]] as const)('strikes down from a jump with the %s', async (weapon, damage) => {
    const game = await start(true);
    strikes(game, 5, () => act(weapon));
    const id = target(game, 6.4);
    // The player looks straight ahead: the target is far below the line of the view.
    const row = strikes(game, 40, (i) => act(weapon, { jump: i === 0, attack: i === 14 }));
    expect(row).toEqual(['plunge']);
    expect(lost(game, id)).toBe(damage);
  });

  it.each([4, 12, 24])('breaks a barrel below the player with the strike from a jump (attack at tick %i)', async (at) => {
    const game = await start();
    strikes(game, 5, () => act('katana'));
    const barrel = game.addBox({ pos: [0, 0.5, 6.6], size: [0.7, 1, 0.7], color: 0, material: 'wood', hp: 60 }, false);
    strikes(game, at + 14, (i) => act('katana', { jump: i === 0, attack: i === at + 2 }));
    expect(game.world.has(barrel, CTransform)).toBe(false);
  });

  it('needs a real run: a run against a wall does not count', async () => {
    const game = await start();
    game.addBox({ pos: [0, 1.5, 6.5], size: [6, 3, 0.4], color: 0, material: 'stone' }, false);
    expect(strikes(game, 61, (i) => act('katana', { moveZ: 1, attack: i === 60 }))).toEqual(['katana']);
  });

  it('keeps the normal cut for the first moment in the air, as on a step of stairs', async () => {
    const game = await start();
    strikes(game, 5, () => act('katana'));
    expect(strikes(game, 4, (i) => act('katana', { jump: i === 0, attack: i === 2 }))).toEqual(['katana']);
  });
});

describe('Block of the player', () => {
  /** One attack of an enemy in front of the player (`z` 6.6) or behind (`z` 9.4). The block goes up `lead` ticks before the hit. */
  async function attacked(
    weapon: Weapon, lead: number, kind = 'guard', z = 6.6,
  ): Promise<{ lost: number; state: string; parry?: boolean }> {
    const game = await start(true);
    strikes(game, 5, () => act(weapon));
    const id = game.spawnEnemy(kind, 0, 0, z);
    const enemy = game.world.need(id, CEnemy);
    enemy.state = 'windup';
    enemy.stateTicks = 0;
    const windup = EnemyKinds[kind]!.windup;
    let parry: boolean | undefined;
    for (let i = 0; i < windup; i++) {
      game.step(act(weapon, { block: i >= windup - lead }));
      for (const e of game.events.all) if (e.type === 'player-blocked') parry = e.parry;
    }
    const hp = game.world.need(game.player, CHealth).hp;
    return { lost: Tuning.player.hp - hp, state: enemy.state, parry };
  }

  it.each(['katana', 'staff', 'nunchaku', 'fists', 'shuriken'] as const)('takes a part of the damage with: %s', async (weapon) => {
    const damage = EnemyKinds.guard!.damage;
    expect((await attacked(weapon, 0)).lost).toBe(damage);
    const blocked = await attacked(weapon, 20);
    expect(blocked).toEqual({ lost: Math.round(damage * Tuning.block.through[weapon]), state: 'recover', parry: false });
  });

  it('parries in the first moment: no damage, and the enemy staggers', async () => {
    expect(await attacked('katana', 4)).toEqual({ lost: 0, state: 'stagger', parry: true });
  });

  it('gives more time to strike back after a parry than after a plain block', async () => {
    const next = async (kind: string, lead: number): Promise<number> => {
      const game = await start();
      strikes(game, 5, () => act('katana'));
      const id = game.spawnEnemy(kind, 0, 0, 6.9);
      const enemy = game.world.need(id, CEnemy);
      enemy.state = 'windup';
      const windup = EnemyKinds[kind]!.windup;
      for (let i = 0; i < windup; i++) game.step(act('katana', { block: i >= windup - lead }));
      let ticks = 0;
      do game.step(act('katana')); while (enemy.state !== 'windup' && ++ticks < 300);
      return ticks;
    };
    for (const kind of ['guard', 'ninja', 'brawler']) expect(await next(kind, 4)).toBeGreaterThan(await next(kind, 12));
  });

  it('does not stop an attack from behind', async () => {
    expect((await attacked('katana', 20, 'guard', 9.4)).lost).toBe(EnemyKinds.guard!.damage);
  });

  it('lets half of a heavy hit through, and a parry does not stop a brute', async () => {
    expect((await attacked('staff', 25, 'brute')).lost).toBe(Math.round(EnemyKinds.brute!.damage * Tuning.block.heavyThrough));
    expect(await attacked('staff', 4, 'brute')).toEqual({ lost: 0, state: 'recover', parry: true });
  });

  it('gives no parry when the block goes up and down quickly', async () => {
    const game = await start();
    strikes(game, 5, () => act('katana'));
    for (let i = 0; i < 6; i++) game.step(act('katana', { block: i < 3 }));
    const id = game.spawnEnemy('guard', 0, 0, 6.6);
    const enemy = game.world.need(id, CEnemy);
    enemy.state = 'windup';
    enemy.stateTicks = EnemyKinds.guard!.windup - 3;
    const parries: boolean[] = [];
    for (let i = 0; i < 4; i++) {
      game.step(act('katana', { block: true }));
      for (const e of game.events.all) if (e.type === 'player-blocked') parries.push(e.parry);
    }
    expect(parries).toEqual([false]);
  });

  it('stops an arrow with a weapon that is long enough, not with bare hands', async () => {
    const hurt = async (weapon: Weapon): Promise<number> => {
      const game = await start(true);
      game.spawnEnemy('archer', 0, 0, -4);
      for (let i = 0; i < 60 * 3; i++) game.step(act(weapon, { block: true }));
      return Tuning.player.hp - game.world.need(game.player, CHealth).hp;
    };
    const [fists, staff] = [await hurt('fists'), await hurt('staff')];
    expect(fists).toBeGreaterThan(0);
    expect(staff).toBeLessThan(fists * 0.3);
  });

  it('does not stop the shock wave of the boss', async () => {
    const game = await start();
    strikes(game, 5, () => act('katana'));
    const id = game.spawnEnemy('shogun', 0, 0, 5.5);
    const boss = game.world.need(id, CEnemy);
    const slam = EnemyKinds.shogun!.moves!.findIndex((m) => m.ground);
    boss.state = 'windup';
    boss.move = slam;
    for (let i = 0; i <= EnemyKinds.shogun!.moves![slam]!.windup; i++) game.step(act('katana', { block: true }));
    expect(Tuning.player.hp - game.world.need(game.player, CHealth).hp).toBe(EnemyKinds.shogun!.moves![slam]!.damage);
  });

  it('slows the player down and allows no attack and no throw', async () => {
    const game = await start();
    expect(strikes(game, 40, () => act('katana', { block: true, attack: true }))).toEqual([]);
    const { shurikens } = game.summary().player;
    strikes(game, 40, () => act('shuriken', { block: true, attack: true }));
    expect(game.summary().player.shurikens).toBe(shurikens);
    const way = async (block: boolean): Promise<number> => {
      const g = await start();
      for (let i = 0; i < 30; i++) g.step(act('katana', { block, moveZ: 1 }));
      return 8 - g.world.need(g.player, CTransform).z;
    };
    expect(await way(true)).toBeCloseTo((await way(false)) * Tuning.block.speed, 1);
  });
});
