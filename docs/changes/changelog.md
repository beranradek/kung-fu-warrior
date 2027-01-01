# Changelog

Completed work, newest first. Open work is in [backlog.md](backlog.md).

**Statuses:** `[DONE 100%]` (checkbox `[x]`), `[SUPERSEDED]` (checkbox `[~]`)

Each issue is a one-liner linking to its spec/plan in `docs/changes/completed/<YYYY-MM-DD-feature-name>/` (details live there).
The date is the day the issue was closed (moved here from the backlog).

---

## 2027-01-01

- [x] [DONE 100%] Sound: weapons, hits, guards, steps, things, boss, signals and the surroundings of each level; volumes, mute key, page
  to listen ([plan](completed/2027-01-01-sound/plan.md))
- [x] [DONE 100%] Coat and sash of the hero on own bones with simple cloth motion, trouser legs apart: no tent between the legs in kicks,
  sweep, crouch and jumps ([plan](completed/2027-01-01-hero-coat/plan.md))
- [x] [DONE 100%] Nicer view of the sea: waves, foam, depth, sun path, coast with cliffs, village and mountains, islands, lighthouse, ships,
  pier, gulls ([plan](completed/2027-01-01-sea-view/plan.md))
- [x] [DONE 100%] Better kicks in both views (real legs of the hero in first person, own look and weight of each kind), and a leg sweep
  that throws enemies down; they get up again ([plan](completed/2027-01-01-kicks-and-sweep/plan.md))
- [x] [DONE 100%] Weapons are earned: bare hands at the start, katana, nunchaku and staff from the first armed fighters; new enemies
  recruit, swordsman and chainman; enemies do not strike through posts and walls ([plan](completed/2027-01-01-earned-weapons/plan.md))
- [x] [DONE 100%] Wooden things break into their real parts (staves, hoops, boards, legs) by the direction, force and weapon of the strike;
  cracks, splinters and a shake before that; test level `workshop` ([plan](completed/2027-01-01-wood-breaking/plan.md))
- [x] [DONE 100%] Hands, part 2: the wrap of the hero goes into the sleeve in one piece, a sleeve that bends in first person, enemy fist
  without a hole ([plan](completed/2027-01-01-hero-hands/plan.md))
- [x] [DONE 100%] The hero has the hand of MPFB2 in both views: new grips for all weapons, skin tone of the face, skinned wrap on the
  forearm; enemies: closed fist and skin tone ([plan](completed/2027-01-01-hero-hands/plan.md))
- [x] [DONE 100%] The three villagers have the hands of MPFB2 in the game; skin tone and size fit the person, no line at the wrist
  ([plan](completed/2027-01-01-mpfb2-clothes/plan.md))
- [x] [DONE 100%] Trial: villagers with the clothes of Meshy and the hands of MPFB2, script `tools/mpfb/hands.py` (not in the game)
  ([plan](completed/2027-01-01-mpfb2-clothes/plan.md))
- [x] [DONE 100%] Bugfix: the hero and the enemies change their poses without jumps, with each weapon and in the two views; automatic
  check `npm run game -- smooth` ([plan](completed/2026-12-31-smooth-moves/plan.md))

## 2026-12-31

- [x] [DONE 100%] Trial of a villager from MPFB2 beside the Meshy villager; Meshy tool proven on the current API v2
  ([plan](completed/2026-12-31-look-and-moves/plan.md))
- [x] [DONE 100%] Help in the boss level: four chests with potions, four barrels with stars at random places, three ninjas with potions
  before the boss ([plan](completed/2026-12-31-boss-help/plan.md))
- [x] [DONE 100%] Less GPU work: 6-8 % shorter frames, up to 60 % fewer triangles (hands without needless triangles), fewer draw
  calls (each weapon is one) ([plan](completed/2026-12-31-look-and-moves/plan.md))
- [x] [DONE 100%] More moves with the weapons: heavy fourth cut of the katana, full turn of the staff, far strike out of a run, strike
  down from a jump; block with each weapon (key `.` or Insert) with a parry at the right moment
  ([plan](completed/2026-12-31-look-and-moves/plan.md))
- [x] [DONE 100%] Dead enemies and villagers fall without muscles: direction and force of the strike, stairs and walls count, weapons
  fall out of the hands; blades leave marks on wood, plaster and stone; dust (spray on wet ground) for strikes, falls and landings
- [x] [DONE 100%] 16 more motion capture clips: hook, uppercut, crescent, axe and back kick of the hero; brawlers block in three ways and
  low against straight kicks; ninjas step to both sides and duck; enemies look around in a search and celebrate, villagers bow
- [x] [DONE 100%] People cast shadows in the light of the nearest lanterns (one on medium, three on high); lanterns cost less GPU time
- [x] [DONE 100%] Surface maps for 14 props and statues: dull moss, stone grain, iron hoops on barrels, bronze cranes
- [x] [DONE 100%] The camera key is C (before: V, which the browser extension Vimium uses); the second crouch key is the comma key
- [x] [DONE 100%] Bugfix: trees and bushes grew through houses, roofs, walls and statues (Lantern Market and all other levels); plants
  have new places and sizes, and a test checks the real crown size of each plant against all things in each level
