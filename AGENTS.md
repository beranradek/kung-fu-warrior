# Instructions for agents

## Documentation of final product

- Docs in `docs/product`

Conventions in docs:
- Diagrams: Mermaid (never ASCII art)
- Language: English for all code and documentation

## Feature tracking and memory files

Files in `docs/changes/` carry cross-session knowledge. **Read them at the start of each session. A hook will prompt you to update them at
the end.**

| File | Contents |
|---|---|
| `docs/changes/backlog.md` | Roadmap/changelog of features to be developed (tracking of plans). Only new and in-progress (WIP) plans, ordered by planned implementation (top = next). It works as the roadmap of what is still missing. No closing dates. |
| `docs/changes/changelog.md` | Changelog of features (plans) completed. Only completed features, newest closed first, grouped under the closing date (`## YYYY-MM-DD`). Same one-liner format as in the backlog. |
| `docs/changes/gotchas.md` | Recurring bugs, framework traps, infra limitations, race conditions, flaky test explanations, CI/deploy caveats |
| `docs/changes/lessons-learned.md` | High-level distilled principles useful for future sessions (cap ~20 entries) |
| `docs/decisions/...` | Architectural decisions and deviations from the original analysis, with rationale. One file per decision. |

**Rules for keeping these files healthy:**
- **Evergreen** — remove entries that no longer apply; update stale ones
- **Deduplicated** — merge similar entries instead of appending
- **High-signal** — only add if genuinely useful for a future agent session
- **Brief** — one to three sentences per entry; no narrative prose
- **Actionable** — state what to do or avoid, not just what happened

Both backlog and changelog MUST BE UPDATED BEFORE AND AFTER implementing any feature.
When an issue is completed, remove it from backlog.md and add it at the top of changelog.md under today's date (one move, never leave it
in both files).
Not intended to track detailed implementation tasks or subtasks here,
one record per implementation plan or bigger bugfix is enough. Common bugfixing after review is not there and is done within the session
directly.

## Product/feature requirements

Are stored in `docs/product/requirements/...`
More detailed specifications of these requirements - specifications of features - are stored in
`docs/changes/<YYYY-MM-DD-feature-name>/spec.md`, detailed implementation plans (designs)
in `docs/changes/<YYYY-MM-DD-feature-name>/plan.md` files
(`docs/changes/completed/<YYYY-MM-DD-feature-name>/` once done).
Both spec.md and plan.md files are referenced/tracked from backlog.md (open) and changelog.md (done) (as markdown links at the end of
feature line).
Keep tasks in both files very brief, one-liners, details belong to spec.md or plan.md.

These documents serve as a living up-to-date implementation log for the project.

## Repository structure

| Path | Contents |
|---|---|
| `src/engine/sim` | Reusable, pure simulation core: seeded RNG, ECS `World`, fixed stepper, state hash, physics wrapper (Rapier) |
| `src/engine/view` | Reusable presentation: renderer set-up, mesh simplifier, characters (rig + clips), `Animator`, rig tools (layers, IK), debug draw |
| `src/engine/audio` | Reusable sound: generators (`dsp.ts`), limit of voices (`voices.ts`), output with volumes, beds and limiter (`mixer.ts`) |
| `src/game/sim` | Game rules: components, levels, systems, `Game.step(action)`, bot |
| `src/game/client/world` | World view: sky, air (petals, halos, light shafts), water and koi, plants, furniture, instanced scenery |
| `src/game/client/world/sea` | The bay around the Tide Rock: ground and depth map (`seabed.ts`), water, coast and islands, ships |
| `src/game/client` | Browser client: input, key bindings, help, `SceneView`, hands (`Hand`), weapons, hero model, effects, HUD, bridge |
| `src/game/client/sound` | Sound of the game: event -> sound (`director.ts`), list of sounds (`bank.ts`), ambience, settings, sound page |
| `tools/game.ts` | Agent control CLI (screenshots, state, performance) |
| `tools/meshy.ts` | Meshy API CLI (text/image -> rigged, animated GLB) |
| `tools/assets.ts` | Asset build: raw GLB -> optimised runtime GLB (meshopt + WebP) |
| `tools/surface.ts` | Normal, roughness and metalness maps of a character from its colour texture |
| `tools/mocap.ts` | Motion capture (BVH) -> clips for the rigs of the game |
| `tools/sounds.ts` | Sound build: raw recordings -> `public/sounds/*.ogg` and the table `recordings.ts`; `measure` checks all sounds |
| `tools/mpfb/villager.py` | Trial: villager from the MPFB2 base mesh (Blender without a window) with our bones; not in the game |
| `tools/mpfb/hands.py` | Puts the hands of MPFB2 on a Meshy person, seam inside the sleeve (the three villagers) |
| `tools/mpfb/hero_hand.py` | Makes the hand of the hero (MPFB2 skin, red wrap, finger bones) -> `assets-raw/mpfb/hero-hand.glb` |
| `tools/hero_coat.py` | Cuts coat, sash and trouser legs of the hero apart, adds cloth bones -> `hero-elder/rig-coat.glb` |
| `tools/backup.ts` | Backup of raw assets: manifest with checksums, push, verify, pull |
| `public/` | Runtime assets served as they are (`/characters/<name>.glb`) |
| `docs/research` | Research reports that the architecture is based on |
| `.agent/`, `assets-raw/` | Gitignored work directories (screenshots, raw downloads) |

