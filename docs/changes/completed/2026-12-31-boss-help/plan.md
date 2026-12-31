# Help in the boss level (sakura)

Wish: the last fight was too hard. The strength of the boss did not change.

- Four chests (`potionChest` in `kit.ts`) in a circle of 7 m around the place where the boss waits. One katana hit breaks a chest. It
  leaves a potion: half of the full health (`Tuning.pickup.potion`).
- Four barrels with 10 throwing stars each (`starBarrel`, `LevelDef.scatter`): one in the first garden, one behind the pond, two in the
  yard of the boss. `placeScatter` takes a random free place from a grid of 0.5 m (`placeTest`: solids, plants, ponds, people and their
  walks, things, start). It has its own row of random numbers from the seed. The browser takes a new seed for each game, tools use seed 1.
- Three ninjas before the plaza, each leaves a potion (`drop` of the enemy). The boss waits (`waits: 6`): it wakes when all other enemies
  are dead, when the player is nearer than 6 m, or when it is hit.
- Pickups: walk over them, as before. At full health a potion stays on the ground. The rest of a potion and of a heap of stars also stays.
- The boss breaks chests and barrels in its way, with its charge and with its blow on the ground. Other enemies go around them. The
  content stays on the ground, so nothing is lost, and the player cannot hide behind a chest.
- Look: chest with red lid and a brass plate with a jade bottle, barrel with stars in the wood, green bottle. All furniture has relief now.

Difficulty with a simulated player (12 games each, whole level). "Skill" is the part of the enemy strikes that it avoids.

| Health at the start | Skill | Won before | Won now |
|---|---|---|---|
| 100 | 20 % | 8 % | 92 % |
| 100 | 40 % | 25 % | 100 % |
| 100 | 60 % | 83 % | 100 % |
| 60 | 20 % | 0 % | 83 % |
| 60 | 40 % | 8 % | 92 % |
| 60 | 60 % | 25 % | 92 % |

The simulated player aims without error, so a person wins less often. A play-test by a person is still open.
