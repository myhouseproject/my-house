# Engine & contracts – R0 notes

Code: `app/src/contracts/` (v1 catalogue, registry, fixtures) and `app/src/engine/` (implements `core/engine.ts`).
Tests: `app/src/contracts/contracts.test.ts`, `app/src/engine/engine.test.ts` (`cd app && npx tsc -b && npx vitest run`).

## Contracts

```ts
import { contracts, RoomSet, Measurements, measurementsFromSpec } from './contracts';
contracts.resolve('Measurements@^1');   // highest version satisfying the range
contracts.get('RoomSet');               // latest version (or get(id, '1.0.0'))
contracts.list();                       // all 24 v1 contracts
```

- 24 contracts, all `1.0.0`: FileSet, PdfPageSet, Measurements, ScaledUnderlay, LevelDefs, Geometry.Level,
  Geometry.Building, RoomSet, SurfaceSet, SemanticModel, ProductRef, TypeLibrary, PatternLibrary, PlacementSet,
  ServicePointSet, Quantities, Budget, Drawing2D, Table, Scene3D, VariantSet, Decision, Image, PdfDocument.
- Set-like contracts declare `collection` + `key` (records are keyed by `urn`, `id`, `key` or `blob`); record-bearing
  ones declare `statusOf` (weakest: to_verify < assumed < project < ordered < measured; `derived` is neutral).
- `Measurements` fits today's `doc/schema.ts` Spec (`value` → `value_mm`, status incl. `to_verify`, expression, note,
  pin `[x%, y%]`); `measurementsFromSpec(spec)` converts. `RoomSet` fits `doc/derive.ts` (polygon, `area_m2`, plus
  perimeter, clear height, openings); the contract test builds a synthetic document, runs `derive()` and validates.
- `createContractRegistry([...])` for custom registries; `CHANGELOG` per contract.
- Fixtures: `contracts/fixtures/demo-house.ts` – synthetic house (4 rooms; bathroom R03 2650×2400 from
  "75+100+90cm", 2 windows + door), one payload per contract in `demoHouse`. Code only, no real data.
  Note: backlog E04-F01-S02 asks for fixtures generated from the real project YAML; that is superseded by the owner's
  "repository contains only code" decision.

## Engine

```ts
import { createEngine } from './engine';
const engine = createEngine();                       // options: contracts, executor, purityCheck, memo, cacheSize
const r = await engine.evaluate(state, registry);    // statuses, outputs, hashes, problems (+ computedWith, inputHashes, order)
const q = await engine.quickStatus(state, registry); // from Component.state only, no compute
engine.wouldCycle(state, registry, { component: 'a', port: 'out' }, { component: 'b', port: 'in' }); // { ok, path? }
const rep = await engine.impact(before, after, registry);  // ImpactReport
await engine.inputHash(state, registry, targetId, connectorId); // what refresh/pin must store (see INTERFACE_REQUESTS #1)
engine.stateFor(r, id, savedAt);                     // Component.state to persist at save
```

### Hashing
- `canonicalJson` (sorted keys, undefined dropped, −0 → 0, NaN/∞ rejected) + WebCrypto SHA-256 → `sha256:<64 hex>`;
  `shortHash()` gives 16 hex for the UI. No quantisation (that stays in the serialiser).
- `definitionHash` = envelope without `state`, `lifecycle.modified`, connector `accepted`, `pin.at` and the cached
  `PartRef.hash`, plus sorted part hashes (canonical JSON of each loaded part).
- Output hash = sha(type id, type version, port, hashes of `dependsOn.parts` (undeclared = all), settings hash
  (unless `dependsOn.settings === false`), input hashes of relevant connectors). It is a *key* hash computed before
  compute, so it also keys the memo cache.
- Connector input hash: no filter → source output hash; element filter on a contract with collection+key →
  **projected hash** of the filtered records only; otherwise sha(source hash, filter).

### Graph
Nodes `(component, output port)`; edge from a connector's source output to each target output whose
`dependsOn.inputs` includes the connector's port (undeclared = all). Reverse index, deterministic Kahn topo order,
cyclic nodes reported as `error` problems. `wouldCycle` returns the closing path, e.g. `['c.out','a.out','b.out','c.out']`.

### Statuses (per port, component = worst of ports and connectors)
`planned` (short-circuit) · `error` (compute threw, contract violation, cycle, unknown type) · `blocked` (broken
connector: source missing/deleted/unknown type/missing port/contract mismatch/cross-workspace not loaded, too many
connectors, or upstream in error/blocked) · `incomplete` (required input not connected, or required upstream has no
output; never blocks edits; ports that don't depend on that input still compute) · `stale` (review: `accepted` missing
or ≠ current input hash; pinned without pin) · `pinned-behind` (pin ≠ current) · `to_verify` (output `statusOf`) · `fresh`.
Review targets are computed **in shadow** with the current input. Pinned targets compute with the pinned payload when it
is in the engine's cache (LRU keyed by output hash), otherwise with the current payload plus an info problem.
An `accepted`/`pin` equal to the raw source hash is also accepted as fresh.

### Validation, checks, purity
Every computed output is validated with its declared `OutputPortDecl.contract`; failure → port `error` with a Problem
naming plugin and port, payload withheld, downstream `blocked`. Unknown contract → warning, not validated.
`definition.validate` and plugin `checks` contribute problems (never statuses). Purity guard (default on when
`import.meta.env.DEV`/test): compute runs twice; differing canonical JSON → `error` Problem `<id>:impure:<port>`.

### Impact
Evaluates both states, compares per port (hash + freshness), diffs payloads record-by-record by contract key.
Items: `recomputed` / `needs-update` / `pinned-behind` / `blocked` with summaries like `R1: area_m2 6.36 → 7.2` or
`4 records changed (2 added, 1 removed)`; unchanged ports are omitted. Problems added/removed by id+message.

### Scheduling
`InThreadExecutor` is the default (Node and browser). A newer `evaluate` aborts the previous one; an external
`AbortSignal` can be passed as a 3rd argument. Cancelled runs reject with `AbortError` and never return results.
Worker: `createWorkerExecutor(endpoint)` + `serveComputeWorker(endpoint, registry)` implement the protocol (tested over
`MessageChannel`). **Not wired by default**: plugin code must be loaded in the worker, so the worker entry module
(`new Worker(new URL('./compute.worker.ts', import.meta.url), { type: 'module' })` calling
`serveComputeWorker(self, registry)`) belongs to the registry owner (plugins agent). No worker pool yet.

## Known limits (R0)
- `quickStatus`: element-filtered review/pinned connectors are reported `stale` when the source moved, even if the
  projection did not (no payloads at cold load; see INTERFACE_REQUESTS #4). `to_verify` is not detectable without compute.
  Live dependents are `stale` when stored hashes disagree (they recompute on the next evaluate).
- Staleness is not propagated: a live consumer of a review-stale component is `fresh` (it sees the shadow output).
- Query filters are not evaluated (full payload passed, info problem). `mapping` and contract adapters are ignored.
- Cross-workspace sources are reported as broken (`blocked`) until a multi-workspace loader exists.
- Memo/pin cache is in memory only (no IndexedDB); a pinned payload is only exact if it was computed in this session.
- Outputs are not streamed per port; `evaluate` resolves once with all results.
- `src/engine/testkit.ts` holds the inline test plugins/builders; usable by other agents' tests.