## System modules (target architecture)

```mermaid
flowchart LR
  tools[tools] --> client[game/client]
  client --> gsim[game/sim]
  client --> eview[engine/view]
  client --> eaudio[engine/audio]
  gsim --> esim[engine/sim]
  eview --> esim
```

- Dependencies go only in the arrow direction. `engine/*` must not import `game/*`.
  `*/sim` must not import three.js, `view` or `client`.
- The simulation runs at a fixed 60 Hz tick. Its only inputs are level, seed and one `ActionFrame` per tick.
- The view reads `game.world` and `game.events` after each step and never changes simulation state.

## Technology stack

- TypeScript (strict), Node 24, Vite, Vitest, ESLint
- three.js 0.188 (`three/webgpu`, WebGL2 fallback) - pinned version, renderer set-up only in `src/engine/view/renderer.ts`
- Rapier 0.21 deterministic build - used only through `src/engine/sim/physics.ts`
- Playwright (`playwright-core`) with the installed Chrome (`CHROME_PATH`, default `/usr/bin/google-chrome`)

## Coding standards

### Programming language
- TypeScript with erasable syntax only (no enums, no parameter properties). Relative imports with the `.ts` extension.
- Lines max 140 characters. English in code and docs.

### Testing
- Game rules: Vitest tests in Node next to the code (`*.test.ts`). Each new rule needs a test.
  Keep the determinism test and the bot smoke test green.
- Visual work: check with `npm run game` and read the PNG. Numeric result (`ok`, `blank`, `consoleErrors`) first, image second.
- Bug fixes: reproduce first through the CLI (`smoke`, `run --script`) in the same way a player sees the bug.

### Naming conventions
- Components `C<Name>` (`CTransform`), systems `<name>System`, data definitions `<Name>Def`.
- Distances in metres, time in ticks inside the simulation and in seconds in the view.
- Yaw 0 looks along -Z; character models face +Z.

### Dependencies
- Add a dependency only when it removes real work. Wrap engine-level libraries behind an own interface.

### Build & test commands

- `npm run dev` - play in the browser with the keyboard only (H = help with all keys and key settings; arrows move and turn,
  Page Up / Page Down step aside, Enter or F attack, G kick, dot or Insert (hold) block,
  1-5 weapon (bare hands, katana, nunchaku, shurikens, staff after you
  take one), Q or Tab next weapon, Space jump, Ctrl or comma crouch, C camera behind the player, X hide from the enemies for 15 s,
  R restart, F2 or minus = sound on / off). The mouse is optional (click the canvas: look, LMB attack, RMB kick, wheel weapon)
- `npm run check` - type-check + lint + tests (run before each hand-over)
- `npm run build` - production build
- `npm run game -- help` - agent control CLI
- `npm run assets` - build optimised runtime assets from `assets-raw/` into `public/`
- `npm run sounds` - build the sound files from `assets-raw/sounds` (needs ffmpeg); `npm run sounds -- measure` - length, peak,
  loudness and spectrum of each sound -> `.agent/sounds.txt`
