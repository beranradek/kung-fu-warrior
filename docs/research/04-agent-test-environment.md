# 04 - Agent-facing test environment

Date: 2026-12-28. Scope: how the AI coding agent sees, drives and measures the game (three.js, Rapier, Vite, Vitest, Linux).
Claims without a local check or a primary source are marked "unverified".

## Summary

- Headless Chrome 158 renders WebGL2 and WebGPU on this machine with the Intel GPU. Xvfb is not necessary.
- Default headless Chrome uses SwiftShader (CPU) for WebGL2 and gives no WebGPU adapter. Flags are mandatory.
- Build one bridge (`window.__game`) and one CLI (`npm run game -- <cmd>`). The agent uses only the CLI.
- The test drives time: `step(n)` with a fixed 1/60 s tick. No `requestAnimationFrame` in test mode.
- Each visual result comes with numbers (JSON) and console errors. Images are for review, numbers are for assertions.
- Most game logic tests run in Node without GPU (pure simulation + Rapier, golden state hashes).

## 1. Headless rendering on Linux

### Flags

| Flag | Function |
|---|---|
| `--headless=new` | Only headless mode in Chrome 132+ (old mode is now the separate `chrome-headless-shell`). Playwright `headless: true` |
| `--use-angle=vulkan` | WebGL2 through ANGLE on Vulkan (hardware) |
| `--use-gl=angle --use-angle=gl` | WebGL2 through ANGLE on OpenGL ES (hardware), no WebGPU |
| `--enable-features=Vulkan` | Vulkan for compositing. Necessary for a hardware WebGPU adapter on Linux |
| `--enable-unsafe-webgpu` | Enables WebGPU on Linux and disables the adapter blocklist |
| `--ignore-gpu-blocklist` | Use the GPU although the driver is on the blocklist |
| `--use-webgpu-adapter=swiftshader` | Force the CPU WebGPU adapter |
| `--use-angle=swiftshader --enable-unsafe-swiftshader` | Force CPU WebGL. Automatic fallback is deprecated since Chrome 130 |
| `--disable-vulkan-surface` | In Chrome docs for GPU servers without display. Not necessary here |
| `--no-sandbox` | Only for root in containers (CI). Do not use locally |

### Profiles for this project

| Profile | Args | Use |
|---|---|---|
| `hw` (default) | `--use-angle=vulkan --enable-features=Vulkan --enable-unsafe-webgpu --ignore-gpu-blocklist` | Local agent loop, perf |
| `sw` | `hw` args, but `--use-angle=swiftshader --enable-unsafe-swiftshader --use-webgpu-adapter=swiftshader` | CI without GPU (mix unverified) |

### Detect the backend

- WebGL2: `gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)` with `WEBGL_debug_renderer_info`. "SwiftShader" or "llvmpipe" = CPU.
- WebGPU: `adapter.info.vendor/architecture` and `adapter.info.isFallbackAdapter`. `architecture: "swiftshader"` = CPU.
- three.js: `renderer.backend.isWebGPUBackend` (WebGPURenderer falls back to WebGL2 silently).
- `chrome://gpu` gives the full report (feature status, driver, workarounds). Use for diagnosis only, text is hard to parse.
- The harness must print the backend in each JSON result and fail if `--require-hw` is set and the backend is CPU.

### Known problems

- Wrong flags do not give an error. The result is a slow CPU renderer or a blank image. Always assert "not blank".
- `--enable-unsafe-webgpu` alone gave a fallback adapter that rendered a blank white canvas with no error (verified here).
- Lavapipe (Mesa llvmpipe Vulkan) is present here as a second Vulkan device. Chrome did not select it in any test.
- Xvfb gives no benefit with new headless. It worked here headful with the GPU, but the path is slower to start.
- Headless `requestAnimationFrame` is locked to 60 Hz (16.67 ms measured). Do not measure max FPS with rAF.
- SwiftShader has no MSAA parity with GPU drivers. Edge pixels differ (see section 2).

## 2. Deterministic visual testing

