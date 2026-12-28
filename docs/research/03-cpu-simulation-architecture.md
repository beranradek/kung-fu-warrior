# 03 - CPU use, simulation architecture and reusable abstractions

Status: research, 2026-12-28. Scope: game loop, architecture, physics, AI, JS performance, audio/save/assets, module layout.
Versions come from the npm registry on 2026-12-28. Claims that have no checked source are marked "unverified".
Items marked "proposal" are design recommendations of this report, not facts from a source.

## 0. Summary

- Split the code into a pure simulation (`sim`) and a presentation layer (`view`). `sim` has no DOM, no GPU, no three.js imports.
- `sim` advances in fixed ticks of 1/60 s. `view` draws at display rate and interpolates between the last two ticks.
- All inputs to `sim` are: level data, seed, and one `ActionFrame` per tick. Same inputs give the same state hash.
- Use Rapier 0.21.0 (WASM) for physics, recast-navigation 0.44.0 for navmesh, bitECS 0.4.0 behind our own `World` facade.
- Tests run the same `sim` in Node with Vitest: step N ticks, compare state hash or assert on components.

| Library | Version | Last publish | Use |
|---|---|---|---|
| three | 0.188.0 (r188) | 2026-12 | Render only (`view`) |
| @dimforge/rapier3d-deterministic-compat | 0.21.0 | 2026-09 | Physics in `sim` |
| bitecs | 0.4.0 | 2025-12 | ECS storage and queries |
| recast-navigation | 0.44.0 | 2026-10 | Navmesh, crowd |
| @gltf-transform/core | 4.5.1 | 2026-09 | Level build step in Node |
| vite / vitest | 8.4.6 / 5.1.2 | 2026-12 | Build, tests, benchmarks |

## 1. Game loop

Classic reference: "Fix Your Timestep" (Fiedler). The loop has an accumulator, a fixed `dt`, and render interpolation.

```mermaid
flowchart TD
  A[rAF callback: frameTime = now - last] --> B[Clamp frameTime to maxFrameTime]
  B --> C[accumulator += frameTime * timeScale]
  C --> D{accumulator >= dt and steps < maxSteps}
  D -- yes --> E[Sample input to ActionFrame, sim.step, tick += 1]
  E --> F[accumulator -= dt]
  F --> D
  D -- no --> G[alpha = accumulator / dt]
  G --> H[view.render: lerp previous and current transforms with alpha]
```

| Topic | Rule |
|---|---|
| Fixed step | `dt = 1/60 s`. Simulation time is the integer `tick`. Do not add float seconds in `sim`. |
| Interpolation | Keep previous and current transform for each drawn entity. `alpha = accumulator / dt`. |
| Spiral of death | Fiedler clamps frame time to 0.25 s. Proposal: clamp to 0.1 s and max 5 steps per frame, then drop the rest. |
| Frame pacing | Use `requestAnimationFrame`. Proposal: snap `frameTime` to the nearest refresh interval if within 0.5 ms. |
| Hidden tab | rAF stops. On return, the clamp removes the large delta. Auto-pause on `visibilitychange`. |
| Pause | Do not add time to the accumulator. `view` continues to draw (menus). |
| Time scale | Scale the real time that goes into the accumulator. Never change `dt`. Slow motion stays deterministic. |
| Single-step | `engine.step(n)` runs exactly n ticks with no clock. Tests and the headless runner use only this. |
| Camera look | Apply mouse yaw/pitch to the camera each render frame. Store absolute yaw/pitch in the `ActionFrame`. |
| Clock source | A `Clock` interface. Browser: `performance.now`. Tests: manual clock. `sim` never reads a clock. |

- three.js `Clock` is deprecated since r183. Use `THREE.Timer` if needed, and only in `view`.
- Game Programming Patterns (Nystrom) - Game Loop, Update Method, Command, Event Queue, Object Pool, Spatial Partition apply directly.

## 2. Architecture

### 2.1 ECS options

Expected scale: 50-100 active enemies, 200 projectiles, 500-2000 props. All options are fast enough at this scale.
The selection criteria are thus: deterministic order, snapshot support, small stable API, runs in Node.

