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


---

# Interface requests from the Shell team (R0)

The shell is built strictly against the frozen files (`core/model.ts`, `core/runtime.ts`, `sdk/plugin.ts`,
`contracts/types.ts`). None of them was edited. Where the interface was not enough, the shell has a
workaround (listed per item), so nothing below blocks integration. Ordered by priority.

## 1. One-step "create + wire" (`createComponent({ connect })`)
`createComponent` returns the new id, but a `ConnectRequest` needs `target.component` before the id exists.
**Request:** document that `connect[].target.component` may be empty / omitted and then means "the new
component", or add `connect?: { port: PortName; source: ConnectRequest['source']; policy?; filter? }[]`.
**Today:** the shell calls `createComponent` and then `connect` → two changesets and two undo steps
(the quick-add toast undoes both). The fake runtime already accepts an empty `target.component`.

## 2. Per-connector state in the snapshot
The canvas, the I/O panel and the components list need each connector's state (ok / needs update /
pinned-behind / broken). `ComponentStatus.ports` is per component port, not per connector.
**Request:** `RuntimeSnapshot.connectors?: Record<ComponentId, { id: string; state: 'ok' | 'stale' | 'pinned-behind' | 'broken' | 'computing'; sourceHash?: Hash }[]>`.
**Today:** `shell/canvas/graph.ts#buildGraph` derives it by comparing `component.state.outputs[port].hash`
with `connector.accepted` / `connector.pin` – i.e. the shell re-implements a little engine logic.
Also please confirm `ComponentStatus.ports` lists **output** ports.

## 3. Machine-readable `canConnect` refusals
`ConnectCheck.reason` is a free string, so the shell cannot localise it (PL/EN) or react per cause.
**Request:** `ConnectCheck.code?: 'incompatible' | 'occupied' | 'duplicate' | 'cycle' | 'missing-source' | 'missing-target' | 'self'`
(+ `reason` kept as fallback). `cyclePath` is used as is (ids, source first and last) – please keep that order.

## 4. Cross-workspace catalog
Browse › Catalog and Home › Recent/Favourites need components (name, type, status, modified) of
workspaces that are not open. `RuntimeSnapshot.current` holds only the open one.
**Request:** `catalog(query?): Promise<{ workspace; id; name; type; freshness?; modified; folder? }[]>`
(statuses may come from stored `Component.state`, no compute – like `Engine.quickStatus`).
**Today:** the catalog lists the open workspace and shows other workspaces as summary cards; Recent shows
the status only for the open workspace.

## 5. Agreed `core.*` command payloads
The shell dispatches platform commands directly in two places: `runtime.impact([{ type: 'core.disconnect',
target: 'ws/comp', payload: { connector } }])` (connector pane "impact if removed") and `Problem.fix.command`.
**Request:** publish the `core.*` payload shapes (at least `core.disconnect { connector }`,
`core.refresh { connector? }`, `core.pin { connector, label? }`, `core.connect`, `core.delete`) in
`core/model.ts` or a `core/commands.ts` type file so shell and runtime cannot drift.

## 6. Element search result should name its owner
`find()` returns `{ kind: 'element', id, label, urn }`; the shell parses the URN
(`ws/comp#P07`) to open the owning editor with `&sel=`. **Request:** add `component: ComponentId` (and
`workspace`) to element results.

## 7. Folder commands
Folders are edited through `updateWorkspace(id, { folders })`, so naming rules (Fabric rules, unique in
parent, ≤ 10 levels) and "delete only when empty" are enforced only by the shell.
**Request:** `createFolder / renameFolder / deleteFolder` (or `core.folder.*` commands) validated in the runtime.

## 8. Per-component history and version label
The editor header shows "v{type version} · changed {time}" because a component has no revision number,
and the Changes pane filters `snapshot.undo` by command target. **Request:** `history(limit, { component })`
and/or a per-component revision counter in `Component.state`.

## 9. Workspace delete → recycle bin (E02-F01-S01)
`deleteWorkspace` has no restore counterpart. **Request:** soft delete + `restoreWorkspace` /
`listDeletedWorkspaces`. Today the shell requires typing the workspace name to confirm.

## 10. Editor ribbon slot (SDK, low priority)
`EditorProps` has no ribbon slot; editors render `ds/Ribbon` themselves at the top of their body (the
demo editor does this). This works, but the host cannot place the ribbon consistently or collapse it to the
simplified ribbon (Ctrl F1) globally. **Option:** `ui.ribbon?: ComponentType<EditorProps>` or a
`setRibbon(groups)` callback in `EditorProps`. Until then: convention "first child of an editor = `<Ribbon>`".

## 11. Approvals count (R0 placeholder)
There is no approvals source yet. The rail badge shows the number of `to_verify` components as a stand-in.

---

# R1 – A kernel-plan

