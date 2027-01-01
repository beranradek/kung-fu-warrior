# Coat of the hero on its own bones

## Problem

The model of the hero is one closed surface. The crotch of the trousers is at the height of the knees and the coat is joined to both legs.
In high kicks, the sweep, a crouch or a jump the cloth between the legs stretched like a tent, and the coat went up with the thigh.
Better weights alone cannot help: there is one skin between the two legs.

## Solution

```mermaid
flowchart LR
  rig[rig.glb from Meshy] --> cut[tools/hero_coat.py]
  cut --> coat[rig-coat.glb]
  coat --> build[tools/assets.ts] --> hero[hero.glb]
  hero --> chains[Coat + ClothChains in the game]
```

1. `tools/hero_coat.py` cuts the model below the belt into coat, sash ends and trousers. The border is a minimum cut: colour is the
   evidence, inner folds are cheap to cut. The coat gets a lining and a rim; its old inner layer goes away.
2. Each leg of the trousers becomes its own closed tube and has no weight of the other leg.
3. The coat hangs on six chains, the sash on one. A chain has two bones and an end, so that the cloth can bend over a thigh.
4. `ClothChains` (`src/engine/view/clothChains.ts`) moves the chains: weight, pull to the cut of the coat, damping, contact with trunk,
   thighs, shanks, ground and the scabbard. `Coat` (`src/game/client/coat.ts`) connects it to the hero. It is view only.

## Decisions

- 14 bones in place of the 4-6 of the order: with one bone for each panel the cloth goes through the thigh or stands off like a board.
- No MPFB2 feet: the feet with sandals are seen from near in first-person kicks and they look good there.
- Speed limits (`MAX_SPEED`, `PUSH`) keep the cloth calm in a run and without jumps at 240 pictures per second.

## Checks

`clothChains.test.ts`; `npm run game -- smooth` (0 jumps); pictures of 15 poses before and after; frame time in both orders.
