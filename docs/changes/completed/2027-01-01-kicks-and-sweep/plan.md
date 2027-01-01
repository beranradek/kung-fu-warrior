# Better kicks, leg sweep with a fall and a get-up

## What was wrong (pictures before)

- First person: a leg of simple shapes, the same straight leg from the same place for each kind, no bent knee before the kick, hands and
  camera still, the sweep not visible.
- From behind: real motion, but the bent knee is skipped, the roundhouse carries the body 1 m to the side, no moment of the hit.
- The clip `Leg_Sweep` is a standing turn, not a sweep.

## Steps

1. Clips: front kick and roundhouse from ACCAD "Male 2"; low sweep from its form `Extended_3`, with a turn on the standing foot
   (`spin` in `tools/mocap.ts`); get-ups from the back, the front and the side from CMU.
2. First person shows the legs of the hero model with the same clips; the whole model casts the shadow. `PlayerBody` goes.
3. Time of a kick: slow to the bent knee, fast to the target, a short stop on a real hit, back over the bent knee.
4. Weight: small move of the camera and of the hands, different for each kind. The enemy bends away from the kick.
5. Sweep: light enemies fall (`down`), lie, get up (`rise`). Rules and numbers in `Tuning.sweep`, view in `knockdown.ts`.
6. Smooth check: kicks in both views, sweep, fall and get-up.

## Rules of the sweep

| Rule | Value |
|---|---|
| Damage, reach, width | 16 (a kick 32), 2.15 m, 65 degrees to each side; it hits all enemies in this space |
| Time | hit after 10 ticks, next strike after 50 ticks (before 32); 16 ticks more when it hits nobody; the player moves at 25 % |
| The enemy | lies 64 ticks (1.1 s), gets up in 90 ticks (1.5 s); then a sweep only staggers it for 240 ticks (4 s) |
| On the ground | open to all strikes with full damage; they do not hold it down longer. A kick at it is the axe kick |
| Who falls | all light fighters. The brute staggers, the shogun stands |
| Other floors | a sweep hits only what stands within 0.9 m of the height of the player |
| Under the player | an enemy that gets up goes out from below a player who stands on it |
| Guards | the block of the brawler and the dodge of the ninja do not stop it: they guard the upper body |
| The player | no enemy sweeps the player: a fall would take the control away |

Damage, reach and timing of the other kicks did not change.

## Results

- Win rates (quick simulated player, 8 games): all levels to `ramparts` 8/8, as before. Slow player (12 games): courtyard 11, alley 9,
  shrine 10, street 4, cloister 12, ramparts 7 (before: 12, 9, 11, 4, 12, 7).
- A player who only sweeps: courtyard 8/8, alley 6/8, shrine, cloister and ramparts 0/8. The sweep is not the one best move.
- `npm run game -- smooth`: no jump, with the kicks in both views, the sweep, the fall, a hit on the ground and the get-up.
