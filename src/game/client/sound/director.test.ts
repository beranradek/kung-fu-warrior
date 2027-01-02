import type * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { TICK_DT } from '../../../engine/sim/index.ts';
import { arena, CEnemy, Game, idleAction, levels } from '../../sim/index.ts';
import type { ActionFrame, GameEvent, LevelDef, Weapon } from '../../sim/index.ts';
import type { SoundId } from './bank.ts';
import { blockSound, hitSound, impactSound, SoundDirector, swingSound } from './director.ts';
import type { Cue } from './director.ts';
import { WHOOSH_PEAK } from './recipes.ts';
import { DEFAULT_SOUND } from './settings.ts';
import { GameSound } from './sound.ts';

interface Heard extends Cue { tick: number }
interface Play { game: Game; heard: Heard[]; run: (ticks: number, action?: Partial<ActionFrame>) => Heard[]; director: SoundDirector }

/** The real game with a list of its sounds in place of a loudspeaker. */
async function play(level: LevelDef = arena, weapon: Weapon = 'fists', hp = 100): Promise<Play> {
  const game = await Game.create({ level, player: { hp, weapons: ['fists', 'katana', 'nunchaku', 'shuriken', 'staff'], shurikens: 9 } });
  const heard: Heard[] = [];
  const director = new SoundDirector(game, (cue) => heard.push({ ...cue, tick: game.tick }));
  const run = (ticks: number, action: Partial<ActionFrame> = {}): Heard[] => {
    const from = heard.length;
    for (let i = 0; i < ticks; i++) {
      game.step({ ...idleAction(), weapon, ...action });
      for (const event of game.events.all) director.event(event);
      director.tick();
    }
    return heard.slice(from);
  };
  run(30);
  heard.length = 0;
  return { game, heard, run, director };
}
const names = (list: readonly Cue[]): SoundId[] => list.map((c) => c.sound);

describe('Sound of a strike', () => {
  it('is another one for each weapon and for heavy strikes', () => {
    expect(swingSound('katana', 'katana')).toBe('swing-blade');
    expect(swingSound('cleave', 'katana')).toBe('swing-blade-heavy');
    expect(swingSound('dash', 'katana')).toBe('swing-blade-heavy');
    expect(swingSound('whirl', 'staff')).toBe('swing-staff-turn');
    expect(swingSound('spin', 'nunchaku')).toBe('swing-chain-turn');
    expect(swingSound('palms', 'fists')).toBe('swing-hand-heavy');
    // A kick is a kick with each weapon.
    for (const weapon of ['fists', 'katana', 'staff'] as const) {
      expect(swingSound('back', weapon)).toBe('swing-kick-turn');
      expect(swingSound('sweep', weapon)).toBe('swing-sweep');
      expect(hitSound('back', weapon)).toBe('hit-foot');
      expect(hitSound('sweep', weapon)).toBe('hit-sweep');
    }
  });

  it('on a body tells what hit it', () => {
    expect((['fists', 'katana', 'nunchaku', 'staff'] as const).map((w) => hitSound('dash', w)))
      .toEqual(['hit-hand', 'hit-blade-heavy', 'hit-chain', 'hit-staff']);
  });

  it('in a guard comes from the two things that meet', () => {
    expect(blockSound('katana', 'blade')).toBe('block-steel');
    expect(blockSound('katana', 'staff')).toBe('block-wood');
    expect(blockSound('nunchaku', 'blade')).toBe('block-chain');
    expect(blockSound('fists', 'blade')).toBe('block-arms');
  });

  it('on a dead thing comes from its material', () => {
    expect(impactSound('blade', 'timber')).toBe('strike-wood');
    expect(impactSound('blade', 'granite')).toBe('strike-stone');
    expect(impactSound('blunt', 'granite')).toBe('strike-blunt-stone');
    expect(impactSound('blunt', 'wood')).toBe('strike-blunt');
    expect(impactSound('point', 'grass')).toBe('strike-soft');
    expect(impactSound('blade', 'glass')).toBe('strike-glass');
    expect(impactSound('point', 'vase')).toBe('strike-glass');
    expect(impactSound('blade', undefined)).toBe('strike-stone');
  });
});

