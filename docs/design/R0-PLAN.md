# R0 Platform core – work plan for the agent team

Branch base: `feature/r0-platform`. Frozen interfaces (change only through the tech lead):
`app/src/core/model.ts`, `app/src/core/runtime.ts`, `app/src/core/engine.ts`, `app/src/sdk/plugin.ts`,
`app/src/store/types.ts`, `app/src/contracts/types.ts`.

Code layout (plain folders inside `app/src`, boundaries enforced by a test that scans imports):

| Folder | Owner | Contents |
|---|---|---|
| `contracts/` | Engine agent | zod schemas for the v1 contract catalogue + registry + reference-house fixtures |
| `engine/` | Engine agent | canonical JSON + SHA-256, port graph, cycle check, freshness, compute scheduler (Web Worker with in-thread fallback), output validation, purity guard, impact dry-run; implements `core/engine.ts` |
| `store/`, `commands/`, `migrate/`, `runtime/`, `scripts/cli.ts` | Store agent | canonical YAML for envelopes, repo layout, GitHubDirectStore (read public repo without token; write with session token), LocalFsStore, migration document/2 → component folders, core.* commands, command bus with inverse patches, undo/redo, IndexedDB drafts, changesets, save as PR, implements `core/runtime.ts`, CLI (validate/compute/impact/migrate/export) |
| `shell/`, `ds/` | Shell agent | Fabric-style shell, routing `#/w/{ws}/c/{id}`, Ctrl K, Home, Create hub, New component sheet, Browse, workspace header tabs, components list with ⋯ verbs, recycle bin, connections canvas (lineage + wire), connector pane, problems panel, design tokens + components, PL/EN strings |
| `sdk/` (except plugin.ts), `types/*` | Plugins agent | registry implementation, editor primitives, plugin template + scaffold script, conformance kit, boundary test, plugins: documents, survey, floorplan, model, schedule, room (ported from today's `ui/`), placeholders for all other catalogue types |

Rules: `types/*` never import another type or `shell/`; `shell/` reaches types only through the registry; nothing outside `engine/` re-implements hashing; every write goes through the command bus.

Data: target layout `workspaces/<ws>/components/<id>/` at repo root (moves to the private project repo when the owner approves the split). The public Pages build must not contain project data.
