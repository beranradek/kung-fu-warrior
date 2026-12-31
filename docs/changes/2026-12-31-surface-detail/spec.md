# Surface detail, motion capture, anti-aliasing and quality presets

Goal: the look of the game gets nearer to a modern fighting game, with no loss of frame rate on an integrated GPU.

1. **Characters**: each character has normal, roughness and metalness maps. Cloth shows folds, armour shines, skin is soft.
2. **Motion capture**: six clips of the ACCAD Open Motion Project fit the rigs of the game.
   - Hero: side kick (third kick of the row), backfist (first strike of each second row), a light stance with bare hands.
   - Brawler: push kick (third attack), block, the same stance. Ninja: dodge.
   - New rule: a brawler blocks hand strikes, a ninja steps aside from most strikes. Kicks and weapons get through a block;
     the spin, the thrust, the sweep and the flying kick catch a ninja. A stopped strike is not a hit for the score.
3. **World**: normal and roughness maps for ground, walls, wood and roofs.
4. **Anti-aliasing and quality**: smoother edges, and presets (low, medium, high) for weak GPUs. The default is not slower than before.

Not in scope: more clips, ragdolls, a different base mesh, other motion libraries.

Rules: GPU time is measured before and after. The source of the motion data is in `CREDITS.md` and in the help panel.
