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

# R2 – A tiles

## A2-01 (F) – `sdk/catalog.test.ts`: cladding is no longer planned
`types/cladding` is a real plugin now (maturity `basic`). Please move `'cladding'` from `PLANNED` to `READY` in
`sdk/catalog.test.ts` – it is the only failing test in the r2/tiles clone ("ported types are usable, placeholders are
planned"). The input ports it declares (SurfaceSet, ProductRef, PatternLibrary, ServicePointSet, PlacementSet) all have
built-in producers, so "every input of a non-planned type has a built-in producer" stays green.

## A2-02 (tech lead / E) – FinishLayout@1 producer notes (no change to the frozen schema)
- `pieces[].outline` is the clipped tile CELL (tile + half a joint on each side, legacy convention) so pieces sum to the
  net area; the visible tile is the cell shrunk by `joint.width_mm / 2`. A piece with an inner cut-out (socket box in
  the middle of a tile) is a weakly simple "keyhole" ring (holes bridged; shoelace area is exact).
- A cell split into separate parts (a tile straddling a narrow pier) is published as `r3c7`, `r3c7~2`, … with
  `cut.reuseOf: 'r3c7'` on the further parts (one tile); offcut reuse across the room also sets `cut.reuseOf`.
- `cut.minDim_mm` is the NET cut size (what the tiler cuts, joint excluded) along the cut axes.
- `finishes` carry ALL options; `options[].active` marks the active one (measures and Quantities use it).
- The Scene3D output of the old placeholder is dropped: the 3D model (E) renders tiles from FinishLayout
  (one mesh per surface, `seed` per piece, `joint.color`).
Additive wishes for FinishLayout 1.1 (optional): `pieces[].label` ('C1'…, today in the cut-list Table only),
`pieces[].cutSize_mm: [a, b]` (net cut size in the tile frame), `bands[].orientation`, `bands[].anchor`.

## A2-03 (B) – PatternLibrary 1.1 and ProductRef 1.1 (additive)
- PatternLibrary: `unit?: { a, b, tiles: { at, rot }[] }` (custom repeat unit; lengths as `n` mm or `[cL, cW]`
  multiples of the tile pitch – format in `kernel/tiles/patterns.ts` `CustomUnit`) and `wastePct?`. Until then custom
  patterns stay local to the cladding component (`cladding.addPattern`).
- ProductRef: `product.kind?: 'tile' | 'board' | 'panel' | 'paint' | 'plaster' | 'skirting'`, `product.color?` (swatch)
  and `coverage?` (paint m²/l per coat, plaster kg/m²). Today cladding infers `tile` when `actual_mm` is present,
  `paint` otherwise.

## A2-04 (F) – review policy: accept from the editor (E19-F03-S03)
The editor shows the layout consequence of changed surfaces (shadow layouts with the previously accepted geometry →
changed cuts per surface, ghost on the drawing). The accepted geometry is a snapshot in the component's own part
(`cladding.acceptSurfaces`), because the editor cannot read the accepted payload nor write `connector.accepted`.
Request: `EditorProps.acceptInput?(connectorId)` (runtime.refresh of a review connector) and/or
`EditorProps.acceptedInputs?: ResolvedInputs`, so "Akceptuj zmianę" writes `connector.accepted` and the snapshot goes away.

## A2-05 (F) – options A/B/C (E08-F03-S01) adoption point
Local, small API in `types/cladding` (part `options.yaml`: `{ active, options: [{ id, name, note?, finishes }] }`,
commands `cladding.duplicateOption / setActiveOption / renameOption / removeOption`, `nextOptionId`). When the generic
option helper lands in `sdk/`, cladding can map onto it 1:1 (options part + active setting). "Send to decision board"
(E19-F02-S06) needs a platform action to create/connect a Decision component from an editor (`EditorProps.createConnected?`);
until then the VariantSet output `options` is connected by hand.

## A2-06 (tech lead) – tile engine in a worker (E19-F01-S01 NFR)
`kernel/tiles` is pure and deterministic; it runs inside the engine's compute (in-thread today: 10 m² wall < 20 ms, a
bathroom < 150 ms, 5k tiles < 1 s). Moving cladding compute to the worker executor needs no change in the plugin.

## A2-07 (tech lead) – legacy parity script is local only
`app/scripts/tiles-parity.ts <legacy-checkout>` (runs tile_layout.py next to kernel/tiles on every surface, plan group
and option, plus a pattern × orientation sweep) is kept out of the repository on purpose (local exit criterion).

---

# R2 – C drawings

## R2-C1 (F) – `sdk/catalog.test.ts`: `section` and `sheet` are no longer placeholders
`myhouse.section` and `myhouse.sheet` are real (maturity `basic`). Please remove `'section'` and `'sheet'` from the
`PLANNED` list in `app/src/sdk/catalog.test.ts` (and add them to `READY` if you keep that list). This is the only red
test on `r2/drawings` together with the next one (owned by F, not edited).
Also `app/src/migrate/integration.test.ts:35` expects the room sheet's outputs to be `['room']`; the room sheet now
publishes `['room', 'view', 'unfolding']` (E18-F01-S03/S04) – please update the expectation.

## R2-C2 (B, contracts) – `Drawing2D@1.1` (additive presentation keys)
Room sheets, sections, elevations and sheets need paper-space annotation. Today the keys travel as unknown keys
(the engine validates with a non-strict object and keeps the payload as computed). Please declare them optionally on
items (all optional, so every 1.0 payload stays valid):
`pen?: 'cut'|'outline'|'beyond'|'thin'|'dim'|'hidden'|'axis'|'tile'|'frame'|'highlight'|'cloud'`, `size?: number`
(text height, PAPER mm), `anchor?: 'start'|'middle'|'end'`, `baseline?: 'top'|'middle'|'bottom'`, `rot?: number`
(deg CCW on paper), `bold?: boolean`, `hatch?: string` (sdk/drawing/hatch.ts ids), `holes?: Pt2[][]`, `offset?: number`
(dimension line offset, paper mm), `r?: number`, `paperR?: boolean`, `a0?/a1?: number` (arc), `cat?: string`
(view-template category). Payload level: `title?`, `yUp?: boolean`, `scale?: number`, `bounds?: [n,n,n,n]`,
`datum?: string`, `assumed?: { urn, label, status }[]` (pre-flight, E28-F01-S06). Shape reference:
`app/src/sdk/drawing/types.ts` (`DItem`, `Drawing`).

## R2-C3 (F, shell) – host extras for the drawing editors
Optional extras next to `EditorProps` (the editors degrade gracefully without them):
- `transact(label: string, commands: { type, target, payload, label? }[]): string` – apply several commands as ONE
  changeset (runtime `transact` exists). Used by the room sheet's "Sheets for all rooms…" (E18-F01-S02: one
  changeset creating N room sheets with element-filtered connectors; planner: `types/room/bulk.ts`). Workspace-scope
  commands (`core.createComponent`) must be allowed in it.
