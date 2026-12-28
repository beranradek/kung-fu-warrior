# 01 - Engine selection and GPU rendering rules

Date: 2026-12-28. Scope: first-person action game, humanoid enemies (Meshy.ai GLB/FBX), development by an AI agent on Linux.

How to read this report:

- "Verified (web)" - read from an official page, registry or release feed on 2026-12-28.
- "Verified (local)" - measured on this machine (Chrome 158, Node 24.24, Intel Arc integrated GPU, Mesa 26.2) with three r188.
- "unverified" - not confirmed. Do a test before you rely on it.
- Budgets in section 2 are starting values from engineering practice. They are not measured on this game.

## 1. Engine and stack

### 1.1 Recommendation

- **Use: three.js r188 (`three/webgpu` WebGPURenderer + TSL, WebGL2 fallback) + TypeScript + Vite + Rapier + Playwright.**
- **Runner-up: Babylon.js 9.40.**
- The decision is close. Select Babylon.js if API stability and built-in game systems are more important than ecosystem size.

Reasons for three.js:

- The game runs in Chrome. Chrome is installed. No editor, no Blender, no native build chain is necessary.
- Headless render, screenshot and GPU timing work on this machine, with GPU and without GPU (section 1.5).
- Largest ecosystem and largest quantity of examples. An AI agent writes correct three.js code more reliably.
- GLB is the native asset format. Loader supports skins, animations, meshopt, Draco, KTX2 and GPU instancing.
- One code path (TSL) gives WGSL for WebGPU and GLSL for WebGL2.

Known risk of three.js and its mitigation:

- The WebGPU API changes between releases. Verified (local) in r188 source: `PostProcessing` renamed to `RenderPipeline` (r183),
  `hasFeatureAsync()` deprecated (r181), `resolveTimestampsAsync()` removed (r188, use `GPUTimer`).
- Mitigation: pin the exact version. Put all renderer calls behind one `render/` module. Upgrade on purpose, with screenshot tests.
- three.js is a render library, not a game engine. You must write the game loop, input, entity model and audio layer.

### 1.2 Current stable versions

| Item | Version | Date | Source |
|---|---|---|---|
| three.js / @types/three | r188 (0.188.0) | 2026-12-21 | npm, GitHub - verified (web) |
| Babylon.js (@babylonjs/core) | 9.40.0 | 2026-12-14 | npm, GitHub - verified (web) |
| @babylonjs/havok | 1.3.14 | 2026-09-07 | npm - verified (web) |
| PlayCanvas engine | 2.25.0 | 2026-12-17 | npm, GitHub - verified (web) |
| Godot | 4.8-stable | 2026-12-10 | GitHub - verified (web) |
| Bevy | 0.20.1 | 2026-10-28 | crates.io, GitHub - verified (web) |
| Rapier JS (@dimforge/rapier3d) | 0.21.0 | 2026-09-25 | npm - verified (web) |
| jolt-physics (WASM) / Jolt C++ | 1.1.2 / 5.7.0 | 2026-11 | npm, GitHub - verified (web) |
| Avian 3D / bevy_rapier3d | 0.8.0 / 0.37.0 | 2026-10 | crates.io - verified (web) |
| glTF-Transform CLI | 4.5.1 | 2026-09-28 | npm - verified (web) |
| meshoptimizer | 1.3.0 | 2026-09-25 | npm - verified (web) |
| KTX-Software | 4.4.2 | 2025-10-04 | GitHub - verified (web) |
| Playwright / Puppeteer | 1.66.1 / 26.3.0 | 2026-12 | npm - verified (web) |
| Vite / TypeScript | 8.4.6 / 7.1.2 | 2026-12 | npm - verified (web) |

### 1.3 Comparison

