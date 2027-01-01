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
- `meshy-n1` textures have no PBR maps: give the asset `surface` (`tools/assets.ts`). Only props without maps get `roughness` in
  `propModels`; with a map it would be a factor and make the prop shiny.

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

## Controls, levels and enemies (2026-12-28)

- Game keys go through `Bindings` (`event.code`). `PlayerInput` calls `preventDefault` for bound keys, or Space, Tab, Page Up and
  the arrows scroll the page or move the focus. Ctrl + W closes the browser tab: the default crouch has the second key C.
- The help panel takes key presses in the capture phase while it waits for a new key. Escape cannot be bound.
- An exit door is an entity of the simulation and is not in `level.boxes`: `SceneView.buildExit` draws it. Give the door a
  thickness smaller than the wall around it, because the leaves slide into the wall.
- A level with an exit and no enemies opens its door in the first tick (tests of the level geometry use this).
- The level change is a page load with `?level=..&hp=..&stars=..&weapon=..`. In harness mode (`?harness=1`) there is no change.
- Side-on Meshy clips (boxing punches, kicks, archery): the strike does not go to the front of the model. For the hero set
  `aim` in `STRIKES` (the body turns by the measured angle); for an enemy set `yaw` in the clip tuning (archer: -90 degrees).
- Time an attack clip with the field `reach` of `npm run game -- asset --character <id>`: `start = reach - hit time x speed`.
- Layer weights of `HeroView`: one `lower()` or `upper()` call per clip. A second call for the same clip overwrites the first weight.
- The player has one weapon (`ActionFrame.weapon`); `attack` uses it and with `shuriken` it throws. There is no separate throw
  input. `AttackState.shown` is the weapon that the hands show (it changes in the middle of the swap), not the selected one.
- `Nunchaku.loose` (chain and free stick) must be in a parent that does not move with the hand: camera space in first person,
  the scene for the hero. Hide it together with the owner (`HeroView.setVisible`), or it stays in the scene alone.
- In harness mode the HUD gets `dt = 0`, so the large name of a new weapon does not fade in screenshots. Hide the HUD if it is in the way.
- A new command in `bindings.ts` needs a new version of the storage key if its default key was used by an older command.
- A weapon in a fist is across the forearm. A staff or a hammer needs `turn` (about 1.5) in `enemyGear`, or it lies flat in idle.
- The bot does not crouch and cannot go around low walls: it clears courtyard, shrine, stairs and ramparts. Each level has a test
  that walks the way to its exit with scripted input.

## Lights and shadows of the lanterns (2026-12-31)

- Do not add a `PointLight` for a lantern: each one puts a copy of the lighting code into each shader. Add it to the level `lights`;
  `LampField` draws all of them. A different number of lights in the scene makes all GPU programs new (a stop of about 2 s).
- A skinned mesh needs `boundingSphere` for all poses, else it is culled wrong, or never when `frustumCulled` is false.
- A dynamic thing casts a shadow in lantern light only after `markLanternCasters`.

## Browser extensions with keys (2026-12-31)

- Vimium listens on `window` before the page exists, so the game cannot stop its keys. With the default keys of Vimium these game
  keys collide: X (closes the tab), R (loads the page again), F, G, H, D, the digits, and W together with Shift (moves the tab).
  Cure for the player: add the address of the game to the excluded URLs of Vimium. No collision: C, Q, E, S, A, comma,
  arrows, Enter, Tab.

## Slopes, stairs and the rock levels (2026-12-28)

- Stairs are a `StairsDef`, not boxes: the physics has one smooth slope, the view draws the steps. `from` is the lower end; the
  floor at the two ends is not part of the flight. Steps made of boxes make characters bump and lose speed.
- A character that rests on the ground gets only a small push down per tick (`verticalStep`). The full fall step of a tick made
  the character controller lose one walk step in about eight (5.7 in place of 6.5 m/s).
- `gateWall()` takes the height of the floor as `y0`, not the foot of the wall: the arch stones are `y0 + height`. With a lower
  `y0` the arch is at head height and blocks all but the middle of the gate. The bot found this, the walk test did not.
- `rockUnder()` and other filling below a path must look at the path between the nodes, not only at the nodes, or the rock
  comes out through stairs.
- `path()`: a turn of more than 50 degrees must be about 90 degrees; a flight of stairs must start and end on a straight part.
  `spot()` gives a start place for an enemy on a path (a little above the ground).
- The mixer writes a bone only when the value of its clip changes. Procedural bone turns (`Footing`, look) must be taken back
  before the next mixer update and must not add up when `pose` runs two times in a frame (`Animator.stand` starts from the saved pose).
- In harness mode call `SceneView.pose` after each tick (the bridge does): motion that is smoothed per frame is then the same as
  in the real-time loop. Without it a screenshot after 40 ticks shows a half-way pose.
