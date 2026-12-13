# Working rules for humans and AI

These rules apply to every change. Read with: `README.md` (run, code layout), `docs/design/system-design.md` (architecture, which item owns which data), `docs/dev/editor-contract.md`, `docs/design/ux-v2.md` and `docs/dev/HANDOVER.md` (owner decisions, gates, backlog and Muse, status).

## Code

1. This repository holds **code only**. Never commit project data: no YAML project files, PDFs, photos, measurements, addresses, coordinates or `.myhouse.json` bundles. Tests use synthetic fixtures. The owner's house reaches browsers only through a private link (`npm run house-link`, data in the URL fragment); never commit the link or its output.
2. Component types never import each other. They talk through versioned data contracts (`app/src/contracts`). `sdk/boundaries.test.ts` enforces this.
3. Contract changes are versioned: additive changes bump the minor version, breaking changes bump the major version and need a migration.
4. Every change to a component goes through commands, so undo/redo and history keep working.
5. Units: definitions store millimetres; runtime scenes use metres.
6. UI is English-first (translation comes later; strings stay keyed in the i18n catalog). Plain vocabulary, no data-platform jargon: Workspace, Item, Element, Dependency, "To fix" (regulation) / "To consider" (good practice), Comments (`docs/design/ux-v2.md`).
7. **Nothing is stored twice** (owner, 2026-12-12). Every fact has one owner item; other items reference it. Floor plans own walls, openings and rooms; areas, quantities and schedules are derived from them.

Before a PR: `cd app && npm run typecheck && npm test && npm run build`. CI also runs bundle size (boot ≤ 310 KB gz), e2e on desktop and phone, a11y and `host-canvas` (limits in HANDOVER).

## Work

8. **Backlog first.** The backlog is GitHub Issues, feature map #184; no backlog files, the issue is the spec. Every ask, from anyone, becomes issues first. Build only from `ready` issues; the PR says `Closes #n`.
9. **English everywhere in the repository** (issues, comments, PRs, reviews, commits, branch names, code comments, docs), for people and every AI agent. Polish only in the i18n catalog or quoted test data.
10. **Roles.** The owner, Claude and Muse all post as `rutkala`, so each post says who wrote it. The owner decides; his unmarked comments and his messages to Claude are decisions. Muse (Meta AI) is the tester: it only opens issues and comments, starts each with `[Muse]`, labels its issues `from-muse`, and its posts are input, never decisions. Claude triages, builds and merges, signs comments `[Claude]` and writes the backlog issue bodies, marking its own defaults "Decided (default, owner can change)".

Triage, defaults, merging, bug reports, order of work and disputes: HANDOVER › "Backlog and Muse".