| Criterion | three.js r188 | Babylon.js 9.40 | PlayCanvas 2.25 | Godot 4.8 | Bevy 0.20 |
|---|---|---|---|---|---|
| Type | Render library | Full web engine | Web engine, editor-first | Full native engine | Rust ECS engine |
| Language and typing | JS + @types/three | TypeScript native | JS + TS definitions | GDScript, C# | Rust |
| WebGPU + WebGL2 | Yes, one renderer | Yes, two engine classes | Yes | Not applicable (Vulkan, GL) | wgpu |
| GLB skins and animation | Yes | Yes | Yes | Yes (import step) | Yes |
| Physics | Rapier, Jolt (external) | Havok plugin (built-in API) | ammo.js default | Jolt (default, 3D) | Avian, bevy_rapier |
| Clustered lights | Addon `ClusteredLighting` | Built-in since 9.0 | Built-in (unverified) | Forward+ renderer | Built-in (unverified) |
| Cascaded shadows | Addon `CSMShadowNode` | Built-in (unverified) | Built-in (unverified) | Built-in | Built-in (unverified) |
| Headless render on Linux | Chrome - verified (local) | Chrome, not tested | Chrome, not tested | Needs display, Xvfb | Not tested |
| Logic test without render | Plain Node tests | `NullEngine` (no image) | Not found | `--headless` (no image) | Headless app |
| Install state here | Ready | Ready | Ready | Not installed | cargo only |
| Iteration time | Seconds (Vite) | Seconds | Seconds | Seconds | Minutes (Rust compile) |
| API stability | Changes each release | Strong back-compat policy (unverified) | Medium | Good in 4.x | Breaks each 0.x release |
| Ecosystem | Largest | Large | Medium | Large | Small, grows |

Notes:

- **Babylon.js**: more complete for a game (physics API, GUI, inspector, collisions). `NullEngine` gives no image - verified (web).
  Havok is a closed WASM binary. Its license terms are unverified.
- **PlayCanvas**: the documented physics is ammo.js. No official Jolt backend found - verified (web). Most documents assume the editor.
- **Godot**: `--headless` selects the headless display driver, thus there is no image - forum reports. Screenshots need Xvfb or
  a real display. `--fixed-fps` and `--write-movie` give deterministic frames - verified (web). Scene files and import cache add
  state that an agent cannot easily inspect. Jolt is the default for new 3D projects since 4.6 (search result, release page not read).
- **Bevy**: long compile times and API changes at each release cost many agent cycles. Not recommended here.

### 1.4 Recommended stack

| Layer | Selection | Reason |
|---|---|---|
| Renderer | `three/webgpu` WebGPURenderer, TSL materials | One code path, WebGL2 fallback with `forceWebGL` |
| Language, build | TypeScript strict, Vite | Fast feedback, typed API |
| Physics | Rapier (`@dimforge/rapier3d`) | Official JS bindings, TS types, deterministic WASM build, character controller |
| Physics alternative | `jolt-physics` | Use if Rapier character control is not sufficient (unverified which is better) |
| Assets | GLB only, glTF-Transform + meshopt + KTX2 | Section 2.3 |
| Static collision, ray tests | `three-mesh-bvh` 0.10.1 or Rapier trimesh | Fast ray casts for bullets |
| Tests | Vitest (logic), Playwright (render, input, screenshots) | Section 1.5 |

Meshy.ai assets: prefer the GLB export. Convert FBX to GLB offline. `FBXLoader` at runtime is slower and less reliable.
The structure of Meshy animation exports (one file per clip or all clips in one file) is unverified. Do a test with one enemy first.

### 1.5 Agent testability - verified (local)

Test: three r188 cube scene, Puppeteer + system Chrome 158 headless, page served from `http://localhost`.

| Row | Chrome flags (all with `--no-sandbox`) | WebGPU adapter | Backend used | Screenshot |
|---|---|---|---|---|
| 1 | none | none | WebGL2 on SwiftShader (CPU) | Correct |
| 2 | `--enable-unsafe-webgpu` | SwiftShader (CPU) | WebGPU | **Blank** |
| 3 | `--enable-gpu --use-angle=vulkan --enable-features=Vulkan --enable-unsafe-webgpu` | Intel hardware | WebGPU | Correct |
| 4 | row 3 + `--disable-vulkan-surface` | Intel hardware | WebGPU | **Blank** |
| 5 | software flag set (see below) | SwiftShader (CPU) | WebGPU | Correct |

Row 5 flags: `--enable-unsafe-webgpu --use-webgpu-adapter=swiftshader --use-vulkan=swiftshader --use-angle=swiftshader`
`--enable-features=Vulkan --enable-unsafe-swiftshader`.

Conclusions:

