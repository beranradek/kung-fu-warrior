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
- `systems/defence.ts`: the guard goes up when a strike starts (`raiseGuards`), and takes the damage when it lands (`throughGuard`).
  Numbers: `EnemyKinds.<kind>.defence`.
