# Working rules for humans and AI

1. This repository holds **code only**. Never commit project data: no YAML project files, PDFs, photos, measurements, addresses, coordinates or `.myhouse.json` bundles. Tests use synthetic fixtures. The owner's house reaches browsers only through a private link (`npm run house-link`, data in the URL fragment); never commit the link or its output.
2. Component types never import each other. They talk through versioned data contracts (`app/src/contracts`). `sdk/boundaries.test.ts` enforces this.
3. Contract changes are versioned: additive changes bump the minor version, breaking changes bump the major version and need a migration.
4. Every change to a component goes through commands, so undo/redo and history keep working.
5. Before a PR: `cd app && npm run typecheck && npm test && npm run build`.
6. UI is English-first (translation comes later; strings stay keyed in the i18n catalog). Vocabulary is plain language, not data-platform jargon: Workspace, Item, Element, Dependency, "To fix" (regulation) / "To consider" (good practice), Comments. See docs/design/ux-v2.md.
7. How the project is run (decisions, rules, gates, status): see `docs/dev/HANDOVER.md`.
8. **Backlog first.** Every feature, change or fix starts as atomic items in `docs/backlog/` (acceptance criteria, dependencies, open questions). Build only items that are *ready* (no open question, dependencies done), first by priority; never fill an open question with an assumption. The PR that builds an item updates its status and evidence. See `docs/backlog/README.md`.