| Topic | Practice |
|---|---|
| Time | Game loop takes `dt` as input. Test mode: no rAF loop, only `step(n)` with fixed `1/60` s |
| Clock | No `Date.now()`/`performance.now()` in simulation. One injected `Clock`. Tick counter is the only time source |
| RNG | Seeded PRNG (for example mulberry32 or sfc32) per system. `Math.random` is forbidden by ESLint `no-restricted-properties` |
| Animations | `AnimationMixer.setTime(t)` or `mixer.update(fixedDt)` from the tick. Particles and shaders get `uTime = tick / 60` |
| Async load | `await __game.ready()` before the first step. Assets, shader compile (`renderer.compileAsync`) and fonts complete |
| Capture | Render, then read the canvas in the same task (`toDataURL`/`toBlob`). No `preserveDrawingBuffer` necessary |
| Size | Fixed viewport, `deviceScaleFactor: 1`, `renderer.setPixelRatio(1)` |
| Physics | Rapier fixed `timestep`, same order of body creation, snapshot hash as check |

- Playwright `page.clock` controls `Date`, `performance.now`, timers and rAF. In the test `runFor(1000)` gave 63 and 64 rAF calls
  in two runs. It is not frame-exact. Use it only to freeze UI timers, not to drive the game.
- Canvas capture vs `page.screenshot`: canvas capture was 9 ms vs 120-190 ms, pixel-identical for the same frame, and
  does not include DOM HUD. Use canvas capture for 3D checks and `page.screenshot` when the HTML HUD is in scope.
- A canvas read in a later task returned a fully transparent image (verified). Always render and read in one bridge call.

### Pixel diff tools

| Tool | Notes |
|---|---|
| pixelmatch 8 | Pure JS, YIQ color threshold (default 0.1), anti-alias detection. Good default for the CLI `diff` command |
| odiff 4 | Native binary, fast on large images, same idea. Use if diffs become slow. Speed claim unverified here |
| Playwright `toHaveScreenshot` | pixelmatch inside. `threshold` (default 0.2), `maxDiffPixels`, `maxDiffPixelRatio`. Retries until stable |
| Vitest `toMatchScreenshot` | Browser mode, since Vitest 4. Same comparator options. Baselines per browser and platform |

### GPU non-determinism (measured, 640x360 three.js scene)

| Compare | Diff pixels at threshold 0 | At threshold 0.1 |
|---|---|---|
| Same flags, two launches (hw-hw, sw-sw) | 0 | 0 |
| Intel WebGPU vs Intel WebGL2 | 1845 (0.8 %) | 37 |
| Intel WebGL2 vs SwiftShader WebGL2 | 958 (0.4 %) | 186 |

### Golden image policy

- Goldens are valid for one backend only. Name them `<scenario>.<view>.<backend>.png` (for example `dojo.front.sw-webgl2.png`).
- Commit only a small set (about 10-30) of stable scenes. Work screenshots are never committed.
- Tolerance: pixelmatch threshold 0.1 and `maxDiffPixelRatio` 0.002 for the same backend. Do not compare across backends.
- The agent must not update goldens to make a test pass. Update needs an explicit command (`golden --update`)
  and a reason in the commit.
- Prefer numeric assertions (section 4). Use goldens for look regressions that numbers cannot catch.

## 3. Debug and automation bridge

- One object `window.__game`, present only if `import.meta.env.DEV` or `?test=1`. Tree-shaken from production.
- All methods are async, take and return plain JSON. No three.js objects cross the bridge.
- Each call returns only data. Errors throw with a clear message (entity id not found, level not found).
- URL params select the start state so that a failure is reproducible with one URL:
  `?test=1&scene=dojo&seed=42&cam=front&debug=colliders,bones&paused=1&backend=webgl`.
- Scenes: `game` (levels), `viewer` (one asset), `gallery` (all assets in a grid), `sandbox` (empty floor + spawn).

### Debug draw layers

| Layer | Source |
|---|---|
| `colliders` | Rapier `world.debugRender()` vertices in `LineSegments` |
| `navmesh` | Navmesh polygons and current agent paths |
| `bones` | `SkeletonHelper`, joint labels optional |
| `wireframe` | Material override `wireframe: true` |
| `bounds` | `Box3Helper` per entity, with id label |
| `hitboxes` | Attack and hurt volumes, colored by state (active, recovery) |
| `axes`, `grid` | World axes, 1 m grid for scale |
| `labels` | Entity id and name projected to screen (CSS2D or sprite) |
| `ai` | View cones, target lines, state names |

Render modes for the whole frame: `lit`, `unlit`, `normals`, `depth`, `ids` (flat color per entity), `overdraw`.