| Option | Version, activity | Storage | Pros | Cons |
|---|---|---|---|---|
| bitECS | 0.4.0, repo push 2026-08 | Any store you own (SoA or AoS) | About 5 kB, no deps, serialisers | 0.4 API differs from 0.3 |
| koota | 0.6.6, published today | SoA traits or AoS | Very active (pmndrs), relations, events | Pre-1.0 churn, snapshots unverified |
| miniplex | 2.0.0, npm 2023-07 | Plain objects | Simplest API, good types | Slowest, npm release is old, no scheduler |
| becsy | 0.16.1, 2026-10 | ArrayBuffer | Declared read/write access, system order solver | Large API, multithreading status unverified |
| Hand-written | - | Maps or typed arrays | Full control | Cost to build and test queries |

- Benchmarks: third-party figures show bitECS as fastest of the four in iteration (for example 1.35 ns vs 12.15 ns per entity
  against miniplex). These numbers come from authors of rival libraries. Treat them as indicative only.
- Recommendation (proposal): bitECS 0.4.0 behind our own `World` facade. Game code imports the facade only.
  This limits the cost to change to koota or hand-written later.
- Gotcha: many examples on the web (and in LLM training data) use the bitECS 0.3 API (`defineComponent`, `defineQuery`).
  Version 0.4 uses `query(world, [A, B])` and stores that you create. Pin the version and keep one example file as reference.
- Query iteration order is not a documented guarantee in these libraries (unverified). Where order changes the result
  (damage, spawn, RNG use), sort by entity id or use an explicit ordered list.

### 2.2 Data-oriented design limits in JS

- Typed arrays (SoA) give dense memory and zero GC. They hold numbers only. Strings and references need side tables.
- V8 optimises plain objects with a stable shape well. For less than about 10 000 entities, AoS objects are usually adequate.
- No value types: each `{x, y, z}` is a heap object. Return values through `out` parameters or typed-array offsets.
- Calls across the WASM boundary have a fixed cost (unverified size). Batch them and avoid per-entity getters that allocate.
- Proposal: SoA typed arrays for hot numeric components (transform, velocity, health). Plain objects for cold, complex state (AI).

### 2.3 Simulation and presentation split

Data flow: `ActionSource` -> `ActionFrame` -> `sim.step` -> state + events -> views, audio, snapshot/hash.

| Element | Design |
|---|---|
| Systems | Plain functions `(ctx) => void` in one ordered array. No hidden scheduler. Order is part of the tests. |
| Event bus | A buffer for each tick. Systems append typed events. Readers get them in the same tick or the next. No callbacks in `sim`. |
| Command queue | Structural changes (spawn, destroy, add/remove component) go to a queue. Flush at fixed points in the tick. |
| RNG | Own small PRNG (sfc32 or PCG32) with serialisable state. One stream for each domain (ai, loot, spread). |
| Forbidden in `sim` | `Math.random`, `Date.now`, `performance.now`, `setTimeout`, DOM, three.js. Enforce with ESLint rules. |
| Input | `ActionFrame { tick, moveX, moveY, yaw, pitch, buttons }`. Quantise floats (for example int16) before use. |
| Replay | `{ buildId, levelId, seed, frames[] }`. A golden test replays it and compares the state hash at checkpoints. |
| Snapshot | `{ version, tick, rng, ecs, physics: Uint8Array, ai }`. Hash with a fast hash (FNV-1a or xxhash) for tests. |
| Prefabs | TS objects checked with `satisfies PrefabDef`. Data only: component name to initial values. |
| Views | `view` maps entity id to a three.js object. It reads state and events. It never writes to `sim`. |

- Determinism limit: `+ - * /` and `Math.sqrt` are exact IEEE 754. `Math.sin`, `Math.cos`, `Math.pow` and others can differ
  between JS engines (Rapier docs give the same warning). Proposal: golden tests pin one Node version. Cross-browser replay
  equality is not a goal for v1. If it becomes one, add own trig functions (table or polynomial).
- Cosmetic randomness (particles, camera shake) uses a different RNG in `view`. It must not touch the `sim` streams.

