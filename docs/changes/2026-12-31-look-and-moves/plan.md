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
