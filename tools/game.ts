/**
 * Agent-facing control CLI. It starts Vite + headless Chrome, drives the game through `window.__game`
 * (or the asset viewer through `window.__viewer`) and prints ONE JSON object to stdout.
 * Images go to the gitignored `.agent/` directory. Run `npm run game -- help` for the command list.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import type { Browser, Page } from 'playwright-core';
import { PNG } from 'pngjs';
import { createServer } from 'vite';
import type { ViteDevServer } from 'vite';
import { WEAPONS } from '../src/game/sim/index.ts';
import type { TrackJump } from '../src/game/client/poseTrack.ts';
import type { GameSummary } from '../src/game/sim/index.ts';
import { fightMoves, heroMoves, TRACK_FPS } from './smooth.ts';
import { checkSounds } from './soundCheck.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, '.agent');

const HELP = `Usage: npm run game -- <command> [options]

Commands
  shot     One screenshot of the game.            --steps N --bot N --cam=x,y,z:tx,ty,tz --debug colliders,skeleton,wireframe
  views    Overview sheet: first person + 3 fixed cameras in one image.  --steps N --bot N
  seq      Frame sequence as one tiled image.     --frames 8 --every 10 [--bot] --cam ...
  state    Game state as JSON, no image.          --steps N --bot N
  perf     Frame time and draw statistics.        --frames 300
  hands    Hand close up from six sides.          --pose katana|nunchaku|staff|pinch|fist|open|relaxed [--left] [--prop]
                                                  [--plain] = hand of the enemies, with grip in place of the weapons
  asset    Character viewer.     --character guard [--clip walk --t 0.3 | --sheet 6 [--clip a,b --range 0.5,1.2]] --view side --skeleton
  smoke    Real-time loop + real keyboard input (end-to-end check of the playable build: keys, help, key settings).
  travel   Real-time build: the bot clears the level and goes through the exit; the next level must load.
  smooth   No bone of the hero, no weapon and no enemy may jump in any move or change of a move. [--weapon katana,staff]
  sounds   Each sound loads, plays and does not clip; start after the first key; mute; which game events gave which sound.
  run      Script of operations from a JSON file. --script file.json
  help     This text.

Common options
  --level courtyard   --seed 1   --size 1280x720   --out name   --no-hud
  --action "moveZ=1,attack=1,weapon=nunchaku"   held input for --steps (weapon: fists, katana, nunchaku, shuriken, staff)
  --action "stealth=1"  hide from the enemies (15 s)
  --weapons all       weapons that the player has: a list or "all" (without it: what the player has at the start of this level)
  --quality low|medium|high   picture quality (default medium)
  --gl        use the WebGL2 backend      --software   no GPU (SwiftShader, slow)
Write --cam=... with "=" when the first number is negative.
Output: one JSON object. "shots[].blank" must be false. "consoleErrors" must be empty.`;

interface ShotInfo {
  path: string;
  width: number;
  height: number;
  /** True when the image has almost no contrast - the render most probably failed. */
  blank: boolean;
  lumaMean: number;
  lumaStdDev: number;
}

interface Session {
  server: ViteDevServer;
  browser: Browser;
  page: Page;
  consoleErrors: string[];
  baseUrl: string;
}

type Options = ReturnType<typeof parse>['values'];

type Triple = [number, number, number];

/** One operation of a `run` script. */
interface ScriptOp {
  op: 'step' | 'bot' | 'camera' | 'debug' | 'hud' | 'view' | 'teleport' | 'spawn' | 'shot' | 'state';
  mode?: 'first' | 'third';
  n?: number;
  action?: Record<string, number | boolean>;
  pos?: Triple;
  target?: Triple;
  /** With `camera`: `pos` and `target` are relative to the player ("player") or to an enemy (its index). */
  follow?: string | number;
  /** With `camera`: field of view in degrees (default 75). */
  fov?: number;
  flags?: Record<string, boolean>;
  visible?: boolean;
  x?: number;
  y?: number;
  z?: number;
  yaw?: number;
  kind?: string;
  name?: string;
}

