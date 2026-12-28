# Changelog

Completed work, newest first. Open work is in [backlog.md](backlog.md).

**Statuses:** `[DONE 100%]` (checkbox `[x]`), `[SUPERSEDED]` (checkbox `[~]`)

Each issue is a one-liner linking to its spec/plan in `docs/changes/completed/<YYYY-MM-DD-feature-name>/` (details live there).
The date is the day the issue was closed (moved here from the backlog).

---

## 2026-12-28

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
