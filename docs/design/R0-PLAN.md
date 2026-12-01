# R0 Platform core – work plan for the agent team

Branch base: `feature/r0-platform`. Frozen interfaces (change only through the tech lead):
`app/src/core/model.ts`, `app/src/core/runtime.ts`, `app/src/core/engine.ts`, `app/src/sdk/plugin.ts`,
`app/src/store/types.ts`, `app/src/contracts/types.ts`.

Code layout (plain folders inside `app/src`, boundaries enforced by a test that scans imports):

| Folder | Owner | Contents |
|---|---|---|
| `contracts/` | Engine agent | zod schemas for the v1 contract catalogue + registry + reference-house fixtures |
| `engine/` | Engine agent | canonical JSON + SHA-256, port graph, cycle check, freshness, compute scheduler (Web Worker with in-thread fallback), output validation, purity guard, impact dry-run; implements `core/engine.ts` |
| `store/`, `commands/`, `migrate/`, `runtime/`, `scripts/cli.ts` | Store agent | canonical YAML for envelopes, repo layout, BrowserStore (IndexedDB with versions), bundle export/import, LocalFsStore, migration document/2 → component folders, core.* commands, command bus with inverse patches, undo/redo, IndexedDB drafts, changesets, save as local version, implements `core/runtime.ts`, CLI (validate/compute/impact/migrate/export) |
| `shell/`, `ds/` | Shell agent | Fabric-style shell, routing `#/w/{ws}/c/{id}`, Ctrl K, Home, Create hub, New component sheet, Browse, workspace header tabs, components list with ⋯ verbs, recycle bin, connections canvas (lineage + wire), connector pane, problems panel, design tokens + components, PL/EN strings |
| `sdk/` (except plugin.ts), `types/*` | Plugins agent | registry implementation, editor primitives, plugin template + scaffold script, conformance kit, boundary test, plugins: documents, survey, floorplan, model, schedule, room (ported from today's `ui/`), placeholders for all other catalogue types |

Rules: `types/*` never import another type or `shell/`; `shell/` reaches types only through the registry; nothing outside `engine/` re-implements hashing; every write goes through the command bus.

**Owner decision (2026-12-01): the repository contains only code.** House data (project YAML, sources, photos, PDFs, prices) never lives in the repo or on the public site.
- Primary store: `BrowserStore` (IndexedDB, local-first, version history on the device).
- Export/import of a whole project as a bundle file (`.myhouse.json`); the legacy data is converted once into such a bundle by the migration, handed to the owner, and imported in the app.
- `LocalFsStore` for the CLI and tests (tests use synthetic fixtures committed as code, derived and anonymised – no real address, prices or photos).
- Sync between devices comes with the private Cloudflare backend (R3).
- Data folders are removed from the repo in the R0 PR (history clean-up is a separate, owner-confirmed step).