### 2.4 Level format options

| Option | Authoring tool | Pros | Cons |
|---|---|---|---|
| glTF + `extras` | Blender (custom properties) | Standard file, three.js puts `extras` in `userData` | Slow for blockout |
| TrenchBroom `.map` | TrenchBroom | Fast brush blockout, entity key/values, fits a 1997-style shooter | No three.js loader found |
| Tiled-like JSON | Own or Tiled | Trivial to parse and diff, good for an AI agent | Weak for real 3D geometry |
| Procedural / CSG | Code (`three-bvh-csg` 0.0.19) | Fully testable, no binary assets, good for test arenas | Not for hand-made levels |

- Proposal: one canonical runtime format `LevelDef` (JSON): static collision meshes, entity list (prefab id, transform, overrides),
  navmesh binary, references to visual glTF. A Node build step converts glTF + extras into `LevelDef` (`@gltf-transform/core`).
- Test levels are written in code (boxes, ramps, stairs) through the same `LevelDef` type. No asset files in unit tests.
- A TrenchBroom converter can be added later as a second source for `LevelDef` without changes to `sim`.

## 3. Physics on CPU

### 3.1 Rapier

| Topic | Fact or rule |
|---|---|
| Package | `@dimforge/rapier3d-deterministic-compat` 0.21.0. `compat` inlines the WASM as base64: no loader setup in Node. |
| Determinism | Docs (JS 0.21): cross-platform deterministic for same version, same initial values, same insert/remove order. |
| Check | `world.takeSnapshot()` returns bytes. Equal hash after the same number of steps = equal state. Use in CI. |
| Default package | If the non-`deterministic` or `simd` packages give the same guarantee is unverified. Use the deterministic one. |
| Fixed step | Set `world.timestep = 1/60`. Call `world.step(eventQueue)` one time for each tick. |
| Broadphase | Reworked in 0.18 (2025-07): supports scene queries, no full rebuild each frame, faster on large scenes. |
| Sleeping | Automatic for resting dynamic bodies. Do not wake bodies without need (for example do not set velocity each tick). |
| Memory | `RAPIER.reserveMemory` (0.17.2) pre-allocates WASM memory after init. Avoids growth pauses. |
| Profiling | `world.profilerEnabled = true` and `world.timing*` functions (0.18.0). |
| Changelog | Entries for 0.20 and 0.21 were not found in the repository changelog. Their content is unverified. |

- Character: built-in kinematic character controller. `world.createCharacterController(offset)`, then
  `computeColliderMovement(collider, desiredTranslation, filterFlags, filterGroups, predicate)` and `computedMovement()`.
  Options: `setMaxSlopeClimbAngle`, `setMinSlopeSlideAngle`, `enableAutostep`, `enableSnapToGround`,
  `setApplyImpulsesToDynamicBodies`. Collisions are available through `numComputedCollisions()` / `computedCollision(i)`.
- Use a capsule on a kinematic position-based body. Gravity, jump and air control are our code (pure, unit-testable).
- Collision groups: 32-bit value, 16 membership bits + 16 filter bits. Proposal for layers: `WORLD`, `PLAYER`, `ENEMY`,
  `HITBOX`, `PROJECTILE`, `DEBRIS`, `TRIGGER`, `VEHICLE`, `INTERACT`. Define them in one file.
- Triggers: sensor colliders + `ActiveEvents.COLLISION_EVENTS`. Drain the event queue after `step` into the `sim` event buffer.
  Sort drained events by handle pair before use (order guarantee unverified).

### 3.2 Queries for combat

| Need | API | Notes |
|---|---|---|
| Hitscan gun | `castRayAndGetNormal` | Filter by groups, exclude the shooter body. Hit `HITBOX` colliders for limb damage. |
| Penetration, shotgun | `intersectionsWithRay` or N single rays | Callback returns `false` to stop. Spread uses the `sim` RNG. |
| Katana sweep | `castShape` (box or capsule) for each arc segment | 2-4 sub-sweeps per tick. Keep a hit set per swing. |
| Area damage | `intersectionsWithShape` (ball) + line-of-sight ray | For explosions and hearing. |
| Use / interact | Short `castRay` on `INTERACT` group | One ray per tick for the player only. |
| Shuriken, rockets | Own integration + ray from old to new position each tick | No rigid body, no tunnelling, no CCD cost. Pool them. |
| Grenades, debris | Dynamic bodies, CCD only for fast small ones | Limit debris count. Remove or freeze after sleep. |