- `sourcePayload(connectorId: string): unknown` – the UNFILTERED source output of a connector (the room list behind
  the room sheet's element filter). Without it the planner only sees the filtered room.
- (already passed) `stageFile` – the sheet editor stores the issued PDF with it and records `{ blob, sha256, pages }`
  in the revision.

## R2-C4 (F, engine/runtime) – pinned sheets
The sheet set records what it showed at issue (per-connector content digests + per-surface cut signatures, part
`sheets.yaml` → `revisions[]`) and compares on every compute, so a 10 mm change flags the set stale in the same
propagation (test: `types/sheet/sheet.test.ts`). Its input ports default to `review` because a `pinned` default makes
`core.connect` fail (`checkConnect` requires a pin hash the shell does not have at connect time). Proposal: when a
connector is created on a port whose `defaultPolicy` is `pinned`, the runtime pins it to the current input hash
(`runtime.pin`) in the same changeset. The engine's pinned payload is cache-only (lost on reload); the issued PDF blob is
the durable frozen artefact.

## R2-C5 (B, contracts) – `PdfDocument` for drafts
`sheet.pdf` publishes `PdfDocument@1` with the issued revision's blob, or `blob: 'draft/<component>.pdf'`,
`revision: 'draft'` before the first issue (compute cannot write blobs). Extras: `sheets[]`, `stale[]`, `preflight[]`.
Consider an optional `draft?: boolean` and the review extras in a `PdfDocument@1.1`.

## R2-C6 (F/model owner) – `Geometry.Building` slabs and gable walls
The model's `building` output strips `solution` and publishes `slabs: []` per level, and gable walls are not modelled, so
sections derive slabs from `level.slab_mm` across the outer wall bbox and elevations draw the roof silhouette as the
gable. Publishing the solved slabs (and gable triangles, wall layers) would make the poché exact.

## R2 – D interiors

Types furnishing, lighting, plumbing, kitchen, bathroom are now real (`maturity: 'basic'`). They share an
"interiors kit" (`kit.ts`, `kitview.tsx`, `fixture-house.ts`) copied verbatim into each folder (types never import
each other; `furnishing/kit.test.ts` fails when a copy drifts). Producers emit the additive fields below today as
extra keys (valid under the registered 1.x schemas); please declare them so consumers can rely on them.

### D-R2-01 (B) ProductRef 1.1 – optional furniture fields
`product.category` ('sanitary'|'kitchen'|'storage'|'bed'|'seating'|'table'|'appliance'|'decor'|'other'), `supplier`,
`dims_mm {w,d,h}`, `mount 'floor'|'wall'`, `mountHeight_mm`, `clearance_mm {front, side?}`, `services [{kind, h, dx?}]`
(kind as ServicePointSet), `watts` (lighting load). Read by `furnishing/model.ts catalogFromProduct` (falls back to
`actual_mm`/name heuristics) – catalogue filters category / supplier / price / dimensions use them.

### D-R2-02 (B) PlacementSet 1.1 – optional fields
`id`, `label`, `category`, `mount`, `size_mm {w,d,h}`, `footprint Pt2[]` (plan polygon, mm), `host {surface, u_mm,
from: 'start'|'end', gap_mm}` (offset stored in the surface frame – E20-F01-S02), `services string[]`.
Producers: furnishing.placements, kitchen.placements. Consumers: lighting, plumbing, bathroom, model (E), costs.

### D-R2-03 (B) ServicePointSet 1.1 – optional fields
`id`, `subtype` (light|wall_light|socket|switch|data|tv / cold|hot|drain|wc|shower|riser), `label`, `u_mm` + `corner`
(offset along `surface` from the named corner – what unfoldings and tile cut analysis need), `count`, `dn`,
`controls Urn[]` (switch → lights), and for service requests: `request: true`, `for` (placement URN),
`resolves` (on the real point: URN of the request it fulfils). Requests: furnishing.requests / kitchen.requests
(status `to_verify`); lighting/plumbing `points` carry `resolves`.

### D-R2-04 (B, E) Scene3D 1.3 – node `product?: Urn`
Furniture nodes (furnishing.scene, kitchen.scene: layer `furniture`, extrusion of the footprint, `pick` = placement URN,
`owner`, `level`) carry `product` so the model viewer can swap in the product GLB (E: "furniture GLB in the model").

### D-R2-05 (F) Templates contributed by types + `transact` for editors
`types/bathroom/index.ts` exports `templates = [{ id: 'bathroom-fit-out', title, lead, plan(state, opts, registry) }]`
and sets it on the plugin object (`plugin.templates`). `plan` = `planBathroomFitOut` (template.ts): Room sheet (reused
when one already covers the room – element filter or room.yaml), Cladding, Furniture, Plumbing, Lighting and the
Bathroom façade, created by type id and wired, returned as commands for `runtime.transact` (one undo step), with
`focus` = the façade. opts: `{ room, roomUrn?, rooms: {component, port}, level?, surfaces?, surfaceUrns?, products? }`.
Please list type templates in "Start from" / Create → Templates (pick the room from the selection) and open
`focus`. Also expose `transact(label, cmds)` to editors (EditorHostExtras) – the façade offers "Utwórz zestaw" when
members are missing and uses it when present (degrades to a hint otherwise).

### D-R2-06 (A) cladding command names used by the bathroom façade
The façade (E21-F01-S02) dispatchTo()s the cladding component with `cladding.assignProduct { surface, product }`
(surface = 'R07.S2' / 'R07.F', product = Library URN) and reserves `cladding.setOrigin { surface, x, y }`. Names live
in `types/bathroom/model.ts CMD.cladding` – please confirm or send yours and the tech lead (or I) will align.

### D-R2-07 (F) `sdk/catalog.test.ts` – five types left 'planned'
Move furnishing, kitchen, bathroom, lighting, plumbing from PLANNED to READY (they are `basic`). This is the only
failing test on this branch.

### D-R2-08 (C) Drawing2D outputs for sheets + conventions
Outputs: `furnishing.view` (furniture plan, clearance zones hatched when violated), `lighting.plan` (electrical plan,
PN-EN 60617-style symbols, dashed switching, hollow "?" requests, generated legend on layer `legend`),
`plumbing.sheet` (plumber's sheet: plan + one elevation per wall, dimensions from the named corner on the finished
face and heights from the finished floor), `kitchen.elevation` (front elevation, ceiling line, red units),
`bathroom.view`. Conventions: circle = [centre, point on circle], arc = [centre, start, end], dimension = [from, to]
+ text, text = [anchor]. Please render these in the sheet type and draw ServicePointSet points (surface + u_mm +
height_mm) on wall unfoldings.

### D-R2-09 (F) sdk/ui Viewport: clicks on child elements
`Viewport` captures the pointer on the svg, so `onClick` of child elements never fires (the click retargets to the
svg). The interiors editors work around it with `document.elementFromPoint` on pointer-up (`[data-req]`). Suggest
the Viewport forward a click on a `[data-id]`/`[data-click]` element (or call `onSelect` for any data attribute).

### D-R2-10 (tech lead) `app/scripts/import-legacy-furnishing.ts`
New script (E20-F01-S06, assigned in the task although scripts/ is not in D's folders). Reads the private legacy tree
given as argument, writes `{ "furnishing.yaml": FurnishingPart, report }` OUTSIDE the repo (refuses paths inside).

# R2 – E model-render

Branch `r2/model-render`. Owned: `types/model/`, `types/render/`. No frozen file and no other agent's file was edited
(this section is the only edit outside the owned folders). Each item says what works meanwhile.

## E-R1 (tech lead / F) – Render becomes a real type
`types/render/plugin.ts` is the real R2 plugin (maturity `preview`, parts `render.yaml` + the planned `notes.yaml`,
commands `render.putShot/removeShot/setImage/publish/setNotes`, output `image` Image@1). `sdk/catalog.test.ts` pins
`render` in PLANNED, so `types/render/index.ts` still exports the planned placeholder unless the browser opts in
(`localStorage['myhouse.dev.render'] = '1'`). At integration: move `render` to READY in catalog.test.ts and set
`REAL = true` in `types/render/index.ts` (one line). The real plugin passes the conformance kit and the 300-step fuzz in
`types/render/render.test.ts` (fuzz with `computeMustSucceed: false`: after the last image is removed the `image` port
reports "Brak obrazu…" instead of publishing a placeholder – please confirm this is the wanted engine behaviour).

## E-R2 (B) – Scene3D@1.3 (additive; today the model publishes these fields on a 1.2 payload, zod strips nothing it needs)
- node: `option?: { group, id }` (option membership, group = the FinishLayout connector id), `model?: string` (product GLB
  blob path), `size?: [w, d, h]` (m), layer `'furniture'`;
- `polygon` geometry: `pieces?: { o: Pt2[] (local m), s: int seed, r: rotationDeg }[]` – clipped tiles of one band;
- material: `kind?` (tile | board | panel | paint | plaster | joint | product), `map?` (blob path, sRGB colour texture),
  `tile?: [w, h]` (m, one texture repeat = one tile), `joint?: { width (m), color }`, `variation?` (0–0.5),
  `pattern?: { kind: grid|brick, offset, rotationDeg, origin }` (procedural joints when no pieces), `metalness?`,
  `product?` (URN), `productName?`;
- scene: `cameras?: { id, name, position, target (project m), fovDeg, lens_mm, verticalCorrection?, options?, categories?,
  level?, section? }[]` and `options?: { group, label, options: { id, name, active }[] }[]`.
Please register Scene3D@1.3.0 with these; the model output then declares 1.3.0 (one line in `types/model/index.ts`).

## E-R3 (B) – ProductRef@1.1 (additive)
`product.color?: '#rrggbb'` (shown when there is no texture), `product.finish?: 'matt'|'satin'|'gloss'|'polished'|
'lappato'|'structured'` (→ roughness), `product.size_mm?: { w, d, h }` (furniture box / GLB fit). Assets: `texture` =
seamless colour map covering ONE tile (fallback `image`), `model` = GLB in metres, y up. The model reads these loosely
today (`types/model/finish.ts productIndex`); without them tiles use neutral colours and furniture default sizes by name.

## E-R4 (B, optional) – Views@1
Saved cameras are published inside Scene3D (`cameras`, E-R2), so Render/Boards/Sheets need no new port. If a separate
port is preferred: `Views@1 { views: SceneCamera[] }` from the model – the shape is `SceneCamera` in `types/model/model.ts`.

## E-R5 (F) – shared three.js scene core in sdk/
Types may not import each other, so `types/model/scene/shared/` (adapter, geometry, composer, materials, finishmesh,
lighting, assets, still) is copied byte-identically to `types/render/scene/shared/`; `render.test.ts` fails on any
drift. Proposal: move the folder to `sdk/three/` (imports only three, three/examples and sdk) and delete both copies.

## E-3b (F, kernel) – per-edge roofs in the kernel
`model.putRoof` accepts `edges: [{ side N|E|S|W, slope, pitchDeg, overhang_mm }]` (stored in model.yaml); the scene
draws the exact per-edge roof (`types/model/roofedges.ts`: lower envelope of the edge planes over the rectangle grown
by per-edge overhangs, gable infill on non-sloped edges). The kernel (`KRoof`) still receives the closest single kind
with the largest pitch/overhang, so Roofs.slopeArea_m2 / ridge in the semantic model are approximate when pitches or
overhangs differ. Proposal: `KRoof.edges?` with the same shape, solved by the kernel (the algorithm in roofedges.ts
can move to kernel/building/roof.ts as is). Mono roofs: low side = the sloped edge (confirms E-3's question).

## E-R6 (A, cladding) – what the 3D reads from FinishLayout
Per band: `kind`, `product`, `from_mm/to_mm` (walls), `joint.width_mm/color`, `pattern`, `origin`, `rotationDeg`. Per piece:
`outline`, `product`, `rotationDeg`, `seed` (used as is; default = hash(surface, piece id)). Pieces are assigned to a
band by product and centroid height. Please publish `pieces` for every tiled band (without pieces the 3D falls back to
a procedural grid/brick joint shader from origin + rotation). Product ids should be ProductRef URNs (sku or the URN's
element id also match). Surface URNs are matched exactly, then by `component#element`.

## E-R7 (D, furnishing) – PlacementSet convention used by the 3D
`transform.x_mm/y_mm` = centre of the product footprint in plan (project mm), `z_mm` = underside, `rotDeg` about +z from
+x towards +y; box size from ProductRef `size_mm` (E-R3), the product GLB (`assets.kind = 'model'`) is fitted into it.

## E-R8 (F) – reference-phone option-switch probe
`types/model/shots/shoot.mjs` (puppeteer-core, swiftshader, 390×844, 4× CPU throttle) measures the option switch on
the synthetic bathroom; suggest moving it to `docs/dev/perf/option-switch.mjs` next to phone-profile.mjs and adding it
to the nightly. Software GL makes one frame cost ≈ 170–260 ms there, the switch itself costs ≤ 2 ms (see report).

# R2 – B library-docs

Branch `r2/library-docs`. Owned: `types/library/`, `types/documents/`, `types/photos/`, `types/underlay/`, `types/schedule/`,
`contracts/` (FinishLayout@1 untouched). One file outside the ownership was edited – see B-07.

## B-01 (tech lead + F) – flip the staged R2 contract versions (`contracts/r2b.ts`)
Defined, tested (`contracts/r2b.test.ts`), additive, NOT registered yet because `sdk/conformance.test.ts` pins
`sdk/ports.ts C` to the latest registered version. Producers already publish payloads valid under both versions.
**Change:** add `...Object.values(R2B_STAGED)` to `CATALOGUE_V1` (move the replaced 1.0.0 entries – `ProductRef`, `TypeLibrary`,
`ScaledUnderlay`, `FileSet`, and `Table` 1.1.0 – to `SUPERSEDED_V1`), append `R2B_STAGED_CHANGELOG` entries to `CHANGELOG`
(same loop as R1), and in `sdk/ports.ts`: `ProductRef: '1.1.0', TypeLibrary: '1.1.0', ScaledUnderlay: '1.1.0', FileSet: '1.1.0',
Table: '1.2.0', PhotoSet: '1.0.0'`. `PhotoSet@1.0.0` (new id) is registered already; the photos plugin declares its port by
hand until `C` knows it. Optional: a data-type colour for PhotoSet in `ds/tokens.ts` (`file` group fits).
- ProductRef 1.1: `products[]` = whole library on one port (`product` stays the first; `productsOf(payload)` reads both
  shapes), `library {component, revision}`, product `id/category/manufacturer/collection/supplier/finish/colour/tags/size_mm/
  texture/geometry/status`; collection `products` keyed by urn → element filters select single products.
- TypeLibrary 1.1 (= R1-A7): opening type `name`, `nominal`, `structural`.
- ScaledUnderlay 1.1 (= D-08) + `vectors` (B-02). FileSet 1.1: `version/versions/tags/kind/added/status`.
- Table 1.2: `groups[] {key,label,depth,rows,totals}`, row `group`, `source {component, element}`, `cellStatus`.

## B-02 (F – floor plan editor) – PDF vector snap layer + Trace mode (E14-F01-S07)
The underlay publishes, per page, `ScaledUnderlay.pages[i].vectors = { segments: number[] /* flat x1,y1,x2,y2 in project mm */,
count, truncated, minLength_mm }` (also on the top level for the first page). Segments are the page's own line work
(pdf.js operator list in the render worker), cleaned (dups, < 1 pt dropped, collinear axis-aligned overlaps merged,
longest first, ≤ 20 000), already transformed with the page `transform` and clipped to `crop`.
Requested in the plan editor (types/floorplan, needs the underlay input port C-01):
1. Snap targets from `vectors.segments`: endpoint, midpoint, nearest point on segment, segment–segment intersection; glyph
   **"◇ PDF"** (label "wektor PDF"), visually distinct from model snaps; lower priority than model snaps at equal distance.
2. Trace mode ("Obrys"): click inside a pair of parallel segments 50–500 mm apart → preview wall with axis on the midline,
   thickness = distance (rounded to the nearest library wall type when within 10 mm), length = overlap; Enter accepts.
3. Elements created from vectors carry the page provenance (D-09: `{ status:'project', source_status:'drawing', source_id }`).
A spatial index (`sdk/ui SpatialIndex`) over the segments is enough (20 k segments).

## B-03 (F – EditorHost) – `transact` host extra for "Użyj jako…" (E12-F01-S04)
Documents plans one changeset (`core.createComponent` + `core.connect` with an element filter + `underlay.addPage` ×n, or
`core.updateConnector` to widen an existing filter) – `types/documents/useas.ts planUseAs()`. Please pass
`transact: (label, cmds) => runtime.transact(label, cmds)` next to `stageFile` in EditorHost (`EditorHostExtras.transact?`).
Without it the button is disabled with an explanation. Undo removes the whole "Use as" in one step.

## B-04 (F – shell Home) – "Upload anywhere" suggests a type
`types/documents/useas.ts suggest({ name, mime }, firstBytes)` → `{ kind, uses: ('underlay'|'pricelist'|'quote'|'evidence')[] }`
(pure). The Documents editor asks "Co to jest?" right after an upload. For Home's upload button please either move
`suggest` + `USE_AS` to `sdk/` (no code change) or, after staging into a Documents component, open its editor – it shows
the question for the newest file.

## B-05 (costs owner / tech lead) – `costs` input `quotes: FileSet@^1 0..n`
"Użyj jako → Wycena w kosztach" connects Documents `files` → `myhouse.costs.quotes`. The port does not exist yet; the
connect is refused with the core message until it does.

## B-06 (C – room sheet) – photos on the room sheet (E12-F02-S01 AC)
Photos publish `pins: PhotoSet@1.0.0` (`photos[] { urn, blob, name, takenAt, caption, level, pin, heading_deg, elements[],
annotations, tags, status }`). Please add `photos: PhotoSet@^1 0..n` to `types/room` and list photos whose `elements`
contain the room URN or any element URN starting with `<roomUrn>.` (surfaces); show thumbnail, caption, date, ● measured.

## B-07 (tech lead) – edited `sdk/catalog.test.ts` (F) – one line
Library and Photos are no longer placeholders: moved `'library'`, `'photos'` from `PLANNED` to `READY` so the suite is
green. Other agents making planned types ready will touch the same line – trivial merge.

## B-08 (info) – part versions
`documents files.yaml` stays version 1 (additive optional `history`, `tags`, `kind`), so `migrate/legacy.ts` (files/1) and
its reverse mapping keep working. `schedule.yaml` is now version 3 (migrate 2→3: `groupBy/filters/order`, `level` hidden on
room schedules); compute also reads unmigrated v1/v2 parts (`normalizeDef`). `library.yaml/1`, `photos.yaml/1` new.
`underlay.yaml` stays 1 (optional `vectors` per page).

## B-09 (F – package.json) – HEIC on demand
E12-F02-S01 asks for HEIC decoded via WASM. No decoder is a dependency (e.g. `libheif-js`, LGPL-3). Today: HEIC uploads
are stored and listed; Safari shows them, other browsers show an "open file" placeholder. Please decide on the dependency;
the editor would `await import()` it only for HEIC files.

## B-10 (A – cladding, D – interiors, E – model) – consuming the library
- Read products with `productsOf(payload)` (contracts/r2b.ts). `FinishLayout.pieces[].product` / `bands[].product` = the
  library product **id** (URN `<ws>/<library>#<id>` is stable across renames; the schedule matches id, URN or `#id`).
- PatternLibrary ids: `grid`, `brick-1/2`, `brick-1/3`, `herringbone`, `chevron` (+ user patterns).
- Tiles: `actual_mm {w,h}` (rectified size, w ≥ h), `thickness_mm`, `pack {pcs, m2}`, `texture {blob, size_mm}`.
- Furniture/fittings: `size_mm {w,d,h}`; `geometry {blob (normalised GLB: metres, Y up, pivot at floor centre), bbox_m,
  footprint_mm (plan: x right, y = −z), triangles, lods[]}`; plan symbols in the library part (`symbols[]`, id `sym-<product>`).

## B-11 (info) – deviations
- XLSX: own dependency-free writer (`types/schedule/xlsx.ts`) instead of SheetJS from a CDN – the CSP (`script-src 'self'`,
  `connect-src 'self'`) forbids CDN code; output has group subtotal rows, frozen header, number formats.
- Draco: decoder files are bundled (`?url`, same origin) and loaded only for Draco-compressed GLBs; meshopt likewise.
  Not yet exercised in a real browser.

D-12 (documents page inventory) – **resolved**: pdf.js in a Documents worker (`types/documents/pdf/`), `documents.setPages`
re-reads PDFs uploaded before R2. D-08 and R1-A7 – implemented as staged contracts (B-01).

## E-R9 (F, engine) – "no output yet" for an output port
Render's `image` output has nothing to publish until the first still is rendered. The compute no longer throws: it
returns `undefined` only in that state (a published image stays published – `render.yaml kept` – once there was one).
Today the engine validates `undefined` against Image@1 and reports "output violates Image@1.0.0: (root): Required"
(seen in a real-runtime chain). Proposal: a compute result `undefined` = port freshness `empty` (no problem, no hash;
downstream connectors read it like a missing source, which `run()` already handles for inputs); sdk/fuzz and the
conformance kit skip contract validation for `undefined` on such ports (optionally only for ports declared
`optional: true` in OutputPortDecl, additive). Nothing else in the model/render needs it.

## E-R10 (info) – consuming B's ProductRef 1.1 and A's / D's real outputs (verified)
- Products: `productsOf`-style read of `products[]`; keys urn / id / sku / `#id`; `texture {blob, size_mm}` = one texture
  repeat (may cover several tiles – the 3D shows a seeded tile-sized window), `geometry.blob` = product GLB (preferred
  over `assets[kind=model]`), `finish` in Polish or English (mat/matowy, poler, lappato, satyna, połysk, struktura…),
  `colour` free text → first colour word (biały, szary, grafit, beż, drewno, …) when there is no texture, `size_mm` / `dims_mm`.
- Cladding (A): pieces are published as pitch cells (tile + joint, neighbours touching) – the 3D insets every piece by
  half a joint to draw the grout; pieces published with gaps are kept as is.
- Furnishing (D): PlacementSet 1.1 `size_mm` and `footprint` (absolute plan mm, extruded as is) and `category`
  (placeholder colour) are used; the GLB still needs `transform.rotDeg` (about +z from +x) – please keep that convention.
- Draco/meshopt-compressed GLBs: the model viewer's GLTFLoader has no decoders yet (counted as failed, box stays).
  B bundles them in the library editor; moving that loader setup into the shared sdk/three (E-R5) would cover both.

## A2-08 – integration round (status)
- E-R6 / B-10 done: products come from ProductRef 1.0 or 1.1 (`productsOf()` of contracts/r2b.ts – whole library
  catalogue; categories tile/board/paint/material are finishes, fixtures and furniture are skipped). Bands and pieces carry
  the library URN `<ws>/<lib>#<id>` (a band that stored the bare id or `#id` is resolved to the URN). Pieces are
  published for every tiles/boards/panel band of every option.
- D-R2-06 confirmed, no rename needed: `cladding.assignProduct { surface, product }` works as the façade sends it
  (kind defaults to tile, band = whole surface; `surface` may be the element id 'R07.S2' – it updates the existing finish
  of the full SurfaceSet URN instead of adding a second one). `cladding.setOrigin { surface, x, y }` is accepted as an
  alias of `{ surface, band, origin: [u, v] }` (first tile band when `band` is omitted).
- D-R2-08 done for cladding: ServicePointSet points with `surface` + `u_mm` + `height_mm` (1.1) – or a plan position
  projected through `frame3d` – are drawn on the wall view (glyph + label + u/h) and listed in the cut analysis; the
  cut-list Table gets a `points` column ("Otwory na punkty") and rows for full tiles that need a hole.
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

### D-R2-11 (E) – the 3D ignores PlacementSet `size_mm` for products without a ProductRef
Found in the end-to-end chain (`types/furnishing/chain.test.ts`): type-default products (`generic:*`, `kitchen:*`) have
no ProductRef, so `types/model/finish.ts furnitureSize` sizes them by name (a 1000×600×2900 tall unit is drawn
600×600×800). Placements carry `size_mm {w,d,h}` (D-R2-02): please use `pl.size_mm` before the name defaults
(one line). Transform convention (E-R7) matches: centre, underside, rotDeg about +z from +x towards +y, w along local x.

### D-R2-12 (tech lead / F) – template + editor hooks need only `transact(label, ops)`
`bathroom` editor reads `props.transact` (same shape as documents' Use-as: `(label, {type, target, payload}[]) => id`).
Shell templates: `plugin.templates[i].plan(state, opts, registry?)` returns `{ label, commands, focus }` → `transact(label,
commands)` then open `focus`. Nothing else is needed from F.

## B-12 (A – Finishes/cladding, all consumers) – finish products of every kind (owner priority)
ProductRef 1.1 (and the Library part) carry optional spec groups (`contracts/r2b.ts FinishSpecs`): `paint {system NCS|RAL|
manufacturer|other, code, sheen, coverage_m2_per_l, coats, cans_l[], hex}`, `plaster {consumption_kg_m2, bag_kg, layers,
thickness_mm, sealer_m2_per_l}` (decorative plaster, microcement), `wallpaper {roll_width_mm, roll_length_m, repeat_mm,
match}`, `panel {module_width_mm, length_mm, gap_mm, depth_mm, orientation}` (panels, slats), `board {length_mm, width_mm,
layouts[], click, wear_class}` (wood, laminate, LVT), `carpet {roll_width_mm, pile}`, `stone {type, slab_mm, sealing}`,
`ceiling {board_mm, profile_system, grid_mm, profile_m_per_m2}`, `trim {profile, piece_length_mm, height_mm}`; categories
`stone, panel, plaster, wallpaper, carpet, ceiling, trim` added; price units `l`, `kg` added. Pure helper
`finishQuantity(product, { area_m2 | length_m, height_mm?, wastePct? })` → purchase units (paint litres + least-volume
can mix, plaster bags, wallpaper rolls with repeat, panel pieces/packs, board packs, carpet metres, ceiling boards +
profiles, trim pieces). Integration: cladding `productsOf` maps every kind (A please review `types/cladding/engine.ts`);
the finish-materials schedule (template `tiles`, now "Materiały wykończeniowe") shows the purchase and cost per product.

## R2-C7 (integration round, info) – done / edited outside my folders
- Registered `Drawing2D@1.1.0` (approved by the tech lead): `contracts/deliverables.ts` (`Drawing2DV1_1`), catalogue +
  superseded list + changelog in `contracts/index.ts`, `sdk/ports.ts` `C.Drawing2D = '1.1.0'`. Every 1.0 payload
  (including D's) validates.
- `migrate/integration.test.ts:35`: room-sheet outputs are now `ceiling, finishes, floor, room, unfolding, view`
  (one-line expectation update, same as the tech lead's earlier integration edit).

## R2-C8 (A – cladding) – observations from the tiler sheets on the real output
- `startCorner` is `'N1'` on every surface; the sheets use the kernel convention `Sk: Nk → Nk+1` unless a different
  corner is given. Please publish the surface's own start corner (SolvedSurface.corners[0]).
- Local cladding products (part `products`) have no ProductRef, so FinishLayout consumers only see the id. The
  sheets read names and order quantities from the cladding's `quantities` output (connect it to the sheet's
  `Ilości` input). A `products` or `labels` map in FinishLayout 1.1 would make this direct.
- Finishes addendum: the sheets/room sheet already read FinishLayout 1.1-style extras as optional strings/fields:
  any band `kind` string (wallpaper, slats, carpet, stone, ceiling, ceiling-system, gypsum, cove, cornice, skirting…),
  `bands[].colour`, `buildUp` (string or string[]), `outline` (zone polygon in the surface frame – ceiling drops,
  coves, partial finishes), `height_mm` (ceiling zone height), `direction`/`rotationDeg` (laying direction).
  Catalogue: `sdk/drawing/finishes.ts`.

## R2-C9 (D – interiors) – drawings on sheets
Rendered per D-R2-08 (circle `[centre, point]`, arc `[centre, start, end]`, dimension `[from, to, offset point]`).
Your dimension texts are absolute mm (`'2400'`) while contractor sheets state "Wymiary w cm" in the title block; either
leave `text` empty (the sheet then formats the length in the sheet's unit) or set the sheet units to mm. Polygons
without `pen` are stroked when they carry `style.stroke`/`style.width_mm` or no fill.

## E-R11 (A, B) – FinishLayout 1.1: what the 3D renders today (build against these, additive)
The model renders every band kind; fields it reads loosely (synthetic payload: `types/model/fixtures-interiors.ts
livingLayout`). Please align FinishLayout 1.1 with these names or tell me yours – the reader is one function
(`types/model/finish.ts bandKind` + `BandExtras`):
- `band.kind`: 1.0 kinds plus `microcement`, `wallpaper`, `carpet`, `stone`, `slats`, `ceiling` (aliases: lamele,
  ceiling-system, laminate, lvt, parquet, tapeta, wykładzina, kamień, mikrocement) – or 1.0 kind + `band.material`
  subtype (`plaster` + `microcement`, `panel` + `slats`, `paint` + `ceiling`).
- `band.color` ('#rrggbb' | 'RAL 9010' | 'NCS S 1050-Y90R'), `band.sheen` (mat / satyna / połysk …), `band.repeat_mm`
  (wallpaper texture repeat), `band.direction` (u | v, boards/slats), `band.board { length_mm, width_mm, stagger: 0.33 |
  'random' }` (boards are generated in 3D when no pieces are published), `band.slat { width_mm, gap_mm, depth_mm,
  backing }`, `band.ceiling { drop_mm, inset_mm, led: false | { color, intensity, margin_mm } }`.
- `finish.trims: [{ kind: 'skirting'|'cornice', height_mm, depth_mm, profile: 'flat'|'ogee'|'classic', color, product }]`
  – drawn as profiles along the wall bottom / top, split where an opening reaches the edge.
- B: a paint/RAL/NCS `colour` on ProductRef is read the same way (parseColour).
Without these fields: paint/plaster use product colour or neutral defaults; tiles keep working as before.

## R2 – H workflows (Przepływy pracy = Fabric task flows; optional overlay, never a gate)
Code: `app/src/flows/` (pure: model, 18 predefined flows, settings ops, status, planners, YAML/JSON io) and
`app/src/shell/flows/` (UI). Storage: `workspace.settings.workflows = { active, flows: [{ id, def, source, assignments,
done }] }`, every edit = ONE `core.updateWorkspace` (undoable); create-for-task / apply-flow / save-as-flow = ONE
`runtime.transact`. No core change needed. A workspace has none, one or several flows (owner decision, AUTHORING-MODES §5–7).

### H-01 (F) – mount points (all exported from `shell/flows/index.ts`; load lazily – R2-F-09 bundle budget)
1. **New workspace** (`overlays.tsx NewWorkspaceDialog`): replace with `<NewWorkspaceFlowDialog open onClose />`
   (same name/kind fields + `WorkflowPicker`; default "Bez przepływu"; starter-components checkbox for flows that have
   starters). Load it with `lazy(() => import('./flows'))` so the flow library stays out of the entry chunk. Or keep F's
   dialog and call `createWorkspaceWithFlow(runtime, registry, { name, kind, flow, starters, locale })`.
2. **Workspace page, components tab** (`pages/workspace.tsx ComponentsList`): render `<WorkflowView selected onSelect />`
   above the list (desktop beside/instead of FlowStrip; phone too – it has its own vertical layout). Route param
   proposal: `?task=<flow>:<task>` in `ListFilters`; filter rows with `componentsOfTask(wf, flow, task, live)` (from
   `useWorkflows().wf`). With no workflow the view is a one-line invitation (add / save as workflow / import).
3. **Row menu** (`common.tsx useVerbs` or the list's ⋯): append `useTaskAssignItems()(componentId)` ("Przypisz do zadania:
   …", "Odepnij od zadania") – the keyboard alternative to drag. Make list rows draggable with
   `setComponentDrag(e, id)` so they can be dropped on task cards; add a "Zadanie" column if wanted
   (`taskOf(activeFlow(wf), id)?.name`).
4. **Connections canvas** (`canvas/Canvas.tsx`): `<WorkflowCanvasOverlay onHighlight={ids => …dim others…} />` as an
   absolutely positioned child of the canvas host; or draw hulls yourself from `canvasTaskGroups(wf, statuses, locale)`
   (task colour, glyph, state, component ids). Canvas nodes may call `setComponentDrag` on HTML5 drag to assign by drop.
   "Zapisz jako przepływ" from a saved canvas: `useWorkflows().saveAsFlow(name, visibleNodeIds)`.
5. **Purge**: after `core.purgeComponent`, optionally dispatch `planEdit(state, wf => workflowOps.prune(wf, state))`
   (readers ignore missing components anyway).

### H-02 (tech lead) – R1 workspace templates → flows
`shell/templates.ts` (4 templates) can be retired: each template is a flow with starters (`flowForTemplate(id)` →
existing-pdf = Inwentaryzacja, measure = Rzut 2D + 3D, blank-plot = Ogród, one-room = Remont). `planApplyFlow(state,
registry, def, { starters: true, locale })` creates the same components and wires every template edge (tested in
`flows.test.ts`), plus assigns them to tasks. Proposal: Home "Zacznij od" cards call `planApplyFlow` instead of
`planTemplate`; keep `templates.ts` until E2E `pdf-start`/`r07-replay` are switched (they click `.sh-startcard`).

### H-03 (F, i18n) – copy
UI strings live in `shell/flows/useWorkflows.ts COPY` (pl/en). Move into `i18n.ts` at will.

### H-04 (all type owners) – info
Task recommendations use type ids only; suggested connections are resolved from manifests by contract
(`shell/canvas/graph contractsCompatible`), loop-safe, inputs with default policy `pinned` start as `review`.
`flows.test.ts` fails if a flow recommends an unregistered type or a suggested pair no longer has compatible ports –
adjust `flows/library.ts FEEDS` when you remove a port.

## A2-09 – Finishes (owner priority) and FinishLayout 1.1 (registered, approved by the tech lead)
- Cladding is now **Wykończenia / Finishes** (type id stays `myhouse.cladding`): floors, walls, ceilings and trims.
  Families: tiles / stone / veneer (pieces + cut plan), boards / laminate / vinyl (pieces, stagger pattern), wall panels,
  paint (NCS / RAL / manufacturer code, primer + coats), decorative plaster, microcement / epoxy (`resin`), wallpaper
  (roll, repeat, match → drops and rolls), slats / lamele (module, gap, battens), carpet (roll strips), ceiling systems
  (plasterboard with drops / levels / LED cove / hatches, suspended grid, stretch, slat, acoustic), floor build-up layers
  (finished floor level), trims (skirting with corners and door ends, cornice, corner beads, transitions, edge profiles),
  expansion gap; cost per line when the product has a price in a matching unit.
- **FinishLayout@1.1.0** (`contracts/r2.ts`, CATALOGUE_V1; 1.0.0 stays registered in SUPERSEDED_V1; CHANGELOG entry;
  `sdk/ports.ts C.FinishLayout = '1.1.0'`): band kinds `wallpaper | slats | carpet | resin | ceiling | veneer`, band
  `finish`, `colour {system, code, hex?}`, `module {width_mm, gap_mm?, length_mm?, repeat_mm?, match?}`,
  `ceiling {system, drop_mm?, levels?, cove?, hatches?}`, `layers[]`; finish `finishedLevel_mm`, `expansionGap_mm`,
  `trims[] {kind, product?, length_m, height_mm?, profile?, corners?}`. Pieces are published for tiles, boards, panel and
  veneer bands; the other kinds are area finishes (E: paint-like fill with `colour.hex` or the product swatch; wallpaper
  drops every `module.width_mm`, slats `width + gap` stripes, ceiling board joints; C: same on unfoldings and plans).
- New commands: `cladding.applyToSurfaces { surfaces[], product, productKind? }` (whole floor / all walls / whole room in
  one click), `cladding.setTrims { surface, trims?, skirtingProfile?, skirtingHeight_mm?, expansionGap_mm? }`.
- Requests: (B) ProductRef 1.2 optional `kind` (the Finishes product families above), `roll {width_mm, length_mm}`,
  `repeat_mm`, `coverage` – today the library category (tile/board/paint/material) + tags/name refine the family.
  (E/C) render the new kinds as described above.

## A2-10 (F, shell) – editor area grows with the component panel instead of scrolling it
With the "Panel składnika" open on Inputs & outputs, a type with five inputs (cladding) makes `.sh-edbody` / `.sh-editor`
taller than the viewport (812 px split → 1335 px editor): the side panel's content height drives the flex row, so
canvas editors are fitted into an area that extends below the screen. Suggest `min-height: 0` on `.sh-edbody` and
`.sh-editor` and `overflow: auto` on the panel body. The cladding root is now `flex: 1 1 0; min-height: 0; overflow: hidden`
so it never drives the height itself.

## A2-11 – B-12 reconciled (status)
Finishes reads the ProductRef 1.1 finish spec groups (contracts/r2b.ts `FinishSpecs`) as the source of family, size,
coverage, pack, colour and roll: paint (coverage, coats, NCS/RAL code + hex, can sizes → least-volume can mix via
`cansFor`), plaster/microcement (consumption, bag), wallpaper (roll, repeat, match), panel/slats (module + gap →
pitch, module for lamele quantities), board (length × width, pack), carpet (roll width), stone (slab), ceiling
(board size, CD/UD → plasterboard), trim (piece length, height; profile/name → skirting, cornice or profile); the latest
dated price is used. A2-09's ProductRef request is covered by these groups – no further contract change needed.

## R2-F-10 – integration round (done)
- `EditorProps` (frozen, optional): `transact(label, cmds)` (targets: missing = own component, `'comp'` = same workspace,
  `'ws/'` workspace commands), `explain`, `outputOf`, `sourcePayload(connectorId)` (unfiltered source output).
  `ComponentTypePlugin.templates?: TypeTemplate[]`. Headless test: `shell/editor/transact.test.ts` (Use-as, room
  sheets for all rooms, bathroom fit-out, shell templates through the real runtime).
- Type templates: "Nowy składnik" → Szablony (room picker) and the editor ribbon (Wstaw → Szablony) for a selected room.
- WhyButton in schedule cells / finishes quantities / room-sheet areas: **owners (B, A, C)** – use
  `props.explain?.(urn, field)` or `<WhyButton explain={props.explain} …/>` (sdk/ui); records need contract keys.
- E-R9 done: a compute returning `undefined` = no output yet (port `incomplete`, no hash, no problem); fuzz and the
  conformance kit skip it.
- H-01 mounted (new-workspace flow dialog lazily, WorkflowView + `?task=` filter, row-menu assign items, draggable name
  cells, canvas overlay); H-02 Home start cards apply `flowForTemplate` + `planApplyFlow` (templates.ts kept as fallback).
  H-03 (COPY → i18n) not done (H's file). Drag payloads: `application/x-myhouse-component` = component id (`ws/id`
  across workspaces, same as H's DRAG_MIME); the explorer adds `application/x-myhouse-component+json` `{ws,id,type,name}`.

## R2-F-11 – authoring modes framework (docs/design/AUTHORING-MODES.md)
- `ComponentTypeManifest.authoring?: { modes, importers?, tableCommand?, sources? }`; `sdk/authoring.ts authoringOf()`
  derives defaults (YAML + form always, drawing for 2D/3D editors, file when an importer matches).
- YAML tab in every editor (pane `?pane=yaml`): canonical YAML per part, zod validation, field docs + key completion
  (`sdk/schemaDoc.ts` zod → JSON Schema), diff preview, Apply = ONE `core.replacePart { path, value }` (new core
  command, validated against the part schema), read-only on `?at=`.
- `sdk/importers.ts`: `registerImporter({ id, kinds, types, sniff, parse → { preview, commands, focus, source } })`;
  generic `yaml-parts` (any type) and `csv-table` (CSV/TSV/XLSX → Table@1 handed to `authoring.tableCommand`).
  **Type owners:** register importers for your formats (DXF walls, IFC, KML, GLB …) and declare `tableCommand` where a
  table makes sense (costs price lists, library products, schedule extra rows).
- Shell: "Importuj plik…" (Wstaw tab), file drop on editor / canvas / Home → preview → one changeset with the file kept
  in Documents (`documents.addFiles`); empty-state modes strip; "Nowy składnik → Jak zaczniesz?".
- **(G)** external sources: `shell/editor/sourceSlot.ts registerSourceBinding({ id, label, types, policies, start(ctx) })`
  – write through commands inside `runtime.withMode({ mode: 'external', source }, …)` or `transact(label, cmds, { mode:
  'external', source })`.
- Provenance: every changeset carries `meta: { mode: file|yaml|draw|form|capture|assistant|external, source? }`
  (`runtime.withMode`, `transact(…, mode)`; editor dispatch = draw, YAML = yaml, import = file, default form).
  **Request (tech lead):** add `meta?: { mode; source? }` to `core/model Changeset` and show it in history.
- Conformance: standalone checks (compute with no inputs, no required input ports, ≥ 2 authoring modes); current
  offenders in `sdk/conformance-required-inputs.ts` (required inputs: model, section, room, furnishing, kitchen,
  bathroom, lighting, plumbing, garden, decision, render; compute throws without inputs: underlay).
- Known upstream failure (not F): `types/cladding` 2 tests (library catalogue / finish kinds) fail on feature/r2 itself.
- I resolved leftover conflict markers in `types/furnishing/model.ts` and `types/lighting/compute.ts` (HEAD side) in the
  previous merge – owners please confirm.

# R2 – G site-context

Agent G (branch `r2/site`): site context component `myhouse.site` (Otoczenie działki), the external data-source
connector framework `app/src/external/` (authoring mode "External connector" for all types, Import/Live policies) and
the "Źródła danych" page `app/src/shell/sources/`. Details: `app/src/external/README.md`.

## G-01 (F, shell) – mount "Źródła danych" and install the service
- At boot: `import './sources/install';` in `shell/main.tsx` (or `boot.ts`). It creates the browser-local source
  manager and installs it into the port `contracts/external.ts` (`installExternalSources`). Without it the Site editor
  shows "Moduł Źródła danych nie jest dostępny" and only renders stored data.
- Route `#/sources` → `<SourcesPage />` from `shell/sources` (default export too). Suggested entries: Settings →
  "Źródła danych", Create hub → "ze źródła". `openManager()` of the service sets `location.hash = '#/sources'`.
- "Nowy składnik → ze źródła": `sourceBindings(typeId?, capability?)` lists `{ typeId, capability, policy, label,
  command, help }`; `<SourcePicker capability=… value onChange readyOnly />` picks a configured source. Proposed flow:
  pick capability/source → pick binding → create the component (`createComponent`) → for Live dispatch
  `binding.command` with `{ id, title, kind, sourceId, connector, policy: 'live', attribution }` (site.addLayer);
  for Import open the new component's editor on the matching panel (the editor runs the request, needs user input
  such as a parcel id). API for other types: `registerSourceBinding()` (external/bindings.ts), `registerConnector()`.
- Router/i18n tests may need the new route; no change in `shell/` was made by G.

## G-02 (B / tech lead, contracts) – four new contract ids registered (additive)
`contracts/site.ts`: SitePlacement@1.0.0, Terrain@1.0.0, MapBackground@1.0.0, SiteFeatures@1.0.0 (+ helpers
`terrainNode`, `terrainHeightAt`, `terrainMesh`). `contracts/geo.ts`: PL-1992/PL-2000 (Krüger n⁶, < 1 mm vs PROJ),
Web Mercator tiles, project-frame transforms identical to `kernel/coords.ts`. `contracts/external.ts`: the
ExternalSources port. Edits outside G's folders, minimal and additive – please review at integration:
`contracts/index.ts` (imports, CATALOGUE_V1, CHANGELOG, re-exports), `contracts/fixtures/demo-house.ts`
(`...SITE_DEMO` from the new `fixtures/site.ts`), `contracts/contracts.test.ts` (V1_IDS list).
SitePlacement.geo is optional (raw canvas – the house can exist without site context).

## G-03 (F, sdk) – ports and catalogue test
`sdk/ports.ts`: `C` gains MapBackground/SiteFeatures; `UNREGISTERED_PLANNED` is now empty (approved in the task).
`sdk/catalog.test.ts`: 'site' moved from PLANNED to READY (the type is real now, maturity `basic`).

## G-04 (tech lead) – .gitignore anchoring
`.gitignore` had unanchored `site/`, `sources/`, `project/` which silently ignored `app/src/types/site/**` and
`app/src/shell/sources/**`. Anchored to the repo root (`/site/`, `/sources/`, `/project/`); the house-data rule is
unchanged (`*.myhouse.json`, `app/public/project/`).

## G-05 (tech lead) – dependency
`3d-tiles-renderer@^0.5.4` (Google Photorealistic 3D Tiles). Imported only dynamically from `external/google3d.ts`
→ separate chunk, not in the boot bundle. No proj4 needed.

## G-06 (consumers) – how to use the site outputs (integration later)
- **Floor plan (F)**: optional inputs `site: SitePlacement 0..1` (parcel outlines, setback lines `setbacks[].line`,
  all PCS mm – draw as underlay) and `background: MapBackground 0..1` (live raster: `externalSources()?.raster(
  layer.sourceId, { crs: geo.crs, bbox, width, height, layer })`, bbox from `projectToGrid(geo, …)` of the view;
  imported images: `layer.image.corners` in PCS). Show `layer.attribution` (and the "Google Maps" logo for
  `connector` starting with `google.`).
- **Building model 3D (E)**: inputs `site: SitePlacement 0..1`, `terrain: Terrain 0..1` (use `terrainMesh()`;
  PCS mm, z rel. ±0.00 → scene (x, z, y)/1000), `scene: Scene3D` from site (parcels, neighbour volumes, trees,
  layer 'site') and `background: MapBackground 0..1` for `kind: 'tiles3d'` → `externalSources()?.mountTiles3d(
  sourceId, { scene, camera, renderer, anchor: { lon: geo.lonLat[0], lat: geo.lonLat[1], height_m: geo.origin.h +
  N }, trueNorthDeg: geo.trueNorthDeg })` where N ≈ 29–36 m quasi-geoid undulation in Poland (user-adjustable; the
  Site editor exposes it). Call `handle.update()` per frame and show `handle.attributions()`.
- **Sheets (C)** – PZT (site plan): SitePlacement (parcels with numbers, setbacks, footprint, `geo.trueNorthDeg` for
  the north arrow, CRS/coordinates of the origin for the title block) + SiteFeatures (neighbours, roads, trees).
- **Garden (future)**: the planned type's input `site: SitePlacement` is produced now.

## G-07 (F) – manifest `authoring` (AUTHORING-MODES rule 3)
Site supports file (KML/KMZ, GeoJSON, GeoTIFF, ASC/XYZ, DXF, GML, SHP), drawing (parcel outline, house drag/rotate),
form (placement fields), external (Geoportal/Google/OSM). Please add the optional manifest field
`authoring?: ('file' | 'yaml' | 'drawing' | 'form' | 'external')[]` to ComponentTypeManifest; G will fill it.

## G-08 (tech lead) – types reaching platform services
Types may import only sdk/contracts/core/kernel, so external services are reached through the port in
`contracts/external.ts` (install/get). If a direct `types → external` import is preferred later, add 'external' to
the allowed areas in `sdk/boundaries.ts`; nothing in G depends on it.

# R2 – E model-render (heights + site context)

## E-R12 (A, floor plan catalogue) – clear a room height override
Height editing in 3D routes `floorplan.setRoom { room, clearHeight }` (room override) and `floorplan.setLevel { ceiling }`
(level default). The frozen catalogue has no way to REMOVE a room override (back to the level default) – the 3D panel
therefore offers only "set". Request (additive): `floorplan.setRoom { …, clearHeight: null }` (or a separate
`floorplan.clearRoomHeight { room }`) that deletes `rooms.yaml clear_height`. The model editor will show a
"Wróć do domyślnej kondygnacji" button once it exists.

## E-R13 (info, G-06 consumed) – site inputs of the Building model
`myhouse.model` now declares optional inputs `site: SitePlacement 0..1`, `terrain: Terrain 0..1`,
`context: Scene3D 0..1` (Site's `scene` output) and `background: MapBackground 0..1` (suggested sources from
`myhouse.site`). They are drawn in the 3D editor only (terrain mesh cut under the lowest storey, neighbour volumes /
parcels / trees in the 'site' layer, Google 3D tiles mounted lazily through `externalSources().mountTiles3d` with the
anchor `geo.lonLat` + `geo.origin.h + undulation` – default 33 m, adjustable in the panel – and live attribution).
The published `scene` output stays building-only (its dependsOn is unchanged), so recomputes are not triggered by
site changes. Placement is the identity (everything is PCS); nothing else needed from G.

# R2 – F platform (heights, sources mount, classification)

## F-R2-20 – heights (owner feedback) – no frozen change
`floorplan.setRoom { room, clearHeight }` and `floorplan.setLevel { ceiling, elevation, slab, wallTop }` are implemented
fully. New (additive, NOT in the frozen catalogue – please add it): `floorplan.setRoomHeights { rooms[], clearHeight? | reset? }`
– one command for a multi-selection and for "reset to level default". Geometry.Level/RoomSet rooms carry an additive
`why.clearHeight_mm { derivation, source }` that `engine/why.ts` reads (level default vs room override vs measurement).
Accepting a survey height reading dispatches `floorplan.setRoom` with `claim { status: 'measured', sourceId:
'bind:<survey>:measurements/<key>' }` (R1-A5) – readings are found by `target: { element: 'R01', quantity: 'height' }`.

## F-R2-21 – G-01/G-03/G-07 mounted
`#/sources` route + rail entry + Settings card "Źródła danych"; the external sources service is imported lazily at
boot (own chunk). "Nowy składnik → ze źródła" goes through `shell/editor/sourceSlot.ts` (`shell/editor/sourceBridge.tsx`
registers one slot entry per type from `external/bindings.ts`; Live → `binding.command` with `{ id, title, kind,
sourceId, connector, policy: 'live', attribution }`, Import → opens the editor). `manifest.authoring` accepts the
array form `['file','yaml','drawing','form','external']` ('drawing' = 'draw'); read it through `sdk/authoring.ts
authoringDecl()`.

## F-R2-22 – classification (tech lead addendum, approved additive)
`contracts/classification.ts` (+ generated `classification-data.ts`, `app/scripts/gen-classification.mjs` from
`docs/design/standards/rules/classification.yaml`): schema, `defaultClassification(kind)`, `classificationOr()` and
kind mappers (`wallKind`, `openingKind`, `surfaceKind`, `servicePointKind`, `placementKind`, `sceneNodeKind`).
`contracts/r2c.ts`: Geometry.Level@1.3.0, RoomSet@1.2.0, SurfaceSet@1.2.0, PlacementSet@1.2.0, ServicePointSet@1.2.0,
Scene3D@1.4.0 (optional element `classification`), registered with changelog; `contracts.test.ts` latest map and
`r2b.test.ts` (B's staged versions are no longer the latest) adjusted. Kernel: optional `classification` on KWall,
KOpening, RoomTag, KSlab/KRoof/KStair and their solved records – the solver fills the default. The floor plan stores
an authored override (`classification` on walls/openings/rooms parts) and emits it on Geometry.Level and RoomSet.
**Requests to the other producers** (not my folders): fill the default when absent with the helpers –
E `types/model` (SurfaceSet surfaces: `classificationOr(undefined, surfaceKind(s.kind))`; Scene3D nodes: pass the
element's classification through, else `sceneNodeKind(node.kind)`), D `types/furnishing` (PlacementSet:
`placementKind(category)`), D `types/lighting`/`types/plumbing` (ServicePointSet: `servicePointKind(kind)`).

# B5 – rules batch (floor plan owner)

## B5-01 – Geometry.Level@1.4.0 (additive, `contracts/b5.ts`)
- `rooms[].ventilation?: 'gravity' | 'mechanical' | 'none'` – set in the floor plan's room inspector ("Wentylacja");
  absent = not stated. The building rules (`kernel/rules`, rule `wt26.ventilation.vent-wet-rooms`, renamed from the
  misnamed `vent-flow-direction`) read it first and fall back to the room name / classification 'vent' / opening labels.
- `northDeg?: number` – plan bearing of true north (deg clockwise from plan up), the floor plan's `northDeg` setting
  (default 0) that also draws the north arrow. One project north: `myhouse.site` reads it from its `plan` input for the
  default placement bearing and the north check; `myhouse.section` reads it from the Geometry.Building levels.
  **Request to E (`types/model`)**: keep passing the Geometry.Level payloads through `Geometry.Building.levels`
  unchanged (today `geometryBuilding` spreads them, so `northDeg` arrives); if Geometry.Building ever gets its own
  parse/strip step, carry `northDeg` (a Geometry.Building minor bump would make it explicit).
- Commands (additive, not in the frozen catalogue): `floorplan.setRoom { use?: string; ventilation?: … | 'auto' }` –
  `use` writes the existing `myhouse.use` classification (comma-separated `kernel/rules/classify.ts` ROOM_USES, ''
  = from the name), keeping the IFC/Uniclass defaults next to it.

## UXV2-S1a – one UI kit (`sdk/ui/kit`), info for S1b / S2 / S3–S6
- **Kit location.** Shell and component types import the kit from `sdk/ui/kit` (types: also via `sdk/ui`). `ds/` is a
  re-export shim (`ds/index.ts`, `ds/tokens.ts`, `ds/tokens.css`, `ds/ds.css`), deleted in S7. Boundary rule: the kit
  imports nothing outside `sdk/` and React (`sdk/boundaries.ts`).
- **Edits outside S1a's area (CSS/one component, no behaviour change):** `shell/css/chrome.css` (`.sh-search` border
  → `--control-border`, S1b area); `shell/pages/misc.tsx` (Settings › Design system renders the lazily loaded kit
  gallery `sdk/ui/kit/Gallery.tsx`, S5 area). The `.sh-gallery*` rules in `shell/css/pages.css` are now unused (S5/S7).
- **Name clashes in `sdk/ui`:** `Icon` (18 px default) and `StatusPill` (reading status) keep their editor meaning; the
  kit's freshness pill is also exported as `FreshnessPill`.
- **Bundle:** keep heavy modules out of `sdk/ui/kit` – anything the kit imports lands in the shell chunk, and a module
  shared with the boot chunk is split out of it (that is why `NumberField` has its own small parser, `kit/parse.ts`,
  and takes the kernel grammar through its `parse` prop).

- Shared sdk files also touched by S1a (no caller changed behaviour, all pass locale explicitly): `sdk/frame.ts` (formatDisplayLength default locale 'en' — S2 owns this file), `sdk/expr.ts` (fmt* default 'en'), `sdk/ui/{InspectorRows,WhyButton,Icon}.tsx` (thin wrappers over the kit), `sdk/ui/editors.css` (token aliases).

## UXV2-S1b – shell chrome, routing, Ctrl K, notifications (info for S2 / S5 / S6p / S7)
- **Route table / adding pages (S5).** `shell/router.ts` header documents the three steps: add the page to `Route` and
  `parseRoute`/`formatRoute`; add its entry to `PAGES` in `shell/main.tsx` (a mapped type over `Route['page']`, so the
  compiler asks for it; `full: true` = the page fills the main area); extend `railKey()` in `shell/chrome.tsx` if the
  rail should mark it. New routes: `#/projects` (`R.projects()`; `PAGES.projects` renders an interim `ProjectsPage` in
  main.tsx – **S5 replaces that one line** with its lazy Projects page), `#/catalog` (`R.catalog()`; renders the v1
  `LibraryPage` until the Catalog page), `#/settings/sources` (the data-sources page; `PAGES.settings` renders it for
  `section === 'sources'` – S5 may add a Settings tab that links to it). Builders `R.help()`, `R.settings(section?)`.
- **Redirects done** (`router.test.ts`): `#/browse*` → `#/projects`, `#/library` → `#/catalog`, `#/approvals` →
  `#/home` (to-review parts are in Notifications), `#/sources` → `#/settings/sources`, `#/projects` is a real page now.
  The v1 Route members (`browse`, `library`, `approvals`, `sources`) stay in the union as `@deprecated` (other files
  still build them); S7 removes them.
- **Not done here, by agreement with the parallel split:** `#/create` stays (e2e `option-switch` uses it; it is the
  "New part" page until **S5**'s New part menu – then redirect it); `WorkspaceTab` renames (`components → parts`,
  `connections → dependencies`, `changes → history`) and the `/connections → Dependencies` redirect are **S5**'s;
  `EditorPane` now *accepts* the v2 panes (`check | list | catalog | comments`) next to `io | changes | yaml`
  (`EDITOR_PANES`); retiring/redirecting the v1 panes is **S2**'s (pane switcher).
- **Notification service** `shell/notify/notify.ts`: `notify(Notice)` with the plan's `Notice` union (`Text` from
  `sdk/i18n`). Routing: `transient` → the single message slot (`MessageSlot`, bottom-left above the status line; one at
  a time, identical repeats merge "(×n)", 5 s / 8 s with an action, hover/focus pauses); `result`/`refreshed` → the
  status bar **if one is mounted**, else the single slot; `decision` → Notifications (top bar) + `PartBanner` (main.tsx
  shows it above the editor for `route.id`); `error` → page banner (`ErrorNotice`, technical text under "Details").
  **For S2:** the editor status bar calls `const release = notifier.claimStatus()` while mounted (release on unmount)
  and renders `notifier.get().status` (subscribe with `useSyncExternalStore(notifier.subscribe, notifier.get)` or
  `useNotices()` from `notify/NoticeHost`); `frame.notify` and the `impactModal` in `EditorHost` should become
  `notify({ kind: 'result' | 'decision', … })`. `PartBanner` may move into the editor host.
- **Legacy toasts:** the kit `ToastProvider` got an optional `sink` prop (additive, `sdk/ui/kit/components.tsx` – S1a
  area); `shell/main.tsx` passes `t => notify(classifyToast(t))`, so every `useToast()` call obeys the policy now:
  tone `danger` → error banner, an "Undo" action → result with undo, another action → refreshed with that action,
  anything else → result. Owners replace their calls with explicit `notify()` by area (S2 editor host, S5 pages).
  The kit's own toast stack still works where no sink is given (gallery outside the shell).
- **Autosave:** no toast; failures switch the top-bar save state to "Not saved – retrying" (retry 5 s, 10 s … 60 s);
  the 3rd failure in a row raises the `autosave` decision; a success clears it. `saveStatus` (notify.ts) holds the last
  save time ("Saved 19:42").
- **Ctrl K** consumes `activeCommands` (`shell/commandRegistry.ts`, S2) unchanged; result ids are made unique per
  render (editors publish duplicate command ids, e.g. the model's two `roof` commands). `shellActions` (overlays.tsx)
  lets main/chrome register `toggleAssistant` and `share` for Ctrl K. The palette is now the top-bar field's dropdown
  (`CommandSearch`); the phone keeps the dialog (`CommandPalette`).
- **Parts helpers** `shell/parts.ts` (S1b owns it, in the plan's S1b row; S5 reads it): `partGroup(typeId)` (Building / Surroundings / Numbers and
  documents), `partShortKey(typeId)` (rail labels), `partState(status, problems, id)` → `up-to-date | to-fix (n) |
  to-review | refreshing | not-started` (tested mapping, E04-F02-S01). **S5:** reuse for the Parts table and stage
  logic (read-only; ask S1b for changes).
- **Open parts:** `tabs.ts` keeps at most 5 per project (`MAX_PER_PROJECT`, LRU within the project) and 12 overall;
  `openParts(state, ws)` lists them in opening order. `TabBar.tsx` no longer renders a strip: it exports
  `useTabSync`, `useOpenParts` (switch/close with the lifecycle prompt) and `PhoneSwitcher` (**S6p** takes it over).
  Rail parts are draggable with `TAB_MIME`, so drag-to-split (SplitHost) keeps working.
- **Prefs:** `mode: 'basic' | 'pro'` (default basic, in the prefs store, exported/imported; set from the account menu
  and Ctrl K; `<html data-mode>` mirrors it). `ribbonSimple` is kept as `@deprecated` because `EditorHost` (S2) still
  reads it – **S2** switches the ribbon to `prefsState.mode` and drops `ribbonSimple`.
- **Boot locale:** `app/src/boot.ts` reads the stored UI language (`storedLocale()`, default `'en'`) instead of
  hard-coding `'pl'`; the key is duplicated on purpose (no shared module with the shell chunk) and pinned by
  `boot.test.ts`.
- **Vocabulary (decided):** the `refresh` ban stays; the part state is "Updating…" and ux-v2.md now says so
  ("Updated 5 linked parts", "Updating A-02…").
- **Switching parts (all entry points):** `useSwitchPart()` (TabBar.tsx) is the one way to move the editor to another
  part – rail, Alt 1…5, breadcrumb switcher and Ctrl K results go through it, so `lifecycles.canDeactivate` (busy
  guard) applies everywhere. **S2/S5:** use it for any "open part" action while an editor is open.
- **Rail order (decided):** open parts keep a STABLE order (the order they were opened; Alt 1…5 follow it); eviction
  stays least-recently-used and never closes a part whose editor has unfinished work (`openTab(…, keep)`); when every
  candidate has unfinished work the new part is not kept in the rail and the user is told why.
- **Autosave timing** lives in `shell/notify/autosave.ts` (`createAutosaver`: 2.5 s debounce for every edit, one save in
  flight, one back-off retry timer, tested).
- **Edits outside S1b's files** (smallest possible): `sdk/ui/kit/components.tsx` (ToastProvider `sink`),
  `shell/editor/sourceBridge.test.ts` (the `#/sources` expectation follows the redirect), `shell/context.tsx`
  (`useSyncExternalStore` server snapshot for render tests), `shell/format.ts` (`mode`, `PREFS_KEY`),
  `docs/dev/e2e/run.mjs` (new `shell-nav` flow), `docs/dev/a11y/audit.mjs` (pages projects, catalog, sources; also
  dismisses `.sh-message`). Known leftover for S5: `shell/css/pages.css` has a v1 `@media (max-width: 1100px)` rule for
  `.sh-brand`/`.sh-search` – chrome.css overrides it; delete it when convenient.
## UXV2-S5 – project page, Dependencies, stages, Home (info for S1b / S2 / S6 / S7)
- **Routes (S1b, `shell/router.ts`).** S5 keeps its routes in `shell/pages/routes.ts` (`S5Route`, `parseS5Route`,
  `formatS5Route`, builders `RP.projects() / RP.deps(ws, {view, sel, mode, canvas}) / RP.history(ws) / RP.workflows(ws)`).
  Exact edits in `router.ts`, each marked `// S5`: (1) import of `./pages/routes` after the model import; (2) `| S5Route`
  appended to the `Route` union; (3) first line after `const [a, b, c, d] = parts;`:
  `{ const s5 = parseS5Route(parts, q); if (s5) return s5; }`; (4) in `formatRoute`: `case 'projects': return '#/projects';`
  and, first line of `case 'workspace'`, `{ const s5 = formatS5Route(r); if (s5) return s5; }`. Behaviour: `#/projects` is
  the Projects page (was a redirect to Home); `#/w/{ws}/connections?focus=X` → `#/w/{ws}/deps?sel=X` (Diagram);
  `#/w/{ws}/changes|recycle` → `#/w/{ws}/history`. `R.connections()` / `R.wsTab(ws,'recycle')` keep working through
  these redirects – S1b may point them at `RP.deps` / `RP.history` directly. `router.test.ts` updated accordingly
  (connections/changes/recycle removed from the round-trip list; `#/projects` expectation).
- **`shell/main.tsx` (S1b):** `ProjectsPage` added to the `./pages/hubs` import and `case 'projects': page = <ProjectsPage />`
  (both marked `// S5`). The rail's "Projects" item should link to `#/projects`; "Create"/"Browse" may go:
  `#/create?ws=&type=` now opens the project page with the New-part sheet (type preselected), `#/browse` → Projects
  (`tab=catalog` → Library/Catalog).
- **`shell/commandRegistry.ts` (S2) – additive:** `globalCommands.register({ id, label, icon?, when?, run })` → unregister,
  `globalCommands.list()`. **`shell/overlays.tsx` (S1b):** the palette appends `globalCommands.list()` to its commands
  (one line before `activeCommands.get()`). S5 registers "Custom workflows" (→ `#/w/{ws}/workflows`, which renders the
  untouched `shell/flows` WorkflowView). Stored workflow instances are not read, migrated or deleted by stages.
- **`shell/flowsMount.tsx`:** `WorkflowAutoAssign` keeps assigning silently (its "Assigned to task …" toast is removed –
  the task is no longer visible on the project page). `NewWorkspaceHost` (workflow picker dialog behind
  `overlays.newWorkspace` / palette "New workspace") is still mounted by main.tsx – S1b may drop it.
- **Imported read-only from S2's area:** `shell/editor/ModesStrip` (`isEmptyComponent`, `partsPristine`) for part
  emptiness, `shell/editor/IOPanel` as the "Uses" picker (Dependencies › Table › Uses cell opens it in a dialog),
  `shell/editor/ChangesPanel` (History). No change to those files.
- **Stages (`flows/stages.ts`, pure):** `STAGE_SETS`, `startingPointOf(state)` (setting `workspace.settings.startingPoint`,
  written by `planTemplate` in the same changeset; inferred for existing projects), `stageStatus`, `nextStep` (rule order
  documented in the file), `stageLocks() === false`. The editor status bar / S1b breadcrumb part switcher may group parts
  with `partGroup(category)` from `shell/pages/projectModel.ts` (Building / Surroundings / Numbers and documents /
  Files and measurements) and show `partState()` (one plain state per part).
- **Vocabulary note:** `FORBIDDEN_UI_WORDS` contains "refresh", so the spec's "Refreshing…" / "Parts refresh themselves"
  are written "Updating…" / "Parts update themselves" (owner/S1b may relax the word list).
- **Audit / e2e (`docs/dev`):** audit pages + `projects`, `deps`, `deps-table`, canvas → `deps?view=edit`, changes →
  `history`, `create` moved last (its modal sheet stays open across the loop's hash navigations). e2e: new `deps-review`,
  `canvas-keys` retargeted to the Diagram, `pdf-start` asserts it lands in the editor.
- **Review fixes (S5, second commit):**
  - `shell/main.tsx`: the `./flowsMount` import also brings in `StartingPointRecorder`, and `<StartingPointRecorder />` is mounted next to `<WorkflowAutoAssign />` (both marked `// S5`). It is a changeset amender, `flows/stages.ts` `startingPointAmender`: the first edit of a project without a stored starting point saves the inferred one in the same changeset, so the stage set never flips later.
  - **Request (runtime, tech lead): `renameWorkspace(id, name)` without opening the project.** Today Projects › Rename on a project that is not open does four things: it opens that project, renames it, saves a version and then opens the previous project again.
- **Rebase onto S1b (c1475b2) – how the conflicts were resolved:**
  - `router.ts`: S1b's `projects` route is kept. S5's block now covers only `deps`, `history` and `workflows`, plus the redirects from `connections`, `changes` and `recycle`. `RP.projects()` returns S1b's route.
  - `main.tsx`: `PAGES.projects` renders `ProjectsPage` from `pages/hubs.tsx`; S1b's interim page is deleted. `PAGES.create` is still `CreatePage`, which now redirects to the project page with the New-part sheet open. `StartingPointRecorder` is mounted next to `WorkflowAutoAssign`.
  - `overlays.tsx`: S1b's `buildItems` is kept, and `globalCommands.list()` is appended to its commands (Ctrl K "Custom workflows").
  - `pages.css`: the v1 `.sh-search` / `.sh-brand` rule in the 1100 px media query is deleted.
- **`shell/parts.ts` (S1b) – additive edits by S5:**
  - New `isSourcePart(typeId)` (documents, underlay, photos, survey, library).
  - `partState(status, problems, id, opts?)` takes an optional `{ empty, source }`. An empty part returns `not-started`; an up-to-date source returns `loaded: true` (it reads "Loaded").
  - Callers that don't pass the options get the same results as before. The new cases are tested in `parts.test.ts`.
  - S5 now uses `PART_GROUPS`, `partGroup` and `partState` from `parts.ts`; its own copies in `projectModel.ts` are deleted.
  - Sources appear as a collapsed "Files and measurements" row inside "Numbers and documents".
- **i18n:**
  - S5's Projects page keys are renamed `plist.*`, because S1b's `projects.*` keys use the same names.
  - The part-state labels now come from S1b's `state.*` keys in `shell.ts`; S5 keeps only `state.loaded`.
- **Notices:** S5 pages now call `notify()` instead of the toast for creating, importing, renaming, deleting and exporting projects, and for "Undo everywhere". The inherited History, recycle-bin and settings sections in `workspace.tsx` still use `useToast`; the classifying sink routes those calls.
- **Share / People:** the project header's "People and roles" item opens S1b's Share dialog (`shellActions.share`). The rail's Projects link (`R.projects()`) opens the S5 Projects page, which now carries `data-testid="projects-row-<id>"` on each project row, as the shell-nav e2e flow expects.
## UXV2-S2 – editor contract, v2 frame, legacy adapter (info for S1b / S3 / S4 / S5 / S6 / S7)
- **API** (`sdk/chrome.ts`, exported from `sdk/index.ts`; guide `docs/dev/editor-contract.md`; reference implementation
  `shell/dev/DemoEditor.tsx`): `EditorChrome` as in plan §S2 plus two additive refinements – `ViewItem` has a
  `{ type: 'menu' }` item ("View options ▾") and `PaneContext` carries `locale`. Helpers: `CHROME_LIMITS`,
  `chromeProblems`, `chromeCommands`, `chromeCommandIds`, `visibleCount`, `defineChrome`. A trailing `kind: 'menu'`
  ("More tools") does not count against the 7 visible commands.
- **Frame** (`sdk/frame.ts`, optional members – `EditorProps` untouched): `setChrome(chrome | null)`, `mode`,
  `openPane(pane | null)`, `report(text, { undo })`, `onReveal(handler) → unregister`; `useEditorChrome(props, build,
  deps)` memoises on `deps`, publishes after commit, clears on unmount. Needs the tech lead's sign-off (frozen file;
  additive only).
- **Problem** (`core/model.ts`, additive, outside S2's Owns column but assigned to S2 by the plan): `text?: string |
  { en; pl? }` (same shape as sdk `Text`; core does not import sdk) and `basis?: { kind: 'regulation' | 'practice' |
  'print'; label }`. Check pane: error|warning with regulation/print/no basis → To fix; info or practice → To consider.
  A first `\n` in the text splits title and explanation.
- **Kit addition (S1a area, finished):** new `sdk/ui/kit/props.tsx` – `PropsSection tier="main|more|technical"`
  (main ≤ 6 fields, "More settings" disclosure remembered per `kind` in localStorage `myhouse.kit.more.<kind>`,
  "Technical data" only in Pro) – one export line in `sdk/ui/kit/index.ts`, four `.ds-props*` rules appended to
  `sdk/ui/kit/kit.css`.
- **Conformance** (`sdk/conformance.ts`): new check `editor contract` for every plugin. The node suite has no DOM, so
  `captureChrome()` renders on the server, collects `useEffect`/`useLayoutEffect` callbacks and runs them afterwards
  (DOM-only effects throw and are ignored) – this is how `setChrome` and legacy `setRibbon` calls are captured. Checks:
  limits, Basic/Pro same command ids, ≤ 6 fields in the Basic main tier (`basicMainFields`). Legacy editors pass with
  detail "legacy chrome (setRibbon)". Selections are not varied yet (fixture cases carry no selection – S3 may add
  a fixture-level selection list if needed, through `sdk/types` additive).
- **S1b (shell):** (1) `prefs.mode` / `prefs.setMode` – the host reads `prefsState.mode` and calls `prefs.setMode` when
  they exist (`shell/editor/v2/editorPrefs.ts` keeps a localStorage fallback `myhouse.editor.v2`); please add them to
  `Prefs`/`PrefsStore` + export/import and drop `ribbonSimple` (no longer read by the editor host). (2) `router.ts`
  `EditorPane` → `'props' | 'check' | 'list' | 'catalog' | 'comments'`: the host already opens those from `?pane=`;
  old `io` / `yaml` / `changes` open the Dependencies / Edit as text / History dialogs. (3) `notify()`: the host's single
  routing point is `routeNotify` in `shell/editor/EditorHost.tsx` (success/neutral → status bar, warning/danger →
  toast) – switch it to `notify()` there. (4) F6 cycles every visible `[data-f6-region]` in document order – mark the top
  bar and rail with it to join the cycle. (5) Ctrl K: `activeCommands` entries keep the old shape and add `reason`,
  `keywords` and a tab path in `group`; host part commands are ids `part.*` (rename, details, text, deps, history,
  compare, diagram, focus, import, new-source, new-consumer, use-*, show-what, verify, verb-*). (6) The page has a
  pre-existing 8 px vertical overflow (`.sh-main` ends at 908 px in a 900 px window) – not from the editor frame.
- **S3–S6 (editors):** migrate by calling `useEditorChrome` and deleting own toolbars / panels / status lines /
  toasts. Ribbon testids are `rcmd-<last id segment>` (`floorplan.wall` → `rcmd-wall`), on-object `ocmd-*`, view bar
  `vcmd-*`, tabs `rtab-<id>`, panes `pane-<id>`, `editor-pane[data-pane]`, `object-toolbar`, `status-hint`,
  `check-pane`, `fix-<problem id>`, `comments-share`. `frame.report` for results; `frame.onReveal` for "Show on the
  plan"; tool letters are bound by the host only for `kind: 'tool'` while the canvas has focus (legacy editors keep
  their own key handling). Object-toolbar anchors are px relative to the canvas area (`.ev2-canvas`).
- **S6p:** the phone keeps `PhoneToolbar` (now in `EditorHost.tsx`, fed from the chrome's tab commands + a
  "Properties" entry) and the bottom-sheet pane (`.sh-edpane.is-sheet` from `phone.css` still applies). Move both.
- **S5:** IOPanel / YamlPanel / ChangesPanel / DetailsPage open as dialogs (or in the canvas area for details/compare)
  from Ctrl K until Dependencies and History get their homes. Comments "Share project" navigates to the members tab.
- **S7:** delete `legacyAdapter.ts`, `FrameRibbon*` members, the `.sh-edpane*`/`.sh-pastbar` legacy rules and
  `PartProps` once every editor declares its own Properties slot.
- **Edits outside S2's Owns column:** `core/model.ts` (Problem), `sdk/index.ts` (exports), `sdk/ui/kit/{props.tsx,
  index.ts,kit.css}` (PropsSection), `sdk/conformance.test.ts`, `shell/dev/DemoEditor.tsx` (reference editor, as the
  plan asks), `docs/dev/e2e/run.mjs` (new flow `editor-contract`), `docs/dev/a11y/audit.mjs` (editor pane / Pro /
  demo pages), `docs/dev/editor-contract.md` (new).
- **S2 review round (after rebase on S1b) – supersedes the notes above where they differ:**
  - `useEditorChrome(props, build)` has **no deps**: build runs every render; the host gets stable trampolines (latest
    handler by command / view-item id, latest pane render) and re-renders the frame only when `chromeSignature`
    changes; otherwise only the open pane re-renders (`shell/editor/v2/chromeSlot.ts` tick). Host `EditorProps`
    callbacks (`dispatch`, `select`, `dispatchTo`, `openComponent`, …) and `selection` (EMPTY constant) are
    identity-stable. Chrome / ribbon / status / anchor publications are stored per part key, so switching parts of one
    type keeps the new part's chrome; the editor element is also re-mounted per part.
  - New optional frame member `setObjectAnchor(rect | null)` (rAF-coalesced channel; `ObjectToolbar.anchor` is now
    optional and only a fallback). New optional `ChromeCommand.action` (keyboard.ts scheme action id; the host binds the
    user's scheme incl. Space, Ctrl chords and sequences); `shortcut` is one letter/digit, F reserved (conformance).
    `ChromeStatus.tone` and fact `tone` (legacy status tones shown again). `chrome.activeTab` applies whenever it
    changes. Shift F10 / context-menu key opens `objectToolbar.more`. F6/Esc focus `[data-canvas-focus]` /
    `[role=application]` / `.mh-canvas` / focusable canvas|svg.
  - Undo: ribbon, phone toolbar and status-bar Undo go through `scopedStep`; a report's Undo is bound to the changeset
    it reported and disappears once that is no longer the top of the stack.
  - S1b handover done: Basic/Pro = `prefsState.mode` / `prefs.setMode` (local fallback removed; `myhouse.editor.v2`
    keeps only the last pane per type); `ribbonSimple` removed from `shell/format.ts` Prefs (+ export/import);
    `frame.notify`/`props.notify` → `notify()` (success/neutral → result, warning → transient, danger → error);
    `frame.report` → `notify({ kind: 'result' })`; the editor status bar claims `notifier.claimStatus()` and renders
    `notifier.get().status`; the impact modal became a `decision` notice (Undo / Show what changed / Keep);
    `PartBanner` is mounted by the editor host (removed from `main.tsx` PAGES.component).
  - Router (S1b file, edited by S2 as agreed): `EditorPane` = `props | check | list | catalog | comments`; old
    `?pane=io|yaml|changes` parse to the new `EditorParams.dialog` = `deps | text | history` (the host opens the
    dialog); `formatRoute` writes `dialog`; `NewComponentSheet` "start as text" uses `{ dialog: 'text' }`;
    `router.test.ts` updated. `sourceBridge.test.ts` already follows S1b's `#/sources` redirect (passes unchanged).
  - `data-f6-region` added to the top bar (`top-bar`) and rail (`rail`) in `shell/chrome.tsx`.
  - 8 px overflow fixed: `shell/css/base.css` removes the body margin for the shell. (The workflow-overlay rule this
    first needed in `pages.css` was dropped after rebasing on S5: S5 no longer mounts that overlay on the canvas.)
  - Additional files outside S2's Owns column in this round: `shell/router.ts`, `shell/router.test.ts`,
    `shell/format.ts`, `shell/main.tsx`, `shell/chrome.tsx`, `shell/NewComponentSheet.tsx`, `shell/css/base.css`.
  - After rebasing on S5 (#72): `flows/stages.ts` `isToFix` reads `Problem.basis.kind` (S5 had assumed a string
    basis; same mapping as the Check pane); `shell/pages/project.tsx` Next step "Show all remarks" opens the part with
    `?pane=check` (the editor's Check pane) instead of the old Problems panel; `shell/overlays.tsx` Ctrl K "Remarks"
    opens the Check pane when an editor is open (elsewhere still the Problems panel). `audit.mjs`: S2 editor pages run
    before S5's `create` page (which must stay last). Bench scripts run locally: page timing median 537 ms (budget
    1500), phone profile 59 fps / interactive 844 ms, engine benchmarks pass. Note for S5: e2e `option-switch` now takes
    ~18 s (was ~4 s) – it waits 15 s for `.sh-typecard`, which the New-part sheet no longer renders.

## Wave-2 acceptance fixes

Fixes for the architect acceptance test of main d808038 (branch fix/wave2-acceptance). Edits outside `shell/pages`,
`shell/editor` (non-phone) and `shell/*.tsx`:

- `flows/stages.ts` (+ `stages.test.ts`): additive `StageDef.required` (types a stage cannot be Done without),
  `StageInput.isComplete(id, stage)` and `StageStatus.missing` / `incomplete`. New house: Plot needs a site,
  Floor plan a floor plan, Massing and roof a building model (the shell's `isComplete` asks for a roof),
  Documentation a sheet; a stage with a missing / incomplete required part is "In progress", and the Next step opens
  the incomplete part or adds the missing type. Renovation stages unchanged (N5).
- `types/sheet/pages.ts`, `types/sheet/editor/SheetEditor.tsx`: additive `RenderCtx.projectStage`; the title block
  uses the set's own stage, else the project's design stage (concept / permit / construction; as-built → survey) –
  no more "PERMIT DESIGN" on a concept project; the Stage select shows the effective stage (N5).
- `types/model/editor/ModelEditor.tsx`: English "3D nodes" → "3D elements"; `types/site/editor.tsx`: "Raw canvas" →
  "Not placed on a map", and the map icon-tool row is not rendered when a host frame shows the same tools on the
  ribbon (desktop; phone and no-frame unchanged) (items 4, 10).
- `types/cladding/editor.tsx`: options A/B/C are no longer published as ribbon commands nor drawn as a second row
  inside a host (the host's option switcher shows them; phone and no-frame unchanged) (item 10).
- `sdk/ui/kit/tokens.ts` (+ kit snapshot): freshness `stale` English label "Needs update" → "To review",
  `pinned-behind` → "Kept at an older version" (same words as the part states) (items 4, 5).
- `shell/notify/notify.ts` (+ test): a result shown in the single message slot before the status bar mounted moves to
  the status bar when it claims the slot – never shown twice (m-m). `shell/notify/NotificationsMenu.tsx`: no
  "needs a look" notice for the part open in the editor or for a part created in this session (m-l).
- `shell/parts.ts` (+ test): `partShortKey` / `part.short.*` replaced by `railLabel(typeId, displayName)` – the rail
  label is a word of the type's manifest name; `shell/pages/projectModel.ts` `KIND_KEYS` and the `kind.*` /
  `newpart.<type>` labels removed – Parts table, New part menu, rail and breadcrumb all use the manifest name (m-o).
- `shell/i18n/*`: English seam wording (New part, Uses / Used by, New part for this…, Use the new version, To review,
  updates itself, Match fields…, Edit connections …) and new keys for Dependencies (`deps.undoneBar`, `deps.what.*`,
  `deps.effect.follows` …) and the Uses dialog (`io2.*`); `FORBIDDEN_EN_TERMS` + an i18n test over the catalog and
  the English literals of shell screens (item 4). `shell/canvas/keyboard.ts` (+ `graph.test.ts`),
  `shell/mapping/slot.tsx`: same wording.
- `shell/main.tsx`: the page error banner is dismissed when the page (route) changes – it never follows the user to
  Projects / Settings; editors' `frame.notify(…, 'danger')` now goes to that part's status bar (danger tone) instead
  of the page banner (m-k). `docs/dev/editor-contract.md` updated (routing, identical publications, slim ribbon).
- `shell/css/pages.css`: Dependencies last-change bar, Settings segmented-control labels.
- `app/index.html` / `app/shell-demo.html`: English page titles (`lang="en"`).
- Not changed (out of scope / other owners): the Polish option summary in the Finishes option switcher
  ("0 m² wykończeń; płytki 0 szt." – computed in `types/cladding`), Polish remark texts of the floor plan
  (`types/floorplan`, S3), "Plot and garden" as the name of a Home starting point (not a type).

## UXV2-S3 – floor plan on the editor contract (pilot) · API changes and the API freeze
- **The pilot needed NO change to `sdk/chrome.ts` or `sdk/frame.ts`.** `types/floorplan` uses only what S2 shipped:
  `useEditorChrome(props, build)` (no deps), `frame.setObjectAnchor`, `frame.openPane`, `frame.report`, `frame.notify`,
  `frame.onReveal`, `frame.dispatchGrouped`, `ChromeCommand.action` / `shortcut`, `ViewItem` `menu`, `PropsSection`
  tiers, `data-canvas-focus`. Reference for S4/S6: `types/floorplan/editor/{chrome.ts,objectActions.ts,PropsPane.tsx,
  ListPane.tsx,CatalogPane.tsx,Editor.tsx}`.
- **UXV2-S3 API changes (host, additive, tested):**
  1. `shell/editor/v2/panes/SelectionRemarks.tsx` (new) + three lines in `shell/editor/EditorHost.tsx`: the host renders
     the remarks of the selected elements (To fix first, with the one-click fix → same `fix()` path as the Check pane,
     test id `selfix-<problem id>`) at the top of every v2 editor's Properties pane (spec §6 "inline To fix card").
     Editors do not read problems themselves. Test: `panes/selectionRemarks.test.tsx`.
  2. `shell/editor/EditorHost.tsx` focus-mode key: an `F` the editor already handled (`event.defaultPrevented`, e.g. the
     second key of the "Z F" Zoom-to-fit sequence) no longer toggles focus mode (architect finding "Z F hides the ribbon").
- **Edits outside S3's Owns column:** `engine/rules.ts` (+ `engine/rules.test.ts`): rule problems now carry
  `text: { en, pl }` (title, line break, explanation – split at the first " – "), `basis` (`regulation` with the WT 2026
  citation without the rule id – e.g. "WT 2026 §70 ust. 1 (formerly WT 2002 §75 ust. 1)" – or `practice` "Good
  practice, not a regulation"), English `hint` and English fix labels; `message` / `source.label` stay as before (Polish,
  legacy consumers; Pro still shows the rule id from `source.rule`). `shell/editor/v2/v2.test.tsx`: the floor plan left
  the "legacy ribbon captured" list (it declares v2 chrome). `docs/dev/e2e/run.mjs` (new-house unchanged, r07-replay /
  room-height / deps-review find "Place a room" and the Height field in the Properties pane, editor-contract checks the
  floor plan's v2 Draw tab and runs the legacy check on the first part that still uses setRibbon, new flow
  `plan-keyboard`), `docs/dev/a11y/audit.mjs` (pages `plan-list`, `plan-catalog-pro`).
- **Floor plan data (own area):** `Problem.text` (English) for every check in `types/floorplan/compute.ts`; drawing-
  consistency remarks carry no `basis`; `face-no-seed` has the one-click fix "Place a room" (`floorplan.addRoom`),
  `room-two-seeds` "Delete R03". New plans default to "Ground floor", clear height 2 700 mm, wall top 2 950 mm. Library
  type names are shown in English (`presets.ts enName`; kernel/library.ts keeps the Polish catalogue names).
- **Notes for S4 / S6 (lessons of the pilot):**
  - Pane content is rendered by the host, outside the editor's `.mh-editor` element. Use kit components; to keep a
    legacy `sdk/ui` row (ParamRow, claim stacks) styled, wrap the pane content in `<div className="mh-editor …">`.
  - On-object actions that edit a field ("Rename", "Length"): `frame.openPane('props')`, then focus an element marked
    with a data attribute on the next animation frames (`PropsPane.tsx FOCUS_ATTR`, `Editor.tsx focusField`).
  - Keep the canvas out of chrome updates: memoise it and hand it stable callbacks (`PlanCanvas`, `useStableFn`). The
    e2e `plan-keyboard` reads `window.__mhCount.fpCanvas`: 0 canvas renders for tab / Basic|Pro / pane switch / pane
    close+open.
  - The editor may keep its own key handling for keys it needs (Esc, Tab, digits, sequences): handled keys are
    `preventDefault`ed and the host then skips them; keys it leaves (e.g. `O` for Window) are bound by the host from the
    declaration.
  - `?sel=<urn>` is honoured on open through `props.selection`; the view is not re-zoomed on open (stable canvas: the
    restored view of the tab wins). "Show on the plan" (Check pane) zooms through `frame.onReveal`.
  - Nudges merge into one undo step with `frame.dispatchGrouped(type, payload, 'nudge:<ids>')` (resisted values still go
    through the decision bar).
- **Requests (not done here):** (1) host/S1b – the canvas share at 1440×900 is 54 % with the pane open and 74 % closed
  (architect asks ≥ 60 / ≥ 80 %): the two-row ribbon (83 px) and the 340 + 72 px pane column are host layout; (2)
  host/S1b – Undo is disabled when the top of the project-wide stack belongs to another part (finding m-c): needs a
  per-part undo policy decision; (3) phone/S6p – the on-object toolbar overflows at 390 px; (4) kernel – closing corner
  of a typed exterior rectangle and partition ends inside exterior layers (finding m-a) are join-solver issues;
  (5) kernel/rules – remark texts still say "in the inspector" (`kernel/rules/building.ts`).

### API FREEZE (end of S3) – `sdk/chrome.ts` and the v2 members of `sdk/frame.ts`
`sdk/chrome.ts` (EditorChrome, ChromeCommand, ChromeTab, ObjectToolbar, ObjectAnchor, ViewItem incl. `menu`, ViewBar,
PaneId, PaneContext, PaneSlot, ChromePanes, ChromeStatus incl. `tone`, CHROME_LIMITS, chromeProblems/Commands/CommandIds,
chromeSignature, trampolined, visibleCount, defineChrome) and the v2 members of `EditorFrame` (`setChrome`,
`setObjectAnchor`, `mode`, `openPane`, `report`, `onReveal`) plus `useEditorChrome(props, build)` (no deps) are
**frozen as contract version 1.0** at the S3 commit. S4 and S6 build on exactly this version. From now on changes are
additive only (new optional members → minor version, recorded here); anything breaking needs the tech lead's approval
and a major version. The host-side additions above (Properties-pane remarks, F guard) are behaviour, not API.

## UXV2-S6p – phone layout (info for S3 / S4 / S6a–e / S7)
- **What the phone is now.** Below 768 px (and landscape phones < 520 px high, the S1b media query) `shell/main.tsx`
  renders the lazy `shell/phone/PhoneShell` instead of the desktop layout: a header (back, title, save state), the page,
  and a bottom navigation with exactly four links – Project · Measure · 3D walkthrough · Comments (`phone-nav-*`).
  Screens (`shell/phone/screens.tsx`): projects list (Home/Projects), project overview (stage, To fix, parts by group
  → view-only part, "Measure a room", "Share project"), `#/walk` (opens the project's `myhouse.model` part; honest
  states for no project / no model / several models), `#/comments` (empty state + Share – no comment model yet),
  and "Open on a computer to edit" (`phone-desktop-only`) for catalog, settings, data sources, new part, and the
  project tabs other than the overview, with Measure / 3D walkthrough / Comments / "Send this link to my computer".
  Which route shows what is pure and tested: `shell/phone/routes.ts` (`phoneScreen`, `navKey`).
- **Routes (S1b file, edited as agreed).** `shell/router.ts`: one marked block importing `shell/phone/routes.ts`,
  `| PhoneRoute` in `Route`, one parse line after S5's, `case 'walk': case 'comments'` in `formatRoute`.
  `shell/main.tsx`: `PAGES.walk/comments` (desktop renders the same content in a page), `PAGES.capture` →
  `shell/phone/MeasurePage` (moved from `shell/pages/capture.tsx`, deleted), the phone branch, phone.css no longer
  imported eagerly (it loads with the phone chunk), Rail/TopBar no longer conditional.
- **Removed (replaced by the phone shell):** `BottomNav` (chrome.tsx), the phone branch of `TopBar` and its
  `onSwitcher` prop, `PhoneSwitcher` (TabBar.tsx), `PhoneToolbar` and the `phoneToolbar`/`isPhone` props and
  `.is-sheet` pane of `EditorFrameV2` (S2 area, phone branches only). `CommandPalette` (overlays.tsx) is no longer
  mounted anywhere (it was phone-only); S7 may delete it.
- **Editors on the phone (S3, S4, S6a–e – please read).** `EditorHost` forces `readOnly` on the phone
  (`readOnly = pastView || isPhone`; the past-version banner uses `pastView`) and renders `shell/phone/PartViewer`
  instead of the frame: an explanation line, the editor, and – when something is selected – a bottom sheet (below the
  drawing, never over it) with the **Properties slot rendered with `{ mode: 'basic', readOnly: true }`** (legacy
  editors: the host's `PartProps`) and the comments placeholder. No ribbon, pane switcher, status bar or tools.
  The editor is rendered inside the new additive `PhoneViewerContext` (`sdk/ui/Overlays.tsx`, exported from
  `sdk/ui`): **`useIsPhone()` returns false inside the viewer**, so editors draw their framed layout and need no phone
  code. Requests: (1) **S3 floor plan**: drop the `framed = !!frame && !phone` phone branch, the phone keypad button,
  the phone BottomSheet inspector and the own `fp-inspector` once the Props slot exists; the read-only toast says
  "Past version – read-only." even on the phone – use the host's reason (`frame.readOnly` without `?at=` is the phone
  view) or say nothing; the empty-plan hint "Draw walls with the Wall tool" should not show when `frame.readOnly`.
  **Update after rebasing on S3 (aed56b5):** S3 removed `fp-inspector`/`fp-ribbon`/`fp-main` and hides "Draw walls"
  when read-only, so the interim `phone.css` rules are deleted. Inside the viewer `useIsPhone()` is false, so the
  floor plan's remaining phone bits (keypad button, phone hint) are never taken; S3 may delete them. No edit to
  `types/floorplan`. The phone sheet also shows S3's `SelectionRemarks` (read-only) above the Properties slot. (2) S4a model: its
  own phone detection (`window.innerWidth < 768`) still picks 3D mode on the phone – good; please also hide editing
  affordances when `frame.readOnly` (the "Properties" button is fine). (3) S6a–e: `useIsPhone` layout branches can
  go – inside the viewer they are never taken.
- **Measure (types/survey/capture, S6p-owned).** The guided wall-by-wall screen is `guided.tsx` (per Phone.dc.html);
  pure helpers `wallSlots`, `oppositeIndex`, `plausibility`, `upsertDraft` in `logic.ts` (tested). Readings go to the
  phone outbox first (localStorage `myhouse.capture.v1.<ws>.<survey>`); the outbox is sent as one change
  (`survey.captureBatch`) by itself when the phone is online and the room is done (or the user is on the room list),
  manually with "Send n measurements". **Request (S6c, `types/survey/model.ts`/`commands.ts`): an additive optional
  `photo` (blob path) on `Reading`/`AddReading`** – until then "Add photo" stores the picture in the project
  (`runtime.stageFile`, re-encoded through a canvas so EXIF/location is dropped; undecodable photos are refused) and
  links it as `note: "Photo: <path>"`. "Connect laser meter" says honestly that meters cannot be connected yet
  (E26-F03-S01 not built). The sketch mode (no plan) still uses the keypad sheet.
- **e2e / audit (`docs/dev`).** New flows `phone-nav`, `phone-view`; `phone-capture` redefined (phone: room drawn at
  desktop width, then offline: four walls, plausibility, "Saved on this phone", "No signal", Send disabled; online
  → "Sent to the project"); `startTemplate` starts projects at desktop width (no start cards on the phone);
  `openParts()` reads the parts from the phone overview on the phone; `new-house`/`pdf-start`/`editor-contract`
  accept the phone viewer. `audit.mjs`: pages `measure` (#/capture), `comments`, `walk`.
- **Files touched outside S6p's Owns column:** `sdk/ui/Overlays.tsx` + `sdk/ui/index.ts` (PhoneViewerContext),
  `shell/router.ts`, `shell/main.tsx`, `shell/chrome.tsx`, `shell/TabBar.tsx`, `shell/editor/EditorHost.tsx`,
  `shell/editor/v2/EditorFrameV2.tsx`, `shell/i18n/index.ts` + `shell/i18n.test.ts` (new `shell/i18n/phone.ts`),
  `shell/pages/capture.tsx` (moved to `shell/phone/MeasurePage.tsx`), `docs/dev/e2e/run.mjs`, `docs/dev/a11y/audit.mjs`.

## UXV2-S4c – Sheets for print on the editor contract
- **Migrated** (`types/sheet/editor/`): `SheetEditor.tsx` renders only the canvas (page strip + true-scale sheet with
  the placed drawings as focusable, draggable boxes, `data-canvas-focus`); `chrome.ts` (pure builder: tabs Sheet / Check,
  trailing Export ▾, More tools = Arrange one per sheet / in a grid / Issue revision, Ctrl K = move / delete sheet,
  on-object toolbar of a placed drawing), `PropsPane.tsx` (main / More settings "Title block and set" / Technical data),
  `drawings.ts` (the project's drawings and schedules). `sh-bar`, `sh-banner`, the in-canvas inspector and the 5 toasts
  are gone (results → `frame.report`, failures → `frame.notify(…, 'danger')` with a human sentence, details in the console).
- **API request (UXV2-S4c API requests) – additive host extra, no change to `sdk/chrome.ts` / `sdk/frame.ts`:**
  `hostExtras(props).decide?(d: PartDecision | { id, dismiss: true })` (`sdk/host.ts`, type `PartDecision` exported from
  `sdk/index.ts`). Host: `shell/editor/v2/partDecision.ts` (`decidePart`, tested in `partDecision.test.ts`) and two
  lines in `shell/editor/EditorHost.tsx` (`stable.decide`, spread into the editor props next to `stageFile` / `notify`).
  It raises a `decision` notice tagged with the part (Notifications + `PartBanner`), id scoped `part:<id>:<decision>`;
  the same text again keeps the notice in place and only swaps the handlers. The sheet uses it for "These sheets changed
  together with Ground floor plan … Show what changed · Reviewed" (spec §7). Any v2 editor may use it.
- **"To review" (spec §2/§7, E09-F03-S02):** the engine marks a `review` connector stale only after a first
  `core.refresh` (connectors made by `core.connect` have no `accepted` hash), so a freshly wired sheet never became
  "To review". The sheet keeps its own baseline instead: `SheetSet.seen` (connector → `digestOf(payload)`, additive),
  recorded by `sheet.placeView` / `sheet.arrange` (`seen` in the payload) and by the new `sheet.markReviewed`. The
  output lists `review: { connector, sheets, digest }[]`; the editor shows it in the page strip ("· To review"), the
  Properties pane, the decision banner and the Check pane ("Mark as reviewed" check action). **Host/S5 follow-up:** the
  part-state pill still comes from the engine freshness – it could also read `outputs.pdf.review.length` for sheets.
- **Wiring (finding N2):** no shell change was needed. The editor lists every drawing / schedule of the project –
  connected or not (`drawings.ts SOURCE_PORTS`: producer type id + output port, the same strings `suggestedSources`
  uses; read through `props.outputOf`) – and placing one that is not connected sends `core.connect` + `sheet.placeView`
  in ONE `props.transact` (one undo step). A new "Sheets for print" part opens on "Your project has 3 drawings ready to
  place: Ground floor plan, Section A-A, Elevations · **Place all drawings**". The creation dialog still preselects a
  source only when there is exactly one candidate (Drawings stays "— none —" with several drawings); with the editor-side
  wiring that field no longer matters – S5/S1b may drop the Inputs step for `myhouse.sheet` or hide multi-source ports.
  A section that has no cut line yet (its drawing holds only the note "Narysuj linię przekroju…") is not offered until
  it has geometry (S4a finding D1: default section line).
- **Scales (D2/M2):** `FIT_SCALES` / `SCALE_PRESETS` are standard only (1:10 … 1:1000, no 1:75 / 1:150 / 1:250); the
  preferred scale is the set's view template (Permit → 1:100); `layout.ts fitPaper` puts a drawing that does not fit
  on a larger sheet (A3 → A2) before it drops to the next standard scale; `arrange` sheets carry `size` (additive).
  Print checks (`compute.ts sheetProblems`, plugin `checks`): "Does not fit on the sheet at 1:n" (To fix, basis
  "Check before print", one-click fix to the standard scale that fits), non-standard scale (To consider, fix), "Changed
  together with its drawing", "Changed since revision A was issued".
- **One title per drawing / labels (D2, M3):** a drawing that carries its own title (layer `title`) gets no extra
  label under the view, and its own "skala 1:n" captions are hidden when the sheet has a single scale (the title block
  states it). Opening labels (layer `openings`) are decluttered at the view's real scale (`declutterTexts`, memoised).
- **Names (m4) / units (m-p) / English:** the stamp under the title block uses the part name (never the component id);
  view titles come from the project drawing names ("Section A-A", "Elevations"); paper positions in the Properties pane
  follow the user's length unit (status bar "Units"); the old "Units cm/mm" select is "Dimensions written in (title
  block)" under More settings; new sets are titled "Sheets", default sheet titles "Sheet A01"; compute output English.
- **Edits outside `types/sheet/**`:** `sdk/host.ts`, `sdk/index.ts` (decide, above); `shell/editor/EditorHost.tsx`
  (3 lines); new `shell/editor/v2/partDecision.ts` + test; `shell/editor/v2/v2.test.tsx` (sheet left the legacy-ribbon
  list); `shell/parts.ts` (`FIRST_WORD` + 'sheet': rail label "Sheets" for the manifest name "Sheets for print") +
  `parts.test.ts`; `sdk/drawing/sheet.ts` (title block label "Workspace / project" → "Project" – the forbidden word was
  printed on every sheet); `docs/dev/e2e/run.mjs` (flow `sheet-export`); `docs/dev/a11y/audit.mjs` (pages
  `sheet-props` (+ reflow), `sheet-pro`, `sheet-check`; a sheet part is created after seeding).
- **Gaps (mockup commands with no implementation – not declared):** Text on a sheet; Check › Show recent changes and
  Compare with previous version; Export ▾ DWG for consultants, IFC model, Preview link; Title block designer/logo
  template; sheet index as the first sheet (E19-F02-S01); revision clouds; A1 format; splitting the four elevations
  over two sheets (today: A2 at 1:100, else 1:200); drawing-internal Polish texts of producers (ELEWACJA PÓŁNOCNA,
  "Poziomy: …", "Narysuj linię przekroju…") belong to `types/section` / `types/floorplan`.
- **Notes for S6p (phone viewer):** the canvas is phone-agnostic (no `useIsPhone`); under 768 px the page strip turns
  horizontal (CSS only, reflow). The sheet's Properties slot renders standalone in a bottom sheet.
- **Versioning (AGENTS.md rule 3) – review round:** `myhouse.sheet` 1.0.0 → **1.1.0**, all additive: part field
  `SheetSet.seen` (defaults to `{}`; old parts parse unchanged), new command `sheet.markReviewed`, optional payload fields
  `sheet.placeView.seen / sheetSize` and `sheet.arrange.seen / sheets[].size`, new output fields `pdf.views` /
  `pdf.review`, new check `sheet.print`. No migration needed.
- **Review fixes:** own-titled drawings (sections, elevations) always print the scale they are shown at under each title
  ("scale 1:200"; the producer's baked "skala 1:100" caption is dropped – `pages.ts trueScaleCaptions`); placing a
  drawing that already has a baseline never re-sends `seen` (another sheet's "To review" survives); Arrange fills in the
  baseline only where it is missing; a cancelled drag (`pointercancel` / `lostpointercapture`) writes nothing
  (`editor/drag.ts ViewDrag`); the decision is dismissed when the editor closes or turns read-only.
## UXV2-S6b – finishes: tile layout (`types/cladding`) and room card (`types/room`) on the editor contract

Both editors call `useEditorChrome` and render only the canvas (no `setRibbon` / `setStatus` / own toolbars or
panels; the phone branches are gone – S6p forces `frame.readOnly` on phones). No contract change.

**Touched outside the stage's folders (smallest possible, for the merge):**
- `shell/editor/EditorHost.tsx` – the host `OptionsBar` (variants A/B/C in the ribbon extra) renders only for editors
  still on the legacy adapter: `isOptionsPlugin(plugin) && !isPhone && legacy && (…)`. The tile layout is the only
  type with `sdk/options` and now shows its variants itself ("Compare variants" + the Variants view, trailing menu
  "Variant A ▾"). S7 can delete `shell/editor/OptionsBar.tsx` and the `.sh-options*` CSS.
- `shell/editor/v2/v2.test.tsx` – `myhouse.cladding` removed from the legacy "ribbon captured" list.
- `docs/dev/e2e/run.mjs` – `option-switch` rewritten for the Variants view; new flow `finishes-tiles`; helpers
  `createFinishesPart`, `openPane`, `openVariants`.
- `docs/dev/a11y/audit.mjs` – creates a Finishes part (room typed by hand, tiles laid) and a room card in the seeded
  project and audits `finishes-props|pro|list|catalog|variants` and `room-props` on both viewports.
- `sdk/ui/kit/components.tsx`, `sdk/ui/kit/kit.css` – the `TextArea` above.

**`myhouse.cladding` 1.0.0 → 1.1.0 (additive, no migration):**
- `cladding.setTileSize { surface, band?, length_mm, width_mm, replace? }` – one step from nothing to a tile band, and
  the size fields of Properties. The band keeps its piece kind (tiles / boards / panels / veneer); the size lives in a
  plain local product of that kind (`tile-<L>x<W>`, `board-<L>x<W>` …, created once). A library product or a named
  local product is never resized or replaced silently: without `replace: true` the command fails; the UI offers it
  only as the explicit button "Replace with a plain L × W mm piece".
- `cladding.addFreeRoom { name?, width_mm, length_mm, height_mm }` – a floor and four walls as free-form surfaces. One per
  part (fails when the part already has a floor: a second room needs its own Finishes part).
- Engine (perf, no data change): each option is laid out once per state and shared by the layout output and the
  variant measures (`optionLayoutCached`), and each surface once per content (`layoutOf` cache); before, every compute
  laid every option out twice. Cladding 300-step fuzz: main 7.4 s · S6b before 52 s · after 8.6 s.
- `BandDesign.originSet?: 'auto' | 'hand'` (finishes.yaml) – set by `cladding.setOrigin` (new optional payload
  `source`, default `'hand'`; the optimisers send `'auto'`). "Optimise all surfaces" keeps only `'hand'` start points.
- Options are still `sdk/options` (`cladding.option.*`); options.yaml unchanged.

**`myhouse.room` stays 1.1.0:** its parts and commands are unchanged (only labels, drawing titles and the editor).

**Kit addition (S1a area, additive):** `TextArea` in `sdk/ui/kit/components.tsx` (+ `.ds-textarea` in `kit.css`) –
same field frame as `Input`, keeps line breaks; used for the room card's Notes.

**Notes for later stages:**
- Selection = the surface on the drawing: `props.selection` holds the surface URN (Problem.urn), so `sel=` links
  and the Check pane's "Show" open exactly that surface (architect M1).
- Checks now carry English `text` + `basis` (all "To consider", good tiling practice); the variant summary is English.
- Not owned, still Polish: `kernel/tiles` quantity derivations (shown only in Pro › Technical data) and
  `sdk/drawing` finish legend labels / `finishKind().label.pl` (room drawings' legend). Owners: kernel / sdk.
## UXV2-S4b – site editor on the editor contract (wave 4) · API requests and notes
- **No change to `sdk/chrome.ts`, `sdk/frame.ts` or the host.** `types/site` uses only contract 1.0: `useEditorChrome`,
  `frame.setObjectAnchor`, `openPane`, `report`, `notify` (warnings only), `onReveal`, `dispatchGrouped`, `action` /
  `shortcut`, `PropsSection` tiers, `data-canvas-focus`. Files: `types/site/editor.tsx` (canvas only),
  `types/site/ui/{chrome.ts,PropsPane.tsx,ListPane.tsx,balance.ts,chrome.test.tsx}`, `types/site/checks.ts`.
- **Finding m-k (stale distance remark) – cause and fix.** The editor ran `placementCheck` once when the building was
  placed and pushed the result through `frame.notify` (page banner) and its own message line; neither was recomputed
  on rotate / move / undo, so the banner kept 3.51 m while the drawing showed 3.11 m. The engine check
  (`site.placement`) only covered drawn setback lines. Now: no remark is computed in the editor; `types/site/checks.ts`
  runs the WT 2026 §11 boundary check (4 m with windows/doors – §11 ust. 2 pkt 1, 3 m without – §11 ust. 1, 4 m
  assumed without window data; setback lines win when larger) after every command, with English `Problem.text`,
  `basis` and a one-click "Move the building … away" fix (`site.nudgeGeo`). Remarks are pinned to
  `<ws>/<site>#building` (shown by the host at the top of Properties when the building is selected) and parcels to
  `<ws>/<site>#parcel-<id>`; remark ids are per edge (`site.boundary.<parcel>.<edge>`) so the Check pane updates in
  place. e2e `site-plot` asserts the Check pane names the drawn distance before and after a keyboard rotation and
  after Ctrl Z.
- **Contract (done here, additive, AGENTS.md rule 3): SitePlacement@1.1.0** (`contracts/site.ts`, `contracts/index.ts`,
  `contracts/site.test.ts`) – optional `facades: { urn?, footprint, openings: boolean | null }[]`: the outside walls of the
  placed building with a per-wall openings flag (null = the plan gives no window data). 1.0.0 stays registered
  (SUPERSEDED_V1). Chosen over a site-private extra key: a check can only read the part's own declared outputs, and a
  per-wall FLAG (not the openings) means moving a window along its wall does not re-hash `site` for consumers (model,
  garden) – only wall geometry (which already changes `footprint`) or the first / last opening of a wall does.
- **Boundary check after the code review (`types/site/boundary.ts`, boot):** per outside wall and per plot side, segment to
  polygon both ways (reflex plot corners), 4 m for a wall with windows/doors FACING the side (host wall direction,
  never the opening's outline), 3 m otherwise; side roles (`ParcelPart.edgeRoles`, command `site.setEdgeRole`:
  neighbouring building plot – default – or road: no WT minimum, setback line only); exceptions for blank walls
  (`SetbackPart.kind: 'allowance'` from the local plan: 1.5 m or on the boundary; plot ≤ 16 m wide along its marked
  road side); unconfirmed exceptions for blank walls at ≥ 1.5 m or on the boundary (no local plan notes, unmarked
  narrow plot, no 16 × 16 m square – unverified) → "To consider"; a windowed wall below 4 m is always "To fix"; ≤ 50 mm = on the boundary, never outside; worst violation per side. The "Move the
  building away" fix is simulated with the same check and offered only when it clears the side without a new
  warning; otherwise the remark says the plot is too narrow for both minimum distances. Citations keep "verify in
  WT 2026" where paragraph numbers are not verified.
- **Boot bundle:** the check needs only `boundary.ts`; the editor-only placement helpers (`placement.ts`) stay lazy.
- **Moved out of the editor:** the `st-toolbar` icon row and the `st-side` tab panel (Parcel · Placement · Layers ·
  Context · Terrain · Sun · Files) are gone. The sections live in the Properties pane, opened by the ribbon
  (Insert › Background map → layers, Neighbouring buildings → surroundings, Terrain heights → terrain; Check › Sun and
  shadow → sun; Ctrl K "Import or export files"). Pan is the default gesture (drag always pans; Ctrl K "Pan the map",
  V). Place info → More tools. CRS / cursor E N / scale → status facts (Pro). Offline / failing map layers → a kit
  `Banner` on the canvas. Basic shows "Rotation" and "Ground floor level (m above sea level)"; Pro shows "x-axis
  bearing (° from grid north)", "±0.00 elevation (m, EVRF2007)" and the coordinate-system fields. Grid label on the
  map: "Grid squares: 10 km" (was "siatka 10 km").
- **Keyboard (map):** arrows pan, + / − zoom, Enter picks the map centre in Place / Pick / Info / Draw; with Move
  building (M) the arrows move the building 10 cm (Shift 1 m) and `[` `]` rotate it 1° (`{` `}` 0.1°) about the
  footprint centre (finding m3 pivot kept) – consecutive moves / turns are one undo step; Esc returns to panning, then
  clears the selection. Place building P, Plot boundary G.
- **Mockup gaps (not built – no command exists today):** Select V on the plot, terrain editing (Teren T), Driveway and
  path, Terrace, Fence, Dimension on the site, Plants / Shed / From catalog, Neighbour building drawing, Compare
  variants, the Catalog pane (plants), plot balance limits from the local plan (E13-F01-S02 – the balance shows plot
  area, footprint, built-up share and nearest boundary; biologically active / paved shares are "—" with the reason).
- **Edits outside `types/site`:** `shell/editor/v2/v2.test.tsx` (site left the legacy-ribbon list),
  `docs/dev/e2e/run.mjs` (new flow `site-plot`), `docs/dev/a11y/audit.mjs` (creates a Site part in the seeded project;
  pages `site-props`, `site-list`, `site-props-pro`), this file.

## UXV2-S4a – building model ("Massing and roof") on the editor contract
- **No change to `sdk/chrome.ts`, `sdk/frame.ts` or the host.** `types/model` uses contract 1.0 as frozen at S3:
  `useEditorChrome(props, build)`, `frame.setObjectAnchor`, `frame.openPane`, `frame.report`, `frame.notify`,
  `frame.onReveal`, `ViewItem` segmented + menu, `PropsSection` tiers, `data-canvas-focus`. New files:
  `types/model/editor/{chrome.ts,objectActions.ts,PropsPane.tsx,ListPane.tsx,chrome.test.tsx}`; removed `me-pane`,
  `me-status`, `me-ribbon`, `me-navbtns`, the `me-options` overlay, `HeightPanel.tsx` and every phone branch.
- **Edits outside S4a's Owns column:** `shell/editor/v2/v2.test.tsx` (model left the "legacy ribbon captured" list),
  `docs/dev/e2e/run.mjs` (new flow `model-roof`, appended before the runner), `docs/dev/a11y/audit.mjs` (pages
  `model-props`, `model-list-pro`, `model-check`; `{model}` = the seeded project's building model).
- **Check remarks** (`types/model/compute.ts`): `Problem.text` `{ en, pl }` for every kernel remark; a trailing
  "(WT §68)" citation becomes `basis: { kind: 'regulation', label: 'WT §68' }` ("not binding for single-family houses" →
  `practice`); drawing-consistency remarks carry no basis (as the floor plan's). `message` stays Polish (legacy).
- **D1 (for S6d – types/section):** the model side of the roof data is consistent: Geometry.Building `roofs[].outline`
  is the eaves outline (wall plate + overhang), `ridge_mm` the top of the planes, so `eaves = ridge − tan(pitch) ·
  half of the shorter side` equals the kernel's `wall plate − overhang · tan(pitch)` for a gable whose ridge runs along
  the longer side (test `chrome.test.tsx › roof data read by the sections`). New roofs from the 3D editor now choose
  that ridge direction (`scene/roof.ts defaultRidgeAxis`; before: always left–right). The section still assumes
  every roof is a gable with the ridge along the longer side – wrong for hip / mono roofs and for a ridge the user
  turned. **Request:** additive optional fields on `Geometry.Building` roofs (`kind`, `ridgeAxis`, `eave_mm` – the
  model can publish them) and `types/section` reading them; contract change needs the tech lead (contracts/building.ts).
- **Requests (not done here):** (1) host/S1b – canvas share at 1440×900 is 54 % with the pane open and 73 % closed (the
  3D view fills 100 % of the editor region; the 83 px ribbon and the 340 + 72 px pane column are host layout – same
  numbers as the floor plan); (2) host – the view-bar "View options" menu opened upwards draws an empty rectangle above
  it when the menu is taller than the space (seen with 11 items; the model now keeps 7 there and moved 3D quality and
  camera views to Ctrl K); (3) phone/S6p – the phone toolbar lists the Roof tab's commands (Select, Roof shape, Slab …)
  although the phone is read-only.
- **Gaps (mockup commands that do not exist – not declared):** Walk mode (view bar "Walk", "Walk through the house"),
  sun date / time and shadows (view bar "Sun: 21 June, 12:00", "Sun and shadow"), Dormer, Roof window, Chimney,
  Facade, 360° panorama, Walkthrough link, Show recent changes, Catalog pane (roof windows, coverings), covering /
  gutters / knee wall fields of the roof, editing per-side slopes in Properties (`model.putRoof` already takes `edges`:
  the 3D editor passes them through on every put – even sides get an edited pitch / overhang on every side, roofs whose
  sides differ show their real values read-only with an explicit "Make all sides the same" (one undo step); a per-side
  editor in Properties is the gap).
- **Review fixes (S4a):** `edges` were dropped by every Properties put (silent shape change) – fixed with tests; the shape
  without a stored ridge direction falls back to the longer side of the level (kernel default); `ModelViewer` disposes
  the renderer and removes its canvas when the start fails after attaching it (no orphan WebGL contexts on "Try again").

## host-canvas – host frame density (E02-F01-S02 / E02-F06-S05)

- **Problem:** at 1440×900 the canvas region had 50–54 % of the window with the pane open and 68–73 % closed (floor
  plan, 3D, finishes, sheets – same host layout; the floor plan's empty-part strip took another 47 px). Answers the
  S4a request (1) above.
- **Done (host):** one 40 px ribbon row (tabs | commands … trailing · Undo Redo · Basic|Pro; wraps when it does not fit,
  tool letters and Undo / Redo words hide below 1360 px of ribbon width); status bar 24 px; pane default 20.5 % of the
  window between 260 and 320 px (`defaultPaneWidth`), splitter keys arrows / Shift / Home / End / Enter, double-click
  = default, width stored only when the user resizes (`PaneState.width` optional; a stored 340 – the old default that
  every toggle used to write – counts as "not resized"); pane switcher 72 px including its border (was 72 + 16), active
  item no longer bold (labels fit at 12 px); the empty-part strip (`ModesStrip`) floats over the empty canvas
  (`EditorFrameV2` prop `canvasNotice`) instead of pushing it down. Tokens: `--ribbon-h` 40, `--status-bar-h` 24,
  `--pane-w` 320, `--pane-min-w` 260, `--pane-max-w` 640, `--rail-w-editor` 48 (`LAYOUT` mirrored).
- **Result (1440×900, Basic = Pro):** 62.3 % pane open / 80.3 % closed in plan, 3D, plot, finishes and sheets
  (1280×800: 60.3 % / 77.9 % – the targets are defined at 1440×900). e2e flow `host-canvas` fails below 60 / 80 %.
- **Outside the host frame (S1b owns the rail, minimal):** `shell/main.tsx` sets `.is-editor` on `.sh-app` on the
  component route; `shell/chrome.tsx` rail items get `title={label}` (tooltip while the labels are hidden). The 48 px
  icon rail itself is CSS in `shell/css/editor.css` (`.sh-app.is-editor`), S1b's `chrome.css` is unchanged. S1b may
  move it into `chrome.css` or make it a user choice.
- **Editors with hard-coded heights (not changed, for their stages):** `types/lighting/lighting.css` `.el-side
  { max-height: calc(100vh - 200px) }`, `types/furnishing/furnishing.css` `.fu-cat, .fu-side { max-height: calc(100vh -
  160px) }` – legacy side panels sized against the old chrome; they should fill the canvas region / move to panes.
- **Not done:** a real overflow menu for the ribbon row (it wraps to a second row when a tab's commands do not fit –
  e.g. long Insert labels below ~1250 px); the top bar (48 px, S1b) is unchanged.

## UXV2-S6a – interiors kit: furnishing, kitchen, bathroom, lighting, plumbing on the editor contract

All five editors call `useEditorChrome` (through one shared component) and render only the canvas; no `setRibbon` /
`setStatus`, no own toolbars or side panels, no `useIsPhone` branches. No contract change (`sdk/chrome.ts` untouched).

**New shared folder (logged as requested by the plan: "sdk/ui/KitView.tsx"):** `app/src/sdk/ui/interiors/`
- `InteriorsEditor.tsx` – the ONE editor shell: SVG canvas (`data-canvas-focus`, controlled view, zoom for the host
  view bar), Catalog → "click a product, then a place" (keyboard: Enter on a card, arrows move a cross 100 mm / Shift
  10 mm, Enter places), selection (props.selection URNs, `sel=` and `frame.onReveal`), drag-move, arrow nudges
  (10 / Shift 100 mm, `frame.dispatchGrouped` through the adapter; a façade without grouping sends one move after the
  person stops), R / Shift R rotate, M = move mode (click or arrows + Enter, snaps to the nearest wall face), Delete,
  Enter → Properties (`data-ik-focus`), `frame.setObjectAnchor`; List pane (groups + open requests), Catalog pane,
  Properties pane from the type's adapter. Each type passes an `IkAdapter` (its data + how an action becomes commands).
- `chrome.ts` – `buildIkChrome(def, state, actions)`: main tab Select V │ ≤ 3 catalog shortcuts · From catalog · ≤ 2
  extras │ More tools; Check tab Show remarks · Clearance zones · ≤ 2 extras │ List everything; on-object Move ·
  Rotate · Mirror · Replace product, More Duplicate · Zoom to it · Delete (missing capabilities disabled with reason);
  view bar Room ▾ and type views (Plumbing: Plan | Plumber's sheet, Kitchen: Plan | Fronts).
- `KitView.tsx` (+ `interiors.css`) – the former five byte-identical `kitview.tsx` copies (deleted); token-based CSS,
  no `calc(100vh - …)` heights (host-canvas note: `.el-side`, `.fu-cat`, `.fu-side` are gone with the old panels).
- `points.ts` – shared placement / nudge / replace of service points (lighting and plumbing share command shapes).
- Test: `interiors.test.tsx`. View memory per project + room set: switching between the interiors parts of one room
  keeps the zoom (E02-F06-S06, partly: selection is per part).

**Kernel (new file):** `kernel/interiors/fit.ts` – `wallPenetration`, `pushInside` (architect m2 "fixtures through
walls"; used by furnishing snaps, furnishing and bathroom checks).

**Host change outside the stage (smallest possible, with a test):** `shell/undoScope.ts` `markRouted(csId, scope)` +
`inEditorScope` accepts changesets that editor routed to another part; `shell/editor/EditorHost.tsx` marks
`dispatchTo` and `transact` changesets and a remark fix applied from its Check / Properties pane (a fix may target
a member part). Before, Undo was disabled in the bathroom for every edit it made (all its edits
go to member parts – finding m-c in that case). Test: `shell/undoScope.test.ts`.
*Superseded (per-part undo, owner decision m-c):* `markRouted` and `inEditorScope` are removed; routed changesets
carry `meta.origin` (`Runtime.withOrigin`) and the runtime's per-part undo (`runtime/partUndo.ts`) treats them as the
editor part's own – see editor-contract.md "Undo per part".

**Other files outside the type folders:** `shell/editor/v2/v2.test.tsx` (the interiors types left the legacy-ribbon
list; no editor publishes a legacy ribbon any more), `docs/dev/e2e/run.mjs` (flow `interiors-place`),
`docs/dev/a11y/audit.mjs` (bathroom props/catalog/list-pro/check, kitchen catalog/props-pro).

**Type data (own folders, additive):**
- `myhouse.furnishing` 2.0.0 → 2.1.0: `Item.mirror?` + command `furnishing.mirror` (service offsets flip); snaps keep
  the whole width on the wall and push free placements back inside the room; finding `outside` now says how deep the
  item reaches into the wall and carries a one-click fix "Move inside" (`checks` table column `fix`); placements and
  service-request labels are English.
- `myhouse.bathroom` 2.0.0 → 2.1.0: output `checks` (Table) + check `bathroom.clearances` with only what the set view
  adds – `wc-side` (WC axis < 400 mm from a side wall or the fixture beside it; neighbours filtered by height like the
  furniture checks) and `clearance-door` (free space in front of a fixture overlapping a door swing, info). Remarks the
  furniture part already reports (into a wall, blocked / cut free space) are not repeated. Basis "Good practice (space
  at a fixture), not a regulation" – the interiors checks had no regulation citations to keep; none were added.
- Bathroom edits (`types/bathroom/edits.ts`, review fixes): drawing element ids are member URNs (a plumbing `K1` and a
  lighting `K1` no longer collide); moves keep the reference corner, gap and rotation; nudges go through the
  adapter's `nudgeBy` (summed, one command after a pause – `sdk/ui/interiors/nudges.ts`), keep wall / corner / gap /
  free position / rotation and send nothing when nothing changes. Delta-only clamping (`kernel/interiors/fit.ts`
  `slideAlong`, `extentAlong`) in furniture and bathroom: a legacy item past the limit is never pulled across.
- Furnishing, kitchen, lighting, plumbing checks: English `Problem.text` (title + explanation) and `basis` per finding
  code (drawing inconsistencies – clash, above the ceiling, run longer than the wall – stay "To fix" without basis).

**Notes for later stages:** the bathroom façade cannot use `frame.dispatchGrouped` for member parts (it targets the
own part) – an optional `target` there would let façades group nudges natively. Selection does not carry over between
interiors parts (URNs belong to each part). The Fronts view of the kitchen is the Drawing2D output (read-only).
## UXV2-S6d – derived: section / elevation, schedule, render on the editor contract
- **Migrated** (`useEditorChrome`, canvas only, no phone branches, no own ribbon / tabs / side panels):
  `types/section/editor.tsx` (canvas = the chosen drawing; view bar Show ▾ Section / Elevations / Plan with the line ·
  Scale ▾; tab Section: Select, Section line L, Line through the building, Flip view direction, Elevation ▾),
  `types/schedule/editor.tsx` (canvas = WAI-ARIA data grid: one tab stop, arrows / Home / End / Ctrl Home / Ctrl End /
  Page Up / Page Down, Enter on a heading sorts, Enter on a row selects, Shift Enter / double-click opens at the source;
  column, grouping, filter and calculated-field settings in Properties; trailing Export ▾ CSV / XLSX – `xlsx.ts` is
  imported only when exporting), `types/render/editor.tsx` (canvas = the shot's picture; `scene/shared/still.ts` (three)
  is imported only when rendering; shots in the List pane, shot settings in Properties). No change to `sdk/chrome.ts`,
  `sdk/frame.ts` or the host.
- **Contract (done here, additive, AGENTS.md rule 3) – answers the S4a D1 request: Geometry.Building@1.1.0**
  (`contracts/building.ts`, `contracts/index.ts` CHANGELOG + `GeometryBuildingV1_0` kept registered in SUPERSEDED_V1,
  `sdk/ports.ts` C map): optional roof `kind`, `ridgeAxis`, `eave_mm` and `planes` (plan polygon + plane z = a·x + b·y + c,
  mm). Without planes a consumer rebuilds them from kind / ridgeAxis / eave_mm; without kind it keeps the 1.0 assumption
  (gable along the longer side). Mono without planes: low eave on the min-y (ridge x) / min-x (ridge y) side, as the
  kernel builds it.
- **Producer change outside S6d (types/model, no owner since S4a merged – minimal):** `types/model/compute.ts`
  `geometryBuilding(a, part?)` publishes the four fields per roof (`roofShape`: kernel planes, or the exact per-side
  planes of `roofedges.edgeRoof` when the roof has `edges` – then `ridge_mm` is the exact ridge, as the 3D shows);
  the `building` output passes the part. New test `types/model/roofshape.test.ts` (fields present, planes agree with
  ridge / eave, payload validates as 1.1.0). `myhouse.model` manifest version unchanged (its output port now declares
  Geometry.Building@1.1.0 through `produces`).
- **Section (findings D1, default line, collisions, m7, English):** `types/section/roof.ts` – planes, roof height (lower
  envelope), planes beyond the cut (hips / eaves seen behind the cut are drawn thin), exact profile breaks (the ridge is
  never between samples), `defaultCut` (across the ridge through the middle of the building, 1 m outside the outermost
  wall / overhang on both sides – the cross section that shows ridge and both eaves; without a roof across the shorter
  side). Opening names are no longer printed in sections (they sat on the doors); the roof build-up legend sits right of
  the height chain with a leader; titles sit above everything drawn; the baked "skala 1:n" caption is gone (the sheets
  and the editor state the real scale); elevation windows get a frame, a mullion per ~1 m and dashed opening marks;
  window names under the sill, door names over the head; roof planes hatched; a material legend under each elevation
  ("Façade (finish not set in the model)" – Geometry.Building carries no façade finish). All drawing text English:
  SECTION A-A, NORTH ELEVATION, ridge / eaves / ground / top of wall / top of slab / footing bottom, "±0.00 = finished
  ground floor level", level marks with a decimal point.
- **Schedule:** `myhouse.schedule` 1.2.0 → **1.3.0** (additive: template `joinery`; no migration). New template
  "Door and window schedule (by type)" (`joinery.ts`): types D / G / W / P with mark, drawn symbol, size, sill, count and
  the openings of the type; garage gates are their own category (door ≥ 2.2 m, or ≥ 1.8 m into a garage); Hand (L/R) and
  Uw show "not set" (not in the model – request to the floor plan / library owners: opening hand and Uw on
  Geometry.Level openings / ProductRef). Rooms: columns "Area class (PN-ISO 9836)" (Usable / Service: garage, boiler,
  plant, technical / Circulation: hall, corridor, stairs), "Floor finish" (from the connected finish layout's floor
  surfaces, else "not set"), "Usable area" (usable class only, headroom rule); new room schedules group by class with
  totals per class. Kinds shown in English (`KIND_EN`), new titles English (`setTemplate` stores `title.en`; old Polish
  default titles are shown in English), field list uses readable names (`labels.ts fieldLabel`, editor only), the
  expression check carries English `Problem.text`.
- **Edits outside the stage's folders:** `contracts/building.ts`, `contracts/index.ts`, `sdk/ports.ts`,
  `types/model/compute.ts`, `types/model/roofshape.test.ts` (new), `docs/dev/e2e/run.mjs` (flow `section-elevation`;
  `E2E_SHOTS=<dir>` saves screenshots), `docs/dev/a11y/audit.mjs` (creates section / schedule / render parts; pages
  `section-props` (+reflow), `section-pro`, `schedule-props` (+reflow), `schedule-pro`, `render-props`), this file.
- **Gaps / deferred:** façade materials from finishes (no façade finish in any contract yet); opening hand and Uw;
  type marks on plans matching the schedule (floor plan owner); zoom in the section canvas (scale select only); the
  render editor cannot be exercised end to end without saved cameras in the scene (E-2 saved views still localStorage).
- **Review fixes (S6d):**
  1. `types/model/compute.ts` took `ridgeAxis` from the solved kernel roof (no such field) → always the bbox fallback; now
     the model part's stored `ridgeAxis` (else what the planes say – `ridgeAxisOfPlanes` – else the kernel default).
     Cross-type test `runtime/roof-section.test.ts`: a turned ridge is published with the exact axis and the section's
     default line crosses it (ridge mark = model ridge + build-up within 10 mm).
  2. Joinery: a door is a garage gate only into a garage and from the rules' `DERIVED.vehicleDoorMin_mm` (2200 mm, the
     garage-entrance rule's threshold); a 2.6 m terrace door into a living room stays a door.
  3. PN-ISO 9836 classes (tech lead's reading; labels say "verify"): Usable – main (habitable, kitchen, bathroom, WC,
     other) / Usable – auxiliary (garage in a dwelling, storage, laundry, wardrobe, pantry) / Service (boiler, plant,
     technical installation rooms) / Circulation (hall, corridor, stairs, lobby). A main use in the name wins ("Pokój nad
     garażem" = main, "Schowek pod schodami" = auxiliary). "Usable area (PN-ISO 9836 – verify)" = main + auxiliary with
     the headroom rule, in the room AND the levels template (same rule, totals agree – test). The kernel measure
     `room.areaAttic` (headroom rule over all rooms) is a different quantity: the schedule's example column using it is
     now labelled "Area, headroom rule". Kernel owner: its label "Usable area with the attic height rule" could say
     "Area with the headroom rule" to avoid the clash.
  4. Strings keyed (AGENTS.md rule 6): `types/{section,schedule,render}/strings.ts` (English source, Polish overlay where
     the pre-v2 text existed), resolved with `msg()`; drawing texts and table values resolve in English.
  - A section without a stored line uses the default line through the building as soon as a building is connected
    (`compute.ts effectiveCut`) – Sheets' "Place all drawings" always finds a section. "Line through the building"
    stores it. A failed lazy load of the XLSX writer (and of the renderer) shows a warning instead of failing silently.
## UXV2-S6e – Catalog page, catalog part (`types/library`) on the editor contract, planned stubs · API requests and notes

Owned: `types/library/**`, `shell/pages/catalog/**` (new, lazy), `shell/pages/misc.tsx` (`LibraryPage` → lazy
`CatalogPage`), `shell/i18n/catalog.ts` (new), `sdk/ui/PlannedEditor.tsx`.

**Touched outside the stage (smallest change, please reconcile):** (also `contracts/{catalog.ts,index.ts,contracts.test.ts}`, `sdk/ports.ts`, `core/runtime.ts`, `runtime/runtime.ts`, `shell/connect.ts`, `shell/editor/IOPanel.tsx`, `shell/canvas/Canvas.tsx` – see below)
- `shell/i18n/index.ts`, `shell/i18n.test.ts` – register the `CATALOG` string table (same pattern as `PHONE`).
- `shell/NewComponentSheet.tsx`, `shell/pages/project.tsx` (`NewPartMenu`) – planned types (maturity `'planned'`) are
  hidden from "New part" (the "Coming soon" group and the "· Coming later" entries are gone). Cost estimate is a
  planned stub, so the menu shows 9 entries until `types/costs` gets an editor.
- `shell/css/editor.css` (host follow-up) – pane switcher labels: the 12 px rule never applied (`.ds-root button
  { font-size: inherit }` won, labels were 14 px and "Properties"/"Comments" clipped at 68 px). Selector is now
  `.ev2-switcher .ev2-switcher__btn` (12 px / 16 px) and labels may wrap to two lines. Width stays 72 px.
- `shell/editor/ModesStrip.tsx` (host follow-up) – the floating "Empty part – start:" strip drops its sentence and
  hint when the editor shows its own empty state (a kit `StateView kind="empty"` inside `.mh-editor`, detected with a
  MutationObserver on the canvas region – no contract change); its buttons are capitalised ("From a file", "Draw",
  "Form"). Exported `editorShowsEmptyState(canvas)`.
- `sdk/ui/editors.css` – `.planned-part` layout for the StateView-based planned editor.
- `docs/dev/e2e/run.mjs` – new flow `catalog-browse`; `docs/dev/a11y/audit.mjs` – a catalog part in the seeded
  project, pages `catalog-detail`, `catalog-add`, `library-props`, `library-pro`, `library-list`.

**Catalog page (`#/catalog`).** Reads the open project's catalog parts (`myhouse.library`) through their published
contracts only (`products`: ProductRef 1.1, `types`: TypeLibrary 1.1) – the shell never reads the library part file.
Writes are library commands on the catalog part (`library.putProduct`, `library.updateProduct`, `library.addPrice`,
`library.clear`) and `runtime.connect` for "Use this catalog" (a part's ProductRef input ← the catalog's `products`).
Pure model in `shell/pages/catalog/model.ts` (entries, filters, where used, parts that can use the catalog).

**Product source (prepared for E35 External sources; no connector built).** `types/library` `Product.source?:
{ kind: 'local' | 'library' | 'external'; provider?; ref?; url?; fetchedAt? }` (additive, optional – stored catalogs
stay valid; absent = `local`). The basic catalog marks its products `{ kind: 'library', provider: 'Basic catalog' }`;
products of older catalogs with no source and a basic-catalog id are *shown* as from the basic catalog (display
fallback in the Catalog page and the catalog editor; data and published payloads are not rewritten).
Contract (AGENTS.md rule 3): **ProductRef 1.2.0** (`contracts/catalog.ts`, additive: `product.source`), 1.1.0 stays
registered (SUPERSEDED_V1), changelog entry, `sdk/ports.ts` `C.ProductRef = '1.2.0'`, tests in
`contracts/catalog.test.ts`. The empty-catalog placeholder product name stays `(pusta biblioteka)` (hash-stable).

**One-step connect (review fix, outside ownership – please reconcile):** `core/runtime.ts` gains optional
`connectPinned?(req, label?)` and `runtime/runtime.ts` implements it: for an input that should be pinned it computes the
pin hash in shadow (state with the connector applied, never persisted) and commits `core.connect` + `core.pin` as ONE
changeset, so the "connected · Undo" Undo removes the connection (before, `connect()` pinned in a second changeset and
Undo only removed the pin). `shell/connect.ts` `connectOneStep()` falls back to `connect()`. Used by the Catalog page,
`shell/editor/IOPanel.tsx` and `shell/canvas/Canvas.tsx` (both now connect asynchronously; their toast appears when
the connection is made). Tests: `runtime/runtime.test.ts` "connectPinned".

**Catalog part editor** (`types/library/editor/`): `useEditorChrome` – one tab "Catalog" (Add product, Import, Export,
Wall and slab types, More tools: Load the basic catalog / Load sample products / Clear the catalog), view bar "Show"
(sections), Properties (product: 5 main fields, More settings, Technical data in Pro; Prices, Files and 3D model, Used
in this project), List (products, wall/slab types, other sections). Catalog remarks are English `Problem.text` with
`basis: practice` (To consider). `isEmpty`: a catalog is empty only without products, assemblies and materials (a new
one starts with the basic catalog). Manifest name is now "Catalog".

**Deferred:** shared catalog projects (workspaces of kind `library`) are not listed on the Catalog page yet – they are
still connected per part through Dependencies (IOPanel external sources). Layouts and plants (spec §3.3) have no data
type yet. The Catalog page keeps its selection in component state (no `?sel=` deep link).
## UXV2-S6c – sources on the editor contract: Documents, Underlay, Photos, Survey (desktop)
- **Migrated** (`types/{documents,underlay,photos,survey}`): each editor calls `useEditorChrome(props, build)` and renders
  only its canvas (`data-canvas-focus`). No own toolbars, side panels, status lines, confirm bars or toasts are left.
  - Underlay: canvas = the page viewer (`view.tsx`, memoised, imperative zoom API → host zoom); ribbon Underlay (Select V,
    Set scale S, Crop C, Rotate `tool.rotate`, Add page, Trace walls, More tools: Read lines from the PDF, Check pair,
    Lock / Unlock, Remove page) · Check; view bar Page ▾ / Lines from the PDF; Properties (≤ 6 main fields, method,
    typed points, check pair, crop, line layer under More settings, numbers in Technical data); List (pages + Add page).
    **Calibration by keyboard**: S → arrows move a crosshair (Shift ×10, Alt fine; snaps to PDF line ends) → Enter places
    A → Enter places B → the "Real distance A→B" field is focused → typed distance + Enter saves the scale. A page shown
    from the connected file (not yet added) is added and calibrated in ONE `transact` (one undo step).
  - Documents: canvas = preview of the chosen file (PDF page by page) + drop zone; Files (Upload files, Use as underlay,
    Use as… ▾, More tools: Read pages, Remove file) · Check; view bar Page ▾; List with search, grouped by kind.
  - Photos: canvas = photo with annotations or the plan with pins (view bar Photo | Plan) + gallery strip (kit
    `PageStrip`); Photos (Select, Add photos, Arrow, Text, Dimension, Pin to plan P, More tools: Circle, Link room,
    Remove photo) · Check. Keyboard crosshair (arrows + Enter) for every two-click placement; pins can be typed.
  - Survey (desktop; `capture/**` untouched except below): canvas = readings table (one tab stop, arrows move the
    selection, Enter edits the value in Properties) | Sketch | evidence Photo; Measure (Select, Add reading N, Approve,
    Mark to verify, Pin on photo, More tools: Remove reading) · Check (Check measurements, Unmapped only); on-object
    toolbar of the selected row (Approve, Edit value, Pin on photo, More).
- **Notifications:** the former `frame.notify` toasts (8 in Documents, 2 in Photos) are results via `frame.report`
  (with Undo) or inline errors (kit `StateView kind="error"` with Details) in the canvas / Properties pane.
- **Location stripped (Photos):** uploads go through `types/photos/photo-clean.ts`: JPEG GPS IFD emptied in place and XMP
  removed (`exif.ts stripJpegLocation`, tested on a synthetic GPS JPEG), other formats re-encoded via canvas; a photo
  that cannot be cleaned is refused inline.
- **Survey `photo` field (request of S6p, done):** optional `photo` (store path) on `Reading`, `AddReading`
  (`survey.addReading` / `survey.captureBatch` schemas) and the published `MeasurementReading`. Survey plugin
  1.1.0 → **1.2.0** (additive). `readings.yaml` part version unchanged (additive optional field, R1 precedent).
  **Edit in S6p's area (minimal):** `types/survey/capture/guided.tsx` passes `photo: path` instead of
  `note: "Photo: <path>"`; `capture/logic.ts makeDraft` accepts and forwards `photo`. The string key `g.photoNote` is
  now unused (S6p may delete it). **Request (contracts owner):** register `Measurements@1.1.0` with the optional
  `photo` on a reading (the 1.0 schema is not strict, so the field already passes validation).
- **ScaledUnderlay payload (additive):** each page also publishes `width` / `height` (= `size`): the floor plan's image
  layer reads those names and fell back to 2000 × 1400 px. **Note for S3 / floor plan:** a PDF page is drawn as `<img
  src=blob>`, which browsers cannot render – the plan shows the underlay only for image pages (gap, not changed here).
- **Checks:** underlay and survey remarks carry English `text` / `hint`; calibration-quality and measuring remarks have
  `basis: practice` (To consider); "not calibrated" is To fix with the one-click fix "Use the stated scale 1:n" when the
  drawing states one.
- **Tests / tools:** `types/<name>/<name>-chrome.test.ts` for the four types (v2 chrome, plan commands, Basic = Pro,
  conformance), photos stripping tests, survey `photo` tests; e2e flow `source-underlay` (docs/dev/e2e/run.mjs); audit pages
  `docs-props`, `docs-list`, `underlay-props`, `underlay-list-pro`, `photos-props`, `survey-props`, `survey-list-pro`.
- **Files touched outside S6c's folders:** `types/survey/capture/guided.tsx`, `types/survey/capture/logic.ts` (above),
  `docs/dev/e2e/run.mjs`, `docs/dev/a11y/audit.mjs`, this file.
- **S6c review fixes (second commit):**
  - **PDF underlays are drawn on the floor plan.** The underlay editor renders a PNG of each PDF page (render worker
    tiles composited, `render/raster.ts`), stages it and stores it on the page (`raster`, additive; new command
    `underlay.setRaster`, allowed on a locked page; a page shown from the file gets it in the same change as its first
    edit). ScaledUnderlay publishes it as `image`. **Edits outside S6c (allowed for this fix, minimal):**
    `types/floorplan/editor/overlays.ts` – a PDF page is drawn from `image` (never the PDF blob), size from
    `width`/`height`/`size`, crop passed on; `sdk/ui/display.ts` – optional `ImageItem.crop` (bounds follow it);
    `sdk/ui/canvas.ts` – crop drawn as a source rectangle; `sdk/ui/svg.ts` – crop as a clipped nested viewport;
    `sdk/ui/CanvasView.tsx` – an image whose `imageUrl()` is still '' or whose load failed is retried (backoff, ≤ 20)
    instead of being cached as missing. Tests: `sdk/ui/image-crop.test.ts`, `types/floorplan/editor/editor.test.ts`
    ("underlay from ScaledUnderlay 1.2"). The e2e `source-underlay` now measures the plan canvas pixels (drawn ≈ 38 %
    ink, hidden again through View options › Underlay).
  - **Contracts (AGENTS rule 3):** `contracts/s6c.ts` – `Measurements@1.1.0` (optional `readings[].photo`) and
    `ScaledUnderlay@1.2.0` (optional `width`, `height`, `image` on the payload and every page), now the latest in
    `CATALOGUE_V1`; `Measurements@1.0.0` and `ScaledUnderlay@1.1.0` moved to `SUPERSEDED_V1`; changelog entries;
    `sdk/ports.ts` produced versions bumped; `contracts/contracts.test.ts` latest table updated; `contracts/s6c.test.ts`.
  - **Privacy – one image cleaner in `sdk/image-clean.ts`** (types may not import each other): JPEG GPS IFD emptied,
    every non-Exif APP1 (XMP, extended XMP), APP13 (IPTC), APP2 MPF and COM removed, output cut after the main
    image's EOI (MPF secondary images, motion-photo trailers); anything it cannot follow is re-encoded through a canvas;
    `withoutLocation` never returns the original File unchecked. Used by Photos, Documents (`documents/upload.ts`,
    images only – that is also the survey evidence path), the phone Measure photo (`survey/capture/photo.ts` now
    delegates – S6p area, 1 file) and **`types/library/editor.tsx` asset upload (S6e area, 3 lines)**. Tests:
    `sdk/image-clean.test.ts` (GPS, XMP, extended XMP, APP13, MPF, trailer, truncated, hostile bytes),
    `documents.test.ts` (uploads cleaned, PDFs untouched).
  - Batch uploads (Photos, Documents) handle each file on its own and say exactly which were added, refused (cannot
    be cleaned) or failed.
  - Keyboard: after the check pair C/D is placed the "Real distance C→D" field is in the main tier (it replaces A→B
    until typed), so the focus lands on a visible field; Survey "Pin on photo" has the crosshair path (arrows 1 %,
    Shift 10 %, Enter places, Esc cancels).

## Acceptance-5 fixes (journeys round: A PDF, B section/elevation, D print, language/ids, small)

Edits outside a single owner, by area (all minimal; tech lead to reconcile):
- **sdk (additive):** `sdk/pdfData.ts` (pdf.js standard fonts + packed CMaps bundled as hashed assets, fetched by the
  workers only – never in the boot graph; `PDF_DATA_OPTIONS` passed to getDocument in `types/underlay/render/pdf.worker.ts`
  and `types/documents/pdf/worker.ts`). `sdk/pendingFiles.ts` (in-memory hand-over of files chosen on Home to the
  Documents part: `handFiles` / `takeFiles`). `sdk/drawing/sheet.ts` `tablePrims`: headers and cells wrap (rows grow),
  no fills for total/assumed rows (tiler 'warn'/'start' tones keep theirs), new row tone `group`, `TableCol.symbol`
  draws door / window / gate / passage symbols.
- **A – PDF journey:** `types/documents/useas.ts` `existingUnderlay()` – "Use as: PDF underlay" goes to the underlay this
  Documents part already feeds (else one a floor plan draws, else the only one); an underlay no floor plan draws is
  connected to a floor plan with a free `underlay` input in the same changeset. Documents takes pending files on mount
  and uses the upload as the underlay (`types/documents/editor.tsx`). Home "I have a plan" opens a file chooser first
  (`shell/pages/hubs.tsx`, `data-testid="home-plan-file"`). Underlay: typing "Scale stated on the drawing" on a page
  without a measured calibration calibrates it (declared mode, one change); "Trace walls" needs a calibrated page and
  reads the PDF lines before opening the floor plan. Floor plan: Fit all and the first view include the shown underlay
  (`overlays.ts underlayBounds/unionBox`); the empty-plan card hides while an underlay is shown.
- **B – section/elevation:** section part **v2** (`definePart(..., 2, {1: migrateSectionV1})`): `mode`/`direction`
  deprecated; `elevations: Dir[]` added alongside the section; v1 parts with `mode: elevation` migrate to the section
  plus that elevation (lossless). `section.setProps` keeps accepting `mode: 'elevation'` (old histories) and turns it
  into "add elevation". Manifest 1.1.0: additive outputs `elevationN/E/S/W` (Drawing2D; a not-added one is note-only).
  `view` is always the section. Editor: Elevation ▾ "Add/Show … elevation", Show ▾ lists the added ones, Properties
  checkboxes "Elevations alongside the section" (template and depth moved to More settings – 6 Basic fields).
  Sheets (`types/sheet/editor/drawings.ts`): the four elevation ports are primary; the 4-in-1 sheet is not placed when
  the part has its own elevations; section / elevation names come from the drawing title (m4).
- **D – print:** preferred sheet scales per source (room plan / unfolding / floor / ceiling / plumbing / tile layout 1:25,
  bathroom plan and kitchen front 1:20, furniture / electrical 1:50) through `ProjectDrawing.scale` /
  `ArrangeItem.preferred`; tile layout primary (placed by Place all). `tableFromContract`: widths from content, font
  2.4 → ≥1.8 mm only when needed, group headings + subtotals from Table 1.2 `groups`, assumed rows marked `*`.
  D2: no "scale 1:n" captions on single-scale sheets; one caption (main title) otherwise. Bathroom view draws fixtures
  (footprint or size box) with names; room plan draws fixture outlines with readable names (no slugs).
- **Language/ids:** kernel default library names English (`kernel/library.ts`, "(mirrored)"), `englishLibraryName()`
  maps names stored by older projects (floor plan `openings` output labels, editor presets). Floor plan drawing:
  "Levels:", "Plan – …", English legend/assumed labels. Plumbing new ids CW/HW/W/WC/SD/R; `tagOf()` shows English tags
  for stored Polish ids; legend line on the plumber's sheet; bathroom / room service tags CW/HW/W/G with a legend.
  Site new parcel ids `plot1…`, labels "Plot n". Finishes surfaces named "Floor" / "Wall S1" (`surfaceName`), unknown
  product refs printed readable. New-part dialog (Basic): only required / filled inputs ("n more … in Pro"), "from YAML"
  only in Pro; manifest descriptions / port labels without jargon (site → "Plot and surroundings"). Room sheet: no
  "assumed" badges in Basic, room names instead of ids. Room schedule template opens with 7 columns; status dots only in Pro.
- **Small:** tile order = max(⌈laid × (1+waste)⌉, area-based) (m5); Ctrl K exact part name puts that part first (minor 8);
  stages (`flows/stages.ts` `allComplete`, `doneWhenComplete`; `shell/pages/project.tsx partCompleteForStage` reads
  outputs): plan Done needs walls + rooms, Interiors needs every interior part complete (room chosen; finishes on floor
  AND walls), Plot Done once placed on an own plot even while "to review". R01 text "in Properties".
- Section height chains drop heights closer than 3 mm on paper (M3 overprint).

### Acceptance-5 fixes – review round
- **Schedules on sheets:** planning and printing use ONE row list (`tableFromContract`: group headings, subtotals,
  total) paginated by measured row heights (`sdk/drawing/sheet.ts` `tableMetrics` / `paginateMeasured`,
  `types/sheet/pages.ts` `tablePages`); continuation pages keep the table's x and width.
- **Section part v2 – why no major bump:** no output changes meaning for existing data. A v1 part that had become an
  elevation migrates to `viewAs: <dir>` and `view` still draws exactly that elevation (byte-identical; tested), so
  sheets that placed it print the same. New parts have `viewAs: 'section'` (what `view` always meant for them). Added
  (minor, 1.1.0): `section` (always the section) and `elevationN/E/S/W`. `applyLegacyView()` is shared by the
  migration and the replay of v1 `setProps { mode, direction }`, so replaying v1 history equals migrating its result.
  Sheets list `section` beside a kept elevation and never list two identical drawings of one part.
- **Generated ids replay deterministically:** commands without an id keep the legacy prefixes (plumbing ZW/CW/K/OP/PION,
  site `dz`) so histories from before v2 replay unchanged; the editors pass the new id in the payload
  (plumbing/bathroom `newPointId` = English prefix + next number of that kind across legacy and new ids; site
  `newParcelId` = `plot` + one more than the largest dz…/plot… number). Printed tags (`tagOf`) are unique per point;
  plot labels via `plotLabel` never repeat.
- **Library names:** the kernel default library keeps its stored (Polish) names; `englishLibraryName()` maps EXACT default
  names only (a user's own label is unchanged) at display / print time – section and elevation opening labels, schedule
  cells, printed tables, floor plan presets. No output of the floor plan changes.
- **Stages:** `doneWhenComplete` only when no part of the stage is blocked / in error; a finishes part is complete when
  every surface it targets (its `surfaces` connector, element filter and room applied, reveals left out) has a finish.

## Acceptance-5 fixes (round 2)

Branch `v2/acc5-plan` (architect run 5, minors 1–4, 7, 9, 10, 12 and major C). Round 1 works in parallel on the PDF
underlay journey, section vs elevations, print of interiors / schedules, English names / ids across drawings and
dialogs, tile rounding, Ctrl K open, stage logic – none of those files is edited here except where noted.

- **Doors – one definition (major C).** New `types/floorplan/doorSymbol.ts`: `doorOperation` (hinged / sliding /
  garage = swing 'none' at ≥ 1.80 m), `doorStrokes` (leaf + quarter arc; sliding leaf on the face with an arrow;
  garage: closed panel + dashed open panel and rails inside) and `openingName` (English name from kind, operation,
  catalogue type and the CURRENT size; a typed name is kept). Used by the editor display (`editor/display.ts`
  `doorSymbolOf`, `doorSwing`, `swingBoxes`, new `doorFacts` – plain-words door list in the plan's screen-reader
  counts, `data-testid="fp-doors"`), the printed plan (`drawing.ts`) and the opening tool preview. Kernel model and
  published openings carry the derived name (`plan-model.ts`, `compute.ts geometryLevel`) – elevations / schedules /
  the kit read it, so "Brama garażowa 260 × 212" resized to 0.90 m reads "Sliding door 90 × 212".
  **Edit outside the floor plan:** `kernel/interiors/kit.ts doorSwing` – no sector for a door without a hinge (swing
  'none'); that was the cause of shots 29 vs 67 (the bathroom drew a swing into the room for a garage-type door the
  plan drew as a leaf only). Test `types/floorplan/doors.test.ts` (all four side / hinge combinations: plan leaf side ==
  kit `intoRoom`, same hinge point).
- **Door checks** (`compute.ts doorProblems`, English text + basis): opening across a wall junction (warning, basis
  `print` "Drawing: …" → To fix), garage door in an interior wall (To fix), opening > 1.50 m in a partition (practice →
  To consider), opening wider than a room it connects (To fix), hinged leaf hitting the opposite wall (practice).
- **Owner decision – garage entrance 2.60 m:** rule value unchanged; `RuleMeta.ownerConfirmed` (additive,
  `kernel/rules/pack.ts`) cites "owner-confirmed requirement" / "wymaganie potwierdzone przez inwestora" between the
  WT citation and the rule id. The verify note stays only where a paragraph is unverified (this one is marked verified).
  `engine/rules.test.ts` updated.
- **Selection remarks (host, `shell/editor/v2/panes/SelectionRemarks.tsx`, `EditorHost.tsx`):** cards collapse to one
  line (`selremark-line-<id>`, click expands) when they would push the element's fields below the fold, when there
  are more than two, and always while a placement tool is armed (the Door / Window type selector never moves under the
  pointer). New keys `ed2.remark.*`, CSS in `shell/css/editor.css`.
- **On-object toolbar (`ObjectToolbarLayer.tsx placeToolbar`):** first of above / below / right / left that covers
  neither the selection nor an element marked `data-canvas-obstacle` (the view bar now carries it); else the least
  covering. `v2.test.tsx` extended.
- **Keyboard (minor 1):** Wall hint "Click the start, or press Enter to start at the crosshair; arrows move it";
  Enter with Wall / Room / Dimension armed and nothing started places the first point at the crosshair; keyboard focus
  on the drawing with a drawing tool armed shows the crosshair; canvas focus ring is an overlay (`::after`, 3 px
  accent + white inner edge – the old inset shadow was painted over by the canvas). **Host:** a tool letter pressed
  on a ribbon button runs the tool and focuses the drawing (`EditorFrameV2.tsx`, wrapper `.ev2-ribbonkeys`); a
  "Back to the drawing (F6)" skip button at the end of the Properties pane (`skip-to-canvas`, visible on focus).
- **Site (minors 2–3):** the per-boundary label reports the governing wall (least margin to its own minimum), so a
  windowed facing wall reads "min. 4.0 m, wall with windows"; distances are shown rounded down to the cm; "Move away"
  lands at minimum + 4 mm (`MOVE_TOLERANCE_MM`) and its label rounds up to the cm; Basic "Rotation" shows 0° for an
  unrotated building (bearing − 90°; Pro keeps the x-axis bearing); without a background map and plot the map opens at
  plot scale (2 m grid), not 10 km squares.
- **Joinery schedule (minor 4) – request to round 1 (schedule printing):** type marks now use their own series –
  interior door types `DT1…`, entrance / exterior door types `ET1…` (a door with a room on one side only), garage
  `GT1…`, windows `WT1…`, passages `PT1…`; the Openings column lists the plan marks (ids). Columns "Opening width"
  (structural) and new "Clear width" (`clear_width_mm`, doors: opening − frame allowance; garage door: as drawn);
  categories "Entrance door" / "Interior door". Printed schedules should pick up the new column / group names.
  Hand (L/R) stays "not set": the semantic Openings table has no swing / side (**request, contracts owner:** add
  optional `swing`, `side` to `SemanticModel` Openings so the schedule can show the hand from the plan's definition).
- **Number formats (minor 7):** `sdk/drawing/units.ts` formats in English by default (decimal point; '37.5', '±0.00',
  '+1.20', '12.78'), optional `'pl'` locale; dimension texts carry no thousands separator (drawing practice). Plan
  scale bar and site metres (`site/manual.ts fmtM`) English too. **Snapshot owned by round 1:**
  `types/section/__snapshots__/section.test.ts.snap` needs re-recording – the only change is two dimension texts
  `174,3` → `174.3`, `839,3` → `839.3` (verified by diffing the text nodes); not re-recorded here (section is round 1's
  area). Still Polish-formatted, in round 1's files: `types/sheet/pages.ts` (schedule cells), `types/section/compute.ts`
  (`h=` room heights), `types/underlay/compute.ts`. Sheet dimension unit per user prefs: not done (sheet layout is
  round 1's) – request: default a new sheet's `units` from the user's display units.
- **Bathroom (minor 10):** fixture names fit their footprint (`sdk/ui/interiors/InteriorsEditor.tsx labelLayout`: two
  lines name / mark, shrink to ≥ 7 px, the first position clear of "?" bubbles); legend "Open request: another part
  needs a point here…" (`ik-req-legend`); bubble tooltip "Open request: place a point for …"; Check lists "N open
  requests" (info, practice basis – `types/bathroom/compute.ts openRequestsProblem`) so Check and the status bar agree.
- **Tracing snap (minor 12):** with the underlay shown (not only in Trace mode) its vector line layer is a snap source;
  both ends of every line are endpoints, segments give intersections (`editor/snapsource.ts`, `Editor.tsx`).
- **e2e:** new flows `wall-enter-start` (W on a ribbon button, Enter-only start, skip button) and `door-swing` (door
  by keyboard, flip side, plan door facts vs bathroom swing sector in both states).
- **Files outside the floor plan / site / schedule / bathroom folders:** `kernel/interiors/kit.ts`,
  `kernel/rules/pack.ts`, `sdk/drawing/units.ts`, `sdk/ui/interiors/InteriorsEditor.tsx`, `sdk/ui/interiors/interiors.css`,
  `shell/editor/EditorHost.tsx`, `shell/editor/v2/EditorFrameV2.tsx`, `shell/editor/v2/ObjectToolbarLayer.tsx`,
  `shell/editor/v2/ViewBarHost.tsx`, `shell/editor/v2/panes/SelectionRemarks.tsx`, `shell/i18n/editor.ts`,
  `shell/css/editor.css`, tests (`engine/rules.test.ts`, `sdk/drawing/drawing.test.ts`, `shell/editor/v2/v2.test.tsx`,
  `sdk/ui/interiors/interiors.test.tsx`), `docs/dev/e2e/run.mjs`, this file.
- **Review fixes (after #93):** door operation and display names moved to `kernel/doors.ts` (`doorOperation`: garage
  only with a garage room on one side and ≥ `DERIVED.vehicleDoorMin_mm`, else a door without a leaf is sliding;
  `displayOpeningName`: renames only exact default-library names (`kernel/library.ts isDefaultLibraryName`, additive)
  and "<words> N × M" size forms – "Okno 1", "Drzwi 2", "Door 3" are kept). Names are derived at DISPLAY time only –
  `plan-model.ts` / `compute.ts` outputs keep the stored label (no output-hash change); used by the kit
  (`kernel/interiors/kit.ts` room openings), the schedule grid (`types/schedule/editor.tsx`, label column) and the
  elevation labels (`types/section/compute.ts openingLabel` – edit in round 1's file, minimal). The garage-door and
  partition-width checks are independent. Floor plan keys on controls inside the drawing (decision bar buttons, links,
  [role=alertdialog]) never reach a tool (`editor/drafts.ts keyBelongsToControl`). Underlay snapping: `SnapEngine`
  gets optional pre-built `layers` (additive, `sdk/ui/snaps.ts`), long diagonals indexed along their cells,
  intersections over the nearest `MAX_INTERSECT` (32) segments; underlay points carry ref 'underlay' and follow the
  "underlay" toggle; the underlay layer is memoised per underlay lines. Site Check titles use the same rounded-down
  distance as Properties (`boundary.ts fmtDist`).
- **Section snapshot (owner decision pending):** the only failing test; exact diff: two dimension texts in
  `section SVG snapshot` – `174,3` → `174.3` and `839,3` → `839.3` (English decimal point from `sdk/drawing/units.ts`).

## UXV2-S7 – cleanup (legacy UI retired, guard rails) · API changes and follow-ups
No behaviour change for any user flow; data compatibility untouched (migrations, old command replay, contract and
part versions stay). Every "S7" note above is either done here or listed under **Follow-ups** with the reason.

**API changes (sdk)**
- **`sdk/frame.ts` (major for out-of-tree plugins, none in-tree):** removed `EditorFrame.setRibbon` / `setStatus` and the
  types `FrameRibbonTab`, `FrameRibbonGroup`, `FrameRibbonCommand`, `FrameStatusItem` (also from `sdk/index.ts`). No
  editor called them since S6e; an editor declares its chrome with `useEditorChrome` (`docs/dev/editor-contract.md`).
  `frame.notify` stays (editors use it for warnings and failures). `sdk/plugin.ts` and `sdk/chrome.ts` are unchanged
  (contract 1.0).
- **`sdk/conformance.ts`:** `captureChrome()` returns `{ chrome }` (the `legacy` / `ribbon` fields are gone); the
  "editor contract" check no longer reports "legacy chrome (setRibbon)".
- **`sdk/ui/kit`:** removed `Ribbon`, `RibbonCommand`, `RibbonGroup` (v1 kit ribbon, only the gallery used it) and the
  kit strings `ribbon`, `expandRibbon`, `collapseRibbon`, `moreCount`. `ds/` (the S1a re-export shim) is deleted: import
  `sdk/ui/kit` (stylesheets `sdk/ui/kit/tokens.css` + `kit.css`); the token test moved to `sdk/ui/tokens.test.ts`
  (it imports core/, which the kit may not). `sdk/boundaries.ts`: the `ds` entry left the forbidden lists.

**S7 notes above – status**
- S1a "`ds/` … deleted in S7": **done**. S1a "`.sh-gallery*` unused": **done** (rules deleted).
- S1b "v1 Route members (`browse`, `library`, `approvals`, `sources`) … S7 removes them": **done** – the routes are gone
  from `Route` / `formatRoute` / `R` / `PAGES` / `railKey`; the old hashes still redirect in `parseRoute`
  (`router.test.ts`); "Data sources" buttons navigate to `#/settings/sources` directly.
- S2 "delete `legacyAdapter.ts`, `FrameRibbon*` members": **done**. `withMoreTools` moved to `v2/chromeLimits.ts`;
  a part without a declaration gets the host's own chrome in `EditorHost` (Insert tab with the room templates,
  part commands in Ctrl K, PartProps, "Ready.") – the same output the adapter gave for an empty ribbon.
  "the `.sh-edpane*` / `.sh-pastbar` legacy rules": **partly** – `.sh-edpane__resize`, `.sh-edpane__scrim` deleted;
  see follow-ups. "`PartProps` once every editor declares its own Properties slot": **kept** – see follow-ups.
- S6p "`CommandPalette` … S7 may delete it": **done** (with the unused `NewWorkspaceDialog`).
- S6b "S7 can delete `shell/editor/OptionsBar.tsx` and the `.sh-options*` CSS": **done** (the host bar rendered only
  for options types still on the adapter; the tile layout shows its variants itself).
- Plan S7 "CSS lint as a test": **done** – `sdk/ui/css-lint.ts` + `sdk/ui/css-lint.test.ts` (budgets per file, see below).
  "types may not render chrome": **done** for `role="toolbar"` / `<aside>` (zero today); `role="status"` stays allowed
  (13 local progress messages, not status bars). "`ToastProvider` stacking", "`shell/i18n/legacy.ts`", "no
  `locale === 'pl'` ternaries / `(pl, en)` helpers": follow-ups.

**Removed (dead, proven by the import graph + grep + typecheck + tests)**
- Editor host: `shell/editor/v2/legacyAdapter.ts`, legacy ribbon / status in `chromeSlot.ts`, `shell/editor/OptionsBar.tsx`,
  the dev-mode "Legacy chrome" badge, `ribbonExtra` / `extra` props of the frame and ribbon; `EditorFrameV2` prop
  `legacy` → `hostOnly` (`data-chrome="host" | "v2"`, no CSS used `is-legacy`). Tests: the adapter mapping table and
  "no lost command" suites (`v2.test.tsx`), the legacy publication test (`editorLoop.test.tsx`), the conformance
  "reports legacy editors" case, `basic.legacy` assertions in four S6c chrome tests.
- Shell: `CommandPalette`, `NewWorkspaceDialog` (`overlays.tsx`), `BrowsePage` (`pages/hubs.tsx`), `InputDots`,
  `folderNameError` (`common.tsx`), `LIBRARY_TYPE`, `snapEx`, `fmtNumber`, `routeWorkspace`, `BrowseTab`; unreachable
  modules `shell/recommend.ts`, `shell/updateAll.tsx`, `shell/statusReason.ts` (+ its test), `doc/store.ts` (v1 editor
  store), `config.ts`, `types/floorplan/geometry.ts` (ported to the kernel long ago).
- Floor plan phone branch: `useIsPhone` use, the keypad button, the phone hint, `is-phone` class and fit padding, the
  phone-sheet insets (`types/floorplan/editor/Editor.tsx`, two `editor.css` rules) – the editor never renders on a phone
  outside the S6p viewer, where `useIsPhone()` is false.
- CSS: rules whose every selector names a class nothing renders any more – `.sh-gallery*`, `.sh-options*`, `.sh-att*`,
  `.sh-wscard*`, `.sh-typecard*`, `.sh-flow*`, `.sh-wshead*`, `.sh-dots*`, `.sh-pal__input` and other v1 page classes
  (`pages.css`, `base.css`, `chrome.css`, `editor.css`, `phone.css`), the kit ribbon (`.ds-ribbon*`, `.ds-rcmd*`), 29 v1
  editor classes in `sdk/ui/editors.css` (`.kpis`, `.plan2d`, `.dropzone`, `.lightbox`, …). Classes built at runtime
  (`is-${tone}`, `ds-btn--${variant}`, `pj-state--…`) were kept.
- i18n: 244 keys nothing referenced by app code (221 legacy `[pl, en]` tuples – v1 home, browse, tabs, ribbon, save, palette …; 23
  v2 keys incl. `ed2.legacy*`).

**Guard rails (run with `npm test`, so in CI)**
- `src/deadcode.test.ts`: (1) import graph – every module is reachable from an entry (index.html, shell-demo.html, dev
  harness pages, `scripts/*`, `src/**/*.mjs`) or a test, else it is deleted or listed in `KEPT_UNREACHABLE` with a reason;
  (2) every shell i18n key is referenced.
- `src/sdk/ui/css-lint.test.ts`: colour literals outside `tokens.css`, `!important`, px heights / font sizes / radii,
  type-prefix selectors in `types/**`, `.sh-`-style prefixes in `shell/css`, legacy chrome classes (`.btn`, `.icon-btn`,
  `.toolbar`, `.inspector`, `.status-bar`) – budgets per file are today's counts (may go down, never up; a new stylesheet
  starts at zero); each rule has a seeded-violation test.
- `docs/dev/deadcode/unused-exports.cjs` (dev tool, not CI, ≈ 20 s): ts-prune-like list of unused / test-only exports.

**Kept, with the reason**
- `PartProps` – the Properties of parts without a declaration (planned / unknown types) and of the phone viewer for them.
- `.mh-editor .btn` / `.icon-btn` aliases (`kit.css`, `editors.css`) – 12 call sites in `types/model/editor/Panels.tsx`,
  `types/floorplan/editor/RoomHeight.tsx`, `sdk/ui/InspectorRows.tsx`, `sdk/ui/FloatingValueBox.tsx`. Swapping them for
  `ds-btn` changes the cascade (`.mh-editor .btn.sm` 0-3-0 beats `.ds-root button { font: inherit }`; `.ds-btn--sm`
  does not), so it is a visual change, not a deletion. Budgeted at today's count by the lint (`legacyTsx`).
- `.sh-edpane` / `.sh-edpane.is-overlay` / `.sh-pastbar` – still on the v2 pane and the past-version bar.
- Kit `ToastProvider` stack – the flows dev harness (`shell/flows/dev/harness.tsx`) renders toasts without a sink.
- `doc/commands.ts`, `doc/migrate.ts` – v1 document command replay and the document/1 → 2 migration (data
  compatibility; owner decides); `commands/index.ts`, `store/index.ts` – public barrels. All four are in
  `KEPT_UNREACHABLE`.
- `sdk/ui` `useIsPhone`, `BottomSheet`, `FloatingValueBox` phone mode – plugin-facing API, no in-tree phone caller now.

**Follow-ups (not S7: each is a visible change or needs a decision)**
1. Replace `.btn` / `.icon-btn` in the four files above with kit `Button` / `IconButton` and drop the aliases (visual
   check of the model and floor plan panels; then lower the `legacyTsx` budgets to 0).
2. Fold `.sh-edpane` rules into `.ev2-pane` (host-canvas e2e to confirm the canvas share).
3. `shell/i18n/legacy.ts` (354 `[pl, en]` tuples still used by v1 screens: workspace tabs, canvas, IO panel, history …)
   – move to English-only keys when those screens are redone; then the i18n test for `locale === 'pl'` ternaries.
4. Kit `ToastProvider` stacking – delete once the flows dev harness passes a sink.
5. Lower the CSS budgets file by file (colours in `types/survey/capture/capture.css` 129, `shell/mapping/mapping.css` 69).
6. Remove `useIsPhone` / `BottomSheet` / the `FloatingValueBox` phone mode from `sdk/ui` with a deprecation note
   (plugin-facing API; nothing in-tree uses the phone paths).
7. `doc/commands.ts` / `doc/migrate.ts`: owner decision whether document/1 bundles still need to load.
8. Small unused helpers outside the UI (`sdk/ui/geom2d.ts boxGrow/boxValid/centroid`, `sdk/ui/snaps.ts SNAP_KINDS`,
   `shell/mapping/plan.ts planValue`, `sdk/pdfData.ts PDF_DATA_COUNTS`, `sdk/drawing/sheetPrims.ts hatchLabel`) – see
   `docs/dev/deadcode/unused-exports.cjs`.
- **Review round (S7):**
  - `shell/css/phone.css`: `.sh-ph--viewer .sh-ph__main { overflow: hidden; }` restored (the class is built at runtime,
    `sh-ph--${screen}` in `shell/phone/PhoneShell.tsx`). A rescan of every template-built class prefix found no other
    rule deleted by mistake. The scan is now a dev tool with an allow-list of runtime prefixes:
    `docs/dev/deadcode/unused-css.mjs` (`RUNTIME_PREFIXES`, plus automatic detection of `` `x-${…}` `` / `'x-' +`).
  - `src/deadcode.test.ts`: reachability is from the app's entries only; a module reached only from tests is reported
    unless it is a test helper by name (fixture(s), test-helpers, test-utils, testkit, fuzz, `__tests__/`) or is in
    `KEPT` with a reason (now also `doc/expr.ts`, `kernel/measure/narrow.ts` – E04-F02-S05 not wired yet, the
    conformance / boundary / CSS-lint kits, `runtime/fakes.ts`, `migrate/synthetic.ts`, `shell/sources/index.ts`).
    Comments are stripped by a small lexer before matching (strings, template literals, regex literals kept);
    multi-line imports and template-literal dynamic imports (glob over the matching files) are handled; parser tests
    for each form. The i18n check ignores test files: `nav.workspaces`, `nav.settings`, `wsp.connections` (used only by
    `shell/i18n.test.ts`) are deleted and the test uses live keys. `types/floorplan/plan-data.ts` (legacy view for the
    R0 editor, test-only) and the `PlanData` type are deleted with their test case.
  - `src/sdk/ui/css-lint.test.ts`: the count must equal the budget ("lower BUDGET[file].rule to n" when a file got
    cleaner); budget entries of files that no longer exist fail; `selectorsOf` splits only on top-level commas (not
    inside `:is()` / `:not()` / `:where()` / `:has()` or attribute values) – tests for each.


## H1 – wall types (exterior wall = masonry core + insulation + plaster) · design and API notes
Found while modelling a single-family house; reproduced on synthetic plans only (`types/floorplan/walltypes.test.ts`,
`types/library/library.test.ts` › "H1").

**B1 – linked catalog types draw.** Commands have no inputs, so `Edit.ensureType` could not see a type that exists only
in the linked catalog (Catalog → "Wall and opening types" → plan "Wall types") and threw "Unknown wall type <id>~".
- `floorplan.addWall` and `floorplan.setWallType` take an optional **`typeDefs`** (same shape as `upsertWallType.type`;
  additive, `commands.api.ts` `WallTypeDef`). The editor fills it in one place (`editor/linkedTypes.ts withTypeDefs`, called
  from `send`) for every referenced type – `type` and `chainFix[].type` – that the plan lacks and the linked catalog has.
- The plan keeps the copy with **`source: 'catalog'`** (base id only; a mirrored `<id>~` is derived by the kernel's
  `lookupType`). While the link exists, the catalog's current definition wins at solve time (`plan-model.ts buildModel`).
- The copy is what the walls keep **when the catalog is unlinked**, so it must not fall behind (review fix): the editor
  also sends `typeDefs` for a referenced catalog copy that differs from the linked catalog, and `ensureType` replaces an
  existing `source: 'catalog'` entry (never a `'user'` or `'library'` type). For walls nobody touches, the plan raises a
  "To consider" remark (`catalog-copy-stale`, good practice) whose fix re-sends the current definition
  (`floorplan.setWallType` with `typeDefs`). Without the fix an unlink reverts those walls to the stored copy – the
  remark says so. Test: catalog edit (580 → 555 mm), fix, unlink → 555 mm.

**B2 – Properties list linked catalog types; per-wall layers.** Design chosen: both routes, no contract change.
- The wall Properties type list (single and several walls) uses the editor's list (plan → linked catalog → default
  library, `wallTypeList`), one entry per type with its name and total thickness – never the bare id; a mirrored variant
  is listed once and a type change keeps the wall's orientation (`pickedType`).
- "More settings" of a wall shows the layers outside the core (`layerFields`) and writes them with the existing
  `floorplan.setLayer` `'<fn>:<side>'` (the kernel's "outermost layer of that function on that side" rule). So 300 core +
  260 insulation is either a catalog type, or any type with Core thickness 300 and "Insulation – right side" 260 on that
  wall. Per-wall values are overrides (claims), the type stays.

**B3 – catalog type name.** Library `Assembly.named?: boolean` (additive, not published): `true` when the owner renames,
`false` for new types and after "Name from layers"; the name follows the layers while it is not `true`. Older parts
without the flag follow while their name equals the current auto-name. A material rename no longer stops the name from
following (review fix). The id stays as created and is not shown as a name. The Name field has an explicit
`<label for>` and a hint.

**M8/M9 – U ≤ 0.20 for exterior walls only.** Library `Assembly.use?: 'exterior' | 'interior' | 'partition'` (optional,
additive; "Used as" select, "Automatic – guessed: …" by default). The guess is one shared rule,
`contracts/catalog.ts wallUseOf` (catalog and floor plan): whole words of id/name first – partition (dział/ścianka/
partition), interior (wewn/interior/internal), exterior (zewn/ext/exterior/external; "next", "text" no longer match) –
then the build-up: insulation ≥ 50 mm on structure ≥ 150 mm, or a single structure ≥ 250 mm (one-layer clay / aerated
concrete) → exterior; structure < 150 → partition; otherwise interior.
- Marked exterior: "WT 2026 annex 2 asks for U ≤ 0.20 – met / not met".
- Guessed (not set): the U ≤ 0.20 line stays, as "To consider … set Used as to confirm" – a guess never says "no limit".
- Marked interior / partition: Rsi on both faces; no number – "a wall next to an unheated space has its own limit in
  WT 2026 annex 2 (verify)" (values not verified, so none are stated).
- **Contract: TypeLibrary 1.2.0** (`contracts/catalog.ts`, additive): optional `wallTypes[].use`, published **only when the
  owner set it** (review fix: existing payloads and hashes stay byte-identical). 1.1 stays registered; `sdk/ports.ts`
  latest = 1.2.0. The floor plan uses the stated or guessed use for the join priority (exterior 30 / interior 20 /
  partition 10).

**M10 – several walls.** The field is "Core thickness" and shows the shared core thickness it writes
(`floorplan.setThickness`); the total thickness with finishes is the hint. "— mixed —" no longer appears when walls store
`X` and `X~`.

**Files outside the floor plan / catalog owners:** `contracts/catalog.ts`, `contracts/index.ts` (TypeLibrary 1.2 in the
catalogue, 1.1 superseded), `contracts/contracts.test.ts`, `contracts/catalog.test.ts`, `sdk/ports.ts` (one version string).

**Open (not done here):**
- **L4 – room area at the masonry face** (PN-ISO 9836 practice: areas between unfinished wall faces) as a per-project
  setting, default unchanged (finished face). Needs a kernel room-polygon option (core faces instead of finish faces) and
  a project setting read by the floor plan and its RoomSet output – a separate stage (it changes RoomSet payloads when on).
- The wall tool's own type list still offers mirrored plan copies of default types as separate entries (existing
  behaviour; the Properties lists merge them).
- **English-first auto-names** for "+ Wall type": the auto-name is built from the material names, which are the Polish
  catalogue names (`COMMON_MATERIALS`, starter catalog); an English name needs English material names (or display-time
  translation as for default library names) and a rule for older auto-named parts – a separate change.
- The stale-copy remark carries the catalog definition as a JSON string in the kernel problem's params (the problem shape
  has no payload slot); a typed field would be cleaner if the kernel problem type grows one.