## R1-A1 – Geometry.Level 1.2: `solution` (= B's IR-B5)
The floor plan's `level` output carries the full storey `PlanSolution` (kernel/api.ts) in an additive optional
field `solution` (walls with layers/faces, openings, rooms, surfaces, dimensions, driven, problems). Please declare
it in the Geometry.Level 1.2 schema (B's contracts/r1.ts) and bump the floor plan's output contract to 1.2.
Room polygons in the contract fields keep the R0 vertex order for migrated rooms (start at the evidence polygon's
first vertex); the kernel order (N1 first, drawn clockwise) is in `solution.rooms[].corners`.

## R1-A2 – part loading: new parts and v1 → v2 migrations
Floor plan parts are now walls/2, openings/2, rooms/2 (migrate[1] functions, idempotent) plus a new
`annotations.yaml/1`. Nothing in store/runtime migrates parts on load yet (`loadParts` is used only by the
conformance kit). Please (a) run `loadParts`/`migratePart` when a component is opened and write the new PartRef
versions on the next save, and (b) treat a part declared by the type but missing on disk as `create()`'s default
(today `loadParts` reports "missing"). Workaround: the plugin migrates v1 parts in memory (plan-model.ts
`planParts`) and treats a missing annotations.yaml as empty; commands write only the parts they touch, in v2.

## R1-A3 – input port `levelDefs: LevelDefs@^1`
plan-model.ts already reads `inputs.levelDefs` (elevation/ceiling/slab override the plan's levels.yaml). The port
is not declared because no built-in type produces LevelDefs yet (catalog test). Add
`input('levelDefs', 'LevelDefs', '0..1', …, { policy: 'review' })` to the floor plan manifest and 'levelDefs' to
`INPUTS` in compute.ts once the model publishes LevelDefs.

## R1-A4 – commands.api.ts
`floorplan.upsertSlab/upsertRoof/upsertStair` are not implemented (tech lead decision: slabs/roofs/stairs belong
to the building model) – remove them from the frozen catalogue. The kernel still solves `PlanModel.slabs/roofs/
stairs` when given (baseline in kernel/extras.ts) so `assemble` can reuse it.

## R1-A5 – claims: `bind:` references in `source_id`
Bound claims use the existing `Claim.source_id` with the syntax `bind:<component>:<port>/<key>` (or `bind:<key>`),
resolved against connected Measurements on every compute (kernel/bind.ts, plan-model.ts). Unresolved binds are
problems (code `unresolved-bind`). No schema change needed; the mapping dialog (E05-F04-S02) should dispatch with
`claim: { status: 'measured', sourceId: 'bind:…' }`.

## R1-A6 – generated fixtures
`types/model/fixture-level.json`, `types/schedule/fixture-*.json`, `types/room/fixture-rooms.json` were regenerated
(`npx vite-node scripts/gen-fixtures.ts`) because the floor plan output changed. Re-run the script after merging B.

## R1-A7 – TypeLibrary contract (E31-F01-S03)
Opening types need nominal and structural sizes (issue U05). The floor plan's `typeLibrary()` (types/floorplan/
library.ts) emits `nominal`/`structural` as extra fields; please add them to TypeLibrary 1.1 (optional).


# R1 – C plan-editor

No frozen file was changed. Workarounds live in `types/floorplan/editor/` and `sdk/ui/`.

## C-01 – floor plan input port for the underlay (agent A, `types/floorplan/index.ts`)
E15-F04-S01 needs the underlay as an input of the floor plan. **Request:** add
`input('underlay', 'ScaledUnderlay', '0..n', { pl: 'Podkład', en: 'Underlay' }, { policy: 'live' })` (or the
underlay component's contract once agent D defines it). **Workaround:** the editor scans *all* inputs for an underlay-shaped
payload (`editor/overlays.ts` `underlayPages`): ScaledUnderlay@1 (`blob` + row-major Mat3 px→mm) or
`{ pages: [{ image | tileUrl | blob, transform (Mat3 | affine 6) | calibration { scale, origin, rotation }, width, height, opacity, vectors? }] }`.
A PDF blob cannot be drawn without pdf.js – agent D should expose a raster `image` (or tile URL) per page; `vectors`
(mm-calibrated polylines in px) feed Trace-mode snaps.

## C-02 – geometry on survey readings (agents B/D, `contracts/sources.ts` Measurements@1, additive 1.1)
E15-F04-S02 (cyan lines + amber Δ) and E15-F02-S03 ("from ⬡ Survey ↗") need readings tied to the plan.
**Request (additive):** `Reading.between?: [{ wall, side }, { wall, side }]` (face-to-face), or `a?/b?: [x, y]` mm, and
`Reading.param?: ParamPath` ('walls/P12.1/line'). Connector option `tolerance_mm` (default 5) for the Δ badge.
**Workaround:** the editor already reads these optional fields tolerantly; without them no overlay lines are drawn.

## C-03 – associative annotation dimensions (agent A, `commands.api.ts`)
E15-F03-S05 "dimensions are associative to faces": `floorplan.addAnnotation` has only `at/to` points.
**Request (additive):** `a?: FaceRef; b?: FaceRef` on `addAnnotation` (kind 'dimension'), stored in `annotations.yaml`
`{ annotations: [{ id, kind, at, to?, text?, a?, b? }] }` and returned to the editor (part or `PlanSolution.annotations`).
**Workaround:** the Dimension tool sends `{ kind: 'dimension', at, to }` with snapped face points; the editor reads
`annotations.yaml` tolerantly. Room tags and the live wall/opening dimensions are generated from element values.

## C-04 – PlanSolution additions (agent A, `kernel/api.ts`, additive)
- `SolvedOpening.swing?: 'L' | 'R' | 'none'` and `side?: -1 | 1` – today door swings are drawn on side +1 at the start.
- `PlanSolution.types?: WallType[]` – so the inspector lists the plan's own types. Today the editor offers presets
  (`editor/presets.ts`) and sends `floorplan.upsertWallType` once per session before the first `addWall` of a preset type.

## C-05 – command semantics the editor relies on (agent A – please confirm or tell the tech lead)
- `moveWall.delta` is measured along the wall normal n = (−dy, dx) of a→b, i.e. towards side +1 (legacy: + coordinate).
- `moveOpening.delta` / `setOpeningParam along` – legacy `along` is an absolute plan coordinate; the kernel's `from.along`
  is from the host start. Switch `LEGACY_ALONG` in `editor/plan.ts` to `false` at integration.
- `expression` travels in the claim (dispatch opts) for commands without an `expression` slot (moveWall, moveOpening,
  transform …); the editor strips it from those payloads.
- `addWall` with an explicit `id` (the editor generates W<n>) so "correct the last wall length" can `deleteElements` + `addWall`
  with the same id. A `setWallLength` / `setWallEnds` command would make that one undo step (additive request).
- `addOpening.id`, `addRoom.id` are sent explicitly for the same reason (typed follow-ups `setOpeningFromCorner`, `setRoom`).

## C-06 – solve hook for the editor (tech lead at integration)
`editor/fromLegacy.ts` `solvePlanView(parts, settings, ws, comp)` is the single place to swap in
`kernel.solvePlan(model, { preview })`; drag previews call it with locally applied commands (`legacyByType` in
`editor/Editor.tsx` – replace with the floor plan plugin's own `commands` list once A's `apply` exists).
`authoredParams(parts)` returns claim stacks for the inspector and must be re-pointed at the new parts.
`sdk/ui/length.ts parseLength` has the `Kernel.parseLength` signature/grammar (sums, products, parentheses, units,
Polish comma, spaces); use one implementation for both.

## C-07 – `openComponent` from the shell (agent F, EditorHost)
The level switcher, "edit at source" and the Δ badge use `EditorProps.openComponent`; EditorHost does not pass it yet.
**Workaround:** the editor navigates with `location.hash = '#/w/{ws}/c/{id}'` and `'#/w/{ws}/k/{connectorId}'` (ux.md §2.8).


# R1 – A kernel-plan

# R1 – F platform

No frozen file was edited. Everything below works today through local extension types in owned folders; the requests
are to freeze / integrate them.

## IR-F-01 – `EditorProps.frame` (editor template + tab lifecycle) – please freeze `sdk/frame.ts`
The shell passes `frame: EditorFrame` to every editor (read with `frameOf(props)`):
`restored` (view state cached at the last deactivation), `registerLifecycle({ canDeactivate, onDeactivate,
hasUncommittedToolState, commitToolState, discardToolState })` (E01-F01-S04), `setRibbon(tabs, homeGroups)` (type ribbon
tabs after Home/Insert/Analyze/View; also listed in the Ctrl K `>` palette), `setStatus(items)` (status bar),
`highlight: Urn[]` (IO-panel hover, E05-F04-S01), `readOnly` (past version ?at=), `focusMode`, `prefs: DisplayPrefs`
(units mm/cm/m display only, density, touch, keyboard – use `formatDisplayLength` / `parseDisplayLength`),
`beginInteraction()/endInteraction()` (drag preview coalesced to frames, full propagation on pointer-up, E06-F02-S05),
`dispatchGrouped(type, payload, group)` (continuous edit = one undo step), `notify(message, tone)`.
**Proposal:** `EditorProps.frame?: EditorFrame` (optional, so the conformance kit renders without it).
**Ask to C and E:** call `frame.registerLifecycle` (3D: return camera/selection from `onDeactivate`, restore from
`frame.restored`), contribute type tabs with `frame.setRibbon`, honour `frame.readOnly` and `frame.highlight`.
The shell also passes `stageFile` and `notify` (R0-IR-01) as extra props.

## IR-F-02 – phone Capture ⊕ hook – please freeze `sdk/capture.ts`
`plugin.ui.capture?: { label: Localized; order?: number; view: () => Promise<{ default: ComponentType<CaptureProps> }> }`.
Route `#/capture` (phone bottom nav ⊕) renders the first registered capture view; `CaptureProps` = workspace,
components of the type, `dispatch(component, type, payload, opts)`, `createComponent(name)`, `stageFile`, `done()`.
**Ask to D (survey):** provide `ui.capture` in `types/survey` (quick reading entry). Without any hook ⊕ opens New component.

## IR-F-03 – `MappingDialog` props (D owns `shell/mapping/`)
Mount point: `shell/editor/mappingSlot.tsx` → `registerMappingDialog(MappingDialog)` at integration (e.g. in
`shell/main.tsx`). Props (`MappingDialogProps`): `open, onClose, workspace, target, connector, targetPort, source?
{ component, name, port }, sourcePayload, locale, onSave(mapping | null)`; the IO panel turns `onSave` into
`runtime.updateConnector(target, id, { mapping })` (one undo step). A minimal built-in editor is used until registered.

## IR-F-04 – `CommandDef.fuzz` (optional generator)
`fuzz?: (parts, rng) => P[]` – candidate payloads for the 300-step fuzz (`sdk/fuzz.ts`); `defineCommand({ fuzz })`
already attaches it. Without it the harness jitters `examples`. Please freeze next to R0-IR-02 `examples`.

## IR-F-05 – `ProjectRuntime` additions (implemented in `runtime/runtime.ts` as `Runtime`; shell checks each)
`save(message, { name, auto, restoredFrom })`, `nameVersion(name)` (Ctrl S), `historyOf({ component, limit })`,
`versionDiff(version, component)`, `loadAt(version)` (read-only engine), `restoreFrom(version, component)`
(new core command `core.replaceDefinition`), `resolveConflict(id, 'mine' | 'theirs')`, `staleConnectors()`,
`planRefreshAll()` / `applyRefreshAll(plan)`, `beginInteraction/endInteraction`, `shadow(component)`, `lastImpact()`,
`verifyDependsOn()`, `exportWorkspaceZip()` / `importWorkspaceZip(file)`, `openSaved(id)`, `dispatchTo(from, …)`.
Snapshot additions: `saved` (undo entries already saved – undo survives autosave), `lastSaved`.
Semantics changes to note: **autosave** (shell, ~2.5 s idle) commits versions with trailers; `undo` is no longer
cleared by `save()`; drafts may carry `revert` patches (undo past a saved version).
Commit messages carry trailers `Myhouse-Author`, `-On-Behalf`, `-Version-Name`, `-Autosave`, `-Components`,
`-Impact` (JSON impact summary; `renderImpactMarkdown()` renders it for PR bodies, E06-F03-S04).

## IR-F-06 – `EditorProps.dispatch` opts `group`
Continuous edits should be one undo step without the frame: `dispatch(type, payload, { group })` → bus `group`.
Today: `frame.dispatchGrouped`.

## IR-F-07 – package.json / scripts (not owned)
- `"bench": "MYHOUSE_BENCH=1 vitest run src/engine/perf.test.ts"`, `"nightly": "MYHOUSE_NIGHTLY=1 vitest run src/migrate/nightly.test.ts"`.
- devDependencies `axe-core` (replace the dependency-free checks in `docs/dev/a11y/audit.mjs` with axe rules) and
  optionally `puppeteer-core` (CI installs it ad hoc in `/tmp/pt` today). Move `docs/dev/perf/*.mjs` to `app/scripts/` if preferred.
- `src/main.tsx` boot error ("Nie udało się uruchomić aplikacji") should follow the error copy (what, why, what to do;
  code in a details expander) – E36-F02-S05.

## IR-F-08 – contract adapters
`engine/adapters.ts` bridges MINOR versions (`bridge(produced, needed)`; built-in identity adapters 1.0→1.1 for
Geometry.Level, RoomSet, SurfaceSet, Table, Scene3D); a major mismatch is a hard error naming both versions (connector
broken; shown in the IO panel). **Ask to B (contracts):** when a minor adds a REQUIRED field, register a real upgrade
adapter in `BUILTIN_ADAPTERS` (or we move the registry next to `contracts/index.ts`).

## IR-F-09 – cell engine for plugins
`sdk/cells.ts` re-exports `engine/cells.ts` (Salsa-style memoised cells with recorded reads, early cutoff, lineage).
`kernel/` cannot import it (purity rule): if A wants it inside the kernel, move `engine/cells.ts` to `kernel/cells.ts`
(it has no imports) and re-export from engine/sdk.

# R1 – E model-3d

Frozen files were not edited. Each item says what the model editor does meanwhile (adapters live in
`app/src/types/model/scene/`).

## E-1 (B) Scene3D per-node owner, level and material ids
The editor reads, when present, `node.ownerComponent` (or `node.owner`, bare id or `ws/id`), `node.levelId` (or
`node.level`) and `node.materials[]` (first = display material) – see `scene/adapter.ts`. Without them it derives
owner + element from the pick URN `<ws>/<component>#<element>` and the level from the node's base height against the
Geometry.Level elevations. Please publish these fields additively (Scene3D@1.2) and add slab/roof/stair nodes with
`layer` = `structure` and pick URNs of the owning plan (`…/plan-l1#RF1`).

## E-2 (B) Saved views: `model.saveView` / `model.deleteView` + output port `views`
Proposal: model.yaml gains `views: SavedView[]` (schema in `scene/views.ts`: id, name,
camera {target, position (project metres), fovDeg}, section {min,max} | null, categories[], level | null, cutaway,
xray?). Commands `model.saveView { view: SavedView }` (upsert by id) and `model.deleteView { id }`; output port
`views` with contract `Views@1` (`{ views: SavedView[] }`, consumed by Sheets, Render, Decision board).
Meanwhile: the editor stores views in localStorage (`myhouse.model.views/<ws>/<component>`) and says so in the UI;
it switches to the commands automatically as soon as `model.yaml` has a `views` array.

## E-3 (B) Roof payload per edge
Slabs, roofs and stairs are owned by the building model (tech lead decision); the tools dispatch `model.putSlab /
putRoof / putStair / removeElement / setAutoSlabs`. `model.putRoof` takes one `pitchDeg` and one `overhang_mm`. The
inspector edits per edge (N/E/S/W: slope on/off, pitch, overhang) and refuses combinations the payload cannot express
(different pitches or overhangs per edge, two adjacent slopes only). Proposal (additive): `edges?: { side:
'N'|'E'|'S'|'W'; slope: boolean; pitchDeg: number; overhang_mm: number }[]` overriding `kind/pitchDeg/overhang_mm`.
Mapping code: `scene/roof.ts` (`roofPayload`, `toPutRoof`). Mono roofs: the editor assumes `ridgeAxis` 'x' = low eave on
S, 'y' = low eave on E – please confirm or add `lowSide`.

## E-4 (tech lead) Command catalogue reachable from other types
Types may not import `types/floorplan/commands.api.ts`, so the payloads the model editor sends are restated in
`scene/routing.ts` (`PlanCommands`). Proposal: move `FloorplanCommands` to `contracts/commands/floorplan.ts` (type-only)
so consumers import one source of truth.

## E-5 (F) `dispatchTo` / `openComponent` in EditorHost
The editor calls `props.dispatchTo(ownerComponentId, type, payload, { label, claim })` with a bare component id and
requires the owner to be a direct upstream source (connector) of the model. When `dispatchTo` is undefined every
in-place edit is shown disabled with the explanation (owner banner). `openComponent(owner, [urn])` backs the
"Otwórz rzut" link (hidden when undefined). Measured/ordered walls show the DecisionBar first and pass
`claimForIntent(choice)` as the claim.

## E-6 (resolved)
Slabs/roofs/stairs are read from the model's own `model.yaml` (no floor plan payload needed).

# R1 – D survey-underlay

Branch `r1/survey-underlay`. Owned: `types/survey/`, `types/underlay/`, `shell/mapping/`. No frozen file and no file of
another agent was edited; each item below says what works today and what needs the owner.

## D-01 (F, blocking CI) – allow `pdfjs-dist` in `sdk/boundaries.ts`
The mission adds `pdfjs-dist` (4.10, Apache-2.0) for the underlay. `sdk/boundaries.test.ts` fails with exactly these
lines until the allowlist knows it:
`types/underlay/render/{pdf-core.ts,pdf.worker.ts,render.test.ts}: 'pdfjs-dist…' is not in the shared-library allowlist`.
**Change:** `SHARED_LIBS = [..., 'pdfjs-dist']` (or a per-type map `{ underlay: ['pdfjs-dist'] }`). pdf.js runs only inside
the underlay's Web Worker chunk (`assets/pdf.worker-*.js`, 1.7 MB, loaded when a page is shown).
(If C's plan editor should draw underlay tiles too, see D-09: then move `types/underlay/render/` to `sdk/render/`.)

## D-02 (F, blocking CI) – `sdk/catalog.test.ts`: underlay is no longer planned
`registry > ported types are usable, placeholders are planned` lists `'underlay'` in `PLANNED`. Move it to `READY`.

## D-03 (tech lead + F) – Capture route `#/capture` (E13-F02-S01)
The survey plugin exports the phone Capture flow as an extra UI entry (not yet in the frozen `ComponentTypePlugin`):
```ts
// sdk/plugin.ts (frozen – tech lead): ui: { editor; card?; capture?: () => Promise<{ default: ComponentType<CaptureProps> }> }
// CaptureProps: types/survey/capture/api.ts
//   { runtime: ProjectRuntime; registry?; locale; initial?: { ws?, survey?, room? }; onClose?(); onReview?({ target, connectorId }); storage?; author? }
```
**Shell (F):** route `{ page: 'capture'; ws?; survey?; room? }` ⇄ `#/capture?ws=&survey=&room=`; bottom-nav ⊕ and the
desktop "Pomiar ⊕" open it; render full screen without rail:
```tsx
const p = registry.list().find(x => (x.ui as { capture?: unknown }).capture);   // myhouse.survey
const { default: Capture } = await (p!.ui as { capture: () => Promise<CaptureModule> }).capture();
<Capture runtime={runtime} registry={registry} locale={locale} initial={{ ws, survey, room }}
  onClose={() => history.back()} onReview={({ target, connectorId }) => navigate(`#/w/${ws}/k/${target}/${connectorId}`)} />
```
Drafts live in `localStorage` (`myhouse.capture.v1.<ws>.<survey>`) until "Zapisz w inwentaryzacji" → one
`survey.captureBatch` changeset. Offline banner from `navigator.onLine`.

## D-04 (F) – mount the mapping dialog (E05-F04-S02)
`import { MappingDialog } from '../mapping'` (`shell/mapping/index.ts`):
`<MappingDialog runtime registry locale target={consumerComponentId} connectorId onClose onApplied? />`.
Route: `#/w/{ws}/k/{component}/{connectorId}` (ux.md has only `{connectorId}`, which is unique per consumer only).
Open it from: IOPanel row ⋯ "Edytuj mapowanie", the canvas wire, right after a `Measurements → floorplan` connect
(first connection), and from Capture's "Przejrzyj Δ". Apply = **one** `runtime.transact` (core.updateConnector with
`mapping` + `options {tolerance_mm, rule, conflicts?}` and the floor plan commands), then `runtime.refresh(target, connectorId)`.
Pure parts are testable without a DOM: `shell/mapping/prepare.ts` (`prepareMapping(snapshot, target, connectorId, state)`).

## D-05 (F, optional) – `EditorProps.outputOf(component, port)` (read-only)
The survey sketch (E13-F01-S05) draws readings over the plan that *consumes* the survey (no connector the other way – it
would be a cycle). The editor reads `(props as { outputOf? }).outputOf?.(planId, 'level')`; without it the sketch is a
free sketch. Please pass `outputOf: (id, port) => snapshot.outputs[id]?.[port]` from EditorHost.

## D-06 (F) – CSP (E37-F02-S02)
`app/index.html` has no inline script (good). Add the policy for production builds only (Vite dev injects an inline
React-refresh preamble), e.g. in `vite.config.ts`:
```ts
const CSP = "default-src 'self'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self' blob: data:; object-src 'none'; base-uri 'self'; form-action 'self'";
plugins: [react(), { name: 'csp', apply: 'build', transformIndexHtml: html =>
  html.replace('<head>', `<head>\n  <meta http-equiv="Content-Security-Policy" content="${CSP}" />`) }]
```
plus the header form (adds `frame-ancestors 'none'`, which a meta tag cannot carry) in the Pages/Worker `_headers`.
`style-src 'unsafe-inline'` is needed for React `style={}` attributes. pdf.js is configured for this policy
(`isEvalSupported:false`, `disableFontFace:true`, no scripting/XFA, runs in a module worker); uploads are sniffed by magic
bytes (`types/underlay/render/sniff.ts`) – SVG/HTML are never rendered; tests include hostile PDF/SVG/HTML fixtures.

## D-07 (B) – Measurements@1.1 (additive)
Reading fields published today (zod strips them on parse, validation passes): `method: 'laser'|'tape'|'drawing'|'lidar'`,
`by`, `at` (ISO), `device`, `room`, `target: { element, quantity: 'length'|'thickness'|'width'|'offset'|'sill'|'head'|'height'|'diagonal'|'other', from?, to? }`,
`segmentOf`. Payload `spec: { id, evidence?, note? }` (already in 1.0) is now filled. Local superset: `types/survey/model.ts`.

## D-08 (B) – ScaledUnderlay@1.1 (additive) + `collection: 'pages'`, `key: keyBy('id')`
Top level stays the first page (1.0 consumers unchanged). Added: `id, name, kind: 'pdf'|'image', size, rotationDeg, locked,
calibrated, scale { mmPerPx, measured?, declared?, deviationPct? }, residualPct?, rotationResidualDeg?,
provenance { status:'project', source_status:'drawing', source_id:'<ws>/<comp>#<page>', source{kind,page,scale,file}, note, label{pl,en} },
pages: [<same record per page>]`. With `collection: 'pages'` an element filter `{ kind:'elements', urns:['<ws>/<comp>#p2'] }`
on a connector selects one page – "each page independently connectable" (E14-F01-S05) without dynamic ports.
`transform` is row-major px→mm; px = PDF points at scale 1 (images: pixels), origin top-left, y down.

## D-09 (C, + tech lead) – plan editor consumes the underlay as a locked layer
Use `payload.pages[0] ?? payload`: draw tiles of `blob`/`page` with `transform` (px→mm, includes rotation and the
anchor), clip to `crop` (px), `opacity`, locked unless the underlay page is unlocked. Tiles come from the underlay's
`TileClient` (`tileClient().tile({ key: blob, url: blobUrl(blob), kind, page }, z, tx, ty)`, z = `levelFor(screenPxPerPagePx, dpr)`,
tile px rect `[tx·512/2^z, ty·512/2^z, …]`). Types may not import each other, so please let the tech lead move
`types/underlay/render/` (client, tiles, protocol, pdf.worker, pdf-core, sniff) to `sdk/render/` – no code change needed.
Traced elements: claim `{ status: 'project', sourceId: provenance.source_id, note: provenance.note }` and element
provenance `{ status:'project', source_status:'drawing', source_id, source, note }` → inspector ◐ "z rysunku (PDF s.7, skala 1:98,7)".

## D-10 (A) – floor plan: bound claims and the R1 commands the mapping emits
Mapping Apply emits (frozen catalogue): `addDimension` (id `M.<survey>.<key>`, faces of the walls at both ends of the
room side, `face` from the reading datum: finished→`finish`, core→`core`), `setDimension` on re-apply, `setOpeningFromCorner`
(`corner: '<room>.N<k>'`), `setRoom { clearHeight }`, `setThickness` (every segment of a wall group), `setOpeningParam`.
Every command carries `claim { status, intent:'correction' (measured), expression, sourceId: '<survey>:measurements/<key>' }`.
Please (1) implement them (`shell/mapping/replay.test.ts` "full replay" auto-enables when they exist), and (2) resolve
claims whose `source_id` is `<survey>:measurements/<key>` against the connected Measurements on refresh (D5 bound claims),
so a later corrected reading flows without re-running the dialog.
**Convention used for S/N:** sides clockwise as drawn (y down), S1 = side with the room's entrance door, N(k) = start of
S(k) (kernel `RoomTag.s1`). Readers in `types/survey/plan.ts` / `shell/mapping/plan.ts` prefer explicit `rooms[].corners`.

## D-11 (A/B) – Geometry.Level 1.2: `rooms[].corners [{ name, at }]` and `rooms[].sides [{ name, face: FaceRef, length }]`
From `SolvedRoom.corners` / `SolvedSurface.face`, so Capture and the mapping stop re-deriving sides from rects.

## D-12 (documents owner) – PDF page inventory
`types/documents/pdf.ts` returns no pages for PDFs with compressed object streams (all real architect PDFs tried).
Workaround: the underlay also accepts the Documents `files` (FileSet) port and reads page count/size with pdf.js in its
worker when a page is added. Better: Documents lists pages with pdf.js (same worker) so `PdfPageSet` is complete.

## D-13 (F) – survey part stays `readings.yaml/2`
New reading fields are optional; bumping the part version would break `sdk/catalog.test.ts` (it pins `readings.yaml/2`).
An older app build would drop the new fields on save – acceptable only while all clients run R1.

## R1-A7 – TypeLibrary contract (E31-F01-S03)
Opening types need nominal and structural sizes (issue U05). The floor plan's `typeLibrary()` (types/floorplan/
library.ts) emits `nominal`/`structural` as extra fields; please add them to TypeLibrary 1.1 (optional).

## C-08 – after the A merge (status)
The editor now runs on `solveParts` (kernel); `fromLegacy.ts` keeps only part readers. Previews apply any catalogue
command locally (`commands.ts` apply) and solve with `{ preview: true }`. Conventions adopted from A: wall side +1 =
+y/+x for axis walls (kernel `normalOf`), opening `along` from the host start; `moveOpening.delta` sign follows the
stored rule (corner offset away from the corner, migrated 'world' datum along the plan axis) – `openingDeltaSign`.
`sdk/ui/length.ts` re-exports `kernel/length.ts parseLength` (one parser). C-01, C-02, C-03, C-04 (swing/side and
types in PlanSolution) and C-07 remain open; C-05/C-06 are resolved.

## E-7 (F) Merge editor ribbon tabs into the common tabs by id
The model editor sends `frame.setRibbon` tabs with ids `insert`, `view`, `analyze` (labels "Model", "Widok 3D",
"Analiza 3D") plus Home groups (Układ, Elementy modelu). EditorHost shows them as extra tabs after the common ones.
Proposal: when an editor tab id equals a common tab id, append its groups to that common tab (label ignored), so the
model groups appear under Wstaw / Widok / Analiza with no editor change.

## C-09 – polish round (status)
- C-04 done: `SolvedOpening.swing? / side? / label?` added additively (kernel/api.ts, kernel/openings.ts – tech lead
  approved); door swings drawn from them (swing 'L' = hinge at the gap start u0, 'R' = at u1; leaf on `side`, default +1).
- Editor frame (IR-F-01): tool groups go to Home via `frame.setRibbon(tabs, home)`; Annotate → tab id 'insert',
  selection filter → 'analyze', view/snap/levels → 'view' (merged by EditorHost). Status texts via `frame.setStatus`;
  `frame.highlight` drawn amber dashed; `frame.readOnly` blocks tools/dispatch; lifecycle registered (view restored).
- Shell (F): on a phone in landscape (844×390) the shell chrome (header, tabs, ribbon, status) leaves ~150 px for the
  canvas and the page scrolls; the editor fits the plan into the visible part only. Suggest the phone layout (or a
  compact ribbon) whenever height < 520 px.

---

# R2 – F platform

## R2-F-01 – Component options A/B/C: `sdk/options.ts` (for agent A, cladding – adopt at integration)
E08-F03-S01 is a generic SDK helper; nothing in core/, engine or the bus changes.

```ts
import { withOptions, optionViews, activeOptionId } from '../../sdk';
export default withOptions(claddingPlugin, { parts: ['layout.yaml'] /* the parts that differ per option */ });
```
What the wrapper adds:
- part `options.yaml/1` `{ list: [{ id: 'A', name: 'A', note?, parts? }] }`. **Swap layout:** the type's ordinary
  parts always hold the ACTIVE option, so existing commands and the editor keep working unchanged; inactive options
  keep their own copy of the optioned parts in `list[i].parts`. Active id = component setting `option`
  (`activeOptionId(parts, settings)` falls back to the first option).
- commands `<ns>.option.duplicate {from?, id?, name?, activate?}`, `.rename {id, name, note?}`, `.delete {id}`,
  `.activate {id}` (`<ns>` = last segment of the type id, e.g. `cladding.option.*`); each is one undo step, carries
  fuzz generators, the last option cannot be deleted, at most 8 options.
- output `variants: VariantSet@1.0.0` computed by the engine over ALL options at once: per option `measures` = the
  type's `MeasureDef`s evaluated on that option's parts (or `spec.measures(view, ctx, inputs)`), `summary` (or
  `spec.summary`). Every other output keeps computing the active option, so downstream follows a switch.
- Outputs that must carry all options (FinishLayout has `finishes[].option` and `options[]`) use
  `optionViews(parts, ctx.settings, ['layout.yaml'])` → `[{ id, name, active, parts }]` and compute each view.
- The editor host shows an option switcher (radiogroup A | B | C, menu: duplicate, rename, compare, delete) for any
  wrapped type – the cladding editor needs no option UI of its own (it may still offer one).
- Components created before the type adopted options: `ensureOptionsPart(parts)`; readers are tolerant (missing part = A only).

Requests:
- **(B, contracts, additive VariantSet 1.1):** `options[].active?: boolean` and `options[].name?` – today the active
  flag is only derivable from the owner's settings; the compare view and decision board would like it in the payload.
- **(A):** wrap the cladding plugin as above, declare `MeasureDef`s (area m², pieces, cuts, boxes, waste %) so the
  VariantSet carries them, and emit FinishLayout `options[]` from `optionViews`.

## R2-F-02 – Field mapping on connectors (E04-F02-S07) – info for all consumers
`Connector.mapping` (already in core/model) now has a meaning for connectors whose source contract differs from the
input's: `{ <target record field>: <source column id> | '=<constant>' }`. A `Table` output may be connected to any
input whose contract has a record collection (Quantities.lines, Budget.lines, …); other collection contracts need an
explicit mapping. Unmapped fields are auto-matched by name/synonym (Nazwa→item, Ilość→qty, J.m.→unit, Zapas→waste);
`id ← row id`, arrays ← `[]`, `status ← row status | 'assumed'`, `derivation ← "<source> wiersz <id> (…)"`. Values are
coerced (comma decimals, `10%` → 0.1, unit aliases m²/szt./mb). Unmapped required fields block the consumer's
outputs with "Mapowanie pól wejścia „…”: brak przypisania dla wymaganych pól: …" (problem id
`<component>:mapping:<connector>`). Code: `engine/fieldmap.ts`; UI: `shell/editor/FieldMappingDialog.tsx` (opened
from Inputs & outputs → Edit mapping…, and right after connecting a mapped source). No interface change requested.
- **(B, optional):** a CSV/XLSX import that publishes `Table@1.1` (e.g. in documents or library) makes this usable
  without a costs-specific importer.

## R2-F-03 – Underlay vector segments for Trace (agent B, `types/underlay/`, additive)
The floor plan reads `pages[].vectors: { a: [x, y], b: [x, y] }[]` in **mm, plan frame** (already transformed – not
px) from the underlay output (`ScaledUnderlay` page list). The editor merges collinear strokes (`editor/trace.ts`),
offers them as Trace snaps and a "Ściana z podkładu" tool (click/Enter: one face → wall on the location line; two
parallel faces 60–600 mm apart → wall on the axis, thickness reported). Older px polylines (`vectors: Pt[][]`)
keep working. Please declare the field additively (ScaledUnderlay 1.x) and cap it (e.g. ≤ 50 000 segments/page,
strokes shorter than 20 mm dropped) – the merge handles 20 k strokes in ~100 ms.

## R2-F-04 – "Why is this value what it is?" from any editor (E06-F02-S10) – for schedule/costs/room/cladding owners
EditorHost now passes two host extras (sdk/host.ts `EditorHostExtras`, read with `hostExtras(props)`):
- `explain(urn, field?)` opens the chain dialog (engine/why.ts: record → URN references / expression identifiers /
  same element upstream → … → survey reading with its spec as source). Put `<WhyButton explain={hostExtras(props).explain}
  urn="ws/comp#R07.S2" field="netArea_m2" />` (sdk/ui) next to numbers in schedule cells, cost lines and inspectors.
  Records are found by their contract key, so payload records need a stable key and, ideally, `scope`/`source` URNs or an
  `expression`/`derivation` naming upstream record keys.
- `outputOf(component, port)` – read-only output of any component (R1 D-05, done).
Request (tech lead): freeze both in `EditorProps` (optional).

## R2-F-05 – Object Explorer drop payload (E01-F01-S06) – for agent C (sheets)
Dragging a component from the explorer (Ctrl Shift E) sets `dataTransfer` type `application/x-myhouse-component` with
JSON `{ ws, id, type, name }` (`shell/explorerHost.ts COMPONENT_MIME`). The connections canvas shows/selects the node.
**Request (C):** the sheet editor accepts this drop and adds the component's view (Drawing2D output) to the sheet.

## R2-F-06 – `floorplan.addAnnotation` a?/b? (R1 C-03, done in F's types/floorplan) – catalogue freeze
Dimension annotations may carry `a?/b?: { wall, side, face? }`; the stored points follow the faces when walls move
(editor/display.ts `followFace`), the Dimension tool binds ends snapped onto faces. `commands.api.ts` is frozen, so the
command type extends it locally – **request (tech lead):** add `a?: FaceRef; b?: FaceRef` to the catalogue entry.

## R2-F-07 – engine / runtime additions (F-owned, additive; please merge into core/ at integration)
- `EngineEx.setExternals(provider)` + `ExternalProvider` (engine/engine.ts): cross-workspace sources (E04-F03-S01).
- `EngineResultEx.timings[] / totalMs` (per port ms, memo hit, logs) – dev panel (E38-F03-S04).
- `Runtime.engineJobs()`, `externalConsumers(id)`, `externalUpdates()`, `externalComponents()`, `reloadExternal(ws)`.
- Field mapping in the engine (R2-F-02) and part upgrades on load (`sdk/parts.ts upgradeParts`, R1-A2 done: older part
  versions migrate, parts a type added later come from `create()`, PartRefs updated, written at the next save).
- `EditorParams` gains `compare`, `split`, `details`; the connections route gains `canvas` (router.ts).

## R2-F-08 – status of R1 items addressed to F
- A2 part migrations on load – **done** (R2-F-07). A3 `levelDefs` input on the floor plan – **not done**: the model's
  `levelDefs` output depends on its `levels` input (the plans), so plan ← model.levelDefs is a port cycle. Needs the
  model (E/B) to publish LevelDefs from its own parts only; then add the port (one line in floorplan/index.ts + INPUTS).
- C-03 – **done** (R2-F-06). D-05 – **done** (R2-F-04). C-09 landscape phone – **done** (phone layout when
  height < 520 px and width < 1024 px).

## R2-F-09 – shell bundle budget (tech lead, all agents)
After lazy-loading every R2 shell view the shell is at **299.9 KB gz of the 300 KB budget** (docs/dev/perf/bundle-size.mjs).
js-yaml (~104 KB raw) and the floor plan/schedule/survey/model command modules sit in the entry chunk because the
runtime registry imports the plugins eagerly; any further growth trips the bench job. Suggest: register plugins with
lazy `commands`/`outputs` or move YAML parsing to a lazily imported store module.
