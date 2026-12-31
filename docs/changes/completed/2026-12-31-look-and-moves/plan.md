# Plan

GPU time per frame: 1280 x 720, integrated Intel GPU, busy time of the Chrome GPU process, calculated for the highest clock. Old and
new build take turns in one browser.

## 1. Props and statues

- `tools/surface.ts` gets the kinds `stone` (moss is dull), `wood` (iron hoops are metal) and `bronze` (patina), and `grain`: small
  pits that the colour texture does not show.
- Trees, the paper lantern and the far pagoda have no maps: no relief to show.
- Cost: sakura +1 %, shrine +1 % (noise). Files: 2.8 MB -> 5.5 MB for 14 props.

## 2. Lantern shadows

- `LampField` (`src/engine/view/lampField.ts`): all lanterns are one light. The shader loops over them and calculates only those that
  reach the pixel. The largest shader has half the size. One `PointLight` for each lantern had 22 % of the frame time.
- `LanternShadows` (`src/game/client/lanternShadows.ts`): one shadow (medium) or three (high) go to the lanterns that are nearest to
  the player and fade over. Low has none. People and loose things cast them, not the level and the plants.
- People have bounds for all poses (`setReach` in `character.ts`), so people out of view are not drawn. Before, each person was drawn
  in full for the picture and for each shadow map.
- Result, medium, with the shadows: courtyard 15.7 -> 15.5 ms (-1 %), sakura 15.8 -> 14.6 ms (-8 %).

## 3. Motion capture clips and rules

- 16 clips of the ACCAD pack (`MOCAP` in `tools/assets.ts`). Files of the characters: 9.6 -> 10.3 MB.
- Hero: two rows of hand strikes in turn (jab, cross, palms, elbow; backfist, cross, hook, uppercut) and six kicks in turn (front,
  roundhouse, side, crescent, axe, back). Same damage and times as before.
- A `defence` has a list of guards; each strike is in one guard only. Brawler: `block` (three clips in turn) stops 75 % of a hand
  strike, `blockLow` stops 60 % of a front or side kick. Ninja: `dodge` goes to the left and to the right in turn, `duck` lets a hook,
  a roundhouse and a crescent kick go over the head. The uppercut, the back kick, the sweep, the spin and the thrust catch a ninja.
- View only: `look` at the last known place of the player, `taunt` one time after the death of the player, `bow` of a villager one
  time after the fight. Enemies that fought stay at their place after the death of the player.
- Not used: side steps of the pack. The hips of the hero turn into a side step already, and this works with each weapon.

## 4. Falls, marks, dust

- `LimpBody` (`src/engine/view/limpBody.ts`): 13 points, links and knee hinges, steps of 1/120 s, collisions with ray casts into the
  physics of the level. It is view only: the simulation does not know the pose of a dead body, so it stays deterministic.
- `Ragdoll` puts the bones on the points; `LooseRod` is a weapon that fell out of a hand. A body that rests costs nothing.
- `Fall` (`fall.ts`): 0.14 s of the death clip, then the push: 1 m/s and 0.36 of the push of the strike in the simulation. The parts
  near the height of the strike get more. The boss keeps its clip: its fall is the end of the game.
- `surfaces.ts`: dust, mark and sparks for each material. Rain keeps the dust down: spray in its place. Marks only on level boxes,
  because models have a different visible form than their collider.
- GPU time against part 2: sakura +1 %, street +4 % with rounds from -2 to +14 % (noise).

## 5. Moves of the weapons, block

- Survey: the katana had five equal cuts, the staff two strikes and a thrust, no weapon had a strike for a run or a jump, and the
  player could not block. New clips come from Meshy files that are already paid for (0 credits) and from ACCAD.
  The CMU site did not answer, so its terms could not be read: no CMU data.
- Rows: katana 3 cuts + `cleave` (85 damage, two hands). Staff 2 + `thrust`, 2 + `whirl` (42, all around). A third wide strike of
  the staff and a fourth of the nunchaku (upward) change only the look.
