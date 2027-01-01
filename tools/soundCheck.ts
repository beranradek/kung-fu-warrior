import type { Browser, Page } from 'playwright-core';
import { SOUND_IDS, soundDef } from '../src/game/client/sound/bank.ts';
import type { SoundId } from '../src/game/client/sound/bank.ts';
import { enemyKind } from '../src/game/sim/index.ts';
import type { SoundSettings } from '../src/game/client/sound/settings.ts';
import type { ActionFrame } from '../src/game/sim/index.ts';
import { heroMoves } from './smooth.ts';

/** Sounds that do not come from the game itself but from the menu, the clock or a later place. Other checks play them. */
const ELSEWHERE = new Set<SoundId>(['help-open', 'help-close', 'click', 'view', 'level-start', 'victory', 'stealth-ready', 'star-throw']);

interface Scene { name: string; level: string; query?: Record<string, string>; play: (page: Page) => Promise<void> }

const step = (page: Page, n: number, action: Partial<ActionFrame> = {}): Promise<unknown> =>
  page.evaluate(({ n, action }) => window.__game!.step(n, action), { n, action });

/** Strikes at a thing until it is broken. The player stands south of it. */
async function breakThing(page: Page, x: number, action: Partial<ActionFrame>, z = 1.3): Promise<void> {
  await page.evaluate(({ x, z }) => window.__game!.teleport(x, 0.02, z), { x, z });
  await step(page, 20, { ...action, attack: false, kick: false });
  await step(page, 260, action);
}

async function duel(page: Page, kind: string, action: Partial<ActionFrame>, ticks: number, away = 2.4): Promise<void> {
  await page.evaluate(async ({ kind, away }) => {
    window.__game!.teleport(0, 0.02, 8);
    await window.__game!.spawn(kind, 0, 0.02, 8 - away, Math.PI);
  }, { kind, away });
  await step(page, ticks, action);
}

/** Blocks just before each hit of the enemy, as a good player does. */
async function parries(page: Page, kind: string, ticks: number): Promise<void> {
  await duel(page, kind, { weapon: 'katana' }, 10);
  await page.evaluate(async ({ ticks, wait }) => {
    const game = window.__game!;
    let hit = -1;
    for (let i = 0; i < ticks; i++) {
      await game.step(1, { block: i >= hit - 5 && i <= hit + 1 });
      if (game.events().some((e) => e.type === 'enemy-state' && e.state === 'windup')) hit = i + wait;
    }
  }, { ticks, wait: enemyKind(kind).windup });
}

/** Goes ahead until a wall, and strikes it. */
async function strikeWall(page: Page, from: readonly [number, number, number], yaw: number, blow: Partial<ActionFrame>): Promise<void> {
  await page.evaluate(([x, y, z]) => window.__game!.teleport(x, y, z), from);
  await step(page, 40, { moveZ: 1, yaw, weapon: blow.weapon });
  await step(page, 60, { ...blow, yaw });
}

const WEAPONS_ALL = { weapons: 'all', stars: '60', hp: '100' };