- `solid = true` makes a ray that starts inside a shape hit at distance 0. Use it for hitscan.
- Destructibles: pre-fractured pieces swapped in on break (proposal). Runtime fracture is expensive. Cap live dynamic bodies.
- Static level geometry: trimesh or a set of convex hulls/cuboids. Cuboids are cheapest. Trimesh only for static bodies.

### 3.3 Alternatives

| Engine | Version | Notes |
|---|---|---|
| Jolt (`jolt-physics`) | 1.1.2 | Has `CharacterVirtual`; vehicle support unverified. Cross-platform determinism needs the |
| | | `CROSS_PLATFORM_DETERMINISTIC` build flag (about 8% slower). If the npm build sets it is unverified. |
| Havok (`@babylonjs/havok`) | 1.3.14 | WASM binary for Babylon.js (closed source: unverified). Determinism, snapshots: unverified. |

- Keep Rapier behind a `PhysicsWorld` interface. Jolt is the fallback if vehicles in Rapier are not adequate (decide later).

## 4. AI

| Model | Fit for FPS enemies | Cost |
|---|---|---|
| Finite state machine (hierarchical) | Clear states: idle, patrol, investigate, combat, stagger, flee, dead. Easy to test and save. | Low |
| Behaviour tree | Good for long scripted sequences and many enemy types. More code and tooling (`mistreevous` 4.3.1). | Medium |
| Utility AI | Good for selection between actions (attack, cover, reposition, throw grenade). Needs tuning. | Low-medium |

- Proposal: hierarchical FSM as data (states + transitions table), with a small utility scorer inside the combat state.
  State is `{ stateId, timers, targetId, blackboard }` - trivial to snapshot. Add a behaviour tree only if the FSM gets too large.
- `yuka` 0.7.8 (last publish 2022) has steering, FSM, perception, navmesh. It is not maintained. Use it as reference only.

| Topic | Rule |
|---|---|
| Navmesh | `recast-navigation` 0.44.0 (WASM port of Recast/Detour). Runs in Node. Export/import as `Uint8Array`. |
| Bake | Bake in the level build step. Ship the binary in `LevelDef`. Do not bake at level start. |
| Dynamic obstacles | `TileCache` box/cylinder obstacles for destroyed walls, doors, parked vehicles. |
| Crowd | Detour `Crowd` with manual fixed-step update. Or own steering (seek, separation) for fewer than 30 agents. |
| Alternative | `navcat` 0.5.0: pure JS, same algorithms, JSON-serialisable, crowd in `navcat/blocks`. Young; same author. |
| Sight | Distance check (squared) then cone dot product then one ray to the target chest. Cheap tests first. |
| Hearing | `sim` emits `NoiseEvent { pos, radius, kind }`. Listeners inside the radius get a stimulus. No ray by default. |
| Time-slicing | Perception at 5-10 Hz, path replans at 1-2 Hz, decisions at 10 Hz. Movement and animation state each tick. |
| Staggering | Run a slow task when `(tick + entityId) % period == 0`. Deterministic, no spikes. |
| AI LOD | Far or unseen enemies: no perception rays, straight-line moves, lower rate. Sleeping rooms: no update. |
| Budgets | Hard caps per tick: max path requests (for example 2) and max sight rays (for example 8). Queue the rest. |

## 5. JS performance

### 5.1 Hot-path rules (code that runs each tick or each frame)

