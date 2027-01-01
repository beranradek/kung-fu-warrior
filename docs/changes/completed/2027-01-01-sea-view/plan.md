# Nicer view of the sea

## Where the sea shows (pictures before: `.agent/new-5/4-sea-old.png`)

| Level | From where |
|---|---|
| `tidegate` | all of the footbridge: sand, channels, far coast |
| `street` | over the parapets of the upper street and of the square |
| `stairs` | over the parapet of the first landings, from the west terrace |
| `cloister` | three wide bays of the west walk (the best view) |
| `ramparts` | along the whole wall walk and from the bastion, against the low sun |

Faults: islands are smooth cones, channels are rectangles, no shore and no foam, one colour of water, a hard edge or white mist at the
horizon (the picture ends at 900 m), very small boats of boxes.

## Design

```mermaid
flowchart LR
  def[SeaDef: height, size of the flats] --> bed[seabed.ts: height of the ground]
  bed --> map[depth map] --> water[water.ts of the sea]
  bed --> coast[coast.ts: sand, islands, mainland, mountains, bridge]
  bed --> ships[ships.ts: boats float or lie on the sand]
```

1. The level says only `sea: { y, flats }`. The bay itself is the same in all levels; the tide comes in from level to level.
2. Water: one surface, own light model (no lamps, no shadows: cheaper than before). Swell, small waves, depth colour, foam at each
   shore, reflection of the sky, path of the sun. `high` adds reflected clouds and finer foam.
3. Land: three meshes (west, east, south), light worked out at load. Haze goes to the colour of the sky at the horizon.
4. Check: pictures from the places above, frame time on medium, tests for the height map.

## Result

- Pictures after: `.agent/new-5/4-sea-new.png` (same places). Low, medium, high and WebGL2 have no errors.
- GPU on medium, first person, old and new in both orders: no measurable difference at the start of `cloister` and `stairs` and at the
  west terrace; at the bays of the cloister and on the bridge the sign changes with the order (noise of +-10 %).
- Load time: no measurable difference (3.4 to 3.5 s in `cloister`, both builds).
- What made it fast: an index in the coast mesh, the sea drawn after the walls, fewer texture reads on medium.
