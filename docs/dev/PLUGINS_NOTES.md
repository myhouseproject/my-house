# R0 Plugins – notes for the tech lead

> **Historical (R0).** Editors now declare their chrome through `useEditorChrome` (`docs/dev/editor-contract.md`);
> `frame.setRibbon` / `setStatus` and `ds/` were removed in ux-v2 S7. Kept for history.

Branch `r0/plugins`. Scope: `app/src/sdk/` (except the frozen `plugin.ts`) and `app/src/types/*`.
No frozen interface, `doc/`, `ui/`, `store/` or `contracts/` file was changed. `cd app && npx tsc -b && npx vitest run`
is green (14 test files, 108 tests, ~5 s).

## What is where

| Path | Contents |
|---|---|
| `sdk/index.ts` | Non-UI barrel that plugins import: frozen types re-exported (`sdk/types.ts`), `definePlugin`, `definePart`, `defineCommand` (`update` or `apply`, `examples`, default rights editor/AI allowed), `createRegistry` (+ `commands()` index for the bus), `input()`/`output()` port helpers with contract refs as strings (`sdk/ports.ts`, names from §1.5), part utilities (`partSchemaId`, `partVersionOf`, `migratePart`, `loadPart`, `loadParts`, `partRefs`, `validateParts`), claims (`ParamSchema`, `addClaim`, `resists`, `claimForIntent`, `weakest`, labels/colours PL+EN), `parseLength`/`fmtMm`, URNs, JSON helpers, `definePlannedPlugin`, `unknownTypePlugin`, compute helpers (`computeOutput`, `applyCommand`) |
| `sdk/ui/` | Editor primitives extracted from `ui/Plan.tsx`, `ui/Panels.tsx`, `ui/common.tsx`: `Viewport` (SVG mm viewport: pan, wheel zoom around cursor, pinch, click-select on `[data-id]`, tool drag hooks), `ValueBox` + `DecisionBar` (dimension box with the measured-value decision), `ParamRow` (claim stack + inline set), `InspectorRows`/`InspectorHeader`, `ProvenanceGlyph`/`StatusPill`, `Icon`, `L()` for PL/EN, `PlannedEditor` |
| `sdk/catalog.ts` | `BUILTIN_TYPES` (23 types) and `createBuiltinRegistry()`; `@scaffold` markers |
| `sdk/conformance.ts` | Conformance kit (`runConformance`, `formatReport`) – see below |
| ~~`sdk/contract-shapes.ts`~~ | Removed at integration: the kit validates against `app/src/contracts` (see INTEGRATION_NOTES.md) |
| `sdk/boundaries.ts` | Import scanner (TypeScript `preProcessFile`, so strings/comments never false-positive) |
| `sdk/scaffold.ts`, `scripts/new-type.ts` | Plugin template + CLI |
| `sdk/pipeline.ts`, `scripts/gen-fixtures.ts` | Producer → consumer chain on synthetic data (floorplan → model → schedule/room) that generates the consumers' JSON fixtures; a test fails if they drift |
| `types/<name>/` | Plugins, see `app/src/types/README.md` |

## Ported types

- **documents** – part `files.yaml` (`path, name, mime, size, sha256, added?, note?, pages?`); commands `addFiles`,
  `removeFile`, `setFileNote`; outputs `FileSet`, `PdfPageSet` (page sizes from a dependency-free PDF MediaBox reader,
  `pdf.ts`; empty for PDFs with compressed object streams – pdf.js can replace it later). Editor: upload (needs
  R0-IR-01), image preview, remove with confirmation.