- [x] [DONE 100%] Bugfix: a level stood still for 2 to 5 s in its first seconds, because the GPU programs were prepared for the wrong
  target; now a loading text shows and the game starts smooth. A level loads about twice as fast (hands: 11 s -> 2.4 s of CPU time)
- [x] [DONE 100%] Surface detail and quality: normal and roughness maps for all characters and level materials, six motion capture clips
  (side kick, backfist, push kick, block, dodge, light stance) with a guard rule for brawlers and ninjas, SMAA in place of
  multisampling, presets low/medium/high; the default is 7 to 21 % faster on the GPU than before
  ([spec](completed/2026-12-31-surface-detail/spec.md), [plan](completed/2026-12-31-surface-detail/plan.md))
- [x] [DONE 100%] Bugfix: light sparks at bright edges (lantern caps, blades) came from multisampled normals in the reflections; gone
- [x] [DONE 100%] The `smoke` check no longer fails by chance on a busy machine (the player hides first; keys wait for game ticks)
- [x] [DONE 100%] Living world: black shogun in a sakura garden (last level `sakura`), score, villagers, stealth (key X), open houses,
  sky with sun, clouds and birds, rich plants, statues, fountain, koi ponds, older hero, Tide Rock look (cloister garden, sea, walls,
  light effects) ([spec](completed/2026-12-31-living-world/spec.md), [plan](completed/2026-12-31-living-world/plan.md))
- [x] [DONE 100%] Bugfix: clips that moved the body away from its collider (ninja walk, brute fall, guard hit) now stay in place

## 2026-12-28

- [x] [DONE 100%] Bugfix: the camera swung up and down for a long time after a landing when frames were long (low frame rate in a fight); the landing spring now runs in small steps
- [x] [DONE 100%] Bugfix: Grand Street could not be finished - a ninja stood inside a house of the church square, so the door stayed shut. Enemy starts and patrol points are now tested for free space in all levels
- [x] [DONE 100%] Balance: archers are weaker (arrow damage 14 -> 10, slower arrows, longer pause between shots)
- [x] [DONE 100%] Loot and staff: dead enemies leave health (gourd) and throwing stars, a guard sometimes its staff; the player takes
  them by walking over them. The staff is a fifth weapon (key 5, two wide strikes and a thrust), with two-hand poses in first person
  and new two-hand clips for the hero (`pickup.ts`, `pickups.ts`, `Tuning.pickup`, `Tuning.staff`)
- [x] [DONE 100%] Nunchaku hand changes: after each third strike the hero passes the nunchaku to the other hand (the left hand does the mirror image of the strikes);
  when the strikes stop it goes back to the right hand through a hold in two hands (`NunchakuHands`, first person and hero model)
- [x] [DONE 100%] Tide Rock: five linked levels after the shrine, on the visitor walk of a tidal island abbey - `tidegate`
  (footbridge, three gates), `street` (village street uphill, church square), `stairs` (great stair, guard hall, west terrace),
  `cloister` (church nave, cloister garden with bays to the sea), `ramparts` (wall walk down to a bastion and the gate);
  level kit `rock.ts` with `path()` ([research](../research/07-mont-saint-michel-route.md))
- [x] [DONE 100%] Slopes and stairs in the simulation: tilted boxes (`pitch`), `StairsDef` (smooth slope collider, visible steps),
  ground data per character (`CGround`), slower walk uphill (`Tuning.slope`), no lost walk steps on level ground (`verticalStep`)
- [x] [DONE 100%] Motion of the hero and the enemies on slopes and stairs: feet on the ground or on the step below them, hips and
  knees fit, back leans into the hill, pace of the walk follows the speed, dead bodies lie along the slope (`Footing`)
- [x] [DONE 100%] Older levels with height: the lantern market goes up a hill behind the collapsed house, the mountain shrine has a
  real flight of stairs to a higher terrace. Test ground `hill`; the bot follows the way of a level and looks for enemies in view
- [x] [DONE 100%] Weapon selection: one of bare hands, katana, nunchaku, shurikens (keys 1-4, Tab / Q next, \\ / E before, mouse
  wheel); weapon bar in the HUD and the name of the new weapon on the screen; the attack key uses the selected weapon (`WEAPONS`)
- [x] [DONE 100%] Nunchaku: fast wide strikes with a spin each fourth strike (`Tuning.nunchaku`), model with a free stick on a chain
  (`nunchaku.ts`, pendulum), first-person motion and three hero clips from Meshy (`swing1`, `swing2`, `swingSpin`)
- [x] [DONE 100%] Fist fights: enemy kind `brawler` (no weapon, fast punches) in the three levels; asset viewer sheet for selected
  clips and a time range (`asset --sheet 12 --clip a,b --range 0.5,1.2`)
- [x] [DONE 100%] Keyboard-only controls with key settings: arrows turn, Page Up / Page Down step aside, help panel (key H or the
  button in the top left corner) that shows and changes all keys, saved in the browser (`bindings.ts`, `help.ts`, `input.ts`)
