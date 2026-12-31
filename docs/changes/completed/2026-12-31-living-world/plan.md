# Plan (as done)

1. Simulation: `score.ts`, `systems/villager.ts`, `systems/stealth.ts`, enemy state `search`, enemy `moves` and `rage` as data,
   `villagers`, `ponds`, `fountains` in the level definition. Tests for each rule.
2. World view in `src/game/client/world/`: `sky`, `air` (petals, halos, shafts), `water`, `flora`, `furniture`, `scenery` (instances).
3. Models from Meshy: hero, shogun, three villagers, five statues, fountain. Prompts: `assets/recipes/living-world.json`.
4. Levels: kits `garden.ts` and `rooms.ts`, new level `sakura`, open houses in `street`, plants, statues and villagers in all levels.
5. HUD, keys, help, CLI, docs. End-to-end check with images, performance and bot; code review; push to `main`.