### Asset viewer and gallery

- `viewer?asset=<id>`: neutral light, 1 m grid, bounding box size in meters as overlay text.
- Turntable: N views at equal yaw steps (default 8), one contact sheet.
- Ortho set: front, back, left, right, top + one perspective 3/4 view, same scale, in one sheet.
- Animation sheet: clip sampled at K equal times (default 8-12), fixed side camera, frame number and time in each cell.
  Add root motion trail and foot contact markers as an option.
- Output for each: PNG sheet + JSON (bounds, triangle count, bone count, clip names, durations, root motion delta).

### Compare with MCP servers

| Tool | Strong points | Weak points for this use |
|---|---|---|
| Own CLI + bridge | Deterministic, game-aware, small JSON, repeatable in tests and CI, one command per question | Must be built and kept |
| Playwright MCP / `@playwright/cli` | Generic page control, accessibility snapshot, no code necessary | Snapshot is useless for a canvas. No stepping |
| Chrome DevTools MCP | Performance traces with insights, console and network lists, heap snapshots | Runs real time. Large tool schema in context |

- Rule: own CLI for all routine work. Chrome DevTools MCP only for deep performance or memory diagnosis on a running dev server.
- Token cost comparisons of MCP vs CLI in public sources disagree. Treat as unverified.

## 4. How the agent inspects 3D results

- One image per question. Prefer a labelled contact sheet to many single images.
- Image size: Claude models 4.7+ use up to 2576 px long edge (4784 visual tokens max), older models 1568 px. Cost is
  `ceil(w/28) * ceil(h/28)` tokens. More than 20 images in one request sets a stricter per-image limit.
- Defaults: single shot 1280x720 (about 1200 tokens). Sheet max 2048 px long edge, cells min 320 px wide. Larger gets downscaled.
- Each cell has a burned-in label (view name, tick, time). Without labels the agent cannot map cells to cameras.
- Use overlays for scale and identity: 1 m grid, axes, entity ids, bounding boxes with size.
- Use debug passes for specific questions: `ids` (what is where, occlusion), `depth` (clipping, z-fight),
  `normals` (flipped faces), `wireframe` (density), `colliders` (physics shape vs mesh).
- Motion: no video. Sample 6-12 frames at fixed tick steps and tile them (`ffmpeg ... tile=4x3`). Add a top-down path plot if
  position matters.
- A/B: `diff` command gives a 3-cell sheet (before, after, diff mask) + changed pixel count and bounding box of the change.
- Always send numbers with the image, in the same JSON:
  - camera pose, backend, tick, seed, image path, image size
  - entity count per type, player state, world AABB per entity, screen-space rect per entity (is it in view, how large)
  - bone world positions for named joints (hand, foot, head), foot height above ground, penetration depth
  - `blank: true/false`, mean luminance, percent of pixels equal to clear color
  - console errors, warnings, page errors, failed requests, shader compile errors since the last command
- Console capture: `page.on('console')`, `page.on('pageerror')`, `page.on('requestfailed')`. A command with new errors exits non-zero.

## 5. Headless simulation tests in Node

- Architecture rule: `src/sim` has no import of three.js renderers, DOM or `window`. Rendering reads sim state, never writes it.
- Rapier runs in Node (WASM). `@dimforge/rapier3d-compat` is deterministic on one machine (verified: same hash in 4 runs).
  Cross-machine bit-exact results need `@dimforge/rapier3d-deterministic-compat` (slower, per Rapier docs).
- Input is data: `InputFrame { tick, move, look, buttons }`. Keyboard and mouse only produce frames. Tests and bots do the same.
- Replay: record `{ seed, level, frames[] }` to JSON. Replay in Node and in browser must give the same state hash.
- Golden state hash: hash of `world.takeSnapshot()` + own state at ticks N. On mismatch, print the first tick that differs and
  a field-level diff of the JSON state (hash alone is not actionable).
- Property tests (fast-check 5): random input sequences. Invariants: no NaN, player inside level bounds, no tunnelling through
  floor, health in range, entity count below cap, same seed gives same hash.
- Bot smoke tests: scripted or simple AI player completes each level in fewer than N ticks, with no errors. Runs in seconds.
- Skeletal hit detection that needs bone transforms: three.js `AnimationMixer` and `Skeleton` work in Node without a renderer
  (unverified here). Keep hit volumes in sim space so that Node tests cover combat.