- `npm run meshy -- character --name guard --prompt "..."` - Meshy pipeline (dry run without `--yes`; needs `MESHY_API_KEY`)

## Assets

- Flow: `npm run meshy -- character ...` (raw GLB to `assets-raw/`) -> add a line to `ASSETS` in `tools/assets.ts` -> `npm run assets`
  -> add the character to `src/game/client/characters.ts` -> check with `npm run game -- asset --character <id> --sheet 6`.
- Static props: `npm run meshy -- prop --name <name> --prompt "..." --no-pbr --yes` -> `prop()` line in `tools/assets.ts`
  -> `npm run assets` -> entry in `propModels` -> `models` in the level definition (+ a blocker for collision).
- Look of a level (sky, light, rain, wetness, bloom, reflections, ambient occlusion) is data: `EnvironmentDef` in
  `src/game/sim/level.ts`. Point lights are `lights` (`LightDef`) in the level definition
  (`LampField`; shadows of the nearest ones: `lanternShadows.ts`).
- Surface maps of a model: `surface` of the asset entry (`outfit`: cloth, armour, stone, wood or bronze, `relief`, `grain`).
  Level materials: `RELIEFS` in `textures.ts` (made in the browser by `relief.ts`; normal in red and green, roughness in blue, one texture read per pixel).
- Clips from motion capture: entry in `MOCAP` (`tools/assets.ts`: file, part, `aim` of a strike, `turn`, `loop`, `shift`, `spin` on a
  foot, `toEnd`) -> `mocap` of the character -> `clips` in `characters.ts`. Raw files: `assets-raw/accad/`, `assets-raw/cmu/`.
  License and credit: `CREDITS.md` and the help panel.
- Picture quality: `QUALITIES` in `quality.ts` (low, medium = default, high). The player selects it in the help panel; address
  `quality=low`, CLI `--quality low`. New effects need a value for each preset. Medium must not get slower.
- Clips from other rigged models: `borrowedClips`. Clips that move the body: `inPlace` or `fromRoot` (gotchas). Prompts of generated
  models: `assets/recipes/`.
- Raw files backup: `npm run backup -- manifest | status | push <dir> | verify <dir> | pull <dir>`.
  The manifest `assets/raw-manifest.json` is in git; run `manifest` after new raw files.
- Sound: one line for each sound in `SOUNDS` (`bank.ts`: parts from the synthesis or from a recording, loudness, priority, distances),
  generators in `recipes.ts`, event -> sound in `director.ts` (a new `GameEvent` needs a case there), places in `ambience.ts`. The
  view tells only what it alone knows: feet, bodies and pieces that land (`SceneSounds`). Time of a whoosh: `WHOOSH_PEAK` is the hit.
  Listen to all sounds: `?scene=sounds`. Music can use the bus `music` of `AudioMixer`; its volume is in `settings.ts` already.
- New recording: CC0 only, read the licence on the page of the file -> `assets-raw/sounds/`, entry in `assets/raw-sources.json`,
  `CREDITS.md` and `tools/sounds.ts` -> `npm run sounds` -> `npm run backup -- manifest`.
- Never load raw files in the game. Storage rules: `docs/decisions/2026-12-28-asset-storage.md`.
- Level content: `boxes` (visible + solid), `props` (physics), `breakables` (static, break under the katana), `decor` (visible only),
  `blockers` (solid only), `bounds` (safety net). A box with `hp` breaks under the katana (event `prop-hit`).
- Levels of the campaign are `courtyard` -> `alley` -> `shrine` -> `tidegate` -> `street` -> `stairs` -> `cloister` -> `ramparts` -> `sakura`
  (last fight; `src/game/sim/levels/`, shared parts in `kit.ts`; the five levels of the Tide Rock use `rock.ts`). `exit` in the level
  definition gives the door, the zone, the next level and the way of the bot (`approach`, in order).
