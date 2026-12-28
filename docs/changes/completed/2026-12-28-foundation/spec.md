# Foundation: engine layers, first playable slice, agent test harness

## Intent

Set up reusable abstractions for an original FPS (katana, shurikens, guns later) and a test environment
in which an AI agent can see the scene and get clear feedback. Research is in `docs/research/`.

## Goals

- Pure, deterministic simulation (`sim`) that runs in Node and in the browser.
- Presentation (`view`) that only reads simulation state and events.
- First playable slice: one test level, player movement, katana, shurikens, one enemy type with AI.
- Character abstraction with skeleton + animation clips. A procedural humanoid is the placeholder; a Meshy GLB replaces it later.
- Agent harness: `window.__game` bridge + CLI that gives screenshots, state JSON and performance numbers.
- Meshy CLI for text -> rigged, animated GLB (needs `MESHY_API_KEY`).

## Non-goals (this change)

- Final art, audio, guns, vehicles, navmesh, save/load, menus.
- Asset compression pipeline (glTF-Transform, KTX2).

## Anti-goals

- No content copied from an existing game (names, characters, levels, texts, look).
- No simulation code that depends on DOM, GPU, wall clock or `Math.random`.

## Approaches

| Approach | Trade-off | Result |
|---|---|---|
| three.js WebGPU + TypeScript + Rapier in the browser | Headless Chrome gives the agent real screenshots; renderer API changes between releases | Selected |
| Babylon.js | More built-in game systems, more stable API; smaller ecosystem | Runner-up |
| Godot 4 | Full editor and engine; headless mode gives no image, not installed | Rejected |

Calls made by the agent (not by the user): single npm package with lint-enforced layers in place of workspaces;
small own ECS store in place of bitECS (same facade, replaceable); one-shot CLI in place of a daemon.

## Design

```mermaid
flowchart LR
  tools[tools: game CLI, meshy CLI] --> client
  client[game/client] --> gsim[game/sim]
  client --> eview[engine/view]
  gsim --> esim[engine/sim]
  eview --> esim
```

- `engine/sim`: seeded RNG, ECS world, fixed stepper, state hash, Rapier wrapper (character controller, raycast).
- `engine/view`: renderer set-up, character (rig + clips) and animator, debug draw.
- `game/sim`: components, level definition, systems (player, melee, projectiles, enemy AI), `Game.step(action)`.
- `game/client`: input, scene view with interpolation, HUD, bridge.
- Simulation input per tick is one `ActionFrame`. Same level + seed + actions gives the same state hash.

## Acceptance criteria

- `npm test` passes: determinism (same hash on two runs), melee kill, shuriken damage, enemy chase and attack, bot smoke run.
- `npm run lint` and `npm run typecheck` pass.
- `npm run game -- shot` writes a non-blank PNG to `.agent/` and prints JSON with backend, state and console errors.
- `npm run game -- asset` writes an animation contact sheet of the humanoid.
- `npm run dev` gives a playable level in the browser.
