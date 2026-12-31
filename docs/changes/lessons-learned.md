# Lessons Learned

High-level distilled knowledge useful for future sessions. Principles and patterns only — no implementation detail.

**Maintenance rules:** Cap at ~20 entries. One to two sentences each. Merge similar ones. Remove outdated ones.

---

<!-- Add entries here. Example:

- **<Topic>:** <One or two sentence principle derived from experience in this project.>

-->

- **Look at the image:** numeric checks passed while the HUD was stale and tiles overlapped. Read each new screenshot type one time.
- **Simulation first:** write and test game rules in Node (`npm test`) before the view. The bot smoke run finds logic errors in seconds.
- **One path for placeholder and final assets:** placeholders must use the same interface as real assets, or the swap is a rewrite.
- **Original content only:** classic 1990s shooters are an inspiration for genre and atmosphere.
  Do not copy names, characters, levels or texts.
- **Measure clips, do not guess:** a number from the tool (`reach`, `groundSpeed`) set each attack right the first time; guesses
  from small contact sheets were wrong.
- **Rules as data:** enemy kinds, strikes and level exits are tables. A new kind or level needs data and a test, not a new system.
- **Let a second walker test the level:** a scripted walk along the middle of the way passed where the bot, on a diagonal, was
  stopped by a low arch. Use the walk test and the bot (or 16 directions with jumps) for each new level.
- **Build levels from a path:** nodes with a height and side types (`path()` in `rock.ts`) give streets, stairs and walls that
  fit together; one test walks each level from start to exit. Hand-placed boxes for a hill town do not scale.
- **Judge a clip before the wiring:** the stair clips from Meshy looked wrong on a contact sheet (arms, knee lift). Foot placement
  on top of the walk and run clips gave a better result and works for all characters and all step sizes.
- **Measure before you optimise:** a first frame-rate test said "half the speed"; a fair A/B test of two builds in turns said 10 %.
  Repeat a performance number in turns with its reference before you remove a feature.
