# Plan

```mermaid
flowchart LR
  tex[colour texture of a model] --> surface[tools/surface.ts] --> glb[runtime GLB]
  bvh[BVH file] --> mocap[tools/mocap.ts] --> glb
  paint[painted texture of a level material] --> relief[relief.ts] --> mat[level material]
```

- `tools/surface.ts`: height from the local contrast of the colour texture, normals from the height, roughness and metalness from
  the colour. No paid service. Maps stay inside the islands of the UV layout.
- `tools/mocap.ts`: reads BVH, compares the two skeletons in a standing pose, writes rotations for our bones. `MOCAP` in
  `tools/assets.ts` holds the part of the file, the aim of a strike, the turn and the loop. Raw files: `assets-raw/accad/`.
- `relief.ts`: rounded stones, a small tilt for each stone, grain; normal and roughness in one texture. Puddles are flat and smooth.
- `pipeline.ts`: anti-aliasing after the effects (`fxaa`, `smaa`); no multisampling, no TRAA (it fades rain and sparks away).
- `systems/defence.ts`: the guard goes up when a strike starts (`raiseGuards`), and takes the damage when it lands (`throughGuard`).
  Numbers: `EnemyKinds.<kind>.defence`.

## GPU time per frame

1280 x 720, integrated Intel GPU at full clock, busy time of the process (`drm-engine-render`), old and new build in turns.

| Level | Before | Low | Medium (default) | High |
|---|---|---|---|---|
| courtyard | 16.0 ms | 5.5 ms | 12.6 ms | 19.5 ms |
| street | 18.5 ms | 7.6 ms | 17.2 ms | 32.8 ms |
| sakura | 18.8 ms | 7.1 ms | 15.9 ms | 27.4 ms |

The column "Low" is from a run before; there the old build had 13.8, 20.0 and 20.0 ms.

Steps alone: character maps 0 % (noise), level maps 0 to +8 %, no multisampling + SMAA about -20 %.