- [x] [DONE 100%] Campaign of three levels: an exit door opens when the level is clear, the next level loads with the health of
  the player. New levels `alley` (lantern market, crawl below a collapsed house) and `shrine` (mountain shrine, low gate, boss)
- [x] [DONE 100%] Enemy kinds as data (`EnemyKinds`): guard, ninja (fast), brute (strong, hard to stop), archer (arrows). Meshy
  models with more clips, hands with fingers and weapons in a real grip (`handRig.ts`, `weapons.ts`), two attack clips in turn
- [x] [DONE 100%] Unarmed kung fu: row of hand strikes (left fist, right fist, two palms, elbow finisher with knock-back) and kicks
  (front, roundhouse, sweep from a crouch, flying kick) in the simulation, first person and hero clips
  ([research](../research/06-kung-fu-unarmed-moves.md))

- [x] [DONE 100%] Hands with finger bones (`Hand`: skinned skin, nails, cloth wrap, poses grip/pinch/fist/open/relaxed) for the
  first-person view and for the hero model; natural katana grip and star hold; CLI `hands` viewer
- [x] [DONE 100%] Five katana cuts in a row (down, backhand to the right, across, up, overhead) in first person and as full-body
  clips of the hero; own backward run clip; asset build merges clips of more raw files and drops unused clips

- [x] [DONE 100%] Hero model with full-body motion for the camera behind the player: clip layers for legs and upper body, hips turn
  into a side step, spine follows the aim, leg IK for crouch and landing, two full-body cuts, jump, hit, death (`HeroView`, `rig.ts`)
- [x] [DONE 100%] First-person hands as one organic skin mesh (distance field + marching cubes, skin tones, cloth wraps) (`organic.ts`)
- [x] [DONE 100%] Wooden props (barrels, crates, training dummies) break under the katana, with chips and planks (`CBreakable`)
- [x] [DONE 100%] Fix: the player went down into the floor after crouch + stand up (collider position was one step late)

- [x] [DONE 100%] Crouch as a game rule (held input): lower capsule and eye, slower walk, no stand-up below a low obstacle, no jump,
  shorter enemy sight range; body pose with one knee down
- [x] [DONE 100%] Switchable camera behind the player (key V, script op `view`): wall-safe chase camera, body with arms, katana and
  the same attack motion as the first-person hands
- [x] [DONE 100%] Player presence: `PlayerMotion` (stride, weight shift, turn lag, landing dip, hit kick, breath, death fall) drives
  camera, hands and the new `PlayerBody` (robe, sash, legs with walk cycle, feet; casts the player's shadow, seen on a look down)
- [x] [DONE 100%] First-person detail: hands with finger bones, katana (lofted blade with temper line, guard, wrapped grip),
  two alternating cuts with a blade streak, left hand that holds and flicks the star, sharpened star model
- [x] [DONE 100%] Blood effects (`HitEffects`): drops with gravity, stains on the ground, pool below a dead body, red mist,
  blood on the blade that fades; sparks where a star hits a hard surface
- [x] [DONE 100%] Visual tier 2: screen-space reflections and ambient occlusion in `FramePipeline`, point lights with flicker
  (`LightDef`), bump maps, emissive paper lanterns - all set per level in `EnvironmentDef`
- [x] [DONE 100%] Scene models: maple and pine trees, rocks, stone blocks, guardian statues, paper lanterns, pagodas in the background
- [x] [DONE 100%] Guard animation: patrol routes (`patrol` state), head look-at on neck and head bones, walk and run speed set from
  the measured ground speed of the clips (no foot sliding)
- [x] [DONE 100%] Raw asset backup script `npm run backup` (manifest, status, push, verify, pull) with the tracked manifest
  `assets/raw-manifest.json`; no backup target is set yet
- [x] [DONE 100%] Visual tier 1: night rain look - image-based reflections, bloom pipeline, wet ground with puddles, rain, lit paper screens
- [x] [DONE 100%] Meshy static props (`npm run meshy -- prop`): stone lantern, barrel, training dummy, crate - compressed
  and placed in the level
- [x] [DONE 100%] Fix: player could leave the level through the gate and fall - closed doors, invisible blockers, bounds safety net,
  test that walks 16 directions
- [x] [DONE 100%] Asset build `npm run assets` (glTF-Transform: prune, resample, WebP textures, meshopt) - guard 5.9 MB -> 0.55 MB
- [x] [DONE 100%] Scene detail: procedural textures, static batching per material, decor shapes, hall, props, trees, hills, banners
- [x] [DONE 100%] Weapon detail: first-person katana with hand and forearm, left-hand shuriken throw, star geometry, guard staff grip
- [x] [DONE 100%] First Meshy character: guard (text -> rig -> 6 clips -> GLB) in the game, with clip tuning and a bone prop (staff)
- [x] [DONE 100%] Foundation: engine layers, first playable slice (courtyard, katana, shurikens, guard AI), agent test harness and CLI,
  Meshy CLI - [spec](completed/2026-12-28-foundation/spec.md)
- [x] [DONE 100%] Research: engine and GPU rendering, characters and animation, CPU architecture, agent test environment -
  [reports](../research/)
