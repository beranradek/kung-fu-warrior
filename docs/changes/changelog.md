# Changelog

Completed work, newest first. Open work is in [backlog.md](backlog.md).

**Statuses:** `[DONE 100%]` (checkbox `[x]`), `[SUPERSEDED]` (checkbox `[~]`)

Each issue is a one-liner linking to its spec/plan in `docs/changes/completed/<YYYY-MM-DD-feature-name>/` (details live there).
The date is the day the issue was closed (moved here from the backlog).

---

## 2026-12-28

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