- `navigator.gpu` exists only in a secure context. Serve from `http://localhost`, not `about:blank` or `file://`.
- With GPU: use row 3. Without GPU (CI): use row 5, or row 1 with `forceWebGL`.
- Do not use `--disable-vulkan-surface` although the Chrome blog recommends it. It gave a blank image here.
- Always assert that a screenshot is not blank (for example, count distinct colors).
- Software render is slow: first 30 frames took 793 ms on SwiftShader WebGL2 and 87 ms on the GPU. Use it for correctness only.
- `renderer.info.render` and `GPUTimer` gave values on the WebGPU backend and on the WebGL2 backend.

Rules for a testable game:

- Fixed simulation step of 1/60 s. Rendering reads the state. Simulation code does not read the wall clock.
- One seeded random generator. No `Math.random()` in game logic.
- Expose a test API on `window`, for example `__game.step(n)`, `__game.input(...)`, `__game.state()`, `__game.stats()`.
- A URL parameter selects test mode: no `requestAnimationFrame` loop, the test calls `step` and then takes a screenshot.

```mermaid
flowchart LR
  A[Agent CLI] --> B[Playwright]
  B --> C[Headless Chrome]
  C --> D[Game in test mode]
  D --> E[step n frames]
  E --> F[Screenshot PNG]
  E --> G[State and stats JSON]
  F --> A
  G --> A
```

## 2. GPU rendering rules

### 2.1 Frame budget for 60 fps desktop (starting values)

| Item | Budget | Comment |
|---|---|---|
| Frame time | 16.6 ms, target 12 ms | Keep 25 percent reserve |
| CPU: simulation + physics | 3 ms | Fixed step |
| CPU: animation + scene update + render submit | 4 ms | Skinning mixers are the usual cost |
| GPU time | 8 ms | Measure with `GPUTimer` |
| Draw calls per frame | 300 target, 500 limit | Includes shadow passes. WebGPU permits more, WebGL2 does not |
| Triangles per frame | 1.0 M target, 1.5 M limit | Includes shadow passes |
| Visible skinned enemies | 15 to 20 | Section 2.6 |
| Lights with shadows | 1 directional (or 1 to 2 spot indoors) | Each shadow light draws the scene again |
| Texture memory | 512 MB | KTX2 only |
| Post-processing | 2 ms | Section 2.7 |

The development machine has an integrated GPU. If the budget holds there, it holds on a discrete GPU.

### 2.2 Draw calls

- Each mesh + material pair is one draw call. Each shadow cascade and each pass multiplies the count.
- Many copies of one geometry: `InstancedMesh` (props, shell cases, shuriken, debris).
- Many different geometries with one material: `BatchedMesh`. It has per-object frustum culling and sorting - verified (web).
  It works on the WebGPU backend and on the WebGL2 backend (`WEBGL_multi_draw`) - verified (local, source).
- Static level geometry: merge per material and per room at build time (`gltf-transform join`). Do not merge the full level into
  one mesh, because that stops frustum culling.
- Use a texture atlas or texture array to decrease the number of materials. `gltf-transform palette` merges flat-color materials.
- Share material objects. Do not `clone()` a material per object. Per-object variation goes into instance attributes.

### 2.3 Asset pipeline (build step, not runtime)

```mermaid
flowchart LR
  A[Meshy GLB or FBX] --> B[Convert to GLB]
  B --> C[gltf-transform: dedup, prune, weld, simplify, resample]
  C --> D[Texture resize + KTX2]
  D --> E[Meshopt compression]
  E --> F[GLB in public/assets]
  F --> G[GLTFLoader + MeshoptDecoder + KTX2Loader]
```

- One command does most steps: `gltf-transform optimize in.glb out.glb --compress meshopt --texture-compress ktx2 --texture-size 1024`.
  Defaults in 4.5.1: `--compress meshopt`, simplify on, instance on, join on, palette on, resample on - verified (local, `-h`).
- KTX2 output needs the KTX-Software binary. It is **not installed** on this machine - verified (local). Install version 4.4.2.
- Until KTX-Software is installed, use `--texture-compress webp`. This decreases download size but not GPU memory.
- Codec selection (Khronos guide, verified (web)): UASTC for normal maps and ORM maps, ETC1S for flat base color,
  UASTC for detailed base color. ORM can have 1/4 of the base color resolution. Always generate mipmaps.