- `dash`: first strike after 20 ticks of a run (katana 60, staff 44, 0.8 m farther). `plunge`: attack in the air (75 / 52 / 42).
  It counts only the direction over the ground. Five ticks in the air are necessary, so stairs do not start it.
- Block (`systems/block.ts`): 120 degrees to the front, half speed, no attack. Part of the damage that gets through: staff 15 %,
  katana 20 %, nunchaku 45 %, bare hands 50 %, stars 70 %; from 25 damage on at least 50 %. Not against the shock wave of the boss.
  First 9 ticks = parry: no damage, a light enemy staggers longer than its pause after an attack.
  A new block within 24 ticks gives no parry.
- The hero holds the weapon in a block at the place of the first-person view (`KATANA_BLOCK`, `STAFF_BLOCK`), with IK for the arms.

## 6. GPU work

- Survey (Intel Arc, 1280x720, medium): the sun shadow map takes about 2.5 ms and 110-140 draw calls, the reflections 2.2-2.6 ms.
  85 % of the triangles of the street were people, and most of them were hands: 31 000 triangles for each enemy hand, 98 000 for each
  hand of the player. Weapons were 3-5 draw calls each. CPU time follows the number of draw calls, without one hot spot.
- Hands: `simplifyGeometry` (`src/engine/view/simplify.ts`, meshoptimizer) keeps triangles only where the form needs them: 2 400 and
  16 000. No visible difference.
- `bake()` joins all plain materials into one mesh (colour, roughness and metalness in the vertices). Weapons of a kind share geometry.
- Result, old and new in turns (9 rounds): street 16.3 -> 15.5 ms, sakura 14.9 -> 13.9 ms, courtyard 13.5 -> 12.2 ms. Triangles street
  1.49 -> 0.58 million, sakura 1.43 -> 0.92, courtyard 1.00 -> 0.61. Draw calls 262 -> 212, 285 -> 242, 171 -> 151.
- Not done: shadow map at half rate (saves 1-1.5 ms, but the shadow of a runner lags by 10 cm); smaller bodies for the shadow map
  (about 0.2 ms); render bundles of three.js (all objects of a bundle are drawn, also behind the camera).

## 7. Trial: a villager from MPFB2

- Add-on MPFB2 2.0.18 (extension platform of Blender, user folder only), Blender 5.3.1 without a window. Script: `tools/mpfb/villager.py`.
- From the CC0 pack "makehuman_system_assets": skin, eyes, brows, lashes, hair. The clothes (tunic, trousers, sash) are made in the
  script, because the CC0 packs that we looked at have only modern clothes. Note: in the pack "shirts01" one file says AGPL3; not used.
- The rig "mixamo" of MPFB2 has our bone names but other bone axes. The script gives it our axes: all clips of the villagers fit.
- Traps: the skin material has the alpha mode "blend" (faces in the wrong order); `--factory-startup` hides the add-on.
- Result: better hands (five separate fingers with nails), a clean face with real eyes and a mouth that could move. Weaker: plain
  clothes, hair and brows with hard edges, less character than the Meshy worker. 34 800 triangles and 8 materials (Meshy: about 15 000
  and 1), 1.3 MB. For use in a level it needs fewer triangles, one material and better clothes.
- Not in the game: Radek decides. To see it: run the script, then add an entry to `ASSETS` and to `characters`, as for `villager-worker`.

## 8. Meshy API

- `tools/meshy.ts` already uses v2 for all calls. Read on 2026-12-31: v1 stops on 2027-03-15, all our paths and fields are the
  current ones, and no model that we name (`meshy-t2.5`, texture models `meshy-n1` and `meshy-7`) has an end date as a texture or 3D model.
- Proof: balance (free), then one rig check of an old model through `createApi` (create, poll, result): 1 credit, 278 -> 277.
