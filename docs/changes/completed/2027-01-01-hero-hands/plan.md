# Hands of the hero from MPFB2

**Goal:** the hero has a real hand (nails, skin folds, slim wrist) in the first-person view and from behind, with the red wrap.
The enemies keep the hand made in code.

## Design

```mermaid
flowchart LR
  skin[MPFB2 body and skin, CC0] --> py[tools/mpfb/hero_hand.py]
  rig[Hero model: tone of the face, colour of the wrap] --> py
  py --> raw[assets-raw/mpfb/hero-hand.glb] --> build[npm run assets] --> glb[public/characters/hero-hand.glb]
  glb --> hh[heroHand.ts] --> vm[ViewModel]
  hh --> hv[HeroView]
```

- One right hand with 17 bones (wrist, 3 for each finger, forearm), one texture atlas 1024. The left hand is the mirror.
- `HandModel` in `hand.ts` is the common form of the two hands: geometry, material, finger chains. `Hand` sets the poses.
- First person also shows the mesh `arm-wrap` (cloth of the forearm), which follows the elbow. From behind too (see part 2).
- A solver fitted the finger poses to the real size of each handle. `heroHold(weapon).room` moves the hand from the axis of the handle.
- From behind only the hand mesh moves by `room`. The target of the arm does not change, so the arm moves as before.
- Enemies: closed fist, thicker palm cloth (no skin spot), `tint` from the tone of the face.

## Checks

- Old and new side by side for each weapon in the two views; motion pictures (strikes, block, throw, crouch); WebGL2 and low quality.
- `npm run game -- smooth`: 0 jumps. `npm run check`, `smoke`, `travel`: ok.
- Code review: the arm bone had no rest turn from behind (cuff bent by up to 4 mm), corrected.
- GPU time on medium, old and new in turns in one run: courtyard 13.5 -> 13.5 ms, street 18.0 -> 17.7 ms (first person);
  14.5 -> 14.3 ms, 17.7 -> 16.6 ms (from behind). The changes are inside the noise.

## Part 2: join, sleeve, enemy fist

- From behind, `fitHands` with `forearm` takes the painted cuff out of the hero model. The mesh `arm-wrap` goes from the hand to the elbow
  (`HeroView.aimForearm`), so hand and forearm are one cloth. A dark lining closes the sleeve behind the cut (`sleeveLining`).
- `Sleeve` (`sleeve.ts`): three bones (forearm, upper arm, edge), folds at the elbow, a lining at the edge. The edge hangs and swings.
- Enemy fist: the middle joints bend more, the thumb covers the hole.
