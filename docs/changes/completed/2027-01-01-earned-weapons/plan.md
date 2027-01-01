# Weapons are earned

## Rules

- The player starts with bare hands. A defeated fighter leaves its weapon on the ground. The player walks over it and has it.
- A weapon that the player does not have stays on the ground with a light ring, one of a kind. The goal line names it when the door is open.
- A weapon that the player has is only for the eye: it lies beside the body for 20 s and then sinks into the ground.
- The keys, the weapon cycle and the bar know only the weapons of the player. A new weapon gives a notice with its key.
- The next level gets the weapons in the address (`weapons`). Death and restart load the same address: the player keeps what they had at
  the start of this level.
- A direct start (`?level=`) gives the weapons of the levels before (`weapons` of the level). Test grounds give all weapons.

| Level | At its start | New in it |
|---|---|---|
| courtyard | bare hands | katana: swordsman in front of the hall, the last fight |
| alley | + katana | shurikens: first ninja (always), nunchaku: chainman at the end |
| shrine | + nunchaku, shurikens | staff: guard beside the door |
| tidegate and later | all | swordsmen, chainmen and guards are mixed: a missed weapon can be taken later |

Shurikens come only from ninjas (50 %, 80 % when the player is low), archers (always) and the star barrels of the last level.

## Enemies

| Kind | Model | Health | Damage | Wind-up / recovery (ticks) | Points |
|---|---|---|---|---|---|
| recruit | guard, beige | 60 | 5 | 26 / 44 | 60 |
| swordsman | guard, red | 100 | 12 | 24 / 38 | 130 |
| chainman | brawler, ochre | 90 | 9 | 20 / 30 | 140 |

Colours: `cloth` in `characters.ts` changes the blue and green cloth in the shader. The files and textures are shared.

## Balance

Two simulated players without a block: a quick one (`botAction`), and a slow one (reacts 0.25 s late, one strike each 0.7 s).
Fixed on the way: an enemy could hit through a gate post or a wall; the bot could not crouch below the collapsed house.

| Level | Quick player: wins, health left | Slow player: wins, health left |
|---|---|---|
| courtyard (bare hands) | 6/6, 96 | 12/12, 56 (old game with the katana: 16/16, 58) |
| alley | 6/6, 86 | 9/12, 62 |
| shrine | 6/6, 100 | 11/12, 45 (old: 10/12, 57) |
| tidegate | 6/6, 63 | 0/12 (old: 0/8) |
| street | 6/6, 92 | 4/12, 50 (old: 4/8, 58) |
| stairs | 6/6, 78 | 3/12, 25 (old: 2/8, 39) |
| cloister | 6/6, 98 | 12/12, 50 (old: 8/8, 44) |
| ramparts | 6/6, 98 | 7/12, 71 |
| sakura | 0/12: both lose to the boss, as before; the boss needs a block | 0/12 |
