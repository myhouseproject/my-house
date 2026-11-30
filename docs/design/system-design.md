# my-house — Target System Design

*Lead architect's design for the platform model (workspaces, components, connectors), the building-model kernel, the recompute engine, storage, plugins, rendering, import/export, AI, security and the roadmap.*

Status: proposal · Date: 2026-11-30 · Supersedes: §8 of `docs/PRODUCT_DESIGN.md` where the two conflict (each conflict is listed in §0.3).

---

## 0. Summary and decisions

### 0.1 The shape of the system in one paragraph

my-house is a **local-first browser application** over a **git-versioned project store**. A *workspace* holds *components* (Fabric "items") of registered *component types*. Each component is a small, typed, canonical document (definition parts in YAML) plus declared *ports*. Components never reach into each other: they are integrated only through *connectors* — explicit, typed, versioned links from an output port of one component to an input port of another. One component type is special: the **Building model**, which owns a parametric building kernel (levels, layered walls, hosted openings, slabs, roofs, stairs, derived rooms and surfaces) and publishes a **semantic model** (entities + measures) that most other components consume. A **dependency engine** hashes every definition and every port output, so it always knows what is fresh, what is stale, and what a proposed change would touch. Every edit is a serialisable **command**; commands accumulate in a **draft** (local, survives reload) and are saved as an atomic **changeset** (today: one commit on a branch plus a pull request). Component types are **plugins** built against a narrow SDK (schema, ports, compute, commands, editor, renderers), so many types can be built in parallel by different developers or agents once the core is in place.

### 0.2 The twelve decisions

