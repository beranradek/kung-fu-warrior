# Stack and architecture (2026-12-28)

## Decision

- Browser game: three.js 0.188 (`three/webgpu`, WebGL2 fallback), TypeScript, Vite, Rapier (deterministic build), Vitest,
  Playwright over the installed Chrome.
- One npm package. Layers are folders; ESLint enforces the dependency direction.
- Simulation is pure and deterministic. Its inputs are level + seed + one `ActionFrame` per tick.
- Own small ECS store (`World`) in place of bitECS.
- One-shot control CLI (`tools/game.ts`) in place of a daemon.
- Procedural skinned humanoid as placeholder character until Meshy assets are available.

## Rationale

- An AI agent can see a browser game through headless Chrome screenshots. Godot headless mode gives no image.
- A pure simulation runs in Node tests without GPU, and replays give a state hash to compare.
- The ECS store is about 100 lines with full control over iteration order and snapshots.
  The facade stays the same if a library replaces it.
- A one-shot CLI call takes about 4 s. A daemon adds process state to manage; it is in the backlog for when calls become too slow.
- The placeholder uses the same `CharacterDef` / `Animator` path as a GLB file, so a Meshy character needs only a catalogue entry.

## Deviations from the research reports

- Research 03 proposed npm workspaces (`@kfw/*`) and bitECS; research 04 proposed a CLI daemon. See the points above.