## 6. Performance testing

| Metric | How | Notes |
|---|---|---|
| Sim time per tick | `performance.now()` around `sim.step` in Node and browser | Stable, good for CI budgets |
| CPU frame time | Time around `step + render`, 300 frames, p50/p95/max | `renderAsync` returns before the GPU completes |
| GPU time | WebGPU `timestamp-query` (three.js `trackTimestamp`), WebGL2 `EXT_disjoint_timer_query_webgl2` | Both present on `hw` here |
| Scene cost | `renderer.info.render` (draw calls, triangles), `renderer.info.memory` (geometries, textures) | Deterministic. Best budget metric |
| Real frame pacing | rAF deltas in a 10 s real-time run | Capped at 60 Hz in headless |
| Trace | `browser.startTracing` / CDP `Tracing` (`gpu,viz,devtools.timeline`) | Perfetto or DevTools. Diagnosis only |
| Slow CPU | CDP `Emulation.setCPUThrottlingRate {rate: 4}` | Measured 51 ms to 155 ms for the same loop |
| Memory | CDP `Performance.getMetrics` `JSHeapUsedSize`, `renderer.info.memory` after reload | Leaks: count must return to base |

- Budgets as tests: assert deterministic numbers hard (draw calls <= 150, triangles <= 300k, textures <= 64).
  Assert time loosely (p95 frame <= 2x budget) and only on the `hw` profile.
- Uncapped frame rate flags (`--disable-gpu-vsync --disable-frame-rate-limit`) are unverified here.
- CI caveat: shared runners have noisy CPU and no GPU. In CI assert only counts and sim tick time with a wide margin.
- Warm up: discard the first 60 frames (shader compile, JIT).

## 7. Tooling and CI

Current stable versions on npm (checked 2026-12-28):

| Package | Version | Package | Version |
|---|---|---|---|
| vite | 8.4.6 | three | 0.188.0 |
| vitest, @vitest/browser-playwright | 5.1.2 | @dimforge/rapier3d-compat | 0.21.0 |
| playwright, @playwright/test | 1.66.1 | typescript | 7.1.2 |
| eslint | 10.17.0 | typescript-eslint | 8.77.0 |
| pixelmatch | 8.0.0 | odiff-bin | 4.5.1 |
| fast-check | 5.0.1 | chrome-devtools-mcp | 1.17.0 |
| @playwright/mcp | 0.0.88 | @playwright/cli | 0.1.27 |

- Test layers: Vitest node project (`src/sim`, most tests) - Vitest browser project or Playwright Test (render, bridge, goldens) -
  CLI smoke (`game smoke`).
- Use system Chrome (`channel: 'chrome'` or `executablePath: '/usr/bin/google-chrome'`). Playwright's bundled headless shell is
  the old headless mode and its GPU behavior differs (unverified here).
- TypeScript: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`. ESLint flat config with typescript-eslint
  `strictTypeChecked`. Ban `Math.random`, `Date.now`, `performance.now` inside `src/sim`.
- GitHub Actions: standard hosted runners have no GPU. GPU larger runners (Tesla T4) need a Team or Enterprise plan and cost
  more per minute. Plan: CI runs Node sim tests + `sw` render smoke + count budgets. `hw` goldens and time budgets run locally.
- CI steps: `npm ci` - lint - typecheck - `vitest run` - `playwright install --with-deps chrome` - render smoke - upload
  `.agent/` as artifact on failure.

## 8. Verified on this machine

Machine: Intel Arrow Lake-U integrated GPU (0x7d41), Mesa 26.2.4, Vulkan 1.4.354, Wayland session, Linux 7.0, 14 CPU, 30 GB RAM.
Chrome 158.0.8127.107, Node 24.24.0, playwright-core 1.66.1, three 0.188.0, ffmpeg 8.0.1. Scratch dir `/tmp/kfw-scratch` (deleted).

| Command | Result |
|---|---|
| `nvidia-smi` | Not installed. No NVIDIA GPU |
| `lspci \| grep -i vga` | `Intel Corporation Arrow Lake-U [Intel Graphics]` |
| `vulkaninfo --summary` | GPU0 Intel(R) Graphics (ARL), Mesa driver. GPU1 llvmpipe (LLVM 22.1.2), CPU |
| `glxinfo -B` | Mesa Intel(R) Graphics (ARL), OpenGL 4.6, accelerated: yes |
| `which xvfb-run` | `/usr/bin/xvfb-run` present |

Playwright `chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args })`, page on `http://localhost`:

| Args | WebGL2 renderer | WebGPU adapter |
|---|---|---|
| none | SwiftShader (CPU) | null ("No available adapters") |
| `--ignore-gpu-blocklist` | SwiftShader (CPU) | null |
| `--disable-gpu` | SwiftShader (CPU) | null |
| `--use-gl=angle --use-angle=gl --ignore-gpu-blocklist` | Intel, OpenGL ES 3.2 (hardware) | null |
| `--use-angle=vulkan --enable-features=Vulkan --enable-unsafe-webgpu --ignore-gpu-blocklist` | Intel, Vulkan 1.4.354 (hardware) | intel, xe-lpg, not fallback |
| `--enable-unsafe-webgpu` (with or without `--enable-features=Vulkan`) | SwiftShader (CPU) | swiftshader fallback, blank output |
| `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader` | SwiftShader (CPU) | null |
| line 5 args + `--use-webgpu-adapter=swiftshader` | Intel, Vulkan (hardware) | swiftshader, correct image |

Other checks:

- three.js 0.188 `WebGPURenderer` scene (box, torus knot, grid, 2 lights), 640x360: correct image on Intel WebGPU, Intel WebGL2
  (`forceWebGL`), SwiftShader WebGL2 and SwiftShader WebGPU (last table line). `renderer.info`: 4 draw calls, 4109 triangles.
- Same scene with only `--enable-unsafe-webgpu`: `backend = webgpu`, canvas fully transparent, page screenshot white, no error.
- `timestamp-query` feature: present on the Intel adapter. `EXT_disjoint_timer_query_webgl2`: present on hardware ANGLE.
- Two launches with the same flags gave byte-identical PNG (hardware and SwiftShader). Cross-backend diffs: see section 2.
- `xvfb-run -a node script` with `headless: false` and the line 5 args: Intel WebGPU adapter, correct image.
- `page.clock.install` + `runFor(1000)`: `performance.now` moved 1000 ms, rAF count 63 or 64.
- `@dimforge/rapier3d-compat` 0.21.0 in Node: 200 boxes, 600 steps, snapshot SHA-1 `c9629e05f0e7` in 4 runs, 0.35-0.54 ms/step.
- `ffmpeg -i f_%03d.png -vf "scale=320:-1,tile=3x2:padding=4" sheet.png` gave a 968x364 sheet. `xstack` + `drawtext` works.
- CDP `Emulation.setCPUThrottlingRate`, `Performance.getMetrics` and `browser.startTracing` work in headless (4465 trace events).

Not verified: the full `sw` profile in one launch (WebGL2 and WebGPU both on CPU), GitHub Actions behavior, Lavapipe in Chrome.

## 9. Proposed design

### CLI

Entry: `npm run game -- <command> [options]` (file `tools/game-cli/main.ts`, run with Node type stripping or `tsx`).
A daemon keeps Vite and one Chrome page alive (`game up`). Each command connects, runs, prints one JSON object to stdout.
Exit code 0 = ok, 1 = assertion or console error, 2 = harness failure. Global options: `--profile hw|sw`, `--backend webgpu|webgl`,
`--scene <id>`, `--seed <n>`, `--size 1280x720`, `--out <dir>`, `--fresh` (reload page first).