| # | Decision | Alternative rejected | Why |
|---|---|---|---|
| D1 | A component = envelope (`component.yaml`) + definition parts (files) + declared ports, stored in its own folder | One monolithic document (today's `myhouse.document/2`) | Natural merge boundaries, parallel work, per-component versioning, Fabric-like Git integration |
| D2 | Connectors are first-class objects **owned by the consuming component** (stored in its envelope) | A global `connectors.yaml`; implicit references inside definitions | The consumer decides what it trusts (like a OneLake shortcut belonging to the lakehouse); no global merge hotspot |
| D3 | Port data contracts are versioned TypeScript/zod schemas in one package `@myhouse/contracts` | Free-form JSON between components | Parallel plugin development is impossible without stable contracts |
| D4 | Geometry of a storey is owned by its **Floor plan** component; the **Building model** owns the vertical assembly (stacking, roofs, stairs, cross-level voids) and publishes the semantic model | (a) Model owns everything, plans are views; (b) every element a component | Matches how houses are drawn and surveyed (per storey), keeps today's `plan-ground → model-house` chain, keeps files small; editing in 3D routes commands to the owning plan (§4.2) |
| D5 | Claims stay the value model; a claim may be **bound** to a port value (`bind: survey-r07:measurements/s1_finished_mm`), so a measurement change flows into geometry through a connector | Copying numbers from surveys into plans | Turns provenance into live lineage; today's `source_id` becomes a resolvable reference |
| D6 | Two-level recompute: a coarse **component graph** (connectors) and fine-grained **cells** inside heavy components (model kernel); content hashes everywhere | A single global reactive store; full recompute | Impact analysis and staleness must be exact and cheap; full recompute dies at tile layouts |
| D7 | Connector refresh policy per connector: `live` (auto), `review` (needs update badge, one click), `pinned` (frozen at a version) | One global behaviour | Derived numbers should flow; a tiler's issued sheet must not change silently |
| D8 | Commands + inverse patches for undo; drafts as command logs in IndexedDB; save = atomic multi-file commit | Snapshots per edit (today), CRDT document | Already half-built; deterministic replay for AI previews and merges |
| D9 | Collaboration: git-style **three-way, element-level merge** of canonical component files; CRDT only (optionally) for comments and rich text | CRDT or OT for geometry | Two people and a tiler; semantic conflicts (same wall moved twice) need human resolution anyway |
| D10 | Keep **git as the source of truth for definitions**; add a small **Cloudflare backend** (Workers + R2 + D1) for auth, blobs, index, comments, shares, jobs and AI proxy | Stay on raw GitHub API with a PAT; move to Supabase/Postgres as source of truth | Keeps diffable history and agent-friendliness; removes tokens from browsers; zero-egress blobs (§5.6) |
| D11 | 2D editors render a shared **display list** to Canvas2D (screen) and SVG/PDF (export); 3D is one three.js **scene composer** fed by components through a `Scene3D` contract | Separate ad-hoc renderers per editor; WebGL 2D from day one | One drawing path for screen, sheets and tests; WebGL 2D only when a budget is broken |
| D12 | The AI assistant is a client of the same command bus and query API, writing **only into an AI draft** that a human accepts; exposed also as an MCP server for external agents | AI with direct write access | Safety, provenance, and the same tools for in-app copilot and Claude Code agents |

### 0.3 Deltas against `docs/PRODUCT_DESIGN.md` and the current code

| Topic | Today | This design |
|---|---|---|
| Document | One `Doc` with `walls/openings/rooms/items/specs` arrays split over seven YAML files | One folder per component; the wall/opening/room arrays move into the `plan-ground` component's definition parts; specs move into each Survey component |
| Item inputs | `inputs: string[]` (item ids) and `refreshed.inputs` hash | `connectors[]` with source port, target port, policy, pin, mapping; per-port hashes (§3) |
| Freshness | FNV-1a over item content, one hash per item | SHA-256 (truncated) per definition part and per port output; FNV stays only as a UI fast-path |
| Item types | `ItemType` zod enum | Open registry of plugin types with semver; enum becomes the list of built-in types |
| Undo | Snapshots of whole arrays (`workspace:items`) | Immer-style patches per command, scoped to a component |
| Backend | "One stateless Worker" from phase 4 | Same Worker, plus D1 for indexing/comments/jobs and R2 for blobs. Still no second source of truth for definitions |
| CRDT | "Drop, not defer" | Agreed for geometry; allowed for comment threads and notes later if presence is wanted |
| Item vocabulary in UI | "Projekt" / "element" | Keep Polish UI terms: *Obszar roboczy* (workspace), *Składnik* (component), *Połączenie* (connector), *Wejście/Wyjście* (port). "Element" stays reserved for building elements (walls, doors) to avoid the collision that exists today |

---

## 1. Domain model

### 1.1 Concepts and their Fabric analogues

| my-house | Fabric / Power BI analogue | Notes |
|---|---|---|
| Tenant (one family account) | Tenant | Later: other households |
| **Workspace** — e.g. "Dom – Przykładowa 1", "Dom – Podczele", "Biblioteka produktów" | Workspace | Unit of access, storage folder, stage pipeline |
| Folder | Workspace folder | Organisational only, no semantics |
| **Component** | Item | Typed, versioned, opens in its own editor |
| **Component type** | Item type / workload | Registered plugin |
| **Port** | Item inputs/outputs (tables, semantic model, endpoints) | Typed by a data contract |
| **Connector** | Shortcut, data connection, lineage edge | Explicit, owned by consumer, validated |
| **Cross-workspace reference** | OneLake shortcut | Read-only, version-pinnable |
| Semantic model (published by Building model) | Semantic model + measures | Entities and measures read by schedules, costs, sheets |
| Changeset | Git commit from Fabric Git integration | Atomic, multi-component |
| Stage / Release | Deployment pipeline stage | Concept → Permit → Construction → As-built |
| Draft | Unsaved/uncommitted workspace changes | Local, per branch |
| Lineage view | Lineage view | Rendered directly from connectors |
| Impact analysis | Impact analysis | Dry-run of commands through the engine |
| Recycle bin | Workspace recycle bin | Soft delete, restore with connectors |

### 1.2 Workspace

```ts
// @myhouse/core — workspace.ts
export interface Workspace {
  id: WorkspaceId;                 // slug, stable: "przykladowa-1"
  name: string;                    // "Dom – Przykładowa 1"
  description?: string;
  kind: 'house' | 'library' | 'sandbox';
  units: { length: 'mm'; area: 'm2'; currency: 'PLN' };
  geo?: GeoReference;              // §2.6; required for site/garden components
  stage: StageId;                  // current stage of the workspace (concept|permit|construction|as_built)
  folders: { id: string; name: string; parent?: string }[];
  settings: Record<string, JsonValue>;   // e.g. default wall types, tolerance profile
  roles: RoleBinding[];            // §10; mirrored in backend, git copy for portability
  schema: 'myhouse.workspace/1';
}
```

A workspace maps to a folder `workspaces/<id>/` in the project repository. A *library* workspace (products, wall types, tile patterns, furniture models) is consumed by house workspaces through cross-workspace references, which is how the Kołobrzeg house reuses everything learnt in Częstochowa.

### 1.3 Component envelope

The envelope is deliberately thin and uniform. It is what the platform (catalogue, lineage, search, permissions, recycle bin, recompute) knows about a component without loading its plugin.

```ts
// @myhouse/core — component.ts
export type ComponentId = string;          // "plan-ground", "cladding-r07"; unique within workspace
export type ComponentRef = `${WorkspaceId}/${ComponentId}`;   // globally unique

export interface Component {
  schema: 'myhouse.component/1';
  id: ComponentId;
  workspace: WorkspaceId;
  type: TypeRef;                           // { id: 'myhouse.floorplan', version: '1.3.0' }
  name: string;
  description?: string;
  folder?: string;
  tags?: string[];

  /** Definition parts: files in the component folder, each validated by the type's schema for that part. */
  parts: PartRef[];                        // [{ path: 'walls.yaml', schema: 'walls/2', hash: 'sha256:…' }]
  /** Type-specific small settings (scale, room id, level id). Big data goes into parts. */
  settings: Record<string, JsonValue>;

  /** Inputs this component consumes. Owned here, see §1.6. */
  connectors: Connector[];
  /** Output port overrides (e.g. publish a port under a different visibility). Usually empty: ports come from the type. */
  outputs?: Partial<Record<PortName, { visibility: 'workspace' | 'shared' | 'private' }>>;

  /** Evidence links: blob or source-manifest ids that this component was built from. */
  evidence?: EvidenceRef[];

  lifecycle: {
    created: Stamp; modified: Stamp;
    planned?: boolean;                     // placeholder shown in lineage, no definition yet (exists today)
    deleted?: Stamp;                       // soft delete → recycle bin
    locked?: { by: UserId; reason: string; stage?: StageId };   // e.g. issued for construction
  };

  /** Written by the engine, not by editors. Stored so that a cold load can show staleness without computing. */
  state?: {
    definitionHash: Hash;                  // over parts + settings + connectors (canonical bytes)
    outputs: Record<PortName, { hash: Hash; computedWith: Hash; at: string }>;  // computedWith = hash of inputs + compute version
  };
}

export interface Stamp { at: string; by: UserId | `agent:${string}` }
export interface TypeRef { id: string; version: string }
export interface PartRef { path: string; schema: string; hash?: Hash; blob?: BlobRef }
```

Rules:

1. **Envelope fields are platform-owned**, parts are type-owned. A plugin can never write the envelope except through platform commands (`renameComponent`, `connect`, `disconnect`…).
2. **Identity is human-readable and stable.** `plan-ground`, `cladding-r07`. Renaming changes `name`, never `id`. Changing `id` is a refactoring command that rewrites every connector that targets it (in the same changeset).
3. **Element identity inside components** (walls `P12.1`, openings `DR12`, rooms `R07`, surfaces `R07.S2`) is scoped by component and addressed by URN: `przykladowa-1/plan-ground#P12.1`. These URNs are what comments, claims, connectors with element filters and the AI refer to.
4. `state` is a cache written by the engine at save time. It is allowed in git because it makes staleness visible to agents and CI without running the app; it is excluded from `definitionHash` and from merge conflict detection (regenerated after merge).

### 1.4 Component type registry

The registry is to my-house what workloads are to Fabric. Each type is a plugin (§6) contributing a manifest:

```ts
// @myhouse/sdk — type.ts (manifest part; full plugin in §6)
export interface ComponentTypeManifest {
  id: string;                              // 'myhouse.cladding'
  version: string;                         // semver of the type (schemas + compute)
  displayName: { en: string; pl: string }; // 'Okładziny'
  category: 'evidence' | 'design' | 'interior' | 'services' | 'site' | 'delivery' | 'assist';
  icon: string;
  description: { en: string; pl: string };
  parts: PartDeclaration[];                // schema per part, with migrations
  ports: { inputs: InputPortDecl[]; outputs: OutputPortDecl[] };
  suggestedSources?: SuggestedConnection[];  // used by "New component" to propose connectors
  capabilities: Array<'editor2d' | 'editor3d' | 'compute' | 'export' | 'import' | 'ai'>;
  maturity: 'ready' | 'basic' | 'preview' | 'planned';   // exists today as Readiness
}
```

Built-in types, with the ports that matter (contracts in §1.5):

| Type (`myhouse.*`) | PL label | Main inputs | Main outputs |
|---|---|---|---|
| `documents` | Dokumentacja | — | `files: FileSet`, `pages: PdfPageSet` |
| `survey` | Inwentaryzacja | `evidence: FileSet?` | `measurements: Measurements` |
| `underlay` | Podkład w skali | `source: PdfPageSet \| Image` | `underlay: ScaledUnderlay` |
| `floorplan` (one per level) | Rzut kondygnacji | `measurements: Measurements*`, `underlay: ScaledUnderlay?`, `level: LevelDef?` (from model), `wallTypes: TypeLibrary?` | `level: Geometry.Level`, `elements: ElementSet` |
| `model` | Model budynku | `levels: Geometry.Level+`, `site: SitePlacement?`, `types: TypeLibrary?` | `building: Geometry.Building`, `semantic: SemanticModel`, `rooms: RoomSet`, `surfaces: SurfaceSet`, `scene: Scene3D`, `levelDefs: LevelDefs` |
| `section` | Przekrój / elewacja | `building: Geometry.Building` | `view: Drawing2D` |
| `room` | Karta pomieszczenia | `rooms: RoomSet` (+ element filter = one room), `measurements: Measurements*` | `room: RoomSheet`, `view: Drawing2D` |
| `cladding` | Okładziny | `surfaces: SurfaceSet` (filtered), `products: ProductRef+`, `patterns: PatternLibrary?` | `layout: FinishLayout`, `quantities: Quantities`, `scene: Scene3D`, `view: Drawing2D` |
| `furnishing` | Umeblowanie i armatura | `rooms: RoomSet`, `products: ProductRef*` | `placements: PlacementSet`, `quantities`, `scene` |
| `lighting` | Światło i elektryka | `rooms`, `placements: PlacementSet?`, `products` | `points: ServicePointSet`, `circuits`, `quantities`, `scene` |
| `plumbing` | Instalacje wod-kan | `rooms`, `placements` | `points: ServicePointSet`, `quantities`, `scene` |
| `site` | Działka | `files`, `geo` | `site: SitePlacement`, `terrain: Terrain`, `scene` |
| `garden` | Ogród | `site: SitePlacement`, `building: Geometry.Building?` | `zones`, `quantities`, `scene` |
| `library` | Biblioteka produktów | — | `products: ProductRef*`, `types: TypeLibrary`, `patterns: PatternLibrary` |
| `schedule` | Zestawienie | `semantic: SemanticModel`, `quantities: Quantities*` | `table: Table` |
| `costs` | Przedmiar i koszty | `quantities: Quantities*`, `products: ProductRef*` | `budget: Budget`, `table: Table` |
| `sheet` | Arkusz rysunkowy | `view: Drawing2D*`, `table: Table*`, `image: Image*` | `pdf: PdfDocument` |
| `decision` | Plansza decyzji | `variants: VariantSet` (from any component that declares options), `budget?` | `decision: Decision` (feeds back as option selector) |
| `render` | Wizualizacja | `scene: Scene3D*`, `camera` (setting) | `image: Image` |
| `assistant` | Asystent AI | read access to workspace (not ports) | `proposals` (drafts), conversation log |

The registry is **open**: an agent can add `myhouse.heating` or `myhouse.kitchen-run` without touching the core, as long as it speaks existing contracts or registers a new one.

### 1.5 Ports and data contracts

A port is a named, typed endpoint on a component type. A **data contract** is a versioned schema (zod + TS type) for what flows through a port. Contracts are the *only* coupling between plugins.

```ts
// @myhouse/contracts — port.ts
export interface DataContract<T> {
  id: string;                     // 'Measurements', 'Geometry.Level', 'SurfaceSet'
  version: string;                // semver; MAJOR change = breaking
  schema: z.ZodType<T>;
  /** Stable identity of records inside the payload, for element-level filters, diffs and impact. */
  key?: (record: unknown) => string;
  /** Collection path for element filtering (e.g. 'surfaces'), if the contract is a set. */
  collection?: string;
  /** How to downgrade/upgrade payloads between compatible minor versions. */
  adapters?: Array<{ from: string; to: string; fn: (x: unknown) => unknown }>;
  /** Weakest-status propagation rule: how the provenance status of the payload is summarised. */
  statusOf?: (payload: T) => Status;
}

export interface InputPortDecl {
  name: PortName;                 // 'surfaces'
  contract: string;               // 'SurfaceSet@^1'
  cardinality: '1' | '0..1' | '1..n' | '0..n';
  filter?: 'none' | 'elements' | 'query';   // can a connector narrow the payload? (e.g. one room)
  defaultPolicy: RefreshPolicy;   // 'live' | 'review' | 'pinned'
  required: boolean;              // component cannot compute without it
  description: { en: string; pl: string };
}

export interface OutputPortDecl {
  name: PortName;
  contract: string;               // 'Quantities@1.2.0' (exact version produced)
  cost: 'cheap' | 'heavy' | 'job';   // cheap = main thread ok; heavy = worker; job = background/server
  cache: 'memory' | 'idb' | 'blob';  // where computed payloads are cached
  description: { en: string; pl: string };
}
```

The contract catalogue v1 (abridged):

| Contract | Payload (abridged) | Produced by | Consumed by |
|---|---|---|---|
| `FileSet@1` | `{ files: { blob, name, mime, size, sha256, pages? }[] }` | documents | survey, underlay, site |
| `PdfPageSet@1` | `{ pages: { blob, page, sizePt: [w,h], vector?: boolean }[] }` | documents | underlay, sheet |
| `Measurements@1` | `{ readings: { key, label, value_mm, status, datum, expression?, pin?, evidence? }[] }` | survey | floorplan, room, model |
| `ScaledUnderlay@1` | `{ blob, page, transform: Mat3 /*px→mm*/, crop, opacity, calibration: { a, b, distance_mm, residual_mm } }` | underlay | floorplan, site |
| `LevelDefs@1` | `{ levels: { id, name, elevation_mm, ffl_mm, ceiling_mm, slab_mm }[] }` | model | floorplan |
| `Geometry.Level@1` | wall graph, wall instances with resolved layers, openings, slabs, room boundaries, all resolved to numbers + claims status | floorplan | model |
| `Geometry.Building@1` | all levels + roofs + stairs + voids, in project coordinates | model | section, garden, render |
| `RoomSet@1` | `{ rooms: { urn, number, name, level, polygon, area_m2, perimeter_mm, clearHeight_mm, openings[], status }[] }` | model | room, furnishing, lighting, plumbing, schedule |
| `SurfaceSet@1` | `{ surfaces: { urn: 'R07.S2', room, kind: floor\|wall\|ceiling\|reveal, polygon2d, frame3d, holes[], netArea_m2, datum, status }[] }` | model | cladding, costs (paint), render |
| `SemanticModel@1` | entity tables + measure catalogue + query endpoint (§2.8) | model | schedule, costs, sheet, assistant |
| `ProductRef@1` | `{ product: { urn, sku, nominal, actual_mm, thickness, pack: { pcs, m2 }, prices[], assets[] } }` | library | cladding, furnishing, lighting, costs |
| `TypeLibrary@1` | wall types (layer assemblies), slab types, door/window types | library | floorplan, model |
| `PatternLibrary@1` | tile patterns (grid, brick ½, ⅓, herringbone, chevron, custom) | library | cladding |
| `PlacementSet@1` | `{ placements: { urn, product, room, transform, clearance }[] }` | furnishing | lighting, plumbing, costs, scene |
| `ServicePointSet@1` | sockets, switches, light points, water/waste outlets on surfaces with heights | lighting, plumbing | sheet, costs |
| `Quantities@1` | `{ lines: { item, product?, unit, qty, waste?, scope: urn[], status, derivation }[] }` | cladding, furnishing, garden, model | costs, schedule |
| `Budget@1` | `{ lines: { quantityRef, price, source, date }[], totals }` | costs | decision, sheet |
| `Drawing2D@1` | display list (§7.2) in mm with layers, dimensions, annotations | section, room, cladding, floorplan | sheet |
| `Table@1` | typed columns + rows | schedule, costs | sheet, export |
| `Scene3D@1` | scene node tree with geometry buffers by reference, materials, instancing, pick ids = URNs | model, cladding, furnishing, garden | render, model viewer |
| `VariantSet@1` | `{ options: { id, label, ownerComponent, summary, measures } }` | any component with options | decision |
| `Decision@1` | `{ chosen: optionId, approvals[] }` | decision | the owner component of the options (option selector input) |
| `Image@1`, `PdfDocument@1` | blob refs + metadata | render, sheet | sheet, share |

Every payload carries a `status` summary (weakest of its inputs, §2.8), so a cost line computed from an assumed plaster thickness shows as assumed on the decision board.

### 1.6 Connectors

```ts
// @myhouse/core — connector.ts
export type RefreshPolicy = 'live' | 'review' | 'pinned';

export interface Connector {
  id: string;                              // stable within the target: 'c-surfaces'
  target: { port: PortName };              // the owning component is the target
  source: {
    component: ComponentRef | ComponentId; // bare id = same workspace; 'library/porcelanosa-calacatta' = cross-workspace
    port: PortName;
  };
  policy: RefreshPolicy;
  /** Pinning: a concrete source output hash (and the git commit it came from). Required for 'pinned'. */
  pin?: { outputHash: Hash; commit?: string; at: string; label?: string };
  /** Narrow the payload: element filter or query. */
  filter?:
    | { kind: 'elements'; urns: string[] }                   // e.g. ['przykladowa-1/model-house#R07']
    | { kind: 'query'; expr: string };                        // e.g. "room = 'R07' and kind in ('wall','floor')"
  /** Field mapping when contracts are compatible but not identical (rare; e.g. CSV columns → Quantities). */
  mapping?: Record<string, string>;
  /** Options per connector understood by the target type (e.g. 'useFinishedFaces: true'). */
  options?: Record<string, JsonValue>;
  /** Last accepted input for 'review' policy: hash the target last computed against. */
  accepted?: { outputHash: Hash; at: string; by: UserId };
}
```

**Why connectors live in the consumer's envelope.** The consumer is the one who must validate, decide on refresh policy and pin. The producer does not know or care who reads it (Fabric lakehouse tables do not list their readers either; the lineage view derives that). Reverse edges are computed into an in-memory index at load.

**Validation** (on every `connect`/`updateConnector` command and on load):

1. Source exists (or is a resolvable cross-workspace ref) and is not soft-deleted — otherwise the connector is *broken*, shown red, and the target is `blocked`.
2. Contract compatibility: source output contract satisfies the input range (`SurfaceSet@1.4.0` satisfies `SurfaceSet@^1`). Minor version gaps are bridged by contract adapters; a major mismatch is an error.
3. Cardinality: `1` and `0..1` accept exactly one connector; `1..n` must have ≥1 for the component to compute.
4. Filter validity: element URNs must exist in the source payload; query must parse against the contract's collection schema. A filter that resolves to zero elements is a *warning* (e.g. room renamed away).
5. **Cycles**: the component graph must be a DAG. `connect` runs a DFS from the source back to the target; a cycle is rejected with the path shown. The one legitimate loop — a Decision choosing an option of the component that feeds it — is broken structurally: the option selector is a **setting** port of kind `control`, evaluated before compute, and the Decision consumes only the *VariantSet* summary, which is computed from all options regardless of which one is selected. So the data graph stays acyclic.
6. Permissions: the author must be able to read the source workspace (cross-workspace) — §10.

**Cross-workspace references** ("shortcuts"). A connector whose source is `library/<component>` reads from another workspace. Rules: read-only; default policy `pinned` (a library update must never silently change a house's tile order); the UI shows "Update available: library v14 → v15, affects 2 components" with impact analysis. Physically: in the same repository, a path read; in another repository, the source output payload is materialised into the backend cache (R2) keyed by hash, and the pin records `commit`. Cross-workspace references never create reverse dependencies in the source workspace's files.

**Pinned vs live** in practice:

| Situation | Policy | Behaviour |
|---|---|---|
| Model → Schedule of areas | `live` | Recomputed automatically; schedule never stale |
| Survey → Floor plan | `review` | Plan shows "needs update: 2 readings changed"; *Refresh* re-resolves bound claims after showing the impact |
| Model surfaces → Cladding R07 | `review` | Layout recomputes in preview; the user accepts because the tiler's start point may need adjusting |
| Library product → Cladding | `pinned` | Changes only on explicit "update to v15" |
| Cladding → Sheet "Plan dla glazurnika rev B" (issued) | `pinned` | An issued sheet is frozen; staleness shown as "source changed since issue" |

### 1.7 The reference-house workspace as a graph

```mermaid
flowchart LR
  subgraph Evidence
    DOCA[documents: Projekt budowlany PDF]
    DOCO[documents: Zamówienia okien/drzwi]
    DOCS[documents: Szkic R07]
    DOCG[documents: Geoportal]
  end
  subgraph Measurements
    SB[survey: Parametry z projektu]
    SR[survey: Pomiary R07]
    UL[underlay: Rzut parteru 1:50]
  end
  subgraph Design
    PG[floorplan: Rzut parteru L0]
    PA[floorplan: Poddasze L1 - planned]
    MH[model: Model budynku]
    SEC[section: Przekrój A-A]
  end
  subgraph Interior
    RR[room: Karta R07]
    CL[cladding: Płytki R07]
    FU[furnishing: Wyposażenie R07]
    LI[lighting: Elektryka R07]
  end
  subgraph Library_ws[Workspace: Biblioteka]
    LIB[library: Płytki i armatura]
  end
  subgraph Delivery
    SCH[schedule: Zestawienie powierzchni]
    CO[costs: Budżet wykończenia]
    DEC[decision: Płytki R07 A/B/C]
    SH[sheet: Plan dla glazurnika]
  end
  DOCA -->|pages| UL
  DOCA -->|files| SB
  DOCO -->|files| SB
  DOCS -->|files| SR
  SB -->|measurements| PG
  SR -->|measurements review| PG
  UL -->|underlay| PG
  PG -->|level| MH
  PA -.->|level| MH
  MH -->|levelDefs| PG
  MH -->|building| SEC
  MH -->|rooms filter R07| RR
  SR -->|measurements| RR
  MH -->|surfaces filter R07| CL
  LIB ==>|products pinned| CL
  LIB ==>|products pinned| FU
  MH -->|rooms| FU
  FU -->|placements| LI
  MH -->|semantic live| SCH
  CL -->|quantities| CO
  FU -->|quantities| CO
  LI -->|quantities| CO
  CL -->|variants| DEC
  CO -->|budget| DEC
  CL -->|view pinned| SH
  RR -->|view| SH
```

Note `MH → PG (levelDefs)` together with `PG → MH (level)`: this would be a cycle at component level. It is resolved by making level definitions (elevations, heights) a **setting part of the model that is published through a separate, cheap port computed without levels** — the engine works on *port-level* dependencies, not component-level (§3.2): `levelDefs` depends only on the model's own `levels.yaml` part, never on `level` inputs. The cycle checker therefore runs on the port graph, which is acyclic. This port-level precision is a design requirement, not an accident: it is what lets heavy components expose cheap outputs.

---

## 2. The building model kernel

### 2.1 Responsibilities and boundaries

The kernel is a pure TypeScript library (`@myhouse/kernel`) with no React and no three.js. It runs in the main thread for previews and in a Web Worker for full evaluation, and identically in Vitest and CI. It is used by two plugin types: `floorplan` (per-storey authoring and solving) and `model` (vertical assembly, semantic model). It replaces the Python generators and today's `derive.ts`.

### 2.2 Units, numbers, tolerances

- Internal length unit: **millimetre, as a JS number quantised to 0.1 mm on write** (already the serializer policy). Topological decisions (is this point on that face? do these walls touch?) use **integer coordinates in units of 0.1 mm** (`Math.round(v*10)`), so equality is exact. Floating-point is used only for transcendental results (rotated walls, roof planes) and is re-quantised at boundaries.
- Angles: degrees in documents (human-readable), radians internally.
- Areas in the semantic model: m² with 3 decimals (quantity takeoff), presented with 2.
- One `tolerance.ts` holds all constants: snap distance (screen px), coincidence (0.5 mm), join search (2 mm), minimum cut (tile pack, default 50 mm).
- Input units: the dimension box parses `75+100+90cm`, `2,65 m`, `2650`, `8'6"` (later) into mm and keeps the original `expression` on the claim — existing `expr.ts` grows a units grammar.

### 2.3 Coordinate systems

| System | Origin / axes | Use |
|---|---|---|
| **Project (PCS)** | Origin at a chosen building corner (today's plan coordinates in mm), X east-ish along the main façade, Y north-ish, Z up from ±0.00 = finished floor of ground level | All authoring and storage |
| **Level** | PCS translated by level FFL elevation | Plan editing on a storey; stored Z values are relative to the level |
| **Surface (local)** | 2D frame per surface: origin at the named corner (N1…), u along the wall, v up | Tile layouts, elevations, service-point heights ("socket 300 mm from N2, 1100 mm high") |
| **Geo** | PL-2000 (zone by longitude: Częstochowa ≈ 19.1°E → zone 6, EPSG:2177; Kołobrzeg ≈ 15.6°E → zone 5, EPSG:2176) + heights in PL-EVRF2007-NH | Site, terrain, Geoportal, Google Earth export |
| **Scene** | three.js metres, Y-up | Rendering only; conversion in the scene composer, never stored |

```ts
export interface GeoReference {
  crs: 'EPSG:2176' | 'EPSG:2177' | 'EPSG:2178' | 'EPSG:2179';
  heightDatum: 'PL-EVRF2007-NH';
  /** PCS origin expressed in CRS (metres) and the PCS X axis bearing (degrees from grid north). */
  origin: { e: number; n: number; h: number };
  rotationDeg: number;
  source: EvidenceRef;          // e.g. PZT sheet: entrance 254.00 m n.p.m.
}
```

The current repo already mixes "decalarative mm" and "runtime metres" (AGENTS.md rule 5); this formalises it.

### 2.4 Element model

```ts
// @myhouse/kernel — elements.ts (authoring representation, i.e. what is stored in floorplan parts)
export interface LevelDef { id: string; name: string; elevation: Param; ceiling: Param; slab: Param; }

/** Wall graph: nodes and wall edges. Axis-aligned walls are the common case, arbitrary angles allowed. */
export interface WallNode { id: string; at: [number, number] | Constraint; }   // explicit or solved
export interface Wall {
  id: string;                    // 'P12.1'
  group?: string;                // 'P12' – drawing label; a run of segments
  type: TypeKey;                 // wall type (layer assembly) from TypeLibrary, e.g. 'MW-150+tynk2x15'
  start: WallEnd; end: WallEnd;  // node ref, or attach to another wall's face (exists today)
  reference: 'centerline' | 'core-face-left' | 'core-face-right' | 'finish-face-left' | 'finish-face-right';
  line?: Param;                  // offset of the reference line for axis-aligned walls (today's `line`)
  height: { base: LevelOffset; top: LevelOffset | 'roof' };
  layersOverride?: { side: -1 | 1; layer: string; thickness: Param }[];   // e.g. R07 S2 plaster measured 12 mm
  joins?: JoinOverride[];        // default join solved automatically
  provenance: Provenance;
}

export interface WallType {      // layer assembly: from inside (side -1) to outside (side +1)
  id: TypeKey;
  layers: { name: string; material: string; thickness: Param; function: 'core' | 'finish' | 'insulation' | 'membrane' | 'air' }[];
}

export interface Opening {
  id: string; host: string;      // wall id
  kind: 'window' | 'door' | 'passage' | 'niche';
  from: { corner: CornerRef } | { along: Param };   // "750 mm from N1" is stored as measured
  width: Param; sill: Param; head: Param;
  depth?: Param;                 // niche depth (W05/W06 250 mm)
  product?: ProductUrn;          // ordered window → nominal vs structural opening (issue U05)
  swing?: 'L' | 'R' | 'none'; side?: -1 | 1;
}

export interface Slab {
  id: string; level: string; type: TypeKey;
  boundary: Loop;                // loop of bindings to wall faces or explicit points
  holes?: Loop[];                // stair void, chimney
}

export interface Roof {
  id: string; kind: 'gable' | 'hip' | 'mono' | 'flat' | 'planes';
  footprint: Loop;               // usually bound to outer wall faces + overhang
  pitchDeg?: Param; ridgeHeight?: Param; overhang?: Param;
  planes?: Plane[];              // explicit planes for 'planes' kind
}

export interface Stair {
  id: string; from: string; to: string;    // levels
  kind: 'straight' | 'L' | 'U' | 'winder';
  path: Polyline; width: Param;
  risers: number | 'auto'; going: Param;   // checks against Polish WT (§68–70) as warnings
}

/** Rooms are NOT stored geometry; we store a seed and metadata. Boundary is derived. */
export interface RoomTag {
  id: string; number: number; name: string;
  seed: [number, number];        // a point inside: room = face of the boundary arrangement containing the seed
  separators?: Polyline[];       // virtual boundaries for open-plan zones (exists today as 'reconstructed' edges)
  clearHeight?: Param; finishes?: Record<SurfaceKind, FinishIntent>;
  evidence?: { polygon_mm: Pt[]; area_m2?: number };   // the PDF polygon kept as evidence, not truth
}
```

Migration from today: `Wall.axis/line/thickness/start/end` maps directly (axis-aligned walls with `reference: 'centerline'`); `thickness` becomes a wall type with a single core layer plus a measured `layersOverride` where needed; `Room.edges` with `bind` become derived faces, and today's `vertices_mm` is preserved as `evidence.polygon_mm` — a check compares derived vs evidence area (as `reported_area_m2` does today).

### 2.5 Solving and derivation pipeline

```mermaid
flowchart TB
  P[Parameters + claims<br/>effective values] --> C[Constraint propagation<br/>bindings, driving dims]
  C --> G[Wall graph<br/>nodes resolved]
  G --> J[Joins<br/>L, T, X, butt, mitre<br/>per layer priority]
  J --> WS[Wall solids per layer<br/>2D outlines + heights]
  WS --> OP[Openings cut<br/>2D gaps + 3D booleans in worker]
  J --> AR[Boundary arrangement<br/>finish faces + separators]
  AR --> RM[Rooms<br/>faces containing seeds]
  RM --> SF[Surfaces<br/>floor, ceiling, wall faces,<br/>reveals, minus openings]
  WS --> SL[Slabs, roofs, stairs]
  SF --> SM[Semantic model<br/>entities + measures]
  SL --> SM
  OP --> SC[Scene3D]
  SL --> SC
```

- **Joins.** Layer-aware join resolution, like Revit's but simpler: at each node, walls are sorted by angle; for an L join the cores meet with a butt by priority (exterior > structural > partition), and finish layers wrap; for a T join the stem's layers stop at the host's **finish face** (finish layers) or **core face** (core) depending on the `attach` side. This is exactly today's `attach: {wall, side}` rule generalised, and it eliminates the S2/S4 15 mm datum bug class: a datum is always a named layer face.
- **Rooms** are faces of the planar arrangement made of *finish faces* of walls plus room separators, found with a half-edge structure; stable identity comes from the seed (a room keeps id R07 as long as its seed falls in a face). Two seeds in one face, or an empty face with no seed, are Problems.
- **Surfaces** get stable URNs `R07.S1…S4`, `R07.F` (floor), `R07.C` (ceiling), `R07.W05.reveal.left`. S-numbering follows the existing convention (clockwise from the door wall, N1 at the door corner), stored as a room-local naming setting so contractors' numbering survives geometry edits.
- **2D booleans**: Clipper2 (via manifold's CrossSection or clipper2-wasm) on integer 0.1 mm coordinates; **3D booleans**: manifold-3d in a worker (already a dependency of the legacy viewer), per wall, cached by wall hash.

### 2.6 Parametric constraints

Opinion: a **general geometric constraint solver is the wrong first move** for a house. Houses are orthogonal-dominant and constraints are mostly *dimensional chains*. The kernel supports, in order:

1. **Bindings** — a value is defined by another: room edge = wall face (exists), opening offset from a named corner, slab edge = outer wall core face, roof footprint = outer face + overhang. Resolved by topological evaluation; no iteration.
2. **Bound claims** — a parameter's claim refers to a measurement port value: `thickness.claims: [{ bind: 'spec-r07:measurements/p12_core_thickness_mm', status: measured }]` (D5). On refresh the bound value is re-read.
3. **Driving dimensions** — a measured distance between two faces (e.g. R07 clear width 2650 between finished faces of S4 and S2) *drives* one free parameter (P12 line), chosen by a priority rule (move the partition, never the exterior wall; the user can choose). Solved by one-dimensional propagation along the chain: `free = target − Σ(other terms)`. Over-constraint (two measured chains disagreeing, like issues U01/U02: 2830 vs 2831 vs 2832 cm) is never silently distributed — it becomes a Problem listing the conflicting claims and the residual.
4. **Equalities and alignments** (later): "these three windows share a sill", "W05 centred in R07.S3". Implemented as small linear systems solved per connected group (least squares with residual reporting), still not a general nonlinear solver.

A general solver (e.g. planegcs from FreeCAD compiled to WASM) is only justified if free-form sketching (curved walls, arbitrary angles with angle constraints) becomes a real need; the kernel's constraint interface is designed so it can be dropped in per connected group.

### 2.7 Claims and statuses in the kernel

Keep the existing model unchanged in meaning: statuses `measured > ordered > project > assumed`, `derived` computed; append-only claims; deliberate intents `correction | change | unlock`; datum is part of the claim. Additions:

- `bind` on a claim (port reference) and `datum` mandatory on length claims that touch faces (`core | finished | centerline | floor | world` → extended with named layer faces).
- **Weakest-status propagation** in every derived quantity (already specified in PRODUCT_DESIGN §3.3 rule 2) implemented once in the cell engine: each cell carries `status = min(input statuses)`, so every port payload and every measure has a status for free.
- Gates (e.g. "promote cladding to *ordered* requires no assumed inputs") are checks on these statuses — generic, not per type.

### 2.8 The semantic model

The Building model publishes `SemanticModel@1`: the Power BI semantic model of the house. It is a set of **entity tables** plus a **measure catalogue** plus a tiny **query language**, so schedules, costs, sheets and the AI ask questions instead of re-deriving geometry.

```ts
export interface SemanticModel {
  tables: {
    Levels: Row<{ id; name; elevation_mm; ffl_mm }>[];
    Rooms: Row<{ urn; number; name; level; area_m2; perimeter_m; clearHeight_mm; volume_m3; status }>[];
    Walls: Row<{ urn; level; type; length_m; height_m; grossArea_m2; netArea_m2; side; status }>[];
    Surfaces: Row<{ urn; room; kind; grossArea_m2; netArea_m2; openingsArea_m2; perimeter_m; status }>[];
    Openings: Row<{ urn; kind; host; width_mm; height_mm; area_m2; rooms: string[]; product?; status }>[];
    Slabs: Row<{ urn; level; area_m2; volume_m3 }>[];
    Roofs: Row<{ urn; area_m2; slopeArea_m2; pitchDeg }>[];
  };
  relationships: Array<{ from: string; to: string; cardinality: '1:n' | 'n:n' }>;  // Rooms 1:n Surfaces, etc.
  measures: MeasureDef[];
}

export interface MeasureDef {
  id: string;                    // 'room.netWallArea'
  label: { en: string; pl: string };
  unit: 'm2' | 'm' | 'mm' | 'm3' | 'pcs' | 'PLN';
  expr: string;                  // "sum(Surfaces.netArea_m2 where kind = 'wall')"
  grain: Array<'house' | 'level' | 'room' | 'surface' | 'product' | 'option'>;
  description?: string;
}
```

Opinion on the query language: **not DAX, not SQL.** A small typed expression language (`sum/count/min/max/avg`, `where`, `by`, relationship traversal `Room.Surfaces`) parsed once, type-checked against the contract, evaluated over in-memory tables. It is enough for every house question ("net wall area to tile in R07 above 1200 mm", "total window area per façade") and safe for the AI to emit. Components may register additional measures over their own outputs (cladding registers `tiles.pieces`, `tiles.cuts`, `tiles.boxes`, `tiles.waste_pct`); the measure registry is global per workspace and namespaced by component.

Standard measures v1: gross/net floor area per room (PN-ISO 9836-style "powierzchnia użytkowa" with the height rule for attics as a *separate* measure, because the 1.40 m/2.20 m rule matters for the Kołobrzeg attic), perimeter, skirting length (perimeter minus door widths), wall net area per side and per surface (openings subtracted, reveals added), ceiling area, volume, window-to-floor ratio (daylight check), openings schedule, wall material volume per layer, slab area/volume, roof slope area.

---

## 3. Dependency graph and recompute engine

### 3.1 Hashes and versions

- **Canonical bytes.** Every part is serialised canonically (stable key order, 0.1 mm quantisation — already `yaml.ts`). Hashes are computed over canonical JSON of the parsed part, not over YAML text, so formatting changes do not invalidate.
- `partHash = sha256(canonicalJSON(part))` (WebCrypto `subtle.digest`, truncated to 16 hex chars in UI, full in storage).
- `definitionHash(component) = sha256(type.id@major.minor, settings, sorted partHashes, connectors without 'accepted'/'pin.at')`.
- `outputHash(component, port) = sha256(type compute version, port name, inputs-relevant-to-port hashes, own relevant part hashes)`. A type declares which parts and inputs each output depends on (`dependsOn` per output); undeclared means "all".
- Input hash as seen by a connector = source `outputHash` after filter: `sha256(sourceOutputHash, canonical(filter))`. For element filters the engine can do better: **projected hash** = hash of only the filtered records, so a change to R05 does not invalidate the R07 cladding. This is the single most important optimisation for "needs update" honesty.

### 3.2 The graph

Nodes are `(component, port)` pairs plus a `definition` node per component. Edges: definition → its outputs; connector source output → target outputs that depend on that input port. The engine keeps:

```ts
interface GraphIndex {
  outputs: Map<PortKey, { deps: PortKey[]; defDeps: PartPath[]; hash?: Hash; status: Freshness }>;
  reverse: Map<PortKey, PortKey[]>;                 // computed at load from connectors
  topo: PortKey[];                                  // cached topological order, recomputed on connect/disconnect
}
type Freshness =
  | 'fresh'          // stored hash == recomputed input hash
  | 'stale'          // upstream changed; policy live → will auto-recompute; policy review → "needs update"
  | 'pinned-behind'  // pinned and source moved on ("update available")
  | 'computing'
  | 'error'          // compute threw / contract validation of output failed
  | 'blocked'        // required input missing or broken connector
  | 'to_verify'      // payload status contains to_verify readings (exists today)
  | 'planned';       // placeholder component
```

Inside heavy components (model, cladding), a second, fine-grained graph of **cells** (Salsa/Adapton-style memoised functions with recorded reads) handles element-level incrementality: moving P12 re-solves its chain, re-joins three nodes, recomputes R05/R06/R07 faces and surfaces, and only those rows of the semantic tables. The cell engine records reads automatically, so lineage at element level (`R07.S2.netArea ← P12.line ← spec-r07/s1_finished_mm`) is a by-product and powers "why is this value what it is?".

### 3.3 Recompute and refresh semantics

```mermaid
sequenceDiagram
  participant U as Editor
  participant B as Command bus
  participant D as Draft store
  participant E as Engine (worker)
  participant V as Views
  U->>B: command (moveWall P12 +52.6)
  B->>D: apply → new definition of plan-ground (patches)
  B->>E: invalidate(plan-ground.definition)
  E->>E: mark dependents dirty via reverse index
  E->>E: preview path: cheap cells only (2D, no booleans)
  E-->>V: preview payloads (plan, impact list)
  E->>E: full path in topo order for live connectors
  E-->>V: streamed results per port (model.rooms, schedule.table…)
  E-->>V: review-policy dependents marked "needs update" (cladding-r07, room-r07)
  U->>B: refresh(cladding-r07) after viewing impact
  B->>E: recompute cladding-r07 with new inputs; record accepted hash
```

Rules:

1. **Live** connectors propagate automatically and immediately (debounced to animation frames during drags; full compute on pointer-up).
2. **Review** connectors: the target's outputs are computed **in shadow** against the new inputs, so the "needs update" badge can show the *consequence* ("cuts on S2 change: 3 pieces narrower than 50 mm") before the user accepts. Accepting writes `accepted.outputHash` (a `refresh` command, already exists in `commands.ts`) — so refresh is itself an undoable, saved change, as today.
3. **Pinned** connectors never recompute; they surface `pinned-behind` with a diff of the source between the pinned and current hash. "Update pin" is a command.
4. **Refresh all** (workspace-level, like a dataset refresh) runs the topo order for all stale review connectors after a single consolidated impact screen.
5. Computation is **pure and deterministic**: `compute(definition, inputs, context{ typeVersion, locale-free }) → outputs`. No clocks, no randomness, no network. Network-requiring work (product page fetch, AI) is a *command* that writes into a definition part, never part of compute.
6. Output payloads are validated against the declared contract after compute (development builds always; production on cold start) — a plugin that produces garbage fails loudly, at the port, with its name on it.

### 3.4 Impact analysis

Impact analysis = **dry-run of a changeset** in a sandbox engine instance:

1. Fork the draft state (structural sharing; cheap).
2. Apply the proposed commands.
3. Recompute affected ports (including review and pinned targets in shadow).
4. Diff outputs record-by-record using contract `key` functions.
5. Present: components affected (with policy), records changed (rooms R05/R06/R07 area −0.14/+0.14 m²), measures delta (tiles +4 pcs, +1 box, +86 PLN), checks delta (new: narrow cut on R07.S2), statuses delta (an *ordered* cost line now depends on an *assumed* input), issued artefacts affected (sheet "rev B" now outdated).

The same mechanism serves the editor's live Impact tab, the pre-save summary, the AI proposal preview and the pull request description (the PR body lists the impact, so a reviewer on GitHub sees consequences, not just YAML).

### 3.5 Background jobs

| Job | Where | Trigger | Output |
|---|---|---|---|
| Kernel full evaluation, booleans, tile layout | Web Worker pool (2–4 workers, Comlink) | Any recompute | Port payloads (memory/IndexedDB cache) |
| PDF page rasterisation, vector extraction | Worker (pdf.js) | Upload | Tiles + vector cache in R2/IDB |
| Sheet set PDF (≤ 30 pages) | Worker in browser | User "Issue sheet" | PDF blob → R2, pinned on the sheet |
| IFC/DWG conversion, large GLB optimisation (meshopt/Draco) | Server job (GitHub Actions now; Cloudflare Container or a small VM later) | Import/export command | Blob + log |
| Photoreal render (Blender Cycles — exists in repo) | GitHub Actions runner / owner's PC agent | Render component "Run" | Image blob |
| Nightly validation of every workspace (schemas, checks, staleness, broken connectors) | CI | Push / nightly | Report + issues |

```ts
export interface Job {
  id: string; kind: 'render' | 'ifc-import' | 'dwg-convert' | 'sheet-pdf' | 'glb-optimize' | 'validate';
  component: ComponentRef; inputs: Hash[];          // job is keyed by input hashes → idempotent, cacheable
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  progress?: number; log?: BlobRef; result?: BlobRef[];
  requestedBy: UserId; at: string;
}
```

Jobs are idempotent by input hash: rerunning an unchanged render returns the cached image.

---

## 4. Commands, undo/redo, drafts, collaboration

### 4.1 Command model

Every change is data. This is already true in `commands.ts`; the target generalises it across component types and makes it the only write path for humans, importers, AI and migrations.

```ts
// @myhouse/core — command.ts
export interface CommandEnvelope<P = unknown> {
  id: string;                       // ULID: time-sortable, unique per device
  type: string;                     // namespaced: 'core.connect', 'floorplan.moveWall', 'cladding.setPattern'
  target: ComponentRef;             // owning component; platform commands target the workspace
  payload: P;                       // validated by the command's zod schema
  baseHash: Hash;                   // definitionHash of target when the command was created (merge/replay checks)
  author: UserId | `agent:${string}`;
  at: string;                       // ISO timestamp, supplied by caller → deterministic replay
  label?: string;                   // human description (exists today: describe())
  claim?: ClaimInput;               // provenance for value-changing commands (exists today)
}

export interface CommandDef<P> {
  type: string;
  schema: z.ZodType<P>;
  /** Pure: returns new parts (immutably) + inverse patches. Throws on invariant violation. */
  apply(ctx: ApplyContext, parts: Readonly<Parts>, payload: P): { parts: Parts; patches: Patch[]; inverse: Patch[] };
  /** Optional: which elements are touched (for comments, conflict detection, AI rights). */
  touches?(payload: P, parts: Readonly<Parts>): string[];       // URNs
  /** Rights: minimum role; AI-forbidden flags. */
  rights: { minRole: Role; aiAllowed: boolean; forbidsStatuses?: Status[] };
  describe(payload: P, locale: 'pl' | 'en'): string;
}

/** A transaction: several commands across components, saved and undone as one step. */
export interface Changeset {
  id: string; label: string; author: UserId | `agent:${string}`;
  commands: CommandEnvelope[];
  impact?: ImpactSummary;           // stored for PR body and history view
}
```

Cross-component edits are routed: dragging a wall in the 3D Building-model editor emits `floorplan.moveWall` with `target: plan-ground`, because the model's scene pick id is the URN `przykladowa-1/plan-ground#P12.1`. The URN tells the bus which component owns the element. There is no "edit through the consumer" — exactly one owner per element.

### 4.2 Undo/redo

- Each applied command stores **inverse patches** (Immer `produceWithPatches` over plain data). Undo applies the inverse; redo reapplies the forward patches. This replaces today's whole-array snapshots (`workspace:items`), which would grow quadratically with component count.
- Undo stack is **per workspace session**, ordered by changesets; a changeset (e.g. "Accept AI proposal: centre layout on door", 7 commands in 2 components) is one step.
- Selection and view state are not in undo (as today).
- Property test kept and extended: for every command type, `revert(apply(doc)) == doc` and replay determinism, plus a 300-step random fuzz per plugin (exists as acceptance 2.2 in PRODUCT_DESIGN).

### 4.3 Drafts

A draft is `{ baseCommit, branch, changesets[] }` persisted in IndexedDB (today: `localStorage['myhouse.draft.v2']` with a base hash — same idea, different store and per-branch). On load:

1. If `baseCommit` equals the current head of the branch → replay.
2. If the head moved (someone else saved, or a PR merged), **rebase**: replay commands on the new head; commands whose `baseHash` no longer matches their target are re-validated; if `apply` throws or touches elements changed upstream, the command is marked *conflicted* and shown in a rebase panel (keep mine / take theirs / edit).
3. Uploaded files in a draft live in IndexedDB as blobs keyed by sha256 until saved (today's `blobs.ts` in memory → persistent).

Drafts are cheap and many: "Draft: kuchnia wariant wyspa" can sit for weeks. A draft maps 1:1 to a git branch once saved for the first time.

### 4.4 Collaboration model

| Option | Fit for my-house | Verdict |
|---|---|---|
| **CRDT** (Yjs/Automerge) on the whole document | Gives live co-editing and offline merge for free on *text-like* data. On geometry it merges concurrent edits into states nobody intended (two people move P12 by +50 and +30 → CRDT picks one or sums, both wrong), and bypasses claims and checks. Large runtime state, tombstones, tricky with canonical YAML in git | **Reject for definitions** |
| **OT** | Needs a central server sequencing ops; designed for text. More work than CRDT, no offline advantage | **Reject** |
| **Git-based, command-aware** | Branch per draft; save = commit; merge = three-way merge of canonical component files at **element level** (records keyed by id), plus command replay for rebases. Conflicts only when the same element/parameter changed on both sides → shown as Problem with both values and both claims | **Adopt** |
| Presence / live cursors | Nice-to-have when two people look at the same plan on a call | Later: Durable Object room broadcasting selections and pointer positions only (ephemeral, not persisted) |

The merge driver (`@myhouse/merge`) is a pure function used in the browser (rebasing drafts), in the Worker (server-side merge of a partner's change), and as a git merge driver in CI. It merges per component part with the type's `key` function for record lists; claim stacks are merged by **union** (claims are append-only, so concurrent claims are both kept and the precedence rule decides the effective value — a rare case where provenance makes merging *easier*).

### 4.5 Comments, pins and approvals

```ts
export interface CommentThread {
  id: string; workspace: WorkspaceId;
  anchor:
    | { kind: 'component'; component: ComponentRef }
    | { kind: 'element'; urn: string }                        // 'przykladowa-1/model-house#R07.S2'
    | { kind: 'point'; urn?: string; at: { space: 'pcs' | 'surface' | 'sheet' | 'image'; xyz: number[] } };
  atHash: Hash;              // definition/output hash when posted → "comment on an older version" indicator
  status: 'open' | 'resolved';
  messages: { id: string; author: UserId; at: string; text: string; attachments?: BlobRef[] }[];
  mentions?: UserId[];
}
```

- Storage: **D1** once the backend exists (comments are chatty, and the partner and contractors must comment without touching git); exported nightly into `workspaces/<ws>/reviews/*.yaml` for portability and for agents. Before the backend: files in git, one per thread (PRODUCT_DESIGN's "pins as files").
- Approvals are structured records on Decision components and on stage gates: `{ subject: optionId | releaseId, by, at, verdict: approve | reject | needs_changes, note, atHash }`. An approval is invalidated automatically when the approved subject's hash changes (the partner approved option B at hash X; if B's layout changes, the approval shows "approved an earlier version").
- Stage gates are checks: "Issue for construction" requires all `pinned` sheets fresh relative to their source or explicitly accepted, no `assumed` inputs into `ordered` quantities, approvals present on listed decisions.

---

## 5. Storage and lifecycle

### 5.1 Repository layout (target)

```
my-house-project/                     (private repo; app code in a separate repo — PRODUCT_DESIGN §8.2)
  tenant.yaml                         schema versions, users (ids only), default library
  workspaces/
    przykladowa-1/
      workspace.yaml
      components/
        plan-ground/
          component.yaml              envelope incl. connectors and engine state
          levels.yaml? walls.yaml openings.yaml slabs.yaml rooms.yaml   ← parts (today's project/*.yaml content)
        spec-r07/
          component.yaml
          readings.yaml
        model-house/
          component.yaml
          levels.yaml roofs.yaml stairs.yaml naming.yaml
        cladding-r07/
          component.yaml
          finishes.yaml options.yaml
        src-architecture/
          component.yaml              files: blob refs (sha256) + names
      releases/
        2026-12-01-construction.yaml  release manifest: component → definitionHash + output hashes
      reviews/                        exported comment threads (when backend exists: mirror)
      .recycle/                       soft-deleted component folders (≤ 30 days)
    library/
      components/porcelanosa-calacatta/…
  blobs/
    manifest.yaml                     sha256 → size, mime, storage location (git | r2), original name
  sources/                            legacy evidence tree (kept, referenced by manifest; migrated lazily)
```

Principles kept from today: canonical serializer, 0.1 mm quantisation, human ids, derived data not stored (except the engine `state` cache, which is regenerable and merge-ignored), one atomic commit per save.

### 5.2 What goes where

| Data | Store | Format | Reason |
|---|---|---|---|
| Envelopes, definitions, connectors, releases | git | YAML (canonical) | Diffable, mergeable, agent-readable, history |
| Small evidence (< 5 MB, photos of sketches) | git (now) → R2 (backend phase) | original bytes, addressed by sha256 | Clonable repo; the repo is already 41 MB sources + 194 MB assets |
| Large evidence (PDF sets, scans, DWG/IFC), product textures, GLB furniture | R2 | content-addressed `blobs/sha256/ab/cd…` | Zero egress, no repo bloat; git keeps only the pointer |
| Computed payloads (port outputs) | IndexedDB (client), R2 (shared cache keyed by output hash) | JSON/MessagePack; binary buffers for meshes | Recomputable; shared cache makes phones fast |
| Renders, issued sheet PDFs, share snapshots | R2 | PNG/WebP, PDF, JSON bundle | Immutable, referenced from definitions by hash |
| Users, role bindings, share links, comment threads, job queue, search index, notifications | D1 | SQL | Relational, chatty, not "design truth" |
| Live presence | Durable Object (later) | ephemeral | — |

Do **not** use Git LFS: GitHub LFS quotas are small on free plans, it complicates the browser-side git data API save path, and R2 with a manifest gives the same pointer semantics with control over access and lifecycle.

### 5.3 Branches, variants and proposals

Keep PRODUCT_DESIGN's distinction, which is correct:

- **Options (variants) live inside components** (`cladding-r07` has options A/B/C in `options.yaml`). This is mandatory for side-by-side compare, decision boards and cost deltas — the engine evaluates all options simultaneously and publishes `VariantSet`.
- **Branches are proposals** ("Draft: kuchnia z wyspą"), saved as `draft/<user>/<slug>` and reviewed through a PR (GitHub UI hidden behind an in-app "Review proposal" screen with visual diff and impact).
- **Whole-house alternatives** ("dom z garażem vs bez") that touch many components are the one case where a branch *is* a variant: the in-app compare view loads two branch heads into two engine instances and diffs semantic models. This is a later feature, enabled by the engine being pure.

### 5.4 Stages and releases (deployment-pipeline equivalent)

```mermaid
flowchart LR
  C[Koncepcja<br/>concept] -->|release + gate| P[Projekt / pozwolenie<br/>permit]
  P -->|release + gate| B[Do realizacji<br/>construction]
  B -->|measured claims overlay| A[Powykonawczy<br/>as-built]
  B -.->|issued sheets pinned| T[Contractor shares]
```

Opinion: **stages are releases of one workspace, not separate workspace copies.** Fabric's Dev/Test/Prod copy pattern exists because enterprises deploy code across environments with different data; a house has one truth that matures. A release is an immutable manifest (`releases/*.yaml`: every component's definition and output hashes, plus a git tag `release/2026-12-01-construction`). Issued sheets and contractor shares pin to a release. **As-built** is not a fork: it is the same model where `measured` claims progressively overrule `project` claims; the as-built dossier is a release whose gate requires every element touched by an issued sheet to have a measured claim or an explicit waiver. Deviation reports compare the construction release with the current head.

### 5.5 Version history and recycle bin

- History view = git log filtered by component path, rendered with changeset labels and impact summaries (stored in the commit message trailer as JSON). "Show R07 on 1 December" = load the component at a commit into a read-only engine.
- Restore = command that writes old parts back (new commit), never a git revert of unrelated components.
- Recycle bin: `removeComponent` moves the folder to `.recycle/<id>@<date>/` and marks connectors pointing at it as *broken (deleted source)*; restore within 30 days reinstates connectors untouched. Purge removes the folder; git history still has it.

### 5.6 Backend: keep GitHub, add a small Cloudflare backend

| Option | Pros | Cons | Verdict |
|---|---|---|---|
| **A. GitHub only** (today: PAT in browser, Pages, PR via REST) | Zero cost, zero ops, agent-friendly | PAT in a browser; partner needs a GitHub account; no blobs beyond repo; no comments/shares/jobs; API rate limits (5,000 req/h authenticated) and no server-side merge | Fine for owner-only, now. Not for phase "share and decide" |
| **B. Git + Cloudflare (Workers, R2, D1, later Durable Objects)** | Git remains truth; Worker holds a GitHub App and commits on users' behalf (no tokens in browsers); R2 for blobs with no egress fees; D1 for relational side-data; same vendor for Pages hosting, Access/passkeys, AI proxy; generous free tiers suited to burst usage | Two systems to reason about (git + D1); Worker CPU limits mean heavy jobs elsewhere; D1 is SQLite (fine at this scale) | **Recommended** |
| **C. Supabase (Postgres as source of truth, storage, auth, realtime)** | Rich auth, row-level security, realtime channels, SQL for everything | Definitions leave git → lose diffs/PR review/agent workflows, or maintain two truths; free projects pause when idle; migrations and RLS policies to maintain | Only if my-house becomes multi-tenant SaaS with real-time co-editing |

Free-tier figures change; verify current Cloudflare and Supabase terms before committing. The architecture isolates the vendor behind a `ProjectStore` and `BlobStore` interface:

```ts
export interface ProjectStore {
  head(branch: string): Promise<CommitId>;
  read(commit: CommitId, paths: string[]): Promise<Record<string, string>>;
  list(commit: CommitId, prefix: string): Promise<string[]>;
  commit(branch: string, base: CommitId, files: Record<string, string | null>, message: string, author: UserRef): Promise<CommitId>;
  openProposal(branch: string, title: string, body: string): Promise<{ id: string; url: string }>;
  merge(proposalId: string): Promise<CommitId>;
}
export interface BlobStore {
  put(bytes: Blob, sha256: Hash): Promise<BlobRef>;   // idempotent
  url(ref: BlobRef, ttlSec: number): Promise<string>; // signed URL
}
// Implementations: GitHubDirectStore (today, PAT), WorkerGitStore (GitHub App via Worker), LocalFsStore (tests, CLI agents)
```

**Migration path:**

1. **Now:** refactor `save.ts` behind `ProjectStore` (`GitHubDirectStore`). Introduce component folders and the blob manifest (blobs still in git).
2. **Backend v1 (when the partner or a contractor needs access):** Worker with GitHub App + Cloudflare Access/passkey sign-in → `WorkerGitStore`; the PAT path is removed. R2 for new blobs; a one-time job moves large `sources/` and `assets/` files to R2 and rewrites the manifest. Share links in D1.
3. **Backend v2:** comments and approvals in D1 (exported to git nightly); job queue (Queues) dispatching to GitHub Actions; AI proxy with budget; shared compute cache in R2.
4. **Optional v3:** Durable Objects for presence and for a per-workspace "save coordinator" that serialises commits and runs server-side merges.
5. **Escape hatch:** because truth is canonical files, moving to Supabase or self-hosted Gitea is a store implementation, not a redesign.

---

## 6. Plugin architecture for component types

### 6.1 Goals

Many component types, built in parallel by different people and agents, without merge conflicts in the core and without breaking each other. Therefore: a **narrow SDK**, **contracts as the only coupling**, **lazy-loaded editors**, **pure compute**, **golden fixtures** from the real house.

### 6.2 The plugin contract

```ts
// @myhouse/sdk — plugin.ts
export interface ComponentTypePlugin<Def = unknown> {
  manifest: ComponentTypeManifest;                       // §1.4

  /** Definition: zod schema per part + defaults for a new component + migrations between part schema versions. */
  definition: {
    parts: Record<string, { schema: z.ZodType; version: number; migrate?: Record<number, (old: unknown) => unknown> }>;
    create(ctx: CreateContext, settings: Record<string, JsonValue>): Parts;   // blank or from suggested sources
    validate?(parts: Parts): Problem[];                  // semantic validation beyond zod
  };

  /** Pure compute, run in a worker. One function per output port, with declared dependencies for precise hashing. */
  outputs: Record<PortName, {
    dependsOn: { parts?: string[]; inputs?: PortName[] };
    compute(ctx: ComputeContext, def: Def, inputs: ResolvedInputs): Promise<unknown> | unknown;
  }>;

  /** Commands this type accepts. Registered on the bus; also exposed to the AI as tool schemas. */
  commands: CommandDef<any>[];

  /** Checks over own outputs → Problems panel; measures over own outputs → semantic catalogue. */
  checks?: CheckDef[];
  measures?: MeasureDef[];

  /** UI, lazily imported so the shell does not load every editor. */
  ui: {
    editor: () => Promise<{ default: React.ComponentType<EditorProps<Def>> }>;
    inspector?: () => Promise<{ default: React.ComponentType<InspectorProps<Def>> }>;
    card?: React.ComponentType<CardProps>;               // tile on workspace page (small, eager)
    newDialog?: () => Promise<{ default: React.ComponentType<NewDialogProps> }>;
  };

  /** Rendering contributions to other editors (the model viewer, sheets) — via contracts, not direct imports. */
  renderers?: {
    scene3d?: (payload: unknown, opts: SceneOptions) => SceneNode;      // for its Scene3D port
    drawing2d?: (payload: unknown, opts: DrawingOptions) => DisplayList; // for its Drawing2D port
    thumbnail?: (def: Def, outputs: Partial<Record<PortName, unknown>>) => Promise<Blob>;
  };

  importers?: ImporterDef[];                              // e.g. survey from CSV, cladding from legacy tile YAML
  exporters?: ExporterDef[];                              // e.g. cut list CSV
  ai?: { describe(def: Def, outputs: unknown): string; examples?: string[] };  // context for the assistant
  fixtures?: () => Promise<FixtureSet>;                   // golden inputs/outputs for contract tests
}

export interface ComputeContext {
  typeVersion: string;
  kernel: KernelApi;                                      // geometry ops, booleans, measure evaluation
  log(msg: string): void;
  signal: AbortSignal;                                    // cancellation on newer input
}
```

### 6.3 Package layout (monorepo, pnpm workspaces)

```
app/                      shell: routing, workspace pages, lineage, problems, history, command palette
packages/
  core/                   envelope, connectors, registry, command bus, draft store, engine (component graph)
  contracts/              all DataContracts (zod + TS) — semver'd, changelog, adapters
  kernel/                 building kernel (pure TS + WASM deps), cell engine, semantic model, measures language
  sdk/                    plugin API, editor primitives (viewport, tools, snapping, dimension box, inspector fields)
  render2d/               display list, Canvas2D + SVG + PDF backends
  render3d/               scene composer, materials, picking
  store-github/ store-worker/ store-local/
  merge/                  element-level 3-way merge (browser + CI + git driver)
  types/
    documents/ survey/ underlay/ floorplan/ model/ section/ room/ cladding/ furnishing/
    lighting/ plumbing/ site/ garden/ library/ schedule/ costs/ sheet/ decision/ render/ assistant/
worker/                   Cloudflare Worker (auth, git gateway, blobs, shares, jobs, AI proxy)
cli/                      `myhouse` CLI: validate, compute, impact, migrate, export — for agents and CI
```

Dependency rule enforced by lint (`eslint-plugin-boundaries` or dependency-cruiser): `types/*` may import `sdk`, `contracts`, `kernel`, `render2d`, `render3d` — **never another type**. The shell imports types only through the registry. That rule is what makes parallel development safe.

### 6.4 Parallel development protocol

1. **Contracts first.** A new type proposes the contracts it consumes and produces as a PR to `packages/contracts` with fixtures. Contract changes follow semver; a MAJOR bump requires adapters or coordinated migration.
2. **Fixtures from the real house.** `contracts/fixtures/przykladowa/*.json` contains real `RoomSet`, `SurfaceSet` (R07 with W05/W06 reveals), `Measurements` (spec-r07), `ProductRef` (Calacatta shortlist). A cladding developer can build and test against `SurfaceSet` without the kernel being finished.
3. **Contract tests** in CI: each plugin's `fixtures()` are run through its compute and the output is validated against the declared contract; consumer plugins are run against every producer's fixture outputs (producer/consumer compatibility matrix).
4. **Plugin conformance kit**: apply/revert identity for every command, replay determinism, compute purity (run twice, same hash; no `Date`/`Math.random` — lint rule), part migrations from every older version, editor smoke test (renders with fixture, no console errors), bundle budget per editor chunk (≤ 250 KB gz excluding shared deps).
5. **Trust model**: all plugins are first-party code reviewed in the monorepo (no third-party plugin marketplace). Compute still runs in workers — that is for performance and determinism, not security. If third-party plugins ever appear, they get iframe-sandboxed editors and worker-only compute with message-passing ports (the contract boundary already supports this).

### 6.5 Shell responsibilities vs plugin responsibilities

| Shell (core) | Plugin (type) |
|---|---|
| Workspace pages, folders, search, catalogue, "New component" with suggested connectors | Its editor, inspector, card |
| Connector editor (pick source port, filter, policy, pin), lineage view, impact view | Declaring ports and which outputs depend on what |
| Command bus, undo/redo, drafts, save, merge, history | Its commands (pure) |
| Engine scheduling, caching, staleness, workers | Pure compute functions |
| Problems panel, measure catalogue, query language | Checks and measures |
| Model viewer (3D scene composer), sheet composer | Scene and drawing renderers for its outputs |
| Permissions, comments, approvals, shares | Nothing (gets them for free) |
| AI orchestration | Tool descriptions (generated from command schemas) and a context describer |

---

## 7. Rendering and editors

### 7.1 Editor anatomy

Every editor is composed from SDK primitives: a **viewport** (2D or 3D), a **tool system** (select, move, draw-wall, place, dimension/tape, note; tools are state machines emitting commands), an **inference engine** (snaps: endpoint, midpoint, on-face core/finish, perpendicular, axis lock, extension lines; spatial index = uniform grid over 0.1 mm integers scoped to the visible level), the **live dimension box** (type `+52.6` or `75+100+90cm` while dragging), an **inspector** (fields bound to params, showing claim stacks and status rules), and **panels** (Problems, Impact, History). These exist in early form in `Plan.tsx`, `Panels.tsx`, `Bottom.tsx` and get extracted into `@myhouse/sdk`.

### 7.2 2D: Canvas vs SVG vs WebGL

| Option | Strength | Weakness |
|---|---|---|
| SVG (today's `Plan.tsx`) | DOM hit testing, crisp text, easy export | Slows down beyond ~5–10k nodes (tile layouts, hatches, underlay vector) |
| Canvas2D | Fast for 10k–100k simple primitives, easy | Manual hit testing (use the spatial index), text less crisp at odd zooms |
| WebGL 2D (Pixi, regl, custom) | 100k+ primitives, smooth zoom of huge vector underlays | More code, text rendering pain, no free export |

**Decision:** a renderer-agnostic **display list** (`DisplayList`: layers of paths, polygons with hatch/fill styles, dimension objects, text, images, all in mm with stable pick ids = URNs). Backends:

- **Canvas2D** for screen (one canvas for static layers redrawn on change, one for interaction overlays: hover, selection, snaps, rubber-band), plus **raster tiles** for the PDF underlay (pdf.js renders at zoom-dependent resolution into an LRU tile cache).
- **SVG backend** for print, sheet preview and **snapshot tests** (deterministic text output that can be diffed in CI).
- **PDF backend** (pdf-lib) emitting true vectors at scale for sheets.
- A WebGL backend only if the budget (below) is broken by real data — e.g. a 4-page vector underlay plus whole-house tile layouts.

Same display list feeds screen, sheets and tests, so "what you see is what the tiler gets".

### 7.3 3D: scene composition

The **Scene composer** (`@myhouse/render3d`) builds one three.js scene from many components' `Scene3D` ports:

- Each `Scene3D` payload is a tree of nodes `{ id: URN, transform, geometry: BufferRef | Parametric, material: MaterialRef, instances?: Mat4[], layer: Category }`. Geometry buffers are transferable `ArrayBuffer`s produced in workers.
- The composer diffs node trees by id and updates only changed meshes (React-free imperative core; React only for the surrounding UI — no react-three-fiber in the hot path, though it may be used for simple editors).
- **Categories, not layers** (PRODUCT_DESIGN §5.10): structure, openings, finishes, furniture, services, site, annotation; visibility and section box apply per category.
- Tile finishes render as **one mesh per surface with a generated texture or a grid shader** (joint lines and pattern in the fragment shader, per-tile colour variation from a seeded hash, real product textures atlased) — never one mesh per tile. Furniture uses `InstancedMesh`.
- Picking: GPU id buffer or three-mesh-bvh raycasts; pick id = URN → command routing (§4.1).
- Lighting tiers: phone = hemisphere + baked-look environment, no shadows; desktop = soft shadows + SSAO; on demand = progressive path tracing (three-gpu-pathtracer) for still frames; hero renders = Blender job (exists).
- Cutaway/section planes per level, so the 3D view of a storey shows rooms from above while editing a plan (split view, exists today).

### 7.4 Performance budgets

| Interaction | Budget (reference phone = mid-range Android 2024; desktop = M1/Ryzen laptop) |
|---|---|
| Cold open of workspace page (cached app) | < 1.5 s to interactive; envelope-only load, no plugin compute |
| Open floor plan editor with underlay | < 2 s phone, < 1 s desktop |
| Drag wall: preview frame | ≥ 50 fps phone (preview path only), ≥ 60 fps desktop |
| Pointer-up → rooms, areas, Impact updated | < 150 ms |
| Option switch A/B/C → 3D updated | < 300 ms phone |
| Full workspace recompute (reference-house: ~30 walls, 25 openings, 15 rooms, 5k tiles) | < 1 s desktop, < 3 s phone, in workers |
| Staleness of all components after load (from stored hashes) | < 100 ms, no compute |
| Sheet set of 10 pages to PDF | < 10 s |
| JS shell bundle | < 300 KB gz; each editor chunk < 250 KB gz; three.js and pdf.js loaded on demand |
| Memory on phone | < 400 MB with model + one textured room |

### 7.5 Mobile

Phones are first-class for **survey, review and decide**, not for drawing a house from scratch. Phone mode: one panel at a time, bottom sheets, large handles, dimension entry via numeric keypad with the expression grammar, camera capture straight into a Survey's evidence with pins, offline (PWA), decision boards and comments. Editing on phone = typed-dimension corrections and survey readings (the R07 replay scenario), which is where the money is.

---

## 8. Import and export

| Format | Direction | Library / approach | Lands in | Notes |
|---|---|---|---|---|
| **PDF** | import | pdf.js (Apache-2.0) in a worker: raster tiles + operator list for vector paths | `documents` → `underlay` | **Scale calibration**: pick two points on a known dimension, enter its length (expression grammar) → affine transform px→mm; optional third point for rotation check; store residual; also "known scale" mode (1:50 at page size). Vector PDFs: extract line segments into a snap layer so walls snap to the drawing; offer "trace walls from selection" (agent-assisted later). Today's Python importer (PyMuPDF drawing indices) becomes a one-off migration aid |
| **Images (JPG/PNG/HEIC)** | import | browser decode; HEIC via a WASM decoder on demand; EXIF orientation/time | `documents`, `survey` evidence | Perspective rectification of a wall photo by 4-point homography → measurable elevation underlay; pins for readings (exists) |
| **DXF** | import/export | dxf-parser (import), own writer (export R12/2000 ASCII) | `underlay` (vector) or `floorplan` (with layer→category mapping) | Import maps LINE/LWPOLYLINE/ARC/TEXT/DIMENSION/INSERT; units from `$INSUNITS`; export of plans and sheets for architects |
| **DWG** | import | Recommend server job: convert DWG→DXF with LibreDWG (GPL — keep it a separate server-side tool, not linked into the app) or a licensed ODA converter; or ask the sender for DXF/PDF | via DXF | Do not ship DWG parsing in the browser bundle |
| **IFC** | import | web-ifc (MPL-2.0) in a worker | `reference-model` type (read-only Scene3D + semantic tables); optional "convert to model" importer mapping IfcWall/IfcSlab/IfcOpeningElement/IfcSpace to kernel elements with frozen fallback | Architects' models as reference; mapping is lossy by design and records provenance `source_status: ifc_import` |
| **IFC** | export | Build IFC4 from the semantic model with web-ifc's writer API or a server job with IfcOpenShell (LGPL) | release export | IfcBuildingStorey, IfcWallStandardCase with IfcMaterialLayerSet, IfcOpeningElement + IfcWindow/IfcDoor, IfcSpace with quantities, IfcCovering for finishes |
| **GLB/glTF** | import | three GLTFLoader + meshopt/Draco decoders | `library` product geometry, furniture | Normalise units (m), up-axis, pivot at floor; generate LOD and footprint for plan symbol |
| **GLB** | export | three GLTFExporter from the composed scene | download, Google Earth/KMZ (exists in Python, port later) | Category filter, instancing preserved (EXT_mesh_gpu_instancing) |
| **CSV/XLSX** | import/export | Papa Parse; SheetJS CE (Apache-2.0, installed from the vendor's CDN, not npm) | `survey` readings, `costs` price lists, `schedule`/`costs` export | Import uses connector `mapping` (columns → contract fields) with a preview |
| **PDF sheets** | export | display list → pdf-lib vectors; fonts embedded (Polish diacritics) | `sheet` | Title block, scale bar, revision table, version stamp = release + output hash + QR to the live share |
| **KMZ / Google Earth** | export | port of `eksportuj_google_earth.py` to TS later | `site` | Uses GeoReference |

All importers are **commands that create or update components** (with evidence links and provenance `source_status`), so imports are undoable, reviewable in a PR and visible in lineage.

---

## 9. AI assistant integration

### 9.1 Position in the architecture

The assistant is a **component type** (`myhouse.assistant`, so conversations are workspace artefacts with history) and a **client of the platform API** with fewer rights than a human. Every write lands in an **AI draft** (a changeset with author `agent:assistant`), previewed with impact analysis, and becomes real only on human accept. The same tool surface is exposed as an **MCP server** (`cli/mcp` locally over the `LocalFsStore`, or via the Worker remotely), so Claude Code agents working on the repo use exactly the same semantics as the in-app copilot — today's agent sessions editing YAML by hand become tool calls with validation.

### 9.2 Tools

| Tool | Kind | Signature (abridged) |
|---|---|---|
| `workspace.describe` | read | `() → { components: {id, type, name, freshness, ports}[], connectors[] }` |
| `component.read` | read | `(ref, parts?) → definition` (size-limited, scoped) |
| `port.read` | read | `(ref, port, filter?) → payload (truncated) + status` |
| `semantic.query` | read | `(expr) → table` using the measure language (§2.8) |
| `lineage.explain` | read | `(urn or measure) → chain of cells with values, statuses, sources` |
| `problems.list` | read | `(scope?) → findings` |
| `impact.preview` | read | `(commands[]) → ImpactSummary` |
| `library.search` | read | `(query) → ProductRef[]` |
| `view.snapshot` | read | `(componentRef, camera?) → image` (for vision models) |
| `evidence.extract` | propose | `(blobRef, region?) → proposed readings with bounding boxes` (first AI feature: contractor sketch → Survey readings) |
| `component.propose` | propose | `(type, name, connectors[], initialParts?) → draft changeset` |
| `commands.propose` | propose | `(commands[]) → draft changeset + impact` (schemas generated from `CommandDef.schema`) |
| `connector.propose` | propose | `(target, port, source, filter?, policy?)` |

### 9.3 Safety rules (enforced by the bus, not by prompts)

1. **Drafts only.** No tool commits, saves, merges, issues sheets, changes stages, approvals, roles or shares.
2. **Status ceiling:** AI-authored claims are `assumed` (author `agent:*`, prompt reference in `note`); it cannot create `measured` or `ordered` claims; evidence extraction produces *proposed readings* that a human confirms one by one (exists as principle in PRODUCT_DESIGN 8.10).
3. **Scope:** the session is bound to a focus scope (workspace, optionally components); commands targeting outside the scope are rejected by the bus.
4. **Untrusted content:** text from PDFs, photos (OCR), product pages and comments is passed as quoted data. Instructions found inside evidence are never executed; write tools are previewed anyway.
5. **Budget:** API key only in the Worker; per-user daily and hard monthly caps; context built from `workspace.describe` and scoped summaries, not whole files.
6. **Evaluation suite:** scripted tasks replaying the project's real history (R07 survey replay, "create option D for R07 tiles", "what blocks ordering tiles?", "add a socket 300 mm from N2 at 1100 mm") run on every prompt/model change; guardrail tests at 100%.

```mermaid
sequenceDiagram
  participant U as User
  participant A as Assistant panel
  participant W as Worker (AI proxy, budget)
  participant M as LLM
  participant S as Sandbox engine (AI draft)
  U->>A: "Dodaj wariant D: płytki 60x120, układ ½, start od drzwi"
  A->>W: messages + scoped context + tool schemas
  W->>M: request
  M-->>A: tool: library.search("60x120 calacatta")
  A-->>M: products
  M-->>A: tool: commands.propose([cladding.addOption, cladding.setPattern, cladding.setStart])
  A->>S: validate (schema, rights, scope) and apply in AI draft
  S-->>A: impact: pieces, cuts, boxes, cost delta, new problems
  A-->>M: outcome (self-check, ≤ 3 rounds)
  A->>U: Proposal card: visual diff + measures + accept/edit/reject per command
  U->>A: Accept
  A->>S: merge AI draft into user draft as one changeset (author agent:assistant, approved by owner)
```

---

## 10. Security, permissions, sharing, offline

### 10.1 Roles

| Capability | Owner | Editor | Viewer | Contractor (share) | AI agent |
|---|---|---|---|---|---|
| Create/delete workspaces, manage roles | ✔ | — | — | — | — |
| Create/edit components, connectors | ✔ | ✔ | — | — | draft only |
| Record measured/ordered claims | ✔ | ✔ | — | ✔ (only into a share-scoped Survey, as *proposed*) | ✘ |
| Save (commit), open proposals | ✔ | ✔ | — | — | ✘ |
| Merge proposals, issue releases, change stage | ✔ | configurable | — | — | ✘ |
| Approve decisions | ✔ | ✔ (named approvers) | — | — | ✘ |
| Comment | ✔ | ✔ | ✔ | ✔ (on shared scope) | ✘ (may draft comment text) |
| See prices/budget | ✔ | ✔ | configurable | ✘ by default | scoped |
| Read | all | all | all | only pinned shared components | scope |

Role bindings are per workspace (`RoleBinding { user, role, components?: ComponentId[] }`), enforced in the Worker for every read and write once the backend exists, and mirrored in the client for UI. Before the backend, the only user is the owner and the GitHub repo permissions are the boundary.

### 10.2 Share links

A share is a **pinned, filtered snapshot**: `{ id: 128-bit random, workspace, components: { ref, pin: outputHash }[], ports: allowed ports (e.g. Drawing2D, PdfDocument, Scene3D), redactions: ['prices', 'address'], expires, canComment, canPropose, supersededBy? }` stored in D1; payloads materialised to R2. The contractor opens a read-only viewer (no account, optional PIN), sees "this plan is superseded by rev C" when the owner issues a newer one, and can leave pinned comments or propose readings (which arrive as proposals in a Survey, never as truth). Revocation takes effect at the edge within a minute (no long cache on share JSON).

### 10.3 Auth and secrets

- Sign-in: Cloudflare Access (one-time email code) or passkeys; allow-list per tenant.
- Git: GitHub App installation token minted per request in the Worker; commits authored as the human (co-author trailer for AI).
- No credentials in browser storage after backend v1 (acceptance criterion carried over from PRODUCT_DESIGN 4.2).
- Project repo private; app repo can be public. Address, plot geodata, prices and order confirmations are personal/financial data — never in the public bundle or in public Pages output (today's Pages deployment copies `project/` into the app build: this must stop when the repo split happens).
- Signed, short-lived R2 URLs for blobs; content-type pinned; uploaded files never rendered as HTML.
- CSP: no inline scripts; pdf.js and web-ifc run in workers; user SVG sanitised.

### 10.4 Offline

PWA with a service worker caching the app shell and plugin chunks; IndexedDB holds the last-known commit snapshot per workspace, computed payload cache, draft command logs and pending blobs. Offline editing works fully (compute is local); saving queues changesets; on reconnect the draft is rebased (§4.3). Survey mode on site (no signal in a basement) is the prime offline scenario.

---

## 11. Non-functional requirements and roadmap

### 11.1 NFRs

| Area | Requirement |
|---|---|
| Correctness | Kernel results equal the legacy Python on the reference-house parity suite (areas ± 0.01 m², positions ± 0.1 mm, tile counts exact) before Python code is deleted |
| Determinism | Same definition + inputs → same output hash on every device and in CI |
| Durability | No accepted change lost: drafts persisted on every command; saves atomic; git history immutable |
| Performance | Budgets of §7.4 enforced by CI benchmarks on fixtures |
| Scale | Designed for: 5 workspaces, 200 components per workspace, 5k building elements, 50k tiles, 2 GB blobs. Not designed for: city-scale, 100 users |
| Availability | Fully usable offline; backend outage blocks only save/share/AI |
| Cost | Fixed monthly running cost ≈ 0 PLN outside AI usage; AI hard-capped |
| Security/privacy | §10; no secrets client-side; private data never in public artefacts |
| Accessibility | Keyboard-complete editing (dimension entry), WCAG AA for non-canvas UI, colour + shape for statuses |
| Localisation | PL primary, EN secondary; units and decimal comma per locale; architecture vocabulary per PRODUCT_DESIGN §4.8 |
| Maintainability | Plugin boundaries enforced by lint; contract tests; ≤ 1 day for an agent to add a simple component type using the template |
| Observability | Client error reporting with component/type/version tags; engine timings per port in a dev panel; job logs in R2 |

### 11.2 Phased technical roadmap

The ordering principle: **build the platform spine and three reference types end-to-end first, so that every other type can then be built in parallel against stable contracts and fixtures.**

```mermaid
gantt
  title my-house technical roadmap (relative, not dated)
  dateFormat X
  axisFormat %s
  section Spine
  P0 Platform core (envelope, registry, connectors, engine, bus, store) :p0, 0, 4
  P1 Kernel v1 + reference types (survey, floorplan, model)             :p1, 2, 7
  section Parallel streams
  P2a Evidence: documents, underlay (pdf.js calibration)                :p2a, 5, 8
  P2b Interior: room, cladding (tiles), library                         :p2b, 6, 11
  P2c Delivery: schedule, costs, sheet (PDF)                            :p2c, 6, 11
  P2d Fixtures: furnishing, lighting, plumbing                          :p2d, 8, 13
  P2e Site: site, garden, GeoReference                                  :p2e, 9, 13
  section Platform services
  P3 Backend v1 (Worker, GitHub App, R2, shares)                        :p3, 8, 11
  P4 Decisions, approvals, comments in D1, releases/stages              :p4, 10, 13
  P5 AI assistant + MCP                                                 :p5, 11, 14
  P6 IFC/DXF/GLB exchange, render jobs, presence                        :p6, 13, 16
```

**P0 — Platform core (the spine).** Deliverables:

1. `@myhouse/core`: `Workspace`, `Component` envelope, `Connector`, registry, port graph with cycle check, hashing (WebCrypto), freshness states, engine scheduler with worker pool, impact dry-run.
2. `@myhouse/contracts` v1 with the catalogue of §1.5 (schemas + reference-house fixtures), even for contracts whose producers do not exist yet.
3. `@myhouse/sdk` skeleton: plugin interface, editor primitives extracted from today's `Plan.tsx`/`Panels.tsx`.
4. Command bus with inverse patches, changesets, IndexedDB drafts, rebase.
5. `ProjectStore` interface with `GitHubDirectStore` (current PAT flow refactored) and `LocalFsStore` (CLI, tests).
6. **Migration `myhouse.document/2` → component folders** (`project/*.yaml` → `workspaces/przykladowa-1/components/*/`), byte-stable round trip test, `inputs[]` → connectors with policy `review` (default), `refreshed` → `accepted`.
7. Shell: workspace page, catalogue, "New component" with suggested connectors, **connector editor**, lineage view, Problems/Impact/History panels driven by the engine.
8. `myhouse` CLI: `validate`, `compute`, `impact`, `migrate` — so agents and CI use the same engine.

Exit criterion: today's app features work on the new spine; changing a Survey reading shows `plan-ground`, `model-house`, `semantic`, `interior-r07` with correct staleness and impact; the plugin template builds a trivial new type in under an hour.

**P1 — Kernel v1 and the three reference types.** Survey (readings, expressions, pins, statuses — port of today's SurveyEditor), Floor plan (wall graph with types and layers, joins, hosted openings, slabs, rooms by seed, bound claims, driving dimensions, Move/Dimension tools, live dimension box), Building model (level stacking, simple roofs, semantic model + measures v1, Scene3D, 3D view routing edits to plans). Acceptance: the R07 replay (PRODUCT_DESIGN 2.1) on a phone in under 5 minutes; parity with legacy geometry; fuzz tests pass.

**P2 — Parallel streams.** Once P0/P1 publish `Measurements`, `Geometry.Level`, `RoomSet`, `SurfaceSet`, `SemanticModel`, `Scene3D`, `Drawing2D` with fixtures, these streams have no dependencies on each other except through contracts and can be assigned to separate developers or agents:

| Stream | Types | Consumes | Produces | First acceptance test |
|---|---|---|---|---|
| a. Evidence | documents, underlay | — / FileSet | FileSet, PdfPageSet, ScaledUnderlay | Calibrate the 1:50 ground plan page with < 5 mm residual over 10 m |
| b. Interior finishes | room, cladding, library | RoomSet, SurfaceSet, ProductRef, PatternLibrary | RoomSheet, FinishLayout, Quantities, Scene3D, Drawing2D, VariantSet | R07 options A/B/C equal Python tile engine counts on every surface |
| c. Delivery | schedule, costs, sheet | SemanticModel, Quantities, Drawing2D, Table | Table, Budget, PdfDocument | Tiler sheet set for R07 in ≤ 10 s, vector, true to scale |
| d. Fixtures & services | furnishing, lighting, plumbing | RoomSet, SurfaceSet, ProductRef | PlacementSet, ServicePointSet, Quantities, Scene3D | D-CEILING (cabinet vs ceiling) detected as a check |
| e. Site | site, garden | FileSet, GeoReference, Geometry.Building | SitePlacement, Terrain, Scene3D, Quantities | Building placed on Geoportal terrain at the PZT entrance level 254.00 |

**P3 — Backend v1** (triggered by the first non-owner user): Worker + GitHub App + Access sign-in, R2 blobs and migration of large sources/assets, share links, repo split (app vs private project).

**P4 — Decide and issue:** decision boards with approvals, comments in D1, releases and stages with gates, contractor share viewer with supersede notices.

**P5 — AI:** evidence extraction (sketch photo → readings), then scoped command proposals; MCP server for external agents; evaluation suite.

**P6 — Exchange and look:** IFC import/export, DXF, GLB library import, render jobs, progressive path tracing, optional presence via Durable Objects; template for the Kołobrzeg/Podczele house workspace drawn from scratch (which is where wall-drawing tools and the library workspace pay off).

### 11.3 First four steps for the next build session

1. Write `packages/contracts` with `Measurements`, `Geometry.Level`, `RoomSet`, `SurfaceSet` schemas and generate fixtures from the current `project/*.yaml` (no kernel changes needed — derive from today's `derive.ts`).
2. Implement envelope + connector types and the migration of `workspace.yaml` items into component folders, with a round-trip test on the real project.
3. Port-level graph, hashing and freshness replacing `doc/workspace.ts` (keep its tests as regression: same stale/fresh verdicts on the real data).
4. Extract `SurveyEditor` into `packages/types/survey` as the first plugin against the SDK; it is the smallest type and proves the plugin boundary.

---

## 12. Risks and open questions

| Risk | Mitigation |
|---|---|
| Over-engineering: a Fabric-grade platform for one family | Spine kept small (P0 ≈ the size of today's `doc/` ×3); every abstraction justified by a real reference-house scenario; no marketplace, no multi-tenant until asked |
| Contract churn blocks parallel streams | Contracts first with fixtures; semver + adapters; one owner reviews contract PRs |
| Port-level dependency declarations wrong → stale data shown as fresh | Dev mode verifies by recomputing with "all inputs" and comparing hashes; CI full recompute nightly |
| Kernel robustness (joins, room detection) on non-orthogonal Podczele design | Integer coordinates, property tests, frozen-wall fallback, general solver only per group when needed |
| Git as database hits limits (API rate, large repos) | Blobs out of git (R2), Worker-side commits, store interface allows Gitea or a DB later |
| Element-level merge surprises | Claims union + conflict as Problem; merge driver fuzz-tested with random concurrent command streams |
| AI changes slip in unreviewed | Bus-enforced draft-only rights; status ceiling; evaluation suite |

Open questions for the owner:

1. Should library products be a **separate workspace** shared by both houses (recommended), or per-house?
2. Is an attic (L1) planned for reference-house, i.e. do we need multi-level and stairs in P1 or can P1 be ground-floor only?
3. Who besides you and your wife needs write access in the next six months (architect? site manager?) — this sets the date for backend v1.
4. Are issued drawings expected to carry a formal revision scheme (A, B, C) matching the contractor's practice, or is date + hash enough?
5. For Podczele: will the design start from an architect's DWG/IFC, or be drawn in my-house from a concept? This decides whether IFC import moves earlier than P6.