- Height in a level: `ramp()` (sloped box, `pitch`), `stairs` (`StairsDef`: slope for the physics, steps for the eye), and
  `path()` in `rock.ts` (nodes with heights; sides `houses`, `wall`, `cliff`, `parapet`, `open`). Materials of the rock:
  `granite`, `cobble`, `slate`, `timber`, `grass`, `sand`, `well` (still water), `glass`. Test ground: `--level hill`.
- Sea of a level: `bay(p, { y, flats, bridge? })` in `rock.ts` -> `sea` (`SeaDef`) of the level. The bay is the same in all levels; `flats`
  is the size of the dry sand (small = high tide). It is view only; islands are data (`ISLANDS`), boats too (`ships.ts`). Detail of the
  water for each quality: field `sea` in `QUALITIES`.
- Characters on slopes and stairs: `Footing` (`src/engine/view/footing.ts`) puts the feet on the visible ground; `Animator.stand`
  for enemies (`rig` in the character definition), `HeroView.update` for the hero. Ground data of the simulation: `CGround`.
- Plants, statues, ivy, ponds, fountains, sky: kit `garden.ts` (`plant`, `plantRow`, `addStatue`, `addPond`, `daySky`, `withGarden`).
  No plant may go through a thing: `plantCheck.ts` knows the crown sizes, its test checks all levels.
  Rooms with furniture: `rooms.ts`; an open house is an entry in `rooms` of `path()` with the key `houseKey(part, side, index)`.
- Score: `score.ts` (`base x (1 + par / hits)`, villager penalty). Stealth: `systems/stealth.ts`; an enemy that lost the player is in
  the state `search`. Villagers: `systems/villager.ts`, places in `villagers` of the level. Moves and rage of the boss are data
  (`moves`, `rage` in `EnemyKinds`). Numbers of all rules: `tuning.ts`.
- Score and stealth pause go to the next level in the page address (`score`, `hide`), like health and stars.
- Guards of an enemy (block, low block, dodge, duck): `defence.guards` in `EnemyKinds`, rule in `systems/defence.ts`, clips in
  `GUARD_CLIPS` (`sceneView.ts`). Rows of strikes of each weapon and kicks: `HAND_ROWS`,
  `CUT_ROW`, `STAFF_ROW`, `KICK_ROW` ... in `systems/player.ts` (`weaponStrike` picks the strike). Block and parry of the player:
  `systems/block.ts`, numbers in `Tuning.block`; every hit of an enemy on the player goes through `hurtPlayer`. The clip
  `ready` is the stance in a fight. `attack`, `attack2`, `attack3` of a kind come in turn.
- Fall of a dead person: `Fall` (`fall.ts`) plays the start of the death clip, then `Ragdoll` (`src/engine/view/ragdoll.ts`, solver
  `limpBody.ts`) with the push of the last strike. The boss and the player keep their clip. Dust, marks and sparks of a material:
  `surfaces.ts` (event `impact` has the material of level boxes).
- Enemy kinds: numbers in `EnemyKinds` (`src/game/sim/tuning.ts`), model and clips in `characters.ts`, weapon and hands in
  `enemyGear` (same file). Strikes of the player: `StrikeKind` (sim), `STRIKES` in `heroView.ts`, poses in `viewModel.ts`.
- Kicks: clips and times in `STRIKES` (`heroView.ts`, `kick()`), weight of the camera, hands and the enemy in `kickFeel.ts`. Sweep
  (crouch and kick): numbers in `Tuning.sweep`, states `down` and `rise` of an enemy, `swept` of a kind (`staggers`, `stands`); view in
  `knockdown.ts` (fall as `Ragdoll`, then the get-up clip that fits how the body lies).
- The player model is the character `hero`. `HeroView` runs in both views: the camera behind the player sees all of it; first person
  sees only its legs (`bodyPart`), the rest casts the shadow (`SHADOW_ONLY`), and `ViewModel` has the hands. The two
  views use the same `Hand` with the model `heroHand` (`heroHand.ts`:
  finger poses `HERO_POSES`, distance of the palm from a handle `heroHold`; sleeve in first person: `sleeve.ts`;
  enemies: `codeHand` and `HAND_POSES` in `hand.ts`) and
  the same order of katana cuts (`CUTS` in `viewModel.ts` and in `heroView.ts`).
