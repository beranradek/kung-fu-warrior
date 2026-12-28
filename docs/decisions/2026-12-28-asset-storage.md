# Asset storage (2026-12-28)

## Decision

| What | Where | In git |
|---|---|---|
| Raw downloads (Meshy GLB, 5-10 MB each) | `assets-raw/<source>/<name>/` | No (gitignored). Target: Git LFS or object storage |
| Recipe of a generated asset (prompt, Meshy task ids, clip ids) | `assets-raw/meshy/<name>/tasks.json` -> copy to `assets/recipes/` when LFS is ready | Yes (text) |
| Build rules (texture size, quality, target path) | `ASSETS` table in `tools/assets.ts` | Yes |
| Optimised runtime files (meshopt + WebP, about 0.5 MB per character) | `public/characters/`, `public/props/`, `public/levels/` | Yes |
| Game-side use (clip map, tuning, props) | `src/game/client/characters.ts` | Yes |

- The game loads only files from `public/`. Vite copies them to `dist/` without changes; the URL is `/characters/<name>.glb`.
- `npm run assets` makes the runtime files from the raw files. It is repeatable, so runtime files are build output that we keep in git
  for convenience while they are small.

## Rationale

- Git keeps each version of a binary file for ever. Small optimised files (under about 1 MB, changed rarely) are acceptable;
  raw files are not.
- Meshy result URLs expire after 3 days and generation is not repeatable, so the raw file is the true source. It needs durable storage.
- When the sum of runtime assets goes over about 50 MB, or files change often, move `public/**/*.glb` to Git LFS too
  (`git lfs track "*.glb"`), or publish assets to object storage/CDN with a hashed manifest.