| Command | Arguments | Output (JSON + files in `.agent/`) |
|---|---|---|
| `up` / `down` / `status` | - | Server URL, Chrome version, backend, renderer string |
| `load` | `<scene> [--seed n] [--paused]` | Scene id, entity counts, load time, errors |
| `step` | `<ticks> [--input file.json]` | Tick, state hash, events (hits, deaths) |
| `input` | `--move x,z --look yaw,pitch --buttons a,b --ticks n` | Same as `step` |
| `state` | `[--entity id] [--fields a,b]` | State dump (filtered) |
| `shot` | `[--cam name\|pos:x,y,z;look:x,y,z] [--layers a,b] [--mode lit\|ids\|depth] [--hud]` | PNG path, blank check, visible entities |
| `views` | `[--target id] [--set ortho6\|turntable8]` | One labelled sheet PNG + per-view JSON |
| `seq` | `--ticks n --every k [--cam ...]` | Tiled sheet PNG of frames + state per frame |
| `asset` | `<assetId> [--clip name] [--frames 8]` | Ortho sheet, turntable sheet, animation sheet, asset metrics |
| `teleport` / `spawn` / `camera` | Entity or camera pose arguments | New pose or entity id |
| `debug` | `--layers colliders,bones,... \| --off` | Active layers |
| `diff` | `<a.png> <b.png> [--threshold 0.1]` | Diff pixels, ratio, change bbox, 3-cell sheet PNG |
| `golden` | `<scenario> [--update --reason "..."]` | Pass or fail, diff sheet path |
| `perf` | `[--frames 300] [--cpu-throttle 4] [--trace]` | p50/p95/max frame ms, GPU ms, draw calls, triangles, heap, budgets |
| `replay` | `<recording.json> [--shots-every k]` | Final hash, first divergent tick, optional sheet |
| `smoke` | - | All scenes load, 120 ticks, no errors, not blank |
| `logs` | `[--since-last]` | Console errors and warnings, page errors, failed requests |
| `eval` | `<js expression>` | Raw result (escape hatch) |

Each result contains `{ ok, command, tick, seed, backend, files[], errors[], warnings[], ms }`.

### Bridge API

```ts
type Vec3 = [number, number, number];
type CameraSpec = { name: string } | { position: Vec3; lookAt: Vec3; fov?: number }
  | { ortho: 'front'|'back'|'left'|'right'|'top'; target: string };
type DebugLayer = 'colliders'|'navmesh'|'bones'|'wireframe'|'bounds'|'hitboxes'|'axes'|'grid'|'labels'|'ai';
type RenderMode = 'lit'|'unlit'|'normals'|'depth'|'ids'|'overdraw';
interface InputFrame { move?: [number, number]; look?: [number, number]; buttons?: string[] }
interface ShotOptions { camera?: CameraSpec; width?: number; height?: number; mode?: RenderMode;
  layers?: DebugLayer[]; label?: string }
interface ShotResult { dataUrl: string; width: number; height: number; blank: boolean; meanLuma: number;
  visible: { id: string; type: string; screenRect: [number, number, number, number]; distance: number }[] }
interface EntityState { id: string; type: string; position: Vec3; rotation: [number, number, number, number]; velocity: Vec3;
  aabb: { min: Vec3; max: Vec3 }; anim?: { clip: string; time: number }; hp?: number; state?: string }
interface GameState { tick: number; seed: number; scene: string; hash: string; player: EntityState; entities: EntityState[];
  counts: Record<string, number> }
interface PerfSample { frames: number; cpuMs: { p50: number; p95: number; max: number };
  gpuMs?: { p50: number; p95: number };
  simMs: { p50: number; p95: number }; drawCalls: number; triangles: number; geometries: number; textures: number; heapMb: number }

interface GameBridge {
  readonly version: string;
  ready(): Promise<{ backend: 'webgpu'|'webgl2'; renderer: string; fallback: boolean }>;
  loadLevel(scene: string, opts?: { seed?: number; params?: Record<string, string> }): Promise<GameState>;
  step(ticks: number, input?: InputFrame | InputFrame[]): Promise<{ tick: number; hash: string; events: unknown[] }>;
  setInput(input: InputFrame | null): Promise<void>;
  getState(filter?: { entity?: string; types?: string[] }): Promise<GameState>;
  getBones(entity: string, names?: string[]): Promise<Record<string, Vec3>>;
  setCamera(camera: CameraSpec): Promise<void>;
  teleport(entity: string, position: Vec3, yawDeg?: number): Promise<EntityState>;
  spawn(type: string, position: Vec3, props?: Record<string, unknown>): Promise<EntityState>;
  despawn(entity: string): Promise<void>;
  setDebug(layers: DebugLayer[], mode?: RenderMode): Promise<void>;
  setAnimation(entity: string, clip: string, time: number): Promise<void>;
  screenshot(opts?: ShotOptions): Promise<ShotResult>;
  perf(frames: number): Promise<PerfSample>;
  startRecording(): Promise<void>;
  stopRecording(): Promise<{ seed: number; scene: string; frames: InputFrame[] }>;
  listScenes(): Promise<string[]>;
  listAssets(): Promise<{ id: string; clips: string[]; triangles: number; bones: number }[]>;
}
declare global { interface Window { __game?: GameBridge } }
```

