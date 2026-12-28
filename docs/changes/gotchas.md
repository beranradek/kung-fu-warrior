# Gotchas

Recurring bugs, framework traps, infra limitations, race conditions, flaky test explanations, CI/deploy caveats.

**Maintenance rules:** One entry per distinct issue with date.
State: What happens, why, how to avoid/fix. One to two sentences each. Remove entries that no longer apply.

---

<!-- Add entries here. Example:

## Some gotcha (2026-12-28)

- TODO
-->

## Headless Chrome needs the full WebGPU flag set (2026-12-28)

- `--enable-unsafe-webgpu` alone gives a blank canvas without an error. Use the flags in `tools/game.ts` and check `shots[].blank`.

## WebGPU needs `http://localhost` (2026-12-28)

- `navigator.gpu` exists only in a secure context. Serve from `localhost`, not from an IP address.

## Node runs `tools/*.ts` with type stripping (2026-12-28)

- Only erasable TypeScript works: no enums, no constructor parameter properties, imports with the `.ts` extension.
  `erasableSyntaxOnly` in `tsconfig.json` reports violations.

## `--cam` with a negative first number (2026-12-28)

- `node:util parseArgs` reads `--cam -14,...` as a new option. Write `--cam=-14,7,14:0,1,-4`.

## ffmpeg `xstack` layout (2026-12-28)

- Positions are sums (`w0+w0`), not products (`w0*2`). A product is accepted without error and tiles overlap.

## Meshy files expire (2026-12-28)

- Meshy result URLs are valid for 3 days and each create call costs credits.
  `tools/meshy.ts` downloads at once and never repeats a create call.

## Meshy GLB details (2026-12-28)

- Bones are named `mixamorig:<Name>` (28 bones). The armature node has a 90 degree X rotation, so mesh bounding boxes are wrong;
  measure height from bone world positions.
- Library clips are long (attack 2.8 s, hit 1.6 s). Set `tuning` (speed, start) in the character catalogue to match simulation timing.
- The Meshy key is read from the `MESHY_API_KEY` environment variable only. Do not write it to the repository.

## glTF-Transform and skinned meshes (2026-12-28)

- Do not use `simplify`, `join`, `flatten` or the CLI `optimize` defaults on rigged characters - they break the rig.
  `tools/assets.ts` uses only dedup, prune, resample, textureCompress and meshopt.
- Runtime GLB files are meshopt-compressed; `GLTFLoader` needs `setMeshoptDecoder(MeshoptDecoder)`.

## Level edges (2026-12-28)

- An opening in the visible walls needs a blocker. Each level with `blockers` is checked by the "Level is closed" test.
  The bounds safety net (`out-of-bounds` event) is the last defence, not the main one.

## Merged static geometry (2026-12-28)

- `mergeGeometries` needs the same attributes and the same indexed/non-indexed form in all parts. Icosahedron geometry has no index.

## Post-processing and environment (2026-12-28)

- Bloom needs values above the threshold: glow materials multiply their colour above 1 (`staticGeometry.ts`).
- Metal looks black without `scene.environment`. The environment map is made from the sky scene in `SceneView.buildEnvironment`.
- Stdout of CLI tools must be one JSON object: set library loggers to warnings only (glTF-Transform `Logger`).
- A TypeScript error makes the Vite page fail to start and `npm run game` waits for its time limit. Run `npx tsc --noEmit` first.

## Meshy props (2026-12-28)

- Generated models have any scale and origin. `loadModel` measures the bounds; level data gives the height in metres.
- `meshy-n1` textures have no PBR maps; set roughness per prop in `propModels`.

## Post-processing and effects (2026-12-28)

- TSL effect nodes (`ssr`, `ao`) call `.sample(uv)` on the normal input. Wrap computed inputs in `sample((uv) => ...)`.
- In harness mode a render can come before the first `advance(dt)`. Set the start scale and opacity of an effect when it spawns.
- A point light low above the wet ground gives a bright round highlight on the ground. This is the reflection of the light, not a bug.
- `--cam` values that start with a minus sign need the `=` form: `--cam=-7,1.7,9:-2,0.8,2`.
- With the extra render targets (MRT) a transparent material overwrites the normal buffer by default. `FramePipeline` sets
  material blending for these targets; call `keepOutOfSurfaceBuffers(material)` for additive effects (light streaks).
- An `alphaMap` painted in a narrow band of V can miss the visible faces (texture flip). Paint over the full height or test with
  the effect forced on.
- `PhysicsWorld.setCharacterHeight` changes the capsule and moves the body centre in one call; call it before `moveCharacter`.
  After `body.setTranslation` call `world.propagateModifiedBodyPositionsToColliders()`: the character controller reads the
  collider position, which is one step late without it (the player went down into the floor).
- Enemy sight is checked each 6th tick: a crouch that starts in sight does not hide the player. Tests must crouch first.
- First-person body: the chest must stay hidden and the body moves back when the player looks down (`LOOK_DOWN_BACK`).
  A body right below the eye fills the view and hides the feet.
- `AnimationMixer` writes a bone only when its value changes. Procedural bone turns after the mixer add up on a still pose:
  keep the clip pose of each touched bone and put it back before the next `mixer.update` (see `HeroView.update`).
- Meshy clips are not made to one standard: some move forward, some stand at an angle or off the origin, the jump moves the
  hips up. Clean them with `cleanRootMotion` (`centre`, `treadmill`, `start`, `ground`, `face`) before use.
- The Meshy rig has no finger bones: `HeroView` cuts the hand triangles out of the model and puts `Hand` (finger bones) on the
  hand bones. The throw is procedural (`HeroView.throwArm`); the Meshy throw clip was not a forward throw.
- More clips for a rigged Meshy character: copy `tasks.json` to a new directory, set new `clips`, delete `steps.anim`, run
  `meshy resume` (3 credits per clip). List the file in `extraClips` and the used clips in `clips` of the entry in `tools/assets.ts`.
- Meshy clips used from their middle (cuts): set `anchor` in `RootMotionOptions`, or the hips are off the player position.
  The clip `BackRight_Run` runs back and to the right with the chest forward; the hips turn for other directions (`BACK_TRAVEL`).
- Marching cubes joins two surfaces that are nearer than one cell (fingers side by side): keep a gap of 2 mm or more in the rest pose.
- Harness `teleport` to y = 0 puts the player 8 cm into the floor and the player cannot walk backward. Use the spawn point.
- `bake()` keeps only position, normal and uv. Add meshes with vertex colours (hand skin) after `bake`.