- GPU memory example from the Khronos guide: 96 MB with PNG/JPEG, 21 MB with KTX2 for the same model.
- Prefer meshopt to Draco: it also compresses animation and decodes faster (decode speed claim is unverified).
- For skinned characters set `--join false --simplify false` at first. Examine the result. Simplify can damage skin weights (unverified).
- Texture size starting values: characters 1024, hero weapon 2048, props 512, large surfaces tiled 1024.

### 2.4 Culling and LOD

- Frustum culling is on by default per object. It needs correct bounding volumes. Recompute the bounds of skinned meshes or set
  a fixed large bound, or enemies disappear at screen edges.
- Occlusion: design levels as rooms connected by doors (cells and portals). Set `visible = false` for rooms that the player cannot see.
  This is cheaper and more predictable than GPU occlusion queries.
- GPU occlusion queries exist (`object.occlusionTest`, `renderer.isOccluded()`) - verified (local, source). The result is
  one frame late. Use only for expensive objects.
- LOD: `THREE.LOD` with 2 to 3 levels for enemies and large props. Make levels with `gltf-transform simplify` at build time.
- Stop work for things that are not visible: no animation update, no shadow, no particle update.

### 2.5 Lighting and shadows

- Static light: bake it. Use lightmaps (`lightMap`) plus light probes for dynamic objects. Baked light costs almost nothing at runtime.
  Without Blender, baking tools are limited. three r188 ships `LightMapper` and `LightProbeGrid` addons; their quality is unverified.
- First step without a baker: one directional light with shadow + environment map (IBL) + ambient occlusion in the ORM texture.
- Dynamic lights: muzzle flash and explosions as short point lights **without** shadows. Keep a fixed pool of lights and change
  intensity. In WebGLRenderer a change of light count recompiles shaders; the WebGPURenderer behavior is unverified.
- Many dynamic lights (more than about 8 visible): use the `ClusteredLighting` addon (Forward+, default 1024 lights) -
  verified (local, source). Its WebGL2 fallback behavior is unverified.
- Shadows outdoors: `CSMShadowNode` with 2 to 3 cascades, 2048 map. Indoors: one spot light shadow, 1024 to 2048 map.
- Static shadow casters: set `shadow.autoUpdate = false` and update only when something moves in the light range.
- Point light shadows cost 6 scene draws. Do not use them.

### 2.6 Skinned meshes

- Skinning runs on the GPU. Bone matrices go to the GPU in a float texture - verified (local, source). Thus the bone count has no
  hard limit, but each bone costs CPU time for the matrix update.
- Budget per enemy: 25 to 45 bones, max 4 weights per vertex, 8k to 15k triangles at LOD0, 1 material, 1 mesh (1 draw call).
- Meshy output usually has more triangles. Decimate in the pipeline. The exact Meshy bone count is unverified.
- Each skinned mesh is drawn again in each shadow pass. 20 enemies x 3 cascades = 60 more draw calls.
- Clone characters with `SkeletonUtils.clone()`, not `Object3D.clone()`. Share geometry, material and animation clips.
- Animation LOD: full rate near, half rate at medium distance, stop when not visible or far away.
- Keep all clips in one shared skeleton rig. Then one clip set serves all humanoid enemies.
- Attach weapons (katana, gun) to a hand bone. Do not skin them.

### 2.7 Post-processing

- Each full-screen pass costs about 0.3 to 1.5 ms at 1080p on an integrated GPU (unverified, measure it).
- Use `RenderPipeline` (name since r183) with TSL nodes. Nodes combine into few passes.
- Recommended set: tone mapping + color grade (1 pass), bloom at half resolution, FXAA or SMAA.
- Ambient occlusion (`GTAONode`) at half resolution only if the GPU budget permits.
- MSAA and post-processing together cost more memory. Select MSAA without post, or FXAA/SMAA with post.
- Limit device pixel ratio to 1.0 to 1.5. Add a dynamic resolution scale as the first quality control.

### 2.8 Shader compilation and frame pacing

- A new material + light + geometry layout combination compiles a pipeline on first use. This causes a visible stop.
- Before gameplay starts, during the loading screen: `await renderer.compileAsync(scene, camera)` - verified (local, source).
- Warm up everything that appears later: put one hidden instance of each enemy, weapon, effect and decal in the warm-up scene.
- Keep the number of material variants small. Do not create materials during gameplay.
- Create no objects per frame in hot loops (vectors, arrays, closures). Garbage collection causes frame time spikes.
- Use object pools for bullets, shuriken, particles, decals and audio sources.
- Load and decode assets with workers (KTX2 and meshopt decoders use workers). Upload textures before the level starts.
- Use `renderer.setAnimationLoop()`. Simulation uses a fixed step with an accumulator. Rendering interpolates between two states.
- Check the 1 percent low frame time, not only the average.

