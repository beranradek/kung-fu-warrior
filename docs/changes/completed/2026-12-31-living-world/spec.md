# Living world, black shogun, score, villagers and stealth

Requested by Radek on 2026-12-31. It also closes the backlog section "Tide Rock look and the last level".

## Features

| # | Feature | Decision |
|---|---|---|
| 1 | Final boss | Enemy kind `shogun`: 2.5 m, black lacquer armour, horned helmet, long sword. Three moves (cut, ground slam, charge), rage below half health |
| 2 | Courtyard fountain | Tiered stone fountain with carved bowls and dragon spouts, moving water: streams, foam, rings |
| 3 | Boss arena | New last level `sakura` (after `ramparts`): garden with sakura trees and falling petals |
| 4 | Ornamental pond | Shallow pond that the player can walk through, with koi and lilies. In `sakura` (with a red bridge) and in `shrine` |
| 5 | Sky | Sun or moon with glow, moving clouds, flocks of birds. The courtyard stays a rainy night: it has the moon and no birds |
| 6 | Vegetation | Trees with grown branches and leaf cards, bushes, flowers, bamboo, ferns, ivy in all campaign levels |
| 7 | Enterable houses | Three houses in Grand Street (the way up to the abbey) have an open door and a room with furniture that breaks |
| 8 | Hero look | New model: about 40 years old, darker face with a scar, short beard, grey temples, woven and embroidered cloth, leather parts |
| 9 | Score | Points per enemy kind, more points for fewer hits; HUD; carried to the next level |
| 10 | Villagers | Woman, elder, craftsman in light clothes without weapons. They walk, talk, run away from a fight and cower. Penalty for a hit and a kill |
| 11 | Stealth | Key X: 15 s hidden, 5 minutes from use to use; carried to the next level |
| 12 | Statues | Five new statues: crane, dragon, fox, monk, swordsman. Three or more statues in each campaign level |

## Rules

- Points of a kill: `base x (1 + par / hits)`, rounded to 5. `par` = number of katana cuts that the kind needs.
  A kill without a hit of the player (fall out of the level) gives nothing.
- Villager: -50 for each hit, -300 more for a kill. The score can go below zero. Enemies never hurt villagers.
- Stealth: enemies that chase or attack lose the player and search the last place; no enemy sees the player. An attack does not end
  it: the enemy that is hit searches also. The cooldown starts at the moment of use.
- Boss: thrown stars do half the damage; no strike stops the boss. A jump avoids the ground slam. The charge goes straight: step aside.
- Boss and stealth: a hit from a hidden player makes the boss slam the ground around itself. It does not find the player.
- Key R starts the level again with the health, score and stealth cooldown of its start. Active stealth ends at a level change; the
  cooldown goes on.

Numbers: `Tuning.score`, `Tuning.stealth`, `Tuning.villager`, `EnemyKinds.shogun` in `src/game/sim/tuning.ts`.
