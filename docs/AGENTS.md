# Instructions for agents

## Documentation of final product

- Docs in `docs/product

Conventions in docs:
- Diagrams: Mermaid (never ASCII art)
- Language: English for all code and documentation

## Feature tracking and memory files

Files in `docs/changes/` carry cross-session knowledge. **Read them at the start of each session. A hook will prompt you to update them at the end.**

| File | Contents |
|---|---|
| `docs/changes/backlog.md` | Roadmap/changelog of features to be developed (tracking of plans). Only new and in-progress (WIP) plans, ordered by planned implementation (top = next). It works as the roadmap of what is still missing. No closing dates. |
| `docs/changes/changelog.md` | Changelog of features (plans) completed. Only completed features, newest closed first, grouped under the closing date (`## YYYY-MM-DD`). Same one-liner format as in the backlog. |
| `docs/changes/gotchas.md` | Recurring bugs, framework traps, infra limitations, race conditions, flaky test explanations, CI/deploy caveats |
| `docs/changes/lessons-learned.md` | High-level distilled principles useful for future sessions (cap ~20 entries) |
| `docs/decisions/...` | Architectural decisions and deviations from the original analysis, with rationale. One file per decision. |

**Rules for keeping these files healthy:**
- **Evergreen** — remove entries that no longer apply; update stale ones
- **Deduplicated** — merge similar entries instead of appending
- **High-signal** — only add if genuinely useful for a future agent session
- **Brief** — one to three sentences per entry; no narrative prose
- **Actionable** — state what to do or avoid, not just what happened

Both backlog and changelog MUST BE UPDATED BEFORE AND AFTER implementing any feature.
When an issue is completed, remove it from backlog.md and add it at the top of changelog.md under today's date (one move, never leave it in both files).
Not intended to track detailed implementation tasks or subtasks here,
one record per implementation plan or bigger bugfix is enough. Common bugfixing after review is not there and is done within the session directly.

## Product/feature requirements

Are stored in `docs/product/requirements/...`
More detailed specifications of these requirements - specifications of features - are stored in
`docs/changes/<YYYY-MM-DD-feature-name>/spec.md`, detailed implementation plans (designs)
in `docs/changes/<YYYY-MM-DD-feature-name>/plan.md` files
(`docs/changes/completed/<YYYY-MM-DD-feature-name>/` once done).
Both spec.md and plan.md files are referenced/tracked from backlog.md (open) and changelog.md (done) (as markdown links at the end of feature line).
Keep tasks in both files very brief, one-liners, details belong to spec.md or plan.md.

These documents serve as a living up-to-date implementation log for the project.

## Monorepo structure

TODO

## System modules (target architecture)

### Runtime modules

- TODO

### Service modules

- TODO

## Technology stack

TODO

## Coding standards

TODO

### Programming language
- TODO

### Testing
- TODO

### Naming conventions
- TODO

### Dependencies
- TODO

### Build & test commands

TODO

## Automatized validation of implementation

TODO