describe('Sounds of a fight', () => {
  it('fit in time: the whoosh is loudest on the tick of the hit, and the hit sound comes on that tick', async () => {
    const { game, heard, run } = await play(arena, 'katana');
    const [x, , z] = arena.playerStart.pos;
    game.spawnEnemy('guard', x, 0, z - 1.5, Math.PI);
    let hit = -1;
    for (let i = 0; i < 60 && hit < 0; i++) {
      run(1, { attack: i === 0 });
      if (game.events.all.some((e) => e.type === 'damage' && e.source === game.player)) hit = game.tick;
    }
    expect(hit).toBeGreaterThan(0);
    expect(heard.find((c) => c.sound.startsWith('hit-blade'))?.tick).toBe(hit);
    const swing = heard.find((c) => c.sound.startsWith('swing-blade'))!;
    expect(Math.abs(swing.tick + (swing.delay! + WHOOSH_PEAK) / TICK_DT - hit)).toBeLessThan(0.6);
  });

  it('have the whoosh in time also for the fastest strikes: its start is left out', async () => {
    for (const weapon of ['fists', 'nunchaku', 'katana', 'staff'] as const) {
      const { game, heard, run } = await play(arena, weapon);
      game.spawnEnemy('guard', 0, 0, 6.7, Math.PI);
      let hit = -1;
      for (let i = 0; i < 60 && hit < 0; i++) {
        run(1, { attack: i === 0 });
        if (game.events.all.some((e) => (e.type === 'damage' && e.source === game.player) || e.type === 'blocked')) hit = game.tick;
      }
      const swing = heard.find((c) => c.sound.startsWith('swing-'))!;
      const loudest = swing.tick + (swing.delay! - swing.skip! + WHOOSH_PEAK) / TICK_DT;
      expect(Math.abs(loudest - hit), weapon).toBeLessThan(0.6);
    }
  });

  it('let the whoosh of an enemy come before its hit', async () => {
    const { game, heard, run } = await play();
    game.spawnEnemy('guard', 0, 0, 6.4, Math.PI);
    while (!heard.some((c) => c.sound === 'player-hurt') && game.tick < 400) run(1);
    const swing = heard.find((c) => c.sound === 'swing-staff')!;
    const hit = heard.find((c) => c.sound === 'hit-staff')!;
    expect(Math.abs((hit.tick - swing.tick) * TICK_DT - WHOOSH_PEAK)).toBeLessThanOrEqual(1.5 * TICK_DT);
  });

  it('tell a parry from a block', async () => {
    const { game, heard, run } = await play(arena, 'katana');
    game.spawnEnemy('swordsman', 0, 0, 6.4, Math.PI);
    while (!heard.some((c) => c.sound === 'block-steel') && game.tick < 400) run(1, { block: true });
    expect(names(heard)).not.toContain('parry');
    // Now the block goes up just before the hit.
    heard.length = 0;
    const enemy = [...game.world.each(CEnemy)][0]![1];
    while (!heard.some((c) => c.sound === 'parry') && game.tick < 1200) {
      run(1, { block: enemy.state === 'windup' && enemy.stateTicks >= 20 });
    }
    expect(names(heard)).toContain('parry');
  });

  it('warn before the blow of the boss that no block stops, until the blow', async () => {
    const { game, heard, run } = await play();
    const boss = game.world.need(game.spawnEnemy('shogun', 0, 0, 5.8, Math.PI), CEnemy);
    boss.attacks = 1;
    while (!heard.some((c) => c.sound === 'boss-slam') && game.tick < 500) run(1, { block: true });
    const warning = heard.find((c) => c.sound === 'boss-warning')!;
    const blow = heard.find((c) => c.sound === 'boss-slam')!;
    expect(blow.tick - warning.tick).toBeGreaterThan(45);
    expect(warning.at).toBeDefined();
    expect(warning.while!()).toBe(false);
    // The wave is no cut of the sword.
    expect(names(heard)).toContain('player-hurt');
    expect(names(heard)).not.toContain('hit-blade-heavy');
  });
});

