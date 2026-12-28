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

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, '.agent');

const HELP = `Usage: npm run game -- <command> [options]

Commands
  shot     One screenshot of the game.            --steps N --bot N --cam=x,y,z:tx,ty,tz --debug colliders,skeleton,wireframe
  views    Overview sheet: first person + 3 fixed cameras in one image.  --steps N --bot N
  seq      Frame sequence as one tiled image.     --frames 8 --every 10 [--bot] --cam ...
  state    Game state as JSON, no image.          --steps N --bot N
  perf     Frame time and draw statistics.        --frames 300
  hands    Hand close up from six sides.          --pose grip|relaxed|pinch|fist|open [--left] [--prop]
  asset    Character viewer.                      --character guard [--clip walk --t 0.3 | --sheet 6] --view side --skeleton
  smoke    Real-time loop + real keyboard input for 2 s (end-to-end check of the playable build).
  run      Script of operations from a JSON file. --script file.json
  help     This text.

Common options
  --level courtyard   --seed 1   --size 1280x720   --out name   --no-hud
  --action "moveZ=1,melee=1"   held input for --steps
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
      view: { type: 'string', default: 'three-quarter' },
      skeleton: { type: 'boolean', default: false },
      pose: { type: 'string', default: 'relaxed' },
      left: { type: 'boolean', default: false },
      prop: { type: 'boolean', default: false },
      script: { type: 'string' },
      gl: { type: 'boolean', default: false },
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
  o: Options, query: Record<string, string>, readyFlag: '__game' | '__viewer' | '__hands', harness = true,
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
  const params = new URLSearchParams({ ...(harness ? { harness: '1' } : {}), ...query, ...(o.gl ? { gl: '1' } : {}) });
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

function parseAction(text: string | undefined): Record<string, number | boolean> {
  const out: Record<string, number | boolean> = {};
  for (const pair of (text ?? '').split(',').filter(Boolean)) {
    const [key, value = '1'] = pair.split('=');
    const boolKeys = ['jump', 'melee', 'throwShuriken'];
    out[key!.trim()] = boolKeys.includes(key!.trim()) ? value !== '0' : Number(value);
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
        frames, gpu, ...perf, stepMs: round(perf.stepMs), renderMs: round(perf.renderMs),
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
      const result = await s.page.evaluate(async ({ sheet, clip, t, view, skeleton }) => {
        const v = window.__viewer!;
        v.skeleton(skeleton);
        v.view(view as never);
        const layout = sheet > 0 ? v.sheet(sheet) : (v.pose(clip as never, t), null);
        await v.render();
        return { backend: v.backend, info: v.info(), layout };
      }, { sheet, clip, t: Number(o.t), view: o.view!, skeleton: o.skeleton ?? false });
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
        await s.page.evaluate(async ({ pose, left, prop, around, above }) => {
          const v = window.__hands!;
          v.show(pose, left, prop);
          v.view(around, above);
          await v.render();
        }, { pose: o.pose!, left: o.left ?? false, prop: o.prop ?? false, around, above });
        parts.push(await capture(s, `${name}-${label}`));
      }
      return { pose: o.pose, shots: [tile(parts.map((p) => p.path), 3, name)], parts, consoleErrors: s.consoleErrors };
    } finally {
      await closeSession(s);
    }
  },

  /** Uses the same path as a human player: requestAnimationFrame loop and keyboard events. */
  async smoke(o) {
    const s = await openSession(o, { level: o.level!, seed: o.seed! }, '__game', false);
    try {
      const before = await s.page.evaluate(() => window.__game!.state());
      await s.page.keyboard.down('KeyW');
      await s.page.waitForTimeout(1500);
      await s.page.keyboard.up('KeyW');
      await s.page.keyboard.down('KeyF');
      await s.page.waitForTimeout(300);
      await s.page.keyboard.up('KeyF');
      const shot = await capture(s, o.out ?? 'smoke');
      const after = await s.page.evaluate(() => window.__game!.state());
      const moved = round(before.player.z - after.player.z);
      const ticks = after.tick - before.tick;
      const checks = { ticksAdvanced: ticks, movedForwardMetres: moved, loopRuns: ticks > 60, inputWorks: moved > 3 };
      const consoleErrors = [...s.consoleErrors];
      if (!checks.loopRuns) consoleErrors.push('smoke: the real-time loop did not advance');
      if (!checks.inputWorks) consoleErrors.push('smoke: keyboard input did not move the player');
      return { backend: await s.page.evaluate(() => window.__game!.backend), checks, state: after, shots: [shot], consoleErrors };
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
            case 'camera': g.camera(a.pos && a.target ? { pos: a.pos, target: a.target } : null); break;
            case 'debug': g.debug(a.flags ?? {}); break;
            case 'hud': g.hud(Boolean(a.visible)); break;
            case 'view': g.view(a.mode === 'third' ? 'third' : 'first'); break;
            case 'teleport': g.teleport(a.x ?? 0, a.y ?? 0, a.z ?? 0); break;
            case 'spawn': g.spawn(a.kind ?? 'guard', a.x ?? 0, a.y ?? 0, a.z ?? 0, a.yaw ?? 0); break;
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
