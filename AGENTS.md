# Working rules for humans and AI

1. This repository holds **code only**. Never commit project data: no YAML project files, PDFs, photos, measurements, addresses, coordinates or `.myhouse.json` bundles. Tests use synthetic fixtures. The one exception is `app/public/house.sealed.json`: the owner's house encrypted (AES-256-GCM, `npm run seal-house`), checked by `scripts/check-dist.mjs`. Never commit the passphrase or a decrypted copy.
2. Component types never import each other. They talk through versioned data contracts (`app/src/contracts`). `sdk/boundaries.test.ts` enforces this.
3. Contract changes are versioned: additive changes bump the minor version, breaking changes bump the major version and need a migration.
4. Every change to a component goes through commands, so undo/redo and history keep working.
5. Before a PR: `cd app && npm run typecheck && npm test && npm run build`.
6. UI is English-first (translation comes later; strings stay keyed in the i18n catalog). Vocabulary is construction language, not data-platform jargon: Project, Project part, Element, Dependency, "To fix" (regulation) / "To consider" (good practice), Comments. See docs/design/ux-v2.md.
7. How the project is run (decisions, rules, gates, status): see `docs/dev/HANDOVER.md`.