- Coat and sash of the hero: bones `coat:<Chain>1/2/End` from `tools/hero_coat.py` (run it with `rig.glb` and `rig-coat.glb`, then
  `npm run assets -- hero`), motion `ClothChains` (`src/engine/view/clothChains.ts`), sizes of legs and trunk `Coat` (`coat.ts`).
- Each change of a pose goes through `PoseBlend` (`src/engine/view/poseBlend.ts`): `restore`, write the pose, `apply(dt)`; `start(seconds)`
  at a change. Never set a new clip or pose without it. After a new move run `npm run game -- smooth`.
- Breakable things in the view: `Woodwork` (`woodwork.ts`: shake, cracks, pieces), parts of each thing `woodParts.ts` and `Joinery.wood`
  (`furniture.ts`), solver of the pieces `src/engine/view/tumble.ts`. Test ground with one of each: `--level workshop`.
- Things in chests and barrels: `drop` of a box with `hp` (`systems/breakable.ts`). Things at random free places: `scatter` of the level
  (`levels/scatter.ts`). `drop` and `waits` of an enemy in a level: fixed loot, a boss that waits for the end of the other fights.
- Things from dead enemies (its weapon, health, stars): `dropLoot` and `pickupSystem` in `src/game/sim/systems/pickup.ts`,
  numbers in `Tuning.pickup`, models in `pickups.ts`. A fighter leaves the weapon `leaves` of its
  kind (`EnemyKinds`) to a player who does not have it. What the player has: `CPlayer.weapons`; at a direct start of a level: `weapons` of
  the level (keep it equal to what the levels before give). Address `weapons=fists,katana` or `all`, CLI `--weapons all`.
- Enemies with the model of another kind: same `url` and a `cloth` colour in `characters.ts` (recruit, swordsman, chainman).
- Weapons of the player: list `WEAPONS` (`src/game/sim/actions.ts`), numbers in `Tuning`, keys in `bindings.ts`, HUD bar and icons
  in `hud.ts`, hands in `viewModel.ts`, hero in `heroView.ts`. The nunchaku model and its swing are in `nunchaku.ts`.
  Which hand holds the nunchaku (pass to the left hand, hold in two hands) is view-only state: `NunchakuHands` (`nunchakuHands.ts`).

## Automatized validation of implementation

The agent validates its own work with `npm run game -- <command>`.
Each command prints one JSON object and writes PNG files to `.agent/`.

| Command | Use |
|---|---|
| `shot` | One screenshot. Options: `--steps`, `--bot`, `--action "moveZ=1"`, `--cam=x,y,z:tx,ty,tz`, `--debug colliders,skeleton,wireframe` |
| `views` | First person + three overview cameras in one image |
| `seq` | Sequence of frames in one tiled image (`--frames 8 --every 30 --bot 1`) |
| `state` | Game state JSON with state hash, no image |
| `perf` | Simulation and render time per frame, draw calls, triangles |
| `asset` | Character viewer: `--sheet 6` = contact sheet (`--clip a,b --range 0.5,1.2` = a part); `--skeleton`. JSON: `groundSpeed`, `reach` |
| `hands` | Hand of the hero from six sides: `--pose katana\|nunchaku\|staff\|pinch\|fist\|open\|relaxed`, `--left`, `--prop`; `--plain` = enemy hand |
| `smoke` | Real-time loop + real keyboard input: movement keys, stealth, score, help panel, change of a key (end-to-end check) |
| `smooth` | Plays all moves of each weapon (both views) and the enemies at 240 pictures/s; fails when a bone jumps. `--weapon katana,guard` = a part |
| `sounds` | Each event gives its sound in the running game, all files load, no clipping, first key, mute, hidden tab, sliders |
| `travel` | Real-time build: the bot clears the level and goes through the exit; the next level must load |
| `run` | Script of operations from a JSON file; `camera` takes `follow` ("player" or an enemy index) and `fov` |

- `ok: true` means: no console errors and no blank image. Then read the PNG to judge the look.
- `--gl` checks the WebGL2 fallback.
- In the browser, `?harness=1` stops the real-time loop; `window.__game` then drives the simulation tick by tick.
