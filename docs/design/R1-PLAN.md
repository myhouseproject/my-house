# R1 – Kernel, Survey, Floor plan, Building model: work plan for the agent team

Goal (backlog-summary §2): **correct the real house by measurement, on a phone, in minutes.** 109 stories.
Base branch: `feature/r1`. Read first: `docs/design/system-design.md` §2 (kernel), §3 (engine), §4 (commands),
§6 (plugins), §7 (rendering), `docs/design/ux.md`, and the R1 rows of `docs/design/backlog.csv` for your epics.

## Frozen interfaces (change only through the tech lead – write to `docs/dev/INTERFACE_REQUESTS.md`)
- `app/src/kernel/api.ts` – kernel input (`PlanModel`), output (`PlanSolution`, `BuildingSolution`), semantic tables,
  measures, `Kernel` entry points, tolerances.
- `app/src/types/floorplan/commands.api.ts` – floor plan command catalogue (names + payloads).
- `app/src/sdk/plugin.ts` – `EditorProps.dispatchTo` (route an edit to the owning component) and `openComponent`.
- R0 interfaces stay frozen: `core/model.ts`, `core/runtime.ts`, `core/engine.ts`, `store/types.ts`, `contracts/types.ts`.

`kernel/` is pure TypeScript (boundary test): imports only `kernel/`, `contracts/` and `KERNEL_LIBS` (zod). No React,
three.js or DOM. Plugins may import `kernel/`. Geometry libraries (Clipper2, manifold-3d) are added to the allowlist only
by the tech lead; prefer our own integer-coordinate code where it is small and exact (axis-aligned dominant).

## Team and folder ownership

| Agent | Owns | Stories |
|---|---|---|
| **A kernel-plan** | `kernel/` except `kernel/building`, `kernel/semantic`, `kernel/measure`; `kernel/index.ts`; `types/floorplan/` except `editor.tsx` and `editor/` | E11-F01-S01..S04, E11-F02-S01..S04, E11-F03-S01..S03, E11-F04-S01..S05, E11-F05-S04 (parity, local only), E15-F02-S01, E04-F03-S02, E31-F01-S03, E39-F01-S04 |
| **B kernel-building** | `kernel/building/`, `kernel/semantic/`, `kernel/measure/`; `types/model/` except `editor.tsx`, `editor/`, `scene/`; `types/schedule/`; `contracts/` (additive minor versions) | E11-F02-S05..S07, E11-F05-S01..S03, E16-F01-S01, E26-F01-S01..S02, E04-F01-S04, E04-F02-S05 |
| **C plan-editor** | `types/floorplan/editor.tsx`, `types/floorplan/editor/`; `sdk/ui/` | E15-F01-S01..S03, E15-F02-S02..S06, E15-F03-S01..S05, E15-F04-S01..S02, E03-F03-S02, E36-F01-S03, E36-F02-S03 |
| **D survey-underlay** | `types/survey/`, `types/underlay/`, `shell/mapping/` | E13-F01-S02..S05, E13-F02-S01..S02, E14-F01-S01..S06, E05-F04-S02, E37-F02-S02 |
| **E model-3d** | `types/model/editor.tsx`, `types/model/editor/`, `types/model/scene/` | E16-F01-S02..S05, E16-F02-S01..S03, E07-F01-S03 (editor side) |
| **F platform** | `shell/` except `shell/mapping/`, `ds/`, `engine/`, `runtime/`, `commands/`, `store/`, `migrate/`, `sdk/` except `sdk/ui/`, `docs/dev/` | E01-*, E02-*, E03-F03-S01, E03-F03-S03, E04-F01-S03, E05-F02-*, E05-F03-S02, E05-F04-S01, E06-*, E07-F01-S03 (bus side: `dispatchTo`), E07-F03-*, E08-F02-*, E34-F01-S01, E36-F02-S01, E36-F02-S05, E38-*, E39-F01-S07 |

Until A's solver lands, B/C/E work against **synthetic `PlanSolution` fixtures** (`kernel/fixtures/` – A publishes a
first version within its first commits: the synthetic two-room plan of `types/floorplan/fixtures.ts` solved).

## Rules
1. **Code only in the repo.** No house data, addresses, real measurements or bundles in commits, fixtures or tests.
   The owner's private project bundle and the legacy Python checkout live outside the repo and may be used
   **locally** for parity and replay checks (locations are given to agents privately); scripts take their paths as arguments, tests that need them are skipped unless `MYHOUSE_BUNDLE` is set, and nothing
   derived from them is committed.
2. Types never import each other; `kernel/` is pure; every write goes through commands; contracts change additively.
3. Each plugin keeps passing the conformance kit; add a **300-step command fuzz** (random valid commands + undo/redo,
   invariants hold, round trip byte-stable) for every plugin you own (F provides the harness in `sdk/`).
4. Polish UI copy (construction vocabulary), English code. zohelo tokens (`ds/`). WCAG 2.2 AA. Every drag has a
   non-drag alternative. Phone layout < 768 px.
5. Commit small and often on your branch; `cd app && npm run typecheck && npm test && npm run build` green before you
   report. Report: what is done per story ID, what is partial, open interface requests.

## Exit criteria (backlog-summary §2, R1)
1. **R07 replay** on the phone layout in < 5 min, geometry matches the legacy as-built overrides within 0.1 mm, saved
   as one readable change (checked locally on the private bundle).
2. **Parity** with the legacy Python: areas ± 0.01 m², positions ± 0.1 mm (local parity script, not in public CI).
3. 300-step command fuzz passes for every plugin.
4. Wall drag ≥ 50 fps on a mid-range phone profile; pointer-up → areas < 150 ms on desktop (CI benchmark on fixtures).
