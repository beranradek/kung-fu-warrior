# Plan

GPU time per frame: 1280 x 720, integrated Intel GPU, busy time of the Chrome GPU process, calculated for the highest clock. Old and
new build take turns in one browser.

## 1. Props and statues

- `tools/surface.ts` gets the kinds `stone` (moss is dull), `wood` (iron hoops are metal) and `bronze` (patina), and `grain`: small
  pits that the colour texture does not show.
- Trees, the paper lantern and the far pagoda have no maps: no relief to show.
- Cost: sakura +1 %, shrine +1 % (noise). Files: 2.8 MB -> 5.5 MB for 14 props.