- **survey** – part `readings.yaml` **version 2** with `migrate[1]` from the document/2 `specs[]` entry (so the Store
  agent's migration can copy a spec as-is with `PartRef.schema = 'readings.yaml/1'`). Commands `addReading`
  (deterministic key `m<n>`, status `to_verify`), `updateReading` (value change → `to_verify`), `removeReading`,
  `setEvidence`, `setPin`, `approve`. Output `Measurements` with `status` summary (`statusOf` → `to_verify`), a check
  per unverified reading, two measures. Editor = today's SurveyEditor (photo pins, `75+100+90cm`, YAML tab); evidence
  photos come from the connected FileSet input instead of `doc.items`.
- **floorplan** – parts `walls.yaml {walls, frozen_walls}`, `openings.yaml`, `rooms.yaml`, `levels.yaml {levels}`
  (active level = `settings.level` or the first) – a 1:1 split of document/2. Commands `moveWall`, `setWallLine`
  (whole wall run moves; openings with own cross-section follow), `setThickness`, `moveOpening`, `setOpeningParam`;
  claim from `ApplyContext.claim` (R0-IR-03), `addClaim` keeps the measured/ordered value unless the intent is
  deliberate. `resistanceOf()` drives the editor's decision bar (correction / planned change / unlock / cancel).
  Outputs `Geometry.Level`, `RoomSet`; checks ported from `ui/Bottom.tsx`; `validate()` checks references.
  Editor = Plan (drag with face snapping 10 px, 10 mm grid / Shift 1 mm, live area deltas, arrows) + Inspector (claim
  stacks) + DimensionBox + read-only list of connected readings.
- **model** – part `model.yaml {cut_mm, surfaceDatum}`; commands `setCut`, `setSurfaceDatum`. Outputs `RoomSet`,
  `SurfaceSet` (floor, ceiling, wall faces S1…Sn net of the openings lying on that face, with holes and 3D frames),
  `SemanticModel` (tables + relationships + measure catalogue with expressions), `Scene3D` (node list ported from
  `ui/Scene3D.tsx` geometry). Editor = today's three.js viewer rendering its own `scene` output; pick → URN.
- **schedule** – part `schedule.yaml {sort, title}`; commands `setSort`, `setTitle`; output `Table` from the semantic
  model (preferred) or a RoomSet; `toCsv()` (Polish: `;` and decimal comma). Editor = ScheduleEditor with CSV export.
- **room** – part `room.yaml {room}` + command `selectRoom` (R0-IR-08); output `RoomSheet` (outline, walls, openings,
  readings, gross/net wall area). Editor = RoomEditor.
- **17 placeholders** via `definePlannedPlugin`: ports from §1.4, PL/EN names, icons, `planned`, a notes part with
  `<type>.setNotes`, and a friendly planned editor listing ports.

## Conformance kit (E38-F01-S01)
Per type: manifest + cross refs · `create()` vs part schemas · migration chain completeness and fixtures at old
versions · every command: has examples, schema-valid payloads, `apply` pure (deep-frozen input, run twice, equal;
`Date`/`Math.random` throw), result passes part schemas, `describe` PL/EN · compute deterministic, clock/random-free,
plain JSON, matches the contract shape and `expected` · checks/measures run · editor module resolves and **renders
every fixture server-side in PL and EN** (react-dom/server). Negative tests prove each defect is caught.
Not covered yet (needs the bus/engine): apply/revert identity and replay determinism across the bus; bundle budget in
CI. Measured once with a throw-away vite build: lazy editor chunks 1.5–7 kB gz, the model viewer 133 kB gz (three.js
inside), catalog + compute 35 kB gz.

## Boundary test
`sdk/boundaries.test.ts` scans `types/**` and `sdk/**`: types import only own folder, sdk, contracts, core and
`react|react-dom|three|zod|js-yaml` (tests also `vitest`, `node:*`); never another type, `shell/`, `ui/`, `doc/`,
`store/`, `engine/`, `runtime/`. In `sdk/` only `catalog.ts` / `pipeline.ts` / tests import types. Unit tests feed it
violations to prove it fires.

## Scaffold
`npx vite-node scripts/new-type.ts heating --pl Ogrzewanie --en Heating --category services` → working type (part,
`table: Table` output, command, lazy editor, fixture with expected output, test) registered in the catalog; tested
end-to-end (generate → `tsc -b` → its own tests green in ~7 s) and by `sdk/scaffold.test.ts`.

## Integration to-dos
1. Shell: use `createBuiltinRegistry()`; for unknown type ids use `unknownTypePlugin(id)`; pass `stageFile`/`notify`
   to editors (R0-IR-01).
2. Contracts: run `runConformance(plugin, { contractSchema: ref => registry.get(ref)?.schema })` against
   `contracts/index.ts`, reconcile shapes listed in R0-IR-05, then delete `sdk/contract-shapes.ts`.
3. Store migration (document/2 → components): floorplan parts are a direct split (`walls`+`frozen_walls`,
   `openings`, `rooms`, `levels`); survey = the `specs[]` entry written as `readings.yaml/1`; documents need `sha256`
   for each file (from `sources/manifest.yaml` or computed when bundling).
4. CSS: editors reuse the existing class names from `styles.css`; new wrappers `editor floorplan`, `plan-wrap`,
   `inspector`, `readings`, `pin.sel`, `tr.on` need styling in `ds/`.
5. `App.tsx`, `doc/`, `ui/` untouched – remove at integration (nothing in `types/` or `sdk/` depends on them).
6. Fixtures are synthetic (`demo` workspace, 9 × 6 m two-room plan); regenerate consumer fixtures with
   `npx vite-node scripts/gen-fixtures.ts` after changing floorplan/model compute.
