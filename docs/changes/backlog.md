# Backlog

Backlog/roadmap of features to be developed.
Open and in-progress work only, in the planned order of implementation (top = next, bottom = later or parked).
Completed work moves to [changelog.md](changelog.md) (newest first, with the closing date).

**Statuses:** `[WIP X%]` `[BLOCKED X%]` `[DEFERRED X%]` `[BACKLOG X%]`

Each issue is a one-liner linking to its spec/plan in `docs/changes/<YYYY-MM-DD-feature-name>/` (open) or
`docs/changes/completed/<YYYY-MM-DD-feature-name>/` (a plan folder that is already archived). Details belong to spec.md and plan.md.
No dates here: the closing date is recorded in the changelog.

**Review findings:** fix minor ones (LOW severity, cosmetic, wording, test gaps) right away in the same session and never list them
here. Only a medium or larger finding (security, wrong behavior, a design decision) becomes a backlog line.

---

## In progress

- [ ] [WIP 25%] Better look, more moves, less GPU work: surface maps for props (done), lantern shadows (done), more motion capture, ragdolls,
  marks and dust, weapon moves, GPU optimisation, MPFB2 trial, Meshy API version
  ([spec](2026-12-31-look-and-moves/spec.md), [plan](2026-12-31-look-and-moves/plan.md))

## Next: Characters and assets

- [ ] [BACKLOG 0%] Trim Meshy clips to the game timing in a build step (now done with playback speed and start offset)
- [ ] [BACKLOG 0%] Asset pipeline: KTX2 textures (needs KTX-Software), gltf-validator, automatic rig checks
- [ ] [BACKLOG 0%] Raw asset storage: choose the backup target and run `npm run backup -- push <dir>` (script is ready, not run)
- [ ] [BACKLOG 0%] Skinned first-person forearms (now rigid cylinders); first-person view of the low sweep (the leg is below the view)
- [ ] [BACKLOG 0%] More motion capture clips: knock-down for a hard hit, more blocks, dodge to the other side (149 ACCAD files are in `assets-raw/accad`)
- [ ] [BACKLOG 0%] Trial: a base mesh from MPFB2 (Blender) with a better face and hands; ragdolls for dead enemies
- [ ] [BACKLOG 0%] `tools/meshy.ts`: check the API version before March 2027 (the v1 API ends then)
- [ ] [BACKLOG 0%] Thrust attack (the Meshy thrust clip holds the blade up); mirrored backward run for the back-left direction

## Next: Visual quality (target: dense, detailed night scene with reflections)

- [ ] [BACKLOG 0%] Buildings and walls as detailed models (Meshy or modular kit) in place of textured boxes
- [ ] [BACKLOG 0%] A change of the picture quality stops the picture for about 2 s: build the new GPU programs in the background
- [ ] [BACKLOG 0%] Shadows from point lights (lanterns cast no shadows now)
- [ ] [BACKLOG 0%] Decals (moss, cracks, leaves); surface maps for props and statues
- [ ] [BACKLOG 0%] More light sources with light budget: hanging lanterns, window light, light cookies; rain splashes and ripples
- [ ] [BACKLOG 0%] Hills and ground foliage as detailed models; volumetric fog around lights; lit windows of the stone lanterns

## Next: Gameplay

- [ ] [BACKLOG 0%] Enemy balance: the bot clears the courtyard with almost no damage (stagger lock); play-test of all levels
- [ ] [BACKLOG 0%] Bot: crouch (lantern market), stairs to a platform with an archer (tide gate, street), ways around low walls
  (cloister) - it clears courtyard, shrine, stairs and ramparts now
- [ ] [BACKLOG 0%] Bot in the last level: it does not avoid the moves of the shogun; the last fight needs a play-test by a person
- [ ] [BACKLOG 0%] Tide Rock detail: lower rooms of the abbey (crypt of the big pillars, great wheel, knights' hall) as a level
  between `cloister` and `ramparts`; arches and vaults as models; walk and stair clips made for stairs (the Meshy clips
  `Climb_Stairs` and `Fast_Stair_Climb` are in `assets-raw/meshy/*-stairs`, not used: arms and knee lift do not fit)
- [ ] [BACKLOG 0%] First-person body (`PlayerBody`) with feet on steps; turned landings for stairs in `path()` (now only straight)
- [ ] [BACKLOG 0%] More kung-fu moves from the research: backfist, side kick, whirlwind kick, cancel windows, hit stop, block
- [ ] [BACKLOG 0%] Weapons: own nunchaku clips for the hero (now parts of sword combos), nunchaku in the first-person body shadow,
  a brawler that blocks and dodges
- [ ] [BACKLOG 0%] Staff detail: own staff clips (Meshy has none; now axe, hammer and thrust clips with the left hand on the
  staff by IK - it lets go when the staff is far from the body), staff in the first-person body shadow, bot that uses the staff
- [ ] [BACKLOG 0%] Level change without a page load; save of the reached level; gamepad
- [ ] [BACKLOG 0%] Guns (hitscan + projectile), ammo and pickups
- [ ] [BACKLOG 0%] Navmesh (recast-navigation) and enemy path following
- [ ] [BACKLOG 0%] Interactive world: switches, usable objects; pickups placed in levels (now only dead enemies leave them)
- [ ] [BACKLOG 0%] Level format built from glTF `extras`; first real level
- [ ] [BACKLOG 0%] Audio (positional sound, hero one-liners), menus, save/load

## Next: Tooling

- [ ] [BACKLOG 0%] CLI daemon (keep Vite + Chrome alive), golden image diff, replay record/playback from the browser
- [ ] [BACKLOG 0%] Baked lighting, performance budgets as test assertions
- [ ] [BACKLOG 0%] Code-split the client bundle (three.js + Rapier WASM is one chunk of more than 4 MB)

## Parked, blocked, deferred or decisions

- [ ] [DEFERRED 0%] Verify the software-only Chrome profile (`--software`) and CI on GitHub Actions
