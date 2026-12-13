# Working rules for humans and AI

1. This repository holds **code only**. Never commit project data: no YAML project files, PDFs, photos, measurements, addresses, coordinates or `.myhouse.json` bundles. Tests use synthetic fixtures. The owner's house reaches browsers only through a private link (`npm run house-link`, data in the URL fragment); never commit the link or its output.
2. Component types never import each other. They talk through versioned data contracts (`app/src/contracts`). `sdk/boundaries.test.ts` enforces this.
3. Contract changes are versioned: additive changes bump the minor version, breaking changes bump the major version and need a migration.
4. Every change to a component goes through commands, so undo/redo and history keep working.
5. Before a PR: `cd app && npm run typecheck && npm test && npm run build`.
6. UI is English-first (translation comes later; strings stay keyed in the i18n catalog). Vocabulary is plain language, not data-platform jargon: Workspace, Item, Element, Dependency, "To fix" (regulation) / "To consider" (good practice), Comments. See docs/design/ux-v2.md.
7. How the project is run (decisions, rules, gates, status): see `docs/dev/HANDOVER.md`.
8. **Backlog first.** The backlog is GitHub Issues in this repository, nothing else (no backlog files). Issue #184 is the feature map: app → module → feature → atomic item, linked as sub-issues. Every new ask becomes issues first: behaviour, testable acceptance criteria, suggestions, open questions. Open questions are answered by the owner and never filled in by an AI; such issues carry `needs decision`. Build only from an issue labelled `ready` (no open questions, everything in "Depends on" closed), highest priority label (P1–P3, set by the owner) first. The PR names its issue (`Closes #n`); a done item is closed with its evidence (test or file) in the body, so closed issues document what the app does.
