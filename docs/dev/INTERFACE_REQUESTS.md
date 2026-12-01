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

## E-3 (A / tech lead) Roof payload per edge
`floorplan.upsertRoof` takes one `pitchDeg` and one `overhang`. The inspector edits per edge (N/E/S/W: slope on/off,
pitch, overhang) and refuses combinations the payload cannot express (different pitches or overhangs per edge, two
adjacent slopes only). Proposal (additive): `roof.edges?: { side: 'N'|'E'|'S'|'W'; slope: boolean; pitchDeg: number;
overhang: number }[]` overriding `kind/pitchDeg/overhang` when present. Mapping code: `scene/roof.ts` `roofPayload`.
Mono roofs: the editor uses `ridgeAxis` 'x' = low eave on S, 'y' = low eave on E – please confirm or add `lowSide`.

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

## E-6 (A) Level payload detail used by the tools (optional)
If the floor plan's `Geometry.Level` output publishes its `slabs`, `roofs` and `stairs` (ids + params), the tools
pre-fill and edit existing ones (read defensively already – `scene/levels.ts` `extra`; the roof tool opens the first published roof of the top level).
Today they create new ids (`RF1`, `SL1`, `ST1`, next free).

# R1 – B kernel-building

Frozen files were not edited. Workarounds are local to `kernel/building|semantic|measure`, `types/model`, `types/schedule`, `contracts/`.

## IR-B1 – flip the staged contract versions (tech lead; contracts/index.ts + sdk/ports.ts)
`contracts/r1.ts` defines **SemanticModel@1.1.0**, **Scene3D@1.2.0**, **Geometry.Level@1.2.0** (all additive, tested as supersets in
`contracts/r1.test.ts`). They are *not* registered yet because `sdk/ports.ts` `C` (agent F) pins the produced versions and
`sdk/conformance.test.ts` checks the pin. To go live, in one commit:
1. `contracts/index.ts`: add `SemanticModelV1_1, Scene3DV1_2, GeometryLevelV1_2` to `CATALOGUE_V1` (replacing the 1.0/1.1 entries),
   move `SemanticModel` (1.0.0), `Scene3D` (1.1.0), `GeometryLevel` (1.1.0) to `SUPERSEDED_V1`, append `R1_STAGED_CHANGELOG` entries to `CHANGELOG`.
2. `sdk/ports.ts` `C`: `SemanticModel: '1.1.0'`, `Scene3D: '1.2.0'`, `'Geometry.Level': '1.2.0'`.
3. `types/model/compute.ts`: drop the `unit !== '%'` / grain filter in `SEMANTIC_MEASURES` (publish `standardMeasures()` as-is).
Until then the model publishes payloads valid under both versions (the extra node/relationship fields pass the non-strict 1.x schemas).

## IR-B2 – `migrate/integration.test.ts` line 34 (agent F / tech lead) – the ONE red test on this branch
The Building model now publishes `levelDefs` (LevelDefs@1) and `building` (Geometry.Building@1) as E16-F01-S01 requires. Update:
`expect(Object.keys(after.outputs['model-house'] ?? {}).sort()).toEqual(['building', 'levelDefs', 'rooms', 'scene', 'semantic', 'surfaces']);`
(the same test proves the new outputs validate through the real engine: no contract errors.)

## IR-B3 – `kernel/api.ts` additive (tech lead)
- `SemanticTables`: add the R1 columns/tables declared in `kernel/semantic/schema.ts` (`SemanticTablesEx`): Levels `ceiling_mm, wallTop_mm, slab_mm`;
  Rooms `area_h220_m2, area_h140_220_m2, area_h0_140_m2` (PN-ISO 9836 attic zones); Walls `group, volume_m3`; Surfaces `level, wall, side`;
  Openings `level, head_mm, label`; Slabs `id, thickness_mm, holes`; Roofs `id, level, kind, area_m2, ridge_mm`; new tables `WallLayers`, `Stairs`.
  `kernel.semantic()` already returns them (structurally a superset of the frozen type).
- `Kernel.assemble(levels, authored?: AuthoredBuilding)`: optional second argument (slabs/roofs/stairs owned by the Building model,
  `autoSlabs`). Implemented as `assembleBuilding` in `kernel/building/assemble.ts`; the frozen one-argument form only sorts + checks.
- `SolvedRoof` / `SolvedStair`: the kernel returns `SolvedRoofEx` / `SolvedStairEx` (plane equations + plan outlines, gables, wall plate,
  eave; stair `from/to/kind/width/flights/treads/landings`). Please add them as optional fields so A's solver and E's editor can rely on them.
- `KRoof`: per-edge pitch (`pitchByEdge?: number[]`) is not supported yet (one pitch per roof).

## IR-B4 – wiring (tech lead: `kernel/index.ts` is agent A's)
`assemble` ← `kernel/building/index.ts`; `semantic` ← `kernel/semantic/index.ts`; `standardMeasures, checkMeasure, evaluateMeasure` ← `kernel/measure/index.ts`.

## IR-B5 – floor plan (agent A): publish `Geometry.Level@1.2 solution`
When `level` output carries `solution: PlanSolution`, the model uses it as-is (layers, wall faces, reveals). Without it, the model rebuilds
the storey from the 1.1 rects (`types/model/adapter.ts`, one core layer per wall). Optional: A's `solvePlan` may call
`solveSlab/solveRoof/solveStair` (`kernel/building/{slab,roof,stair}.ts`) for elements authored in `PlanModel`.

## IR-B6 – engine (agent F): provenance and narrowing
- E04-F01-S04: fill `ResolvedInputs[port][i].status` with `payloadStatus(contract, payload)` (`contracts/provenance.ts`), and when storing an
  output use `stampStatus(payload, [], inputsStatus(inputs))` semantics – i.e. the payload `status` = weakest(own records, all inputs).
  Wires / I/O panel / table cells read `payloadStatus` (Table rows carry `status`; the schedule sets it per row).
- E04-F02-S05: replace the R0 `project()` filter code in `engine/engine.ts` with `narrow(payload, contract, filter)` from
  `kernel/measure/narrow.ts` (element filters validated against the source with `filter-unknown-urn` warnings; query filters parsed and
  type-checked against the contract's collection schema; status summary recomputed). Show `checkQuery(expr, contract)` errors (pl/en + position)
  in the connector inspector; the chip text is the query string.

## IR-B7 – 3D editor (agent E)
Scene3D nodes now carry `element` (= `pick`), `owner` (component id → `dispatchTo` target), `level`, `kind`
(`wall|opening|glass|frozen|floor|slab|roof|gable|stair|landing`), `materials` (layer material ids), `status`. Node ids are stable
functions of element URNs (`<urn>`, `<urn>:s<k>` wall segments between openings, `<openingUrn>:below|above|glass`, `<roofUrn>:p<k>|g<k>`,
`<stairUrn>:t<k>|l<k>`). Please support: `transform` (column-major 4×4, metres) on `polygon` nodes – roof planes and gable ends are drawn in a
local frame (z = 0) placed by it; `holes` on `extrusion` (slab stair voids); new layer `'roof'`. Model commands for the editor:
`model.putLevel / putSlab / putRoof / putStair / removeElement / setAutoSlabs` (see `types/model/commands.ts`).