function parse(argv: string[]) {
  return parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      level: { type: 'string', default: 'courtyard' },
      seed: { type: 'string', default: '1' },
      size: { type: 'string', default: '1280x720' },
      out: { type: 'string' },
      steps: { type: 'string', default: '0' },
      bot: { type: 'string', default: '0' },
      action: { type: 'string' },
      cam: { type: 'string' },
      debug: { type: 'string' },
      frames: { type: 'string' },
      every: { type: 'string', default: '10' },
      character: { type: 'string', default: 'guard' },
      clip: { type: 'string' },
      t: { type: 'string', default: '0' },
      sheet: { type: 'string' },
      range: { type: 'string' },
      view: { type: 'string', default: 'three-quarter' },
      skeleton: { type: 'boolean', default: false },
      pose: { type: 'string', default: 'relaxed' },
      left: { type: 'boolean', default: false },
      prop: { type: 'boolean', default: false },
      plain: { type: 'boolean', default: false },
      script: { type: 'string' },
      weapon: { type: 'string' },
      gl: { type: 'boolean', default: false },
      quality: { type: 'string' },
      weapons: { type: 'string' },
      software: { type: 'boolean', default: false },
      'no-hud': { type: 'boolean', default: false },
    },
  });
}

/** Chrome flags verified on Linux + Intel GPU (see docs/research/04-agent-test-environment.md). */
function chromeArgs(software: boolean): string[] {
  if (software) {
    return ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan', '--use-angle=swiftshader'];
  }
  return ['--use-angle=vulkan', '--enable-features=Vulkan', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'];
}

async function openSession(
  o: Options, query: Record<string, string>, readyFlag: '__game' | '__viewer' | '__hands' | '__sounds', harness = true,
): Promise<Session> {
  const server = await createServer({ root: ROOT, logLevel: 'silent', server: { port: 0, host: 'localhost', strictPort: false } });
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === 'string') throw new Error('Vite server has no port');
  // WebGPU needs a secure context: use localhost, not an IP address.
  const baseUrl = `http://localhost:${address.port}`;
  const [width, height] = (o.size ?? '1280x720').split('x').map(Number);
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
    headless: true,
    args: chromeArgs(o.software ?? false),
  });
  const page = await browser.newPage({ viewport: { width: width || 1280, height: height || 720 }, deviceScaleFactor: 1 });
  const consoleErrors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
  const params = new URLSearchParams({ ...(harness ? { harness: '1' } : {}), ...query, ...(o.gl ? { gl: '1' } : {}),
    ...(o.quality ? { quality: o.quality } : {}),
    ...(o.weapons ? { weapons: o.weapons } : {}),
  });
  await page.goto(`${baseUrl}/?${params}`);
  await page.waitForFunction((flag) => Boolean((window as never)[flag]) || Boolean(window.__bootError), readyFlag, { timeout: 60_000 });
  const bootError = await page.evaluate(() => window.__bootError);
  if (bootError) {
    await closeSession({ server, browser, page, consoleErrors, baseUrl });
    throw new Error(`Game start failed: ${bootError}`);
  }
  return { server, browser, page, consoleErrors, baseUrl };
}

async function closeSession(s: Session): Promise<void> {
  await s.browser.close();
  await s.server.close();
}

function analyse(path: string): ShotInfo {
  const png = PNG.sync.read(readFileSync(path));
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let i = 0; i < png.data.length; i += 4 * 7) {
    const luma = 0.2126 * png.data[i]! + 0.7152 * png.data[i + 1]! + 0.0722 * png.data[i + 2]!;
    sum += luma;
    sumSq += luma * luma;
    n++;
  }
  const mean = sum / n;
  const std = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
  return { path, width: png.width, height: png.height, blank: std < 3, lumaMean: round(mean), lumaStdDev: round(std) };
}

async function capture(s: Session, name: string): Promise<ShotInfo> {
  mkdirSync(OUT_DIR, { recursive: true });
  const path = join(OUT_DIR, `${name}.png`);
  await s.page.screenshot({ path });
  return analyse(path);
}