- No allocation: no `new`, no object or array literals, no closures, no spread, no `map/filter/forEach`, no string concat.
- Use module-level scratch objects (`_v1`, `_q1`) and `out` parameters. Never keep a reference to a scratch object.
- Pool short-lived things: projectiles, decals, particles, events, damage records. Reuse event objects in ring buffers.
- Keep object shapes stable: set all fields in the constructor, same order, same types. Do not use `delete`.
- Use `for` loops with an index. Use typed arrays for bulk numeric data. Use numeric ids, not strings, for lookups.
- Rapier getters such as `translation()` return a new object (allocation). Read each body one time per tick into our arrays.
- Removal from arrays: swap-remove where order is not important. Where order is important for determinism, mark and compact.
- Measure first. Change code only when a profile shows the cost.

### 5.2 Spatial partitioning

- Use the Rapier broadphase for all shape and ray queries (`collidersWithAabbIntersectingAabb`, `intersectionsWithShape`).
- Proposal: a room/sector graph with portals for non-physics queries (AI activation, AI LOD, audio, render culling).
- `three-mesh-bvh` 0.10.1 is for render-side raycasts (decals, picking). Do not use it in `sim`.

### 5.3 Workers, SharedArrayBuffer, OffscreenCanvas, WASM

| Option | Benefit | Cost |
|---|---|---|
| All on main thread | Simplest, deterministic, easy to debug and test | Sim + render share 16.6 ms |
| Sim in a Worker | Render is not blocked by sim spikes | Async input and state transfer, one more frame of latency, harder debug |
| SharedArrayBuffer | Zero-copy state between threads | Needs COOP `same-origin` + COEP `require-corp` headers on the host |
| OffscreenCanvas | Render in a worker, main thread is free for input/UI | Scene objects cannot be passed, DOM events must be forwarded |
| WASM | Fast and deterministic for physics and navmesh | Boundary call cost, manual memory, 4 GB limit |

- Proposal: v1 runs `sim` and render on the main thread. Use workers only for asset decode and other one-time work.
- The `ActionFrame` in / snapshot + events out contract makes a later move of `sim` to a worker possible without redesign.

### 5.4 Profiling

| Tool | Use |
|---|---|
| Chrome DevTools Performance panel | Frame timeline, long tasks, GC events. `performance.mark/measure` shows as user timing. |
| `performance.mark` / `measure` | Wrap each system in dev builds. Collect per-system ms into a ring buffer for a debug HUD. |
| `node --cpu-prof` | Profile a headless replay. Open the `.cpuprofile` file in DevTools. No GPU noise. |
| `node --heap-prof`, `--trace-gc` | Find allocation in the tick. Target: zero minor GC during a 60 s replay (proposal). |
| `vitest bench` (tinybench 6.2.6) | Micro-benchmarks and a "1000 ticks of the stress level" benchmark in CI. |
| Rapier `world.timing*` | Split of physics time (broadphase, narrowphase, solver). |

### 5.5 CPU budget for 60 fps (proposal, 16.6 ms frame on a mid-range laptop)

| Subsystem | Budget ms | Notes |
|---|---|---|
| Input + action sampling | 0.2 | |
| Physics step | 3.0 | Includes character controllers |
| Gameplay systems (weapons, damage, triggers) | 1.0 | |
| AI (perception, decisions, paths, crowd) | 2.0 | Time-sliced with hard caps |
| Animation state (sim side) | 0.5 | Skinning is on the GPU |
| View sync + interpolation | 1.0 | |
| three.js render submit (culling, draw calls) | 4.0 | Depends on draw call count |
| Audio, UI, events | 0.5 | |
| Browser, GC, headroom | 4.4 | Do not plan to use this |

- Total `sim` target: at most 6.5 ms per tick. Then two catch-up ticks in one frame still fit.
- A CI benchmark fails when the average tick time of the stress replay rises by more than a set percent (proposal).

## 6. Audio, save/load, assets (brief)