### Directory layout

| Path | Contents | Git |
|---|---|---|
| `src/sim/` | Pure simulation, Rapier, input frames, seeded RNG. No DOM | tracked |
| `src/render/` | three.js scene sync, debug layers, render modes | tracked |
| `src/bridge/` | `GameBridge` implementation, dev and test only | tracked |
| `src/scenes/` | `game`, `viewer`, `gallery`, `sandbox` | tracked |
| `tools/game-cli/` | CLI, daemon, Chrome launch profiles, sheet composer, diff | tracked |
| `tests/sim/` | Vitest node tests, property tests, bot runs | tracked |
| `tests/render/` | Browser tests, golden checks, budgets | tracked |
| `tests/replays/` | Recorded input JSON + expected hashes | tracked |
| `tests/golden/` | Golden PNG per backend | tracked |
| `.agent/shots/`, `.agent/sheets/`, `.agent/diffs/` | Work images, newest N kept (rotate at 200 files) | ignored |
| `.agent/traces/`, `.agent/logs/`, `.agent/daemon.json` | Traces, console logs, daemon port and PID | ignored |
| `test-results/`, `playwright-report/` | Test runner output | ignored |

### Agent feedback loop

```mermaid
flowchart TD
  A[Change code] --> B[Lint + typecheck + Vitest node sim tests]
  B -->|fail| A
  B -->|pass| C[game load + step with scripted input]
  C --> D[game state + logs: numeric assertions]
  D -->|errors or wrong numbers| A
  D -->|ok| E[game shot / views / seq / asset]
  E --> F[Agent reads PNG sheet from .agent/ + JSON]
  F -->|looks wrong| G[game debug layers or ids/depth mode, new shot]
  G --> A
  F -->|looks right| H[game perf budgets + golden check]
  H -->|over budget or diff| A
  H -->|pass| I[Add or update test, replay or golden, then done]
```

### Top pitfalls

- Blank or CPU-rendered output without an error. Assert backend and "not blank" in each shot.
- Real-time loop in tests. Any rAF or wall clock use makes results flaky.
- Goldens compared across backends or machines.
- Images without labels or numbers. The agent then guesses.
- Timing `renderAsync` and calling it GPU time.
- Sim code that reads from the scene graph. Node tests then become impossible.

## Sources

- Chrome headless + WebGPU/WebGL flags: https://developer.chrome.com/blog/supercharge-web-ai-testing
- WebGPU troubleshooting: https://developer.chrome.com/docs/web-platform/webgpu/troubleshooting-tips
- SwiftShader in Chromium: https://chromium.googlesource.com/chromium/src/+/main/docs/gpu/swiftshader.md
- SwiftShader fallback removal: https://groups.google.com/a/chromium.org/g/blink-dev/c/yhFguWS_3pM
- Playwright clock: https://playwright.dev/docs/clock - snapshots: https://playwright.dev/docs/test-snapshots
- Playwright agent CLI: https://playwright.dev/agent-cli/introduction
- Vitest visual regression: https://vitest.dev/guide/browser/visual-regression-testing - Vitest 4: https://vitest.dev/blog/vitest-4
- Rapier determinism: https://rapier.rs/docs/user_guides/javascript/determinism
- Rapier serialization: https://rapier.rs/docs/user_guides/javascript/serialization
- three.js timestamp queries: https://threejs.org/docs/pages/WebGPUTimestampQueryPool.html
- three.js forum, FPS and `renderAsync`: https://discourse.threejs.org/t/87297
- Claude vision limits: https://platform.claude.com/docs/en/build-with-claude/vision
- GitHub larger runners: https://docs.github.com/en/actions/reference/runners/larger-runners
- GitHub hosted runners: https://docs.github.com/en/actions/reference/runners/github-hosted-runners
- MCP vs CLI token use: https://www.checklyhq.com/blog/mcp-vs-cli-token-efficiency/
- Playwright vs Chrome DevTools MCP: https://stevekinney.com/writing/driving-vs-debugging-the-browser
- npm registry (`npm view <pkg> version`, 2026-12-28) for all versions in section 7