/** Joins images into one grid with ffmpeg. One image is cheaper for the agent to read than many. */
function tile(paths: string[], columns: number, name: string): ShotInfo {
  const out = join(OUT_DIR, `${name}.png`);
  const inputs = paths.flatMap((p) => ['-i', p]);
  // xstack positions are sums of input sizes: column 2 is "w0+w0", row 1 is "h0".
  const sum = (unit: string, count: number): string => (count === 0 ? '0' : Array(count).fill(unit).join('+'));
  const layout = paths.map((_, i) => `${sum('w0', i % columns)}_${sum('h0', Math.floor(i / columns))}`);
  const filter = `xstack=inputs=${paths.length}:layout=${layout.join('|')},scale=${columns <= 2 ? 1280 : 1920}:-1`;
  if (paths.length === 1) return analyse(paths[0]!);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', filter, '-frames:v', '1', out]);
  return analyse(out);
}

function parseAction(text: string | undefined): Record<string, number | boolean | string> {
  const out: Record<string, number | boolean | string> = {};
  for (const pair of (text ?? '').split(',').filter(Boolean)) {
    const [key, value = '1'] = pair.split('=');
    const name = key!.trim();
    const boolKeys = ['jump', 'crouch', 'attack', 'kick', 'block', 'stealth'];
    out[name] = name === 'weapon' ? value : boolKeys.includes(name) ? value !== '0' : Number(value);
  }
  return out;
}

function parseCamera(text: string | undefined): { pos: number[]; target: number[] } | null {
  if (!text) return null;
  const [pos, target] = text.split(':').map((part) => part.split(',').map(Number));
  if (pos?.length !== 3 || target?.length !== 3) throw new Error('--cam needs "x,y,z:tx,ty,tz"');
  return { pos, target };
}

/** Applies the options that many commands share: simulation steps, camera, debug layers, HUD. */
async function prepareGame(s: Session, o: Options): Promise<void> {
  const steps = Number(o.steps);
  const bot = Number(o.bot);
  const action = parseAction(o.action);
  const camera = parseCamera(o.cam);
  const debug = Object.fromEntries((o.debug ?? '').split(',').filter(Boolean).map((k) => [k, true]));
  await s.page.evaluate(async ({ steps, bot, action, camera, debug, hud }) => {
    const g = window.__game!;
    g.hud(hud);
    if (steps > 0) await g.step(steps, action);
    if (bot > 0) await g.bot(bot);
    g.camera(camera as never);
    g.debug(debug);
    await g.render();
  }, { steps, bot, action, camera, debug, hud: !o['no-hud'] });
}

const gameResult = (s: Session) =>
  s.page.evaluate(() => {
    const g = window.__game!;
    return { backend: g.backend, state: g.state(), events: g.events() };
  });

const OVERVIEW_CAMERAS: Record<string, { pos: number[]; target: number[] }> = {
  top: { pos: [0, 46, 0.1], target: [0, 0, 0] },
  south: { pos: [0, 14, 30], target: [0, 1, -4] },
  corner: { pos: [-17, 9, 17], target: [2, 1, -6] },
};