### 2.9 How to measure

| Tool | What it gives | Notes |
|---|---|---|
| `renderer.info.render` | `drawCalls`, `triangles`, `frameCalls` | Read directly after `render()`. A later read gave 0 - verified (local) |
| `renderer.info.memory` | Counts and bytes of textures, geometries, programs | Verified (local) |
| `GPUTimer` (`three/webgpu`) | GPU time of passes in ms | `begin()`, `render()`, `await end()`. Works on both backends - verified (local) |
| Inspector addon (`three/addons/inspector`) | On-screen performance panel | Official replacement for stats.js - verified (web) |
| stats-gl 4.2.3 | FPS, CPU, GPU panel | Reported broken with WebGPU since r181 - verified (web). Current state unverified |
| `performance.now()` marks | CPU time per system | Wrap simulation, physics, animation, render |
| Chrome DevTools Performance trace | Main thread, GC, long tasks, GPU process | Available to the agent through Chrome DevTools MCP |

Automated performance test:

- A fixed camera path through each level, fixed seed, hardware GPU flags (section 1.5, row 3).
- Record per frame: CPU ms, GPU ms, draw calls, triangles. Write JSON. Fail the test when a budget from section 2.1 is exceeded.
- Do not measure performance on SwiftShader. Use it only for image correctness.

## 3. Open points

- Meshy export details: bone count, clip packaging, triangle count. Do a test with one real asset.
- KTX-Software is not installed. Decide: install the binary or use WebP at first.
- Rapier or Jolt character controller for fast first-person movement: make a small prototype before the decision.
- Lightmap baking without Blender: examine the three r188 `LightMapper` addon or start with dynamic light + IBL only.
- Babylon.js was not tested locally. If three.js API changes cost too much time, examine Babylon.js again.

## Sources

- three.js releases: https://github.com/mrdoob/three.js/releases
- three.js r188 source (local copy of npm package `three@0.188.0`): https://www.npmjs.com/package/three
- three.js WebGPURenderer manual: https://threejs.org/manual/en/webgpurenderer (search result; direct fetch gave 404)
- three.js BatchedMesh: https://threejs.org/docs/pages/BatchedMesh.html
- three.js forum, stats-gl and Inspector: https://discourse.threejs.org/t/webgpu-r181-fyi-stats-gl-no-longer-compatible-with-webgpu/87944
- Babylon.js releases: https://github.com/BabylonJS/Babylon.js/releases
- Babylon.js NullEngine: https://doc.babylonjs.com/setup/support/serverSide
- PlayCanvas releases: https://github.com/playcanvas/engine/releases
- PlayCanvas ammo.js alternatives: https://developer.playcanvas.com/user-manual/physics/ammo-alternatives/
- Godot releases: https://github.com/godotengine/godot/releases
- Godot command line: https://docs.godotengine.org/en/stable/tutorials/editor/command_line_tutorial.html
- Godot Jolt: https://docs.godotengine.org/en/stable/tutorials/physics/using_jolt_physics.html
- Godot headless has no image (forum): https://ask.godotengine.org/150510/godot-headless-not-same-godot-window-cant-render-the-backend
- Bevy releases: https://github.com/bevyengine/bevy/releases
- Rapier JS: https://www.npmjs.com/package/@dimforge/rapier3d
- Jolt Physics: https://github.com/jrouwe/JoltPhysics/releases and https://www.npmjs.com/package/jolt-physics
- glTF-Transform CLI: https://gltf-transform.dev/cli
- KTX-Software: https://github.com/KhronosGroup/KTX-Software/releases
- Khronos KTX artist guide: https://github.com/KhronosGroup/3D-Formats-Guidelines/blob/main/KTXArtistGuide.md
- Chrome headless GPU: https://chromium.googlesource.com/chromium/src.git/+/lkgr/docs/gpu/using-gpu-hardware-in-headless-chrome.md
- Chrome blog, headless WebGPU flags: https://developer.chrome.com/blog/supercharge-web-ai-testing
- Headless WebGPU screenshot problems: https://agent-browser.dev/webgpu