const SCENES: Scene[] = [
  {
    name: 'moves', level: 'hill', query: WEAPONS_ALL, play: async (page) => {
      const weapons = ['fists', 'katana', 'nunchaku', 'shuriken', 'staff'] as const;
      for (const w of weapons) {
        const parts = heroMoves(w, weapons.filter((o) => o !== w));
        await page.evaluate((parts) => void window.__game!.track(parts, 60), parts);
      }
      await step(page, 5, { stealth: true });
      await step(page, 920);
    },
  },
  {
    name: 'things', level: 'workshop', query: { ...WEAPONS_ALL, hp: '40' }, play: async (page) => {
      await breakThing(page, 0, { attack: true, weapon: 'staff' });
      await breakThing(page, 3, { attack: true, weapon: 'katana' });
      await breakThing(page, 6, { kick: true, weapon: 'fists' });
      await breakThing(page, 12, { attack: true, weapon: 'katana', pitch: -0.5 }, 1);
      await breakThing(page, 18, { attack: true, weapon: 'katana' });
      // The potion from the chest.
      await step(page, 60, { moveZ: 1, weapon: 'fists' });
      await breakThing(page, 21, { attack: true, weapon: 'nunchaku', pitch: -0.3 });
      await step(page, 60, { moveZ: 1, weapon: 'fists' });
      await page.evaluate(() => window.__game!.teleport(15, 0.02, 4));
      await step(page, 60, { attack: true, weapon: 'shuriken' });
    },
  },
  ...(['guard', 'swordsman', 'chainman', 'ninja', 'brute', 'brawler', 'archer'] as const).map((kind): Scene => ({
    name: kind, level: 'hill', query: { ...WEAPONS_ALL, hp: '100' }, play: async (page) => {
      await duel(page, kind, { block: true, weapon: 'katana' }, 220);
      await step(page, 50, { crouch: true, kick: true });
      await step(page, 200, { attack: true, weapon: 'fists' });
      await duel(page, kind, { attack: true, weapon: 'staff' }, 200);
      await duel(page, kind, { attack: true, weapon: 'nunchaku' }, 200);
      await duel(page, kind, { attack: true, weapon: 'katana' }, 200);
      await step(page, 160, { attack: true, weapon: 'shuriken' });
    },
  })),
  {
    // The whole fight with the boss; the bot wins it because it hides one time.
    name: 'shogun', level: 'sakura', query: { ...WEAPONS_ALL, stars: '30' }, play: async (page) => {
      await page.evaluate(async () => {
        const game = window.__game!;
        await game.bot(560);
        await game.step(1, { stealth: true });
        for (let i = 0; i < 12 && game.state().status === 'playing'; i++) await game.bot(300);
        await game.step(120);
      });
    },
  },
  { name: 'charge', level: 'hill', query: WEAPONS_ALL, play: (page) => duel(page, 'shogun', {}, 260, 7) },
  { name: 'parry', level: 'hill', query: WEAPONS_ALL, play: (page) => parries(page, 'swordsman', 400) },
  {
    name: 'walls', level: 'hill', query: WEAPONS_ALL, play: async (page) => {
      for (const weapon of ['staff', 'katana'] as const) await strikeWall(page, [3.6, 0.02, -14], Math.PI / 2, { attack: true, weapon });
    },
  },
  {
    name: 'door', level: 'courtyard', query: WEAPONS_ALL,
    play: (page) => strikeWall(page, [0, 0.5, -16.5], 0, { attack: true, weapon: 'staff' }),
  },
  {
    name: 'grass', level: 'sakura', query: WEAPONS_ALL, play: async (page) => {
      await page.evaluate(() => window.__game!.teleport(8, 0.02, 48));
      await step(page, 60, { moveX: 1 });
      await step(page, 50, { attack: true, weapon: 'katana', pitch: -1.2 });
    },
  },
  {
    name: 'villager', level: 'alley', query: WEAPONS_ALL, play: async (page) => {
      await page.evaluate(async () => {
        const { x, y, z } = window.__game!.state().player;
        await window.__game!.spawn('villager-worker', x, y, z - 1.5, 0).catch(() => undefined);
      });
      await step(page, 60, { attack: true, weapon: 'staff' });
    },
  },
  ...['courtyard', 'shrine', 'stairs', 'ramparts'].map((level): Scene => ({
    name: level, level, play: async (page) => {
      await page.evaluate(async () => {
        for (let i = 0; i < 30 && window.__game!.state().status === 'playing'; i++) await window.__game!.bot(300);
      });
    },
  })),
];