const commands: Record<string, (o: Options) => Promise<Record<string, unknown>>> = {
  async shot(o) {
    const s = await openSession(o, { level: o.level!, seed: o.seed! }, '__game');
    try {
      await prepareGame(s, o);
      const shot = await capture(s, o.out ?? 'shot');
      return { ...(await gameResult(s)), shots: [shot], consoleErrors: s.consoleErrors };
    } finally {
      await closeSession(s);
    }
  },

  async views(o) {
    const s = await openSession(o, { level: o.level!, seed: o.seed! }, '__game');
    try {
      await prepareGame(s, { ...o, cam: undefined });
      const name = o.out ?? 'views';
      const parts = [await capture(s, `${name}-first-person`)];
      for (const [label, camera] of Object.entries(OVERVIEW_CAMERAS)) {
        await s.page.evaluate(async (c) => {
          window.__game!.camera(c as never);
          window.__game!.hud(false);
          await window.__game!.render();
        }, camera);
        parts.push(await capture(s, `${name}-${label}`));
      }
      const sheet = tile(parts.map((p) => p.path), 2, name);
      return {
        ...(await gameResult(s)),
        layout: ['first-person', ...Object.keys(OVERVIEW_CAMERAS)],
        shots: [sheet],
        parts,
        consoleErrors: s.consoleErrors,
      };
    } finally {
      await closeSession(s);
    }
  },

  async seq(o) {
    const s = await openSession(o, { level: o.level!, seed: o.seed! }, '__game');
    try {
      await prepareGame(s, { ...o, bot: '0' });
      const frames = Number(o.frames ?? 8);
      const every = Number(o.every);
      const useBot = Number(o.bot) > 0;
      const action = parseAction(o.action);
      const name = o.out ?? 'seq';
      const parts: ShotInfo[] = [];
      const ticks: number[] = [];
      for (let i = 0; i < frames; i++) {
        const tick = await s.page.evaluate(async ({ every, useBot, action }) => {
          const g = window.__game!;
          return (useBot ? await g.bot(every) : await g.step(every, action)).tick;
        }, { every, useBot, action });
        ticks.push(tick);
        parts.push(await capture(s, `${name}-${String(i).padStart(2, '0')}`));
      }
      const sheet = tile(parts.map((p) => p.path), 4, name);
      return { ...(await gameResult(s)), ticks, shots: [sheet], parts, consoleErrors: s.consoleErrors };
    } finally {
      await closeSession(s);
    }
  },

  async state(o) {
    const s = await openSession(o, { level: o.level!, seed: o.seed! }, '__game');
    try {
      await prepareGame(s, o);
      return { ...(await gameResult(s)), consoleErrors: s.consoleErrors };
    } finally {
      await closeSession(s);
    }
  },

  async perf(o) {
    const s = await openSession(o, { level: o.level!, seed: o.seed! }, '__game');
    try {
      const frames = Number(o.frames ?? 300);
      const perf = await s.page.evaluate((n) => window.__game!.perf(n), frames);
      const gpu = await s.page.evaluate(async () => {
        const info = (await navigator.gpu?.requestAdapter())?.info;
        return info ? [info.vendor, info.architecture, info.device, info.description].filter(Boolean).join(' ') : 'no WebGPU adapter';
      });
      return {
        frames, gpu, ...perf, stepMs: round(perf.stepMs), poseMs: round(perf.poseMs), renderMs: round(perf.renderMs),
        note: 'renderMs is CPU time to submit the frame, not GPU time', consoleErrors: s.consoleErrors,
      };
    } finally {
      await closeSession(s);
    }
  },

  async asset(o) {
    const s = await openSession(o, { scene: 'viewer', character: o.character! }, '__viewer');
    try {
      const sheet = o.sheet ? Number(o.sheet) : 0;
      const clip = o.clip ?? 'idle';
      const result = await s.page.evaluate(async ({ sheet, clip, only, range, t, view, skeleton }) => {
        const v = window.__viewer!;
        v.skeleton(skeleton);
        v.view(view as never);
        const layout = sheet > 0 ? v.sheet(sheet, only, range) : (v.pose(clip as never, t), null);
        await v.render();
        return { backend: v.backend, info: v.info(), layout };
      }, {
        sheet, clip, only: o.clip?.split(','), range: o.range?.split(',').map(Number) as [number, number] | undefined,
        t: Number(o.t), view: o.view!, skeleton: o.skeleton ?? false,
      });
      const shot = await capture(s, o.out ?? (sheet > 0 ? `asset-${o.character}-sheet` : `asset-${o.character}-${clip}`));
      return { ...result, shots: [shot], consoleErrors: s.consoleErrors };
    } finally {
      await closeSession(s);
    }
  },

  /** One hand in a pose, seen from six sides in one image. */
  async hands(o) {
    const s = await openSession({ ...o, size: '640x520' }, { scene: 'hands' }, '__hands');
    try {
      const name = o.out ?? `hand-${o.pose}${o.left ? '-left' : ''}`;
      const views: [string, number, number][] = [
        ['back', 0.01, 89], ['palm', 0.01, -89], ['thumb-side', o.left ? 90 : -90, 5],
        ['fingertips', 0, 8], ['wrist', 180, 25], ['three-quarter', o.left ? 50 : -50, 35],
      ];
      const parts: ShotInfo[] = [];
      for (const [label, around, above] of views) {
        await s.page.evaluate(async ({ pose, left, prop, plain, around, above }) => {
          const v = window.__hands!;
          v.show(pose, left, prop, plain);
          v.view(around, above);
          await v.render();
        }, { pose: o.pose!, left: o.left ?? false, prop: o.prop ?? false, plain: o.plain ?? false, around, above });
        parts.push(await capture(s, `${name}-${label}`));
      }
      return { pose: o.pose, shots: [tile(parts.map((p) => p.path), 3, name)], parts, consoleErrors: s.consoleErrors };
    } finally {
      await closeSession(s);
    }
  },

  /** Uses the same path as a human player: requestAnimationFrame loop and keyboard events. */
  async smoke(o) {
    const s = await openSession(o, { level: o.level!, seed: o.seed!, weapons: 'all' }, '__game', false);
    try {
      const state = (): Promise<GameSummary> => s.page.evaluate(() => window.__game!.state());
      const hold = async (key: string, ms: number): Promise<void> => {
        await s.page.keyboard.down(key);
        const from = (await state()).tick;
        await s.page.waitForTimeout(ms);
        // A slow machine runs fewer ticks in the same time: wait until the game had most of the time.
        await s.page.waitForFunction((tick) => window.__game!.state().tick >= tick, from + Math.floor(ms * 0.045), { timeout: 8000 })
          .catch(() => undefined);
        await s.page.keyboard.up(key);
      };
      const before = await state();
      // Keyboard only, no click on the canvas: forward, turn with an arrow, step aside with Page Up.
      await hold('ArrowUp', 1500);
      const walked = await state();
      await hold('ArrowLeft', 400);
      const turned = await state();
      await hold('PageUp', 500);
      const stepped = await state();
      // X hides the player: the HUD shows the time that is left, and the pause starts to run.
      // This comes before the attacks: no enemy hurts the player in the rest of the check.
      const stealthBox = s.page.locator('.hud-stealth');
      const readyState = await stealthBox.getAttribute('data-state');
      await hold('KeyX', 120);
      await s.page.waitForTimeout(400);
      const hidden = await state();
      const hiddenState = await stealthBox.getAttribute('data-state');
      const hiddenShot = await capture(s, `${o.out ?? 'smoke'}-hidden`);

      // C puts the camera behind the player and back.
      const viewMode = (): Promise<string> => s.page.evaluate(() => window.__game!.viewMode());
      const views = [await viewMode()];
      await s.page.keyboard.press('KeyC');
      views.push(await viewMode());
      await s.page.waitForTimeout(300);
      const behindShot = await capture(s, `${o.out ?? 'smoke'}-behind`);
      await s.page.keyboard.press('KeyC');
      views.push(await viewMode());

      // Weapons: a number key selects one, Tab goes to the next one. The bar at the bottom shows the selected weapon.
      const selectedSlot = (): Promise<string | null> =>
        s.page.locator('.hud-slot.selected').first().getAttribute('data-weapon', { timeout: 2000 }).catch(() => null);
      await s.page.keyboard.press('Digit3');
      await s.page.waitForTimeout(150);
      const nunchaku = await state();
      const nunchakuSlot = await selectedSlot();
      const pickShown = (await s.page.locator('.hud-pick').textContent()) === 'NUNCHAKU';
      await hold('Enter', 500);
      const shot = await capture(s, o.out ?? 'smoke');
      await s.page.keyboard.press('Tab');
      await s.page.waitForTimeout(150);
      const stars = await state();
      const starsSlot = await selectedSlot();
      // With the stars selected, the attack key throws.
      await hold('Enter', 200);
      await s.page.waitForTimeout(100);
      const thrown = await state();
      await s.page.keyboard.press('Digit1');
      await hold('Enter', 300);
      await hold('KeyG', 200);
      const fought = await state();

      // Help: H opens it and stops the game; a click on a key cap and a key press change the key; Escape closes it.
      await s.page.keyboard.press('KeyH');
      const panel = s.page.locator('.help-panel');
      const helpOpens = await panel.isVisible();
      const paused = await state();
      await s.page.waitForTimeout(300);
      const stillPaused = await state();
      await s.page.locator('.help-key[data-command="jump"][data-slot="1"]').click();
      await s.page.keyboard.press('KeyJ');
      const rebound = (await s.page.locator('.help-key[data-command="jump"][data-slot="1"]').textContent()) === 'J';
      // Picture quality: a click changes it while the game is open, and the browser keeps the choice.
      const canvasWidth = (): Promise<number> => s.page.evaluate(() => (document.getElementById('game') as HTMLCanvasElement).width);
      const widthBefore = await canvasWidth();
      await s.page.locator('.help-key[data-quality="low"]').click();
      await s.page.waitForTimeout(300);
      const qualityChanges = (await canvasWidth()) < widthBefore
        && (await s.page.evaluate(() => localStorage.getItem('kung-fu-warrior.quality'))) === 'low';
      await s.page.locator('.help-key[data-quality="high"]').click();
      await s.page.waitForTimeout(300);
      const qualityBack = (await canvasWidth()) >= widthBefore;
      const helpShot = await capture(s, `${o.out ?? 'smoke'}-help`);
      await s.page.keyboard.press('Escape');
      const helpCloses = !(await panel.isVisible());
      await s.page.waitForTimeout(400);
      const y0 = (await state()).player.y;
      await hold('KeyJ', 250);
      const jumped = (await state()).player.y > y0 + 0.3;
      // The button in the corner opens the same panel; "Default keys" takes the change back.
      await s.page.locator('.help-button').click();
      const buttonOpens = await panel.isVisible();
      await s.page.locator('.help-action[data-action="reset"]').click();
      const resets = (await s.page.locator('.help-key[data-command="jump"][data-slot="1"]').textContent()) === '-';
      await s.page.locator('.help-action[data-action="close"]').click();
      // The block is up while its key is down.
      await s.page.keyboard.down('Period');
      await s.page.waitForTimeout(200);
      const blockUp = (await state()).player.block > 0;
      await s.page.keyboard.up('Period');
      await s.page.waitForTimeout(150);
      const blockDown = (await state()).player.block === 0;

      const after = await state();
      const moved = round(before.player.z - walked.player.z);
      const ticks = after.tick - before.tick;
      const checks = {
        ticksAdvanced: ticks, movedForwardMetres: moved, loopRuns: ticks > 60, inputWorks: moved > 3,
        arrowTurns: round(turned.player.yaw - walked.player.yaw) > 0.3,
        pageUpStepsAside: Math.hypot(stepped.player.x - turned.player.x, stepped.player.z - turned.player.z) > 1,
        numberKeySelectsWeapon: nunchaku.player.weapon === 'nunchaku', hudShowsWeapon: nunchakuSlot === 'nunchaku' && pickShown,
        tabSelectsNextWeapon: stars.player.weapon === 'shuriken' && starsSlot === 'shuriken',
        attackThrowsStar: thrown.player.shurikens < stars.player.shurikens, bareHands: fought.player.weapon === 'fists',
        stealthKeyHides: hidden.player.stealth > 0 && hidden.player.stealthCooldown > hidden.player.stealth,
        cameraKeySwitchesView: views.join() === 'first,third,first',
        hudShowsStealth: readyState === 'ready' && hiddenState === 'on',
        hudShowsScore: (await s.page.locator('.hud-score').textContent())?.startsWith('SCORE') ?? false,
        helpOpens, helpPausesGame: stillPaused.tick === paused.tick, rebound,
        qualityChanges, qualityBack, helpCloses, newKeyWorks: jumped, buttonOpens, resets,
        blockKey: blockUp && blockDown,
      };
      const consoleErrors = [...s.consoleErrors];
      if (!checks.loopRuns) consoleErrors.push('smoke: the real-time loop did not advance');
      if (!checks.inputWorks) consoleErrors.push('smoke: keyboard input did not move the player');
      for (const [name, value] of Object.entries(checks)) if (value === false) consoleErrors.push(`smoke: check "${name}" failed`);
      const shots = [shot, hiddenShot, behindShot, helpShot];
      return { backend: await s.page.evaluate(() => window.__game!.backend), checks, state: after, shots, consoleErrors };
    } finally {
      await closeSession(s);
    }
  },

  /** Sound: the page with all sounds, the start in the real game, and the events of some played scenes (`soundCheck.ts`). */
  async sounds(o) {
    const s = await openSession({ ...o, size: o.size === '1280x720' ? '640x360' : o.size }, { scene: 'sounds' }, '__sounds', false);
    try {
      const result = await checkSounds(s.browser, s.baseUrl, s.page, s.consoleErrors);
      return { ...result, consoleErrors: s.consoleErrors };
    } finally {
      await closeSession(s);
    }
  },

  /**
   * End-to-end check of the level change in the playable build: the bot clears the level, the door opens,
   * the bot goes through it, and the page must load the next level with the health of the player.
   */
  async travel(o) {
    const s = await openSession(o, { level: o.level!, seed: o.seed! }, '__game', false);
    try {
      const first = await s.page.evaluate(() => window.__game!.state());
      let cleared = first;
      for (let i = 0; i < 40 && cleared.status === 'playing'; i++) {
        cleared = await s.page.evaluate(() => window.__game!.bot(300));
        if (cleared.exitOpen && i % 4 === 0) await capture(s, `${o.out ?? 'travel'}-door`);
      }
      const doorShot = await capture(s, `${o.out ?? 'travel'}-won`);
      // The page loads the next level by itself.
      const loaded = (from: string): boolean => window.__game !== undefined && window.__game.state().level !== from;
      await s.page.waitForFunction(loaded, first.level, { timeout: 30_000 }).catch(() => undefined);
      await s.page.waitForTimeout(500);
      const next = await s.page.evaluate(() => window.__game!.state());
      const shot = await capture(s, o.out ?? 'travel');
      const checks = {
        cleared: cleared.status === 'won', from: first.level, to: next.level, nextLevelLoaded: next.level !== first.level,
        healthCarried: next.player.hp === cleared.player.hp,
        weaponsCarried: next.player.weapons.toSorted().join() === cleared.player.weapons.toSorted().join(),
        scoreCarried: cleared.player.score !== 0 && next.player.score === cleared.player.score, score: next.player.score,
        hp: next.player.hp, shurikens: next.player.shurikens,
      };
      const consoleErrors = [...s.consoleErrors];
      for (const [name, value] of Object.entries(checks)) if (value === false) consoleErrors.push(`travel: check "${name}" failed`);
      return { checks, state: next, shots: [doorShot, shot], consoleErrors };
    } finally {
      await closeSession(s);
    }
  },

  /**
   * Plays all moves of the hero with each weapon in the two views, and a fight with each kind of person, and measures each bone,
   * hand and weapon tip between two pictures (`GameBridge.track`).
   */
  async smooth(o) {
    const s = await openSession({ ...o, size: '320x180' }, { level: 'hill', seed: o.seed!, weapons: 'all', stars: '30' }, '__game');
    try {
      const wanted = o.weapon?.split(',');
      const weapons = WEAPONS.filter((w) => !wanted || wanted.includes(w));
      const jumps: Record<string, unknown>[] = [];
      const largest: Record<string, string> = {};
      const url = s.page.url();
      const check = async (name: string, work: (page: Page) => Promise<TrackJump[]>): Promise<void> => {
        const page = await s.browser.newPage({ viewport: { width: 320, height: 180 } });
        page.on('pageerror', (e) => s.consoleErrors.push(`${name}: ${e.message}`));
        await page.goto(url);
        await page.waitForFunction(() => Boolean(window.__game), undefined, { timeout: 60_000 });
        const steps = await work(page);
        await page.close();
        const top = steps.reduce((a, b) => (b.metres > a.metres ? b : a), { metres: 0, point: 'nothing', label: '' });
        if (top.metres === 0) s.consoleErrors.push(`smooth: ${name}: nothing moved`);
        largest[name] = `${top.metres} m, ${top.point}, ${top.label}`;
        for (const j of steps.filter((t) => t.jump)) jumps.push({ in: name, ...j });
      };
      const jobs: (() => Promise<void>)[] = [];
      for (const weapon of weapons) {
        for (const view of ['third', 'first'] as const) {
          jobs.push(() => check(`${weapon}, ${view} person`, (page) => page.evaluate(({ view, weapon, parts, fps }) => {
            const g = window.__game!;
            g.view(view);
            g.track([{ label: 'start', ticks: 90, action: { weapon } }], 60);
            return g.track(parts, fps, 200, 0.01);
          }, { view, weapon, parts: heroMoves(weapon, WEAPONS), fps: TRACK_FPS })));
        }
      }
      if (!wanted) {
        const kinds = ['guard', 'recruit', 'swordsman', 'chainman', 'ninja', 'brute', 'archer', 'brawler', 'shogun', 'villager-worker'];
        for (const kind of kinds) {
          jobs.push(() => check(kind, (page) => page.evaluate(async ({ kind, parts, fps }) => {
            const g = window.__game!;
            g.view('third');
            const { player } = g.state();
            await g.spawn(kind, player.x, player.y + 0.1, player.z - 2, Math.PI);
            g.track([{ label: 'start', ticks: 40, action: {} }], 60);
            return g.track(parts, fps, 200, 0.01);
          }, { kind, parts: fightMoves(), fps: TRACK_FPS })));
        }
      }
      // Some pages at a time: each loads the level.
      await Promise.all(Array.from({ length: 6 }).map(async () => {
        for (let job = jobs.shift(); job; job = jobs.shift()) await job();
      }));
      const consoleErrors = [...s.consoleErrors];
      if (jumps.length > 0) consoleErrors.push(`smooth: ${jumps.length} jumps of a pose`);
      return { largest, jumps: jumps.sort((a, b) => Number(b.metres) - Number(a.metres)).slice(0, 60), consoleErrors };
    } finally {
      await closeSession(s);
    }
  },

  /** Script: JSON array of `{ "op": "step"|"bot"|"camera"|"debug"|"hud"|"view"|"teleport"|"spawn"|"shot"|"state", ... }`. */
  async run(o) {
    if (!o.script) throw new Error('run needs --script <file.json>');
    const ops = JSON.parse(readFileSync(resolve(o.script), 'utf8')) as ScriptOp[];
    const s = await openSession(o, { level: o.level!, seed: o.seed! }, '__game');
    try {
      const shots: ShotInfo[] = [];
      const states: unknown[] = [];
      for (const op of ops) {
        if (op.op === 'shot') {
          shots.push(await capture(s, String(op.name ?? `run-${shots.length}`)));
          continue;
        }
        const state = await s.page.evaluate(async (a) => {
          const g = window.__game!;
          switch (a.op) {
            case 'step': return g.step(a.n ?? 1, a.action ?? {});
            case 'bot': return g.bot(a.n ?? 1);
            case 'camera': {
              if (!a.pos || !a.target) g.camera(null);
              else if (a.follow !== undefined) {
                // Camera relative to the place of the player or of an enemy (`follow`: "player" or the index of the enemy).
                const state = g.state();
                const who = a.follow === 'player' ? state.player : state.enemies[Number(a.follow)] ?? state.player;
                const at = (p: number[]): [number, number, number] => [p[0]! + who.x, p[1]! + who.y, p[2]! + who.z];
                g.camera({ pos: at(a.pos), target: at(a.target), fov: a.fov });
              } else g.camera({ pos: a.pos, target: a.target, fov: a.fov });
              break;
            }
            case 'debug': g.debug(a.flags ?? {}); break;
            case 'hud': g.hud(Boolean(a.visible)); break;
            case 'view': g.view(a.mode === 'third' ? 'third' : 'first'); break;
            case 'teleport': g.teleport(a.x ?? 0, a.y ?? 0, a.z ?? 0); break;
            case 'spawn': await g.spawn(a.kind ?? 'guard', a.x ?? 0, a.y ?? 0, a.z ?? 0, a.yaw ?? 0); break;
            case 'state': return g.state();
            default: throw new Error(`Unknown op ${String(a.op)}`);
          }
          await g.render();
          return null;
        }, op);
        if (op.op === 'state' && state) states.push(state);
      }
      return { ...(await gameResult(s)), states, shots, consoleErrors: s.consoleErrors };
    } finally {
      await closeSession(s);
    }
  },
};

const round = (v: number): number => Math.round(v * 100) / 100;

async function main(): Promise<void> {
  const { values, positionals } = parse(process.argv.slice(2));
  const name = positionals[0] ?? 'help';
  const command = commands[name];
  if (!command) {
    console.log(HELP);
    process.exitCode = name === 'help' ? 0 : 2;
    return;
  }
  try {
    const result = await command(values);
    const shots = (result.shots ?? []) as ShotInfo[];
    const errors = (result.consoleErrors ?? []) as string[];
    const ok = errors.length === 0 && shots.every((s) => !s.blank);
    const text = JSON.stringify({ ok, command: name, ...result }, null, 1);
    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(join(OUT_DIR, 'last-result.json'), text);
    console.log(text);
    if (!ok) process.exitCode = 1;
  } catch (error) {
    console.log(JSON.stringify({ ok: false, command: name, error: error instanceof Error ? error.message : String(error) }, null, 1));
    process.exitCode = 1;
  }
}

await main();
