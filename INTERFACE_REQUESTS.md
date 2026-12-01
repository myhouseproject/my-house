# Interface requests (Engine agent → tech lead)

No frozen file was changed. The engine implements `Engine` exactly and exposes a superset `EngineEx`
(`app/src/engine/engine.ts`). The items below would let other agents use the extras through the frozen interface.

## 1. `Engine.inputHash(state, registry, target, connectorId): Promise<Hash>` (core/engine.ts)
`refresh`/`pin` must record the connector's **input hash after filter** (projected hash for element filters),
not the source's raw `outputHash`. Otherwise an element-filtered consumer can never benefit from projection.
Workaround today: `EngineEx.inputHash` exists; the engine also accepts the raw source hash in `accepted`/`pin`
(treated as fresh while the source has not moved), so a runtime that uses `outputHash()` still works, just less precisely.

## 2. `EngineResult.computedWith` and `EngineResult.inputHashes` (core/engine.ts)
`Component.state.outputs[p].computedWith` must be written at save for `quickStatus` to work. Its value is
engine-defined. Workaround: `EngineResultEx.computedWith` + helper `EngineEx.stateFor(result, id, at)` which
returns a ready `Component['state']`.

## 3. `Engine.evaluate(state, registry, opts?: { signal?: AbortSignal })`
Cancellation of superseded evaluations. Workaround: the optional third parameter already exists on `EngineEx`;
additionally every new `evaluate` call aborts the previous in-flight one (it rejects with `name === 'AbortError'`).

## 4. (optional) `Connector.accepted.sourceHash?: Hash` (core/model.ts)
`quickStatus` has no payloads, so for element-filtered review/pinned connectors it cannot compare a projected
`accepted.outputHash` with the stored raw source hash and conservatively reports `stale` until the next evaluate.
Storing the raw source hash next to the accepted projected hash would make the cold-load verdict exact.

## 5. (optional) `ImpactItem.change` – no `'incomplete'`
Impact maps `incomplete`/`error` outputs to `'blocked'` with the real freshness in `summary`.


---

# Interface requests from the Plugins engineer (R0)

Frozen files were not edited. Each request says what the plugins do today as a workaround.

## R0-IR-01 – `EditorProps.stageFile` (and `notify`)
`EditorProps` has `blobUrl` but no way to store a file. The Documents editor needs the runtime's
`stageFile(component, file) → { path, sha256, size }`.
**Proposal:** add to `EditorProps`: `stageFile(file: File): Promise<{ path: string; sha256: string; size: number }>` and
`notify(message: string): void`.
**Workaround:** `sdk/host.ts` reads them as optional extras (`hostExtras(props)`); the upload button is disabled with
a message when the shell does not pass them. The shell can pass them today as extra props.

## R0-IR-02 – command examples in `CommandDef`
The conformance kit must exercise every command with valid payloads. `CommandDef` has no slot for that.
**Proposal:** `CommandDef.examples?: (parts: Readonly<Parts>) => P[]` (also useful as AI tool examples).
**Workaround:** `defineCommand({ examples })` attaches the function to the returned object; `examplesOf(cmd)` reads it.

## R0-IR-03 – claims travel in the envelope
Floor plan commands take the claim (status / intent / expression) from `ApplyContext.claim`, defaulting to
`{ status: 'assumed' }`. The editor sends it via `dispatch(type, payload, { claim })`.
**Please confirm** the command bus copies `CommandEnvelope.claim` into `ApplyContext.claim` (and replays it).

## R0-IR-04 – payload `status` summary in contract schemas
Every produced payload carries an optional top-level `status` (weakest provenance, system-design §1.5 "every payload
carries a status summary"). Measurements uses it as its `statusOf` (→ `'to_verify'` while a reading awaits
verification). **Please allow** `status?: ReadingStatus` on every contract schema (or keep objects non-strict), and
implement `DataContract.statusOf` as `p => p.status`.

## R0-IR-05 – contract shapes to reconcile with app/src/contracts
Plugins keep private payload types (in each `types/<name>/model.ts`); the kit validates against loose stand-ins in
`sdk/contract-shapes.ts`. At integration pass the real schemas: `runConformance(plugin, { contractSchema })`.
Shapes produced today (field names follow §1.5 where it lists them):
- `FileSet@1.0.0` `{ files: { blob, name, mime, size, sha256, pages? (count) }[] }`
- `PdfPageSet@1.0.0` `{ pages: { blob, page (1-based), sizePt: [w,h], vector? }[] }`
- `Measurements@1.0.0` `{ readings: { key, label, value_mm, status, datum (default 'finished'), expression?, pin?, evidence? }[], status? }`
- `Geometry.Level@1.0.0` `{ level, walls: { urn, id, group, kind, axis, rect, thickness_mm, length_mm, z_bottom_mm, z_top_mm, status }[], frozen[], openings: { urn, id, type, host, axis, rect, along_mm, width_mm, sill_mm, head_mm, rooms: number[], label?, status }[], rooms: { urn, id, number, name, polygon, area_m2, perimeter_mm, clearHeight_mm, reported_area_m2?, status }[], status? }`
- `RoomSet@1.0.0` rooms additionally carry `id` and `openings: { urn, id, type, width_mm, height_mm, sill_mm }[]`
- `SurfaceSet@1.0.0` `{ surfaces: { urn ('…#R01.S3' | '.F' | '.C'), room, kind, polygon2d, frame3d { origin, u, v }, holes { urn, x, y, w, h }[], grossArea_m2, netArea_m2, perimeter_m, datum, status }[] }`
- `SemanticModel@1.0.0` tables Levels/Rooms/Walls/Surfaces/Openings/Slabs/Roofs + relationships + measures `{ id, label, unit, expr, grain }`
- `Scene3D@1.0.0` `{ units: 'mm', nodes: { id, pick (URN), layer, material, geometry: box{min,max} | prism{outline,z0,z1} | polygon{outline,z} }[], bounds, cut_mm? }`
- `Table@1.0.0` `{ title, columns: { key, label {pl,en}, type, unit?, digits? }[], rows, totals }`
- `RoomSheet@1.0.0` (room type, listed in §1.4 but not in the §1.5 catalogue) `{ room | null, walls[], openings[], readings[] }`
Contract ids referenced by placeholders but missing from the §1.5 table: `FinishLayout`, `SitePlacement`, `Terrain`,
`RoomSheet`. `Geometry.Building` and `LevelDefs` have no producer in R0 (model does not publish them yet), so
`section` and `garden` cannot be connected until R2.

