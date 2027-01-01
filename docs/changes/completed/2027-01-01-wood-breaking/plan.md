# Wood breaking

Before: each breakable thing turned into the same 16 planks and 26 splinters, and a hit without a break left no trace.

## What the player sees

- A hit without a break: chips fly with the strike and to both sides, the thing shakes and then leans a little, a dent with cracks
  (or a long cut from a blade) and raised splinters stay. Marks grow with the damage, at most 7 on one thing.
- The break: the thing falls apart into its own parts. Parts near the strike are cut clean or split along the grain (blade), or snap
  with rough ends (fist, foot, nunchaku, staff). Speed and number of broken parts grow with the damage of the strike.
- Pieces turn, bounce, slide, stop at walls, lie for 11-15 s and then sink into the ground. Shelf: crockery. Screen: torn paper.

## Design

```mermaid
flowchart LR
  hit["hitBreakable (sim)"] -- "prop-hit: dir, by, damage, left" --> wood["Woodwork (view)"]
  parts["woodParts.ts + furnitureParts"] --> wood
  wood -- breakUp --> pools["10 instanced pools"]
  tumble["tumble.ts (solver)"] --> pools
  shell["ModelShell (ray, decal)"] --> wood
```

- Parts of furniture come from the same code that builds its mesh (`Joinery.wood`). Models from files have a list in `woodParts.ts`.
- The pieces are view-only: the simulation stays small and deterministic, and pickups are free to reach.
- Pools have a fixed size (526 pieces in all); an empty pool has no draw call. A piece that lies costs nothing on the CPU.

## Decisions

- Fade = the piece sinks into the ground. Transparency would need a sorted pass for each pool.
- The pieces do not touch each other. A small random thickness stops flicker where they overlap.
- The numbers of the game did not change: hit points, damage and reach are as before.

## Checks

- `tumble.test.ts`, `woodParts.test.ts` (each breakable material of each level has parts; no wood gets lost), `modelShell.test.ts`.
- Median picture time, medium, 9 things on the ground at once: 20.5 ms before, 20.5 ms after (other programs used the GPU too).