| Area | Abstraction |
|---|---|
| Audio | `sim` emits `SoundEvent { soundId, pos, entityId }`. `AudioPort` in `view` plays it with Web Audio (three.js `PositionalAudio`). |
| | Headless: a null port. Voice limit and priorities are in the port. AI hearing uses `NoiseEvent`, not audio. |
| Save (user) | Checkpoint file: `{ saveVersion, levelId, tick, rng, entities }` as JSON. Physics is rebuilt from entities. |
| | Add a migration function for each `saveVersion`. Do not put Rapier snapshot bytes in user saves (tied to the Rapier version). |
| Snapshot (dev) | Full state with Rapier bytes for tests, rewind and bug reports. Same build only. |
| Storage | `SaveStore` interface. Browser: IndexedDB. Tests: in-memory. |
| Asset manifest | Generated typed file: asset id to `{ url, type, size, group }`. No string paths in game code. |
| Preload | Load by group (level, common). Report progress. `sim` assets (LevelDef, navmesh) load apart from `view` assets. |
| Cache | Ref-counted `AssetCache`. `release` at count 0 calls `dispose()` on geometry, material, texture (three.js does not free them). |
| Formats | glTF binary (`.glb`) with compressed textures and meshes. `howler` 2.2.4 is from 2023: prefer plain Web Audio. |

## 7. Proposed module layout

A pnpm workspace with four packages plus tools. Folders inside a package are modules with import rules checked by lint.

| Package | Folders | Depends on |
|---|---|---|
| `@kfw/engine-sim` | `loop`, `ecs`, `events`, `rng`, `math`, `snapshot`, `physics`, `nav`, `ai`, `spatial` | rapier, bitecs, recast |
| `@kfw/engine-view` | `render`, `audio`, `input`, `assets`, `debug` | three, `engine-sim` (types, read state) |
| `@kfw/game-sim` | `components`, `systems`, `prefabs`, `weapons`, `enemies`, `levels` | `engine-sim` |
| `@kfw/game-client` | `views`, `hud`, `menus`, `main.ts` | `game-sim`, `engine-view`, `engine-sim` |
| `tools/` | `level-build`, `replay-runner`, `bench` | `game-sim`, `engine-sim`, gltf-transform |

```mermaid
flowchart TD
  GC["@kfw/game-client"] --> GS["@kfw/game-sim"]
  GC --> EV["@kfw/engine-view"]
  GC --> ES["@kfw/engine-sim"]
  GS --> ES
  EV --> ES
  TOOLS[tools: level-build, replay-runner, bench] --> GS
  TOOLS --> ES
  ES --> RAPIER[rapier3d-deterministic-compat]
  ES --> BIT[bitecs]
  ES --> RECAST[recast-navigation]
  EV --> THREE[three]
  TOOLS --> GLTF[gltf-transform]
```

- Rule: nothing below `game-client` and `engine-view` imports three.js or touches `window`/`document`. Lint fails the build.
- Rule: `engine-*` packages have no knowledge of this game (no katana, no enemy types). They can be used for another game.
- Third-party libraries are wrapped: only `physics/`, `ecs/`, `nav/` import Rapier, bitECS, recast.

### Core interfaces