- The camera far plane is 900 m, and `SEA_RANGE` (5000 m) in a level with `sea`. Things of the sea have no fog: `inHaze` (`sea/air.ts`)
  brings them to the colour of the sky at the horizon.
- A merged mesh without an index costs much GPU time on a small graphics chip (each corner is computed again): keep the index. GPU times of
  two builds are only comparable in both orders (the second one is often 5-15 % slower).
- zsh does not split `$var` into words: `for c in "a b"; do set -- $c` gives one argument. Use a shell function with arguments.
- Tests of a level that goes down from its start: compare heights with `level.bounds.min`, not with 0.
- three.js `q.slerpQuaternions(a, b, t)` gives `a` when `q` is the same object as `b` (it copies `a` first). Use a scratch
  quaternion (`mixGrip` in `viewModel.ts` does this).
- Nunchaku in the other hand: `Nunchaku.held` moves between the weapon frames of the two hands only when `NunchakuHands.both` is 1
  (the two-hand hold is the same pose for both hands, `OTHER_STICK`), then `Nunchaku.flip()`. A change at another moment makes a jump.
- Loot uses the game RNG: `dropLoot` always makes the same number of rolls per dead enemy, so the state of the player does not
  shift the row of random numbers. Keep that when you add a kind of drop.
- The player has only the weapons in `Player.weapons`: the simulation ignores an action with any other weapon and keeps the one in the
  hands. In the first levels the CLI needs `--weapons all` for a katana, nunchaku, stars or staff.
- Strikes of enemies and of the player need a free line (`canStrike`, `resolveStrike`). A new close attack needs the same check, or an
  enemy hits through a gate post where the player cannot answer.
- A string with backticks inside the help template of
  `tools/game.ts` breaks the file.

## Enemy inside a solid thing (2026-12-28)

- `house()` builds its body at the `side` of the line, which can be the side of the square. An enemy placed there cannot die and
  the exit door never opens. The test "each enemy starts and patrols in free space" finds it; run `travel --level <id>` after
  level changes.

## Springs in the view and long frames (2026-12-28)

- A spring with one explicit step per frame gets unstable when `damping * dt` comes near 2 (frames of 0.1 s, `dt` goes up to 0.25).
  Integrate view springs in steps of 1/120 s or less (`PlayerMotion.advance`), and test them with long frames.


## World view: plants, water, stealth (2026-12-31)

- A clip with root motion moves the model away from its collider and snaps back at the end. Set `inPlace` (loops, hits) or `fromRoot`
  (falls) for the clip in `tools/assets.ts`, build again, and compare `groundSpeed` with the speed in `tuning.ts`.
- Additive or see-through sprites without `keepOutOfSurfaceBuffers` show square ghosts in reflections and ambient occlusion.
- The ground of a level must have a hole or be lower than the pond bed (`groundWithPond`), or it covers the fish.
- A crown is much wider than the trunk (cherry: radius 0.76 x height, bush: 0.95 x height). `plantFaults` in `levels/plantCheck.ts`
  finds plants inside things and on the way of the player; `plantCheck.test.ts` runs it for all levels. New level: add its id there.
  Changed plant model: `flora.test.ts` fails, then update `PLANT_SHAPES`. `plantRow` limits the width of plants with `reach`.
- `house()` can have a depth on the side of the square: check the position of plants, statues and villagers with `world.test.ts`.
- Frame time: `renderMs` of `perf` is CPU time only, and the frame rate of the live loop is noise when other programs use the GPU.
  Compare two builds in turns in one browser (harness mode, two frames in flight). Read the GPU time of the Chrome GPU process from
  `/proc/<pid>/fdinfo` (`drm-engine-render`): other programs do not count. Use only rounds with the GPU at full clock
  (`gt_act_freq_mhz`).
- Meshy makes people too young and with large heads: give an age, "realistic adult proportions with a small head", and look at the
  preview before you pay for the texture and the rig.

## Surface maps, motion capture, anti-aliasing (2026-12-31)

- No multisampling together with the extra render targets: averaged normals at edges give light sparks in the reflections, and it
  costs about a fifth of the frame. The canvas needs none either (`antialias: false`), it gets one full-screen image.
- `fxaa` and `smaa` need the tone-mapped picture: `outputColorTransform = false` and `renderOutput()` before them. Give them a
  `convertToTexture()` of your own and dispose it: nothing else frees it.
- No TRAA: with a still camera it fades rain, sparks and other fast thin things away. Test such effects with a still and a moving camera.
- The zero pose of the ACCAD files is not a T pose. Compare skeletons in the standing pose (`A1_Stand`), never in the zero pose.
- A strike clip that is longer than the fighting distance goes through the target: use `shift` in `MOCAP`.
- An enemy is most of the time in wind-up or stagger. A guard that is possible only in `chase` almost never occurs: count such events
  in a simulated fight before you look at pictures.
