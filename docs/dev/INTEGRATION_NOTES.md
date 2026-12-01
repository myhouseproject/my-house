# R0 integration – plugin outputs vs contracts

Branch `feature/r0-platform`. Commits: `9540cf6` (contracts), `f5d6f86` (plugins, sdk, engine, tests).
`cd app && npx tsc -b && npx vitest run` is green (21 files, 231 tests).

## Result on the real project (bundle outside the repo)

```
cd app && rm -rf /tmp/gz && mkdir /tmp/gz && npm run -s cli -- import /home/claude/research/przykladowa.myhouse.json --root /tmp/gz && npm run -s cli -- compute --root /tmp/gz
# przykladowa-1
  fresh          interior-r07
  fresh          model-house
  fresh          plan-ground
  fresh          semantic
  fresh          spec-building
  fresh          spec-r07
  planned        spec-site
  fresh          src-architecture
  fresh          src-orders
  fresh          src-r07-sketch
  fresh          src-site
  planned        terrain
```
0 errors, 0 warnings, 20 info problems (floorplan check: opening heights taken from house parameters, to measure).
`myhouse validate`: 0 errors, 0 warnings. The verdicts equal the legacy app (`doc/workspace.ts freshness`) item by item:
everything the old app called fresh is fresh, `spec-site` (site) and `terrain` (garden) are planned, the spec-* surveys
are fresh with their review connectors accepted.

Before the bundle rebuild all review consumers were `stale` (connectors still had `legacy-fnv1a:` markers). The bundle
was rebuilt with `npm run build-bundle -- /home/claude/my-house /home/claude/research/przykladowa.myhouse.json`
→ "engine input hashes recorded for 6 component(s)", round trip byte-identical. The previous bundle is in
`/tmp/przykladowa.before-rehash.myhouse.json` (temporary). Note: the rehashed bundle depends on the engine hash recipe
and on the plugin output shapes; any change to either makes the accepted review connectors stale again (by design).

## Rule applied
Plugins were changed to fit the contracts; contracts were changed only additively where the plugin shape is richer
for consumers. Changed contracts got a 1.1.0 version; their 1.0.0 version stays registered (exact `@1.0.0` refs still
resolve), and 1.0.0 fixture payloads are tested to validate against 1.1.0 (backwards compatible). `CHANGELOG` per version.

## Contract changes (app/src/contracts)
| Contract | Change |
|---|---|
| all | optional top-level `status` (R0-IR-04); `statusOfCollection` also reads it, contracts without record statuses use `statusOfPayload` (= `p.status`). No version bump: zod objects already accepted the key. |
| Geometry.Level 1.1.0 | optional plan detail the floor plan resolves and the model consumes: element `id`, `axis`, `rect`, `length_mm`, opening `along_mm`/`rooms`, room `number`/`name`/areas/`clearHeight_mm`, level `wall_top_mm`, `frozen[]` footprints |
| RoomSet 1.1.0 | optional room `id`, opening `id` and `height_mm` |
| SurfaceSet 1.1.0 | `holes` stays `Polygon[]`; optional `openings: { urn, x, y, w, h }[]` parallel to `holes` (checked) and `perimeter_m` |
| Table 1.1.0 | label `string | { pl, en }` (`labelText()` helper), column `digits`, `title`, `totals` (keys must be column ids), row `status`; statusOf = weakest row/payload status |
| Scene3D 1.1.0 | units stay **metres** (AGENTS.md rule 5); inline geometry in project axes, z up: box `min/max`, extrusion `outline/z0/z1`, new `polygon` kind `outline/z` (refinement checks the required fields); node `layer`, material `opacity`, `bounds`, `cut` |
| RoomSheet 1.0.0 | new (room type output, §1.4): `room | null`, `walls`, `openings`, `readings`, `status` |

## Plugin / SDK changes
- **Conformance kit** validates against the real registry (`contracts.resolve(ref).schema`); an unregistered contract
  on a computing type fails. `sdk/contract-shapes.ts` deleted. New tests: produced versions in `sdk/ports.ts C` equal the
  latest registered versions; non-planned built-ins reference only registered contracts.
- **model**: surfaces emit polygon holes + `openings`; scene is published in metres (`prism` → `extrusion`, floor
  `polygon`), with a `materials` list (colours moved from the editor) and `cut` in m. Editor renders metres and reads
  materials. Private types carry compile-time `Assert<… extends Contract.X>` checks (also schedule, room, floorplan).
- **schedule**: Table rows `{ id: room URN, cells, status }`, columns `id`; CSV/editor adapted. Accepts RoomSets without `height_mm`.
- **room**: RoomSheet normalises openings (`height_mm` from head/sill when missing, `id` from the URN).
- **floorplan**: typed Geometry.Level@1.1 output (`slab_mm` from `slab_thickness_mm`, `slabs: []`), no casts;
  declares `issues.yaml` (`{ issues: { id, topic, priority?, observation?, handling? }[] }`) – outputs do not depend on it.
- **documents**: `FileEntry.source?` and `status?` (written by the migration) are kept instead of stripped.
- **scaffold**: template uses the contract `Table` type and the 1.1 row shape.
- Consumer fixtures regenerated (`scripts/gen-fixtures.ts`).

## Engine (R0-IR-06)
A component whose type is a placeholder (`maturity: 'planned'`, no compute at all) is `planned` like
`lifecycle.planned`: ports listed as `planned` (evaluate and quickStatus), no 'no compute' error, no missing-input info;
consumers see "upstream … is planned". A planned-maturity type with some compute reports only its missing ports as
`planned`. A non-planned type without compute is still `error`. Test in `engine/engine.test.ts`.

## New integration test
`migrate/integration.test.ts`: synthetic document/2 → `migrateLegacy` → real engine + `createBuiltinRegistry` →
no errors / unregistered-contract warnings, then `rehashAccepted` keeps every legacy-fresh component fresh, planned stay planned.

## Left open
- `SitePlacement`, `Terrain`, `FinishLayout` are referenced only by planned types and are not registered
  (`sdk/ports.ts UNREGISTERED_PLANNED`). Register them when site/garden/finishes get a compute.
- `Geometry.Building` and `LevelDefs` still have no producer (section/garden cannot connect until R2).
- Geometry.Level `openings[].host` is the wall **id** (e.g. `W01`), while the contract comments it as a URN; the model
  matches on wall id. Decide id vs URN before a second producer appears.
- The model requires the 1.1 detail fields of Geometry.Level (rect, rooms, frozen…); a producer sending only 1.0 fields
  would make the model throw (→ port error). Fine while floorplan is the only producer.
- Neither the engine nor the CLI migrates part versions before compute (`loadParts`); today every migrated part is
  already at the current version. The runtime/store should load parts through `loadParts` before evaluate.
- `issues.yaml` is a required part of floorplan now; components created before this change (none outside the
  migration, which always writes it) would fail `loadParts` with "missing".
- Survey warning "reading awaits verification" is a plugin check (warning severity), unrelated to contracts.