| Interface | Purpose |
|---|---|
| `Engine` | Owns world and systems. `step(n)`, `snapshot()`, `restore()`, `hash()`. |
| `GameLoop` | Accumulator driver. `start`, `stop`, `setPaused`, `setTimeScale`. Uses `Clock` and `Engine`. |
| `Clock` | `now(): number` in ms. Real and manual implementations. |
| `World` | Facade over the ECS: entities, components, queries, deferred commands. |
| `System` | `(ctx: SimContext) => void`, with a name and a fixed position in the schedule. |
| `SimContext` | Per-tick access: `world`, `physics`, `nav`, `rng`, `events`, `commands`, `tick`, `dt`, `actions`. |
| `CommandBuffer` | Queue of structural changes. Flushed at fixed points in the tick. |
| `EventBuffer` | Typed per-tick events. `emit`, `read(type)`, cleared at tick end. |
| `Rng` | Seeded PRNG stream. `nextFloat`, `nextInt`, `fork(name)`, `getState`, `setState`. |
| `ActionFrame` | One tick of player intent: move axes, yaw, pitch, button bits. |
| `ActionSource` | `get(tick): ActionFrame`. Live input, replay file, or test script. |
| `ReplayRecorder` | Records seed, level id and action frames. Writes and reads replay files. |
| `Snapshot` | Versioned full state: tick, rng, ECS data, physics bytes, AI state. |
| `PhysicsWorld` | Bodies, colliders, step, contact and sensor events, snapshot. Hides Rapier. |
| `PhysicsQuery` | `raycast`, `shapeCast`, `overlapShape`, with `CollisionFilter`. |
| `CollisionFilter` | Layer membership and mask, excluded body, optional predicate. |
| `CharacterMover` | Kinematic capsule move with slopes, steps, ground state. |
| `NavQuery` | `findPath`, `nearestPoint`, `raycastNav`, obstacles add/remove. Hides recast. |
| `Brain` | AI decision unit for one entity. `think(ctx)` at a sliced rate. State is plain data. |
| `Perception` | Sight and hearing stimuli for one entity, with memory of last known positions. |
| `Scheduler` | Deterministic time-slicing: `isDue(entityId, period, tick)` and per-tick budgets. |
| `PrefabDef` | Data-only entity definition: components and initial values. |
| `EntityFactory` | `spawn(prefabId, transform, overrides)`. One place that creates entities. |
| `LevelDef` | Runtime level data: collision, entities, navmesh, visual asset references. |
| `Pool<T>` | Fixed or growing object pool. `acquire`, `release`. |
| `ViewRegistry` | Maps entity to three.js view. Creates/destroys views from events, applies interpolation. |
| `AudioPort` | Plays `SoundEvent`s. Null implementation for headless runs. |
| `InputMapper` | Device events to `ActionFrame`. Key bindings are data. |
| `AssetManifest` | Typed asset ids, URLs, groups. |
| `AssetCache` | Ref-counted load, `acquire`/`release`, dispose at zero. |
| `SaveStore` | `list`, `load`, `save`, `delete` for user saves. |
| `Profiler` | `begin(name)`/`end(name)` per system. Ring buffer of timings. No-op in production. |

## 8. Open questions

- Vehicles: check the Rapier vehicle controller against Jolt before the vehicle feature starts.
- Verify Rapier 0.20/0.21 release notes and the determinism status of the SIMD package.
- Run an own ECS micro-benchmark (bitECS vs koota vs hand-written) with our real component set before the final decision.
- Decide if cross-browser replay equality is needed (bug reports from players). It decides the trig function policy.

## Sources

- Fix Your Timestep - https://gafferongames.com/post/fix_your_timestep/
- Game Programming Patterns - https://gameprogrammingpatterns.com/contents.html
- three.js Timer - https://threejs.org/docs/pages/Timer.html
- three.js Clock source (deprecated since r183) - https://github.com/mrdoob/three.js/blob/dev/src/core/Clock.js
- Rapier JS determinism - https://rapier.rs/docs/user_guides/javascript/determinism/
- Rapier JS character controller - https://rapier.rs/docs/user_guides/javascript/character_controller/
- Rapier JS scene queries - https://rapier.rs/docs/user_guides/javascript/scene_queries/
- rapier.js changelog - https://github.com/dimforge/rapier.js/blob/master/CHANGELOG.md
- Jolt Physics architecture and determinism - https://jrouwe.github.io/JoltPhysics/
- bitECS - https://github.com/NateTheGreatt/bitECS
- koota - https://github.com/pmndrs/koota
- miniplex - https://github.com/hmans/miniplex
- becsy - https://www.npmjs.com/package/@lastolivegames/becsy
- ECS benchmarks (third party) - https://github.com/bytro/ecs-benchmark , https://elixr-games.github.io/elics/benchmarks.html
- recast-navigation-js - https://github.com/isaac-mason/recast-navigation-js
- navcat - https://github.com/isaac-mason/navcat
- mistreevous - https://www.npmjs.com/package/mistreevous
- yuka - https://www.npmjs.com/package/yuka
- Cross-origin isolation guide - https://web.dev/articles/cross-origin-isolation-guide
- Quake map parsing for three.js - https://dev.to/mcharytoniuk/loading-quake-engine-maps-in-three-js-part-1-parsing-55mp
- TrenchBroom manual - https://trenchbroom.github.io/manual/latest
- glTF Transform - https://www.npmjs.com/package/@gltf-transform/core
- npm registry (versions and dates, read 2026-12-28) - https://www.npmjs.com/