- The speed of a bone in the first moments of a clip is mostly the cross-fade, not motion. Scale and limit it before you give it to a ragdoll.
- Sprites have no light: multiply their colour by the light of the level, or dust glows at night.

## Start-up and long-running programs (2026-12-31)

- `renderer.compileAsync` prepares programs for the canvas only. A scene that is drawn through a `pass()` needs `compileAsync` of that pass
  (`FramePipeline.compile`), with hidden and out-of-view objects shown for that moment, or the first frames stop for seconds.
- `Math.hypot` and array destructuring are very slow in loops with millions of steps: use `Math.sqrt` and flat typed arrays.
- A program that must live longer than an Orca worker: `systemd-run --user --unit=<name> ...`. `setsid` and `nohup` do not help, because
  Orca ends the whole systemd scope of the worker. This is true also for a browser window opened with `xdg-open`.
- Surfaces made in code (`createSkin`) have cells of one size: always pass them through `simplifyGeometry`, or a hand has more triangles
  than a body. Look at the triangles per object group before you optimise shaders.

## Smooth change of poses (2027-01-01)

- A cross-fade of the three.js mixer jumps when a third clip starts in it or a clip starts again. Use `PoseBlend.start`: it keeps the
  shown pose and fades only the difference.
- A slerp between two rotations about half a turn apart changes its side from one picture to the next: use `SteadySlerp`. Do not fade
  the weight of a solved arm to zero; switch it off and start a blend.
- Look for jumps at 240 pictures per second, not at 60: a fast strike moves 0.5 m in one picture at 60, a jump stays as large at 240.
- Close a loop (`closeLoop`) only after `cleanRootMotion`: on a raw clip that travels it pulls the body back and the treadmill step finds
  no travel. `template.clips` stay raw; `Animator` closes its own copies.

- A pose that another writer made (`Ragdoll`) has the turn of the head and of the model in it: `Animator.playFromPose` sets these to
  zero, else they come twice and the head or the body jumps.
- A solver with a fixed step needs a pose between two steps for the picture (`LimpBody.seen`), or the fall stutters above its step rate.
- CMU motion capture (BVH of B. Hahne): picture 0 is a T pose with the hips at height 0, 120 pictures per second. Use `CMU_SKELETON`.

## MPFB2 (2027-01-01)

- The bone weights of the `mixamo` rig of MPFB2 do not add up to 1 (0.2 in the palm): divide by the sum before you select vertices.
- A Meshy person is one surface: hat, hair, beard and head cannot be cut apart cleanly. Cut only where cloth hides the seam.
- After `quantize`/meshopt each skinned mesh has its own inverse bind matrices (they hold the scale of its positions): meshes that share
  bones need one `Skeleton` each (`hero-hand.glb`: `hand`, `arm-wrap`).
- To make room between palm and handle move only the hand mesh (`makeRoom` in `heroView.ts`), never the target of the arm IK:
  near the line of the shoulders a change of 9 mm makes the arm jump (`npm run game -- smooth`).
- `tint` of an enemy hand also colours its cloth: correct `cloth` after a change of `tint`.
- Test scenes: do not spawn a person at exactly (0, 0, 0) in the arena, it sinks into the ground. Use a height of 0.02.

## Cloth of the hero (2027-01-01)

- The asset build removes end nodes without weights: a bone that code needs must be a joint of the skin (`coat:<Chain>End`).
- A Meshy coat has two layers already. A lining on both layers sticks out through the outer one: remove the inner layer first. A lining in a
  loud test colour shows such faults at once.
- Contact in a position-based solver has no speed limit: cloth goes to the other side of a leg in one picture. Limit the way of each
  step from the speed before (`slow` in `clothChains.ts`) and check with `npm run game -- smooth`.

## Breakable things (2027-01-01)

- `Raycaster` and `DecalGeometry` on a model from a file take 10-40 ms (packed attributes, all triangles): use `ModelShell`.
- A new breakable `material` needs its parts in `woodParts.ts` or `Joinery.wood` (test `woodParts.test.ts`), or it vanishes in a break.
- Contact impulses at the corners, one after the other, let a flat piece rock for ever: `tumble` damps a piece on 3 or more corners.

## Sound (2027-01-01)

- The `AudioListener` of three.js plans its next move with the time since the last one: after a hidden tab the ears jump later.
  `AudioMixer` moves the ears itself (`moveEars`). `Audio.play` lets `playbackRate` glide from 1: set it directly after `play`.
- `DynamicsCompressorNode` makes all louder (makeup gain by the rule of the specification): `MAKEUP` takes it back.
- A loop from a compressed file needs some sound around its loop points, or the edge of the codec is a click.
- Feed `FootContact` also while a person stands or is slow for one tick, or the next step is lost. `while` ends a sound early.
- A test output that starts silent passes each test for clipping: check a lowest level too.
- Two sounds on and off in one page, in turns, is the fair test of their cost; two pages differ by 3 ms per frame by themselves.
