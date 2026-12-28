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