/** Checks of the real-time game: silent before the first key, then sound, mute, and a hidden tab. */
async function checkStart(page: Page, baseUrl: string): Promise<Record<string, boolean | number>> {
  const running = (): Promise<unknown> =>
    page.waitForFunction(() => window.__game!.sound().report.context === 'running', undefined, { timeout: 5000 }).catch(() => undefined);
  const saved = async (): Promise<Partial<SoundSettings>> =>
    JSON.parse(await page.evaluate(() => localStorage.getItem('kung-fu-warrior.sound')) ?? '{}') as Partial<SoundSettings>;
  const report = (): Promise<Record<string, unknown>> => page.evaluate(() => window.__game!.sound().report);
  const played = (): Promise<number> => page.evaluate(() => window.__game!.sound().log.filter((e) => e.played).length);
  const level = async (): Promise<number> => {
    let max = 0;
    for (let i = 0; i < 12; i++) {
      max = Math.max(max, Number((await report()).level));
      await page.waitForTimeout(40);
    }
    return max;
  };
  await page.goto(`${baseUrl}/?level=tidegate&seed=1`);
  await page.waitForFunction(() => window.__game?.sound().report.ready === true, undefined, { timeout: 60_000 });
  await page.waitForTimeout(500);
  const before = await report();
  const silentBefore = before.context === 'none' && (await played()) === 0;
  await page.keyboard.down('ArrowUp');
  await running();
  const atStart = await played();
  await page.waitForTimeout(1500);
  const steps = await page.evaluate(() => window.__game!.sound().log.filter((e) => e.played && e.sound.startsWith('step-')).length);
  await page.keyboard.up('ArrowUp');
  const after = await report();
  const loud = await level();
  await page.keyboard.press('F2');
  await page.waitForTimeout(400);
  const muted = await level();
  const kept = (await saved()).muted === true;
  await page.keyboard.press('F2');
  await page.waitForTimeout(400);
  const again = await level();
  const hide = (hidden: boolean): Promise<void> => page.evaluate((hidden) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await hide(true);
  await page.waitForTimeout(400);
  const hidden = (await report()).context;
  await hide(false);
  await page.waitForTimeout(400);
  const back = (await report()).context;
  await page.keyboard.press('KeyH');
  await page.locator('input[data-volume="ambience"]').fill('20');
  const slider = (await saved()).ambience;
  // The same with the keyboard only: Tab to the first slider, one step down with the arrow key.
  const onSlider = (): Promise<boolean> => page.evaluate(() => document.activeElement?.matches('input[data-volume="master"]') === true);
  for (let i = 0; i < 80 && !await onSlider(); i++) await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowLeft');
  const keys = (await saved()).master;
  await page.keyboard.press('KeyH');
  const menu = await page.evaluate(() => window.__game!.sound().log.filter((e) => e.played && e.sound.startsWith('help-')).length);
  return {
    silentBeforeFirstKey: silentBefore, runsAfterFirstKey: after.context === 'running', noBurst: atStart <= 3, stepsHeard: steps >= 3,
    outputLevel: Math.round(loud * 1e4) / 1e4, hasOutput: loud > 0.002, muteKey: muted < 1e-4, muteIsKept: kept,
    soundComesBack: again > 0.002,
    hiddenTabStops: hidden === 'suspended', visibleTabGoesOn: back === 'running', sliderIsKept: slider === 0.2,
    sliderWithKeys: keys !== undefined && keys < 0.8, menuSounds: menu >= 2,
    noFileErrors: [after.errors, after.missing, after.missingBeds].every((list) => (list as string[]).length === 0),
  };
}

/** All checks. Errors go to `errors`. */
export async function checkSounds(browser: Browser, baseUrl: string, page: Page, errors: string[]): Promise<Record<string, unknown>> {
  // 1. Each sound on the page with all sounds: loaded, not silent, no clipping, and it plays.
  await page.locator('.sounds h1').click();
  await page.evaluate(() => window.__sounds!.ready);
  errors.push(...await page.evaluate(() => window.__sounds!.errors()));
  const sounds = await page.evaluate(() => window.__sounds!.measure());
  for (const { id, peak, loudness, seconds } of sounds) {
    if (!(seconds > 0.02) || !(loudness > -50)) errors.push(`sounds: "${id}" is silent or empty`);
    if (peak > -0.1) errors.push(`sounds: "${id}" clips (${peak.toFixed(1)} dB)`);
  }
  const expected = SOUND_IDS.reduce((n, id) => n + soundDef(id).variants, 0);
  const finished = sounds.filter((s) => !s.id.startsWith('bed ')).length;
  if (finished !== expected) errors.push(`sounds: ${finished} of ${expected} sounds`);
  const silent = await page.evaluate(async (ids) => {
    const bad: string[] = [];
    window.__sounds!.play(ids[0]!);
    await new Promise((done) => setTimeout(done, 500));
    for (const id of ids) if (!window.__sounds!.play(id)) bad.push(id);
    return bad;
  }, SOUND_IDS.filter((id) => soundDef(id).priority === 9));
  if (silent.length > 0) errors.push(`sounds: did not play: ${silent.join(', ')}`);
  const crowd = await page.evaluate(() => window.__sounds!.crowd());
  if (crowd.peak < 0.2) errors.push(`sounds: ${crowd.voices} sounds at once are silent (${crowd.peak})`);
  if (crowd.peak > 0.99) errors.push(`sounds: ${crowd.voices} sounds at once clip (${crowd.peak})`);

  // 2. and 3. The real game, and scenes of the game tick by tick: two pages at a time.
  const open = async <T>(name: string, work: (page: Page) => Promise<T>): Promise<T> => {
    const tab = await browser.newPage({ viewport: { width: 480, height: 270 } });
    tab.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    tab.on('console', (m) => void (m.type() === 'error' && errors.push(`${name}: ${m.text()}`)));
    try {
      return await work(tab);
    } finally {
      await tab.close();
    }
  };
  const start = await open('start', (tab) => checkStart(tab, baseUrl));
  for (const [name, value] of Object.entries(start)) if (value === false) errors.push(`sounds: check "${name}" failed`);
  const heard: Partial<Record<SoundId, number>> = {};
  const queue = [...SCENES];
  const worker = async (): Promise<void> => {
    for (let scene = queue.shift(); scene; scene = queue.shift()) {
      const { name, level, query, play } = scene;
      await open(name, async (tab) => {
        await tab.goto(`${baseUrl}/?${new URLSearchParams({ harness: '1', level, seed: '1', ...query })}`);
        await tab.waitForFunction(() => Boolean(window.__game) || Boolean(window.__bootError), undefined, { timeout: 60_000 });
        await play(tab);
        for (const { sound } of await tab.evaluate(() => window.__game!.sound().log)) heard[sound] = (heard[sound] ?? 0) + 1;
      });
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const never = SOUND_IDS.filter((id) => !heard[id] && !ELSEWHERE.has(id) && soundDef(id).group !== 'Birds');
  if (never.length > 0) errors.push(`sounds: no scene gave these: ${never.join(', ')}`);
  return { finished, loudest: crowd, start, heard, never };
}
