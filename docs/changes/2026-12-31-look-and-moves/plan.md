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