describe('Other sounds', () => {
  it('follow a star until it sticks', async () => {
    const { run } = await play(arena, 'shuriken');
    const fly = run(20, { attack: true, pitch: -0.6 }).find((c) => c.sound === 'star-fly')!;
    expect(fly.follow).toBeDefined();
    expect(fly.while!()).toBe(false);
  });

  it('give a jump and a landing', async () => {
    const { run } = await play();
    expect(names([...run(1, { jump: true }), ...run(90)])).toEqual(expect.arrayContaining(['jump', 'land-hard', 'step-stone']));
  });

  it('give cracks and then the break of a barrel', async () => {
    const { run } = await play(levels.workshop, 'staff');
    const list = names(run(300, { attack: true }));
    expect(list).toContain('wood-hit');
    expect(list.indexOf('wood-break')).toBeGreaterThan(list.indexOf('wood-hit'));
  });

  it('come from each event of the game; only a few have none', async () => {
    const { game, heard, director } = await play();
    const enemy = game.spawnEnemy('shogun', 0, 0, 0, 0);
    const point = { x: 0, y: 1, z: 0 };
    const entity = enemy;
    const events = [
      { type: 'rage', entity }, { type: 'stealth', state: 'on' }, { type: 'stealth', state: 'off' }, { type: 'exit-open', centre: point },
      { type: 'score', reason: 'villager-hurt', points: -5 },
      { type: 'pickup-taken', kind: 'potion', entity }, { type: 'pickup-taken', kind: 'shurikens', entity },
      { type: 'pickup-dropped', kind: 'katana', entity }, { type: 'died', entity }, { type: 'game-over', result: 'dead' },
      { type: 'game-over', result: 'won' }, { type: 'arrow-shot', entity, projectile: entity },
      { type: 'blocked', entity, act: 'duck', point }, { type: 'enemy-state', entity, state: 'rise' },
    ] as unknown as GameEvent[];
    for (const event of events) {
      heard.length = 0;
      director.event(event);
      expect(heard.length, JSON.stringify(event)).toBeGreaterThan(0);
    }
  });

  it('are silent for the points of a kill', async () => {
    const { heard, director } = await play();
    heard.length = 0;
    director.event({ type: 'score', reason: 'kill', points: 5 } as unknown as GameEvent);
    expect(heard).toEqual([]);
  });

  it('do not change the game', async () => {
    const quiet = await Game.create({ level: levels.courtyard! });
    const loud = await Game.create({ level: levels.courtyard! });
    const director = new SoundDirector(loud, () => undefined);
    for (let i = 0; i < 240; i++) {
      const action = { ...idleAction(), moveZ: 1, attack: i % 40 === 0 };
      quiet.step(action);
      loud.step(action);
      for (const event of loud.events.all) director.event(event);
      director.tick();
      director.step(loud.player);
    }
    expect(loud.summary()).toEqual(quiet.summary());
  });
});

describe('Ground of a step', () => {
  it('is the thing under the foot', async () => {
    const at = async (id: string, x: number, y: number, z: number): Promise<string> =>
      (await play(levels[id])).director.groundAt({ x, y, z });
    expect(await at('courtyard', 0, 0.4, -15)).toBe('wood');
    expect(await at('sakura', 9, 0, 48)).toBe('earth');
    expect(await at('hill', 0, 2, -14)).toBe('stone');
  });
});

it('Before the first key or click no sound plays, and none waits for later', async () => {
  const game = await Game.create({ level: arena });
  const sound = new GameSound(game, {} as THREE.Object3D, DEFAULT_SOUND);
  expect(sound.awake).toBe(false);
  expect(sound.play({ sound: 'jump' })).toBe(false);
  sound.update(1);
  expect(sound.log).toEqual([{ sound: 'jump', tick: 0, played: false }]);
  expect(sound.report()).toMatchObject({ context: 'none', voices: 0, level: 0 });
});