## R0-IR-06 – planned types have no compute
Placeholders declare output ports but `outputs: {}` (`pluginProblems` allows this only for `maturity: 'planned'`).
**Please** have the engine report such ports as freshness `planned`, not `error`.

## R0-IR-07 – part versions in `PartRef.schema`
The SDK writes `PartRef.schema = '<part path>/<version>'` (`partRefs(plugin)`) and reads the trailing number
(`partVersionOf`, also accepts `…@<n>`). A missing PartRef means "current version". **Store agent:** create
components with `partRefs(plugin)` and load with `loadParts(plugin, loaded)` (migrations before validation).

## R0-IR-08 – connector filter from an editor
The room sheet wants to switch rooms. Changing a connector filter is a platform command. Until editors may dispatch
`core.updateConnector`, the room type keeps its own selection part (`room.yaml { room }`, command `room.selectRoom`)
that applies on top of the connector's element filter. **Question:** may editors dispatch `core.*` commands?

## R0-IR-09 – compute is synchronous in R0
`OutputDef.compute` may return a Promise per the interface; all built-ins are synchronous and the kit currently
fails async compute (so determinism checks stay simple). Relax when the worker scheduler lands.


---

# Interface requests – Store & Commands agent (R0)

None of the frozen files were edited. Each item says what I did in the meantime.

1. **`ProjectStore`: binary reads.** `read()` returns text only, but export, the blob fallback (committed photos/PDFs in
   the editor) and the CLI need bytes. Request: `readBinary(commit, path): Promise<Uint8Array | undefined>`.
   *Workaround:* optional capability `BinaryReadable` + `canReadBinary(store)` in `store/versioned.ts`. All three stores implement it.
2. **Engine extras (approved by the tech lead):** `evaluate(state, registry, { signal })`, `inputHash(state, registry,
   target, connectorId)` and `stateFor(result, id, at)`.
   *Workaround:* the runtime types the engine as `RuntimeEngine = Engine & Partial<EngineExtras>` (`runtime/runtime.ts`).
   `refresh`/`pin` record `inputHash` (taken from `result.inputHashes` when the last evaluation is current, otherwise
   from `engine.inputHash`). Save writes `stateFor(...)`, keeping old timestamps when the hashes are unchanged, so
   there is no diff churn. `AbortError` from a superseded evaluate is ignored. Without the extras it falls back to the source
   `outputHash` and to `definitionHash` as `computedWith`.
3. **`RuntimeSnapshot.conflicts`.** After a rebase the draft's changesets that no longer apply have to be shown in a
   rebase panel (system-design §4.3). Request: `conflicts: { changeset: Changeset; error: string }[]` in the snapshot.
   *Workaround:* `Runtime.conflicts()` (an extension of `ProjectRuntime`), plus a summary in `snapshot.error`. They are
   kept in the draft (`Draft.conflicted`) and never dropped.
4. **`ProjectRuntime.refresh` / `pin` return `void`**, but they may need an async hash (`engine.inputHash`) when the last
   evaluation is stale. Request: `Promise<void>`.
   *Workaround:* they dispatch synchronously when the hash is known and otherwise asynchronously. Errors land in
   `snapshot.error`, and `runtime.idle()` waits for them.
5. **`ProjectStore.commit` author + history paths.** The design (§5.6) has `author` on `commit`, and the history view
   needs "versions touching component X". Request: `commit(..., message, author?)` and `log()` entries with `changed?: string[]`.
   *Workaround:* `VersionedStore.changes(commit)` returns the changed paths. Author goes into the message only through changeset labels.
6. **`BlobStore.has(path)` / `ref(path)`** for the editor ("is this upload still only local?").
   *Workaround:* `BrowserBlobStore.ref(path)` and `pending()`.
7. **`ProjectRuntime.exportBundle()` exports the saved version only.** Unsaved draft changes are not in the bundle. The
   UI should say so or offer "Save first". No interface change needed. Could become `exportBundle({ includeDraft })`.
8. **Cross-agent (plugins, not a frozen file):**
   - documents `FileEntry`: please accept optional `source` (legacy evidence id from `blobs/manifest.yaml`) and `status`.
     The migration writes them, and `z.object` strips them on the next rewrite.
   - floorplan: please declare an `issues.yaml` part (`{ issues: { id, topic, priority?, observation?, handling? }[] }`).
     The migration keeps the legacy `issues` there, and `myhouse validate` reports it as undeclared.
   - site: the migration connects `documents.files → site.files` (`c-files`). garden: `site.site → garden.site` (`c-site`).
9. **Cross-agent (plugins ↔ engine contracts):** with the real data, the engine reports `plan-ground` `error`:
   `myhouse.floorplan › level: output violates Geometry.Level@1.0.0: level.slab_mm Required; walls.N.footprint Required`.
   The floorplan plugin's `level` output and the engine's `Geometry.Level` contract disagree. Model, schedule and room are
   therefore `blocked`. This is not a migration problem: the parts validate against the plugin schemas.
