# my-house — UX/UI Specification

> **Superseded for the UI by [`ux-v2.md`](./ux-v2.md)** (owner, 2026-12-01; v2 rework finished with S7, 2026-12-08).
> The sections marked below are history; principles not contradicted by ux-v2 still hold. Polish-first labels and the
> Fabric-style shell described here are not implemented any more.

| | |
|---|---|
| Status | UX research and specification v1, 2026-11-30 |
| Author role | Lead UX/UI designer |
| Scope | Principles, information architecture, shell, key screens, editors, flows, interaction patterns, design-system extension, mobile strategy |
| Reference model | Microsoft Fabric / Power BI Service (shell, workspaces, items, Create hub, lineage, task flows, item editors with ribbons, multitasking tabs), Figma, Rayon, Arcol, SketchUp, Revit, Grasshopper/Dynamo, Homestyler, magicplan |
| Visual system | "zohelo design template" (tokens in section 7.1) |
| UI language | Polish first, English second. This spec is written in English; Polish labels for the main nouns are in section 2.9 and follow the labels already used in `app/src/ui/catalog.ts`. |
| Replaces | The stage-based navigation in the current app (`STAGES` in `catalog.ts`: Inwentaryzacja → Projekt → Wnętrza → Teren → Dokumentacja wykonawcza). Stages become an optional *view* (a filter and a task-flow template), never an order. |

Numbers inside wireframes (areas, prices, counts) are placeholders for layout, not project data.

---

## 0. What we learned from the references (short)

**Fabric / Power BI Service.** The shell is a thin left navigation rail (Home, Create, Browse, OneLake catalog, Workspaces, plus the currently open workspace and open items), a top bar with search, notifications, settings, help and account, and a content area. A workspace is a container; inside it you create *items* of many types, each of which opens in its own full-page editor with a ribbon. The workspace has a **list view** and a **lineage view**, which shows every item as a card, the connections between them, and external upstream sources one level up; selecting a card's lineage arrow highlights everything related and dims the rest; it is pannable, zoomable and keyboard-navigable in depth-first order. Above the list view sits the **task flow** canvas, resizable or hideable, with a side pane for editing tasks and connectors; a workspace can hold several canvases; tasks recommend item types and filter the item list. Fabric task-flow connectors are explicitly *not* data connections — they only describe process. The 2025 multitasking update adds **horizontal tabs** for open items (name, type, workspace indicator), several open workspaces with colour and number coding, and an **Object Explorer** for browsing items across open workspaces.

What we copy: rail + top bar + content; workspace as the container; items (our *components*) of many types created from a Create hub; per-item full-screen editor with ribbon; list view and lineage-like view; item status (refresh state ≈ our *Needs update*); multitasking tabs; Object Explorer; impact analysis before change.

What we deliberately improve: in Fabric, lineage is read-only and task flows are not real connections. **In my-house, the connections canvas is the real, editable wiring.** One canvas does what Fabric splits into lineage + task flow + pipeline canvas, and the wires carry typed data like Grasshopper/Dynamo.

**Figma.** Properties pane on the right, layers tree on the left, a canvas that is always the hero, multiplayer cursors, comments pinned to geometry, branch-and-merge.

**Rayon.** Browser 2D drafting that feels like Figma; libraries of objects whose properties generate schedules; drawing / page layout / 3D as linked environments; "prompt then refine" AI and the ability to keep drawing while an AI task runs.

**Arcol.** Live-synced *boards* that combine model views, metrics and mood images, shared by link to people who don't pay; comments placed in the design space; an editable history graph that regenerates the model; metrics (area, cost) flowing to boards.

**SketchUp.** Inference snapping, push/pull, type-a-number-after-a-gesture (the Measurements box). **Revit.** Project browser (views, sheets, schedules, families) and a type/instance properties palette; sheets are composed from live views. **Grasshopper / Dynamo.** Nodes with typed ports, wires, data flowing left to right, preview of the result of each node. **Homestyler.** Fast furnishing from a catalog, photoreal renders, low barrier. **magicplan.** Room capture on the phone, Bluetooth laser-measure integration (Bosch, Stabila, Mileseey) writing values directly into the plan.

---

## 1. UX principles (12, opinionated)

1. **The house is one model; components are lenses that own slices of it.** Every fact (a wall's thickness, a tile's size, a room's ceiling height) has exactly **one owner component**. Every other component *consumes* it through a connector. Editing a consumed fact from downstream is allowed, but the UI says "editing at source: Floor plan · Parter" and writes there. No copies, no silent forks.

2. **No forced order. Ever.** The Create hub, the workspace and the canvas offer every component type at all times. Missing inputs make a component *incomplete*, never *forbidden*: a Cladding component without a room still lets you design a tile layout on a free-form 2.40 × 2.10 m wall and connect it to a room later. Templates and "suggested next" chips are help, not gates.

3. **Connections are first-class, visible and editable.** Every wire can be seen on the canvas, inside each component (Inputs/Outputs panel), and in a table. Every wire has a type, a mode (Live / Pinned / Manual), a mapping and a last-updated time. Hidden coupling is a bug.

4. **Show the blast radius before the blast.** Any edit that changes an output consumed elsewhere shows an impact preview *before* commit: which components, what changes (−0.42 m² tiles, +318 zł, 2 sheets out of date). The user picks Apply, Apply and update all, or Save as variant.

5. **Editors are professional tools, not forms.** Each component opens full-screen with a ribbon, a model tree, a properties pane and a canvas. Typed dimensions everywhere, snapping, multi-select, keyboard shortcuts. If a SketchUp or Revit user feels slowed down, we failed.

6. **Precision with provenance.** Every number can show where it came from: *measured on site* (with who/when/device), *from drawing* (PDF page, scale), *assumed*, *computed*. Provenance is a small glyph next to the value, never a separate screen. Fabrication outputs (tile cuts, contractor sheets) warn when they depend on *assumed* values.

7. **Canvas is the hero; chrome collapses.** Panes are resizable, collapsible and remember their state per editor type. `F` toggles focus mode (ribbon + panes hidden). Chrome uses the neutral greys of the zohelo template; only selection, accent actions and status use colour.

8. **Native vocabulary, platform behaviour.** The UI says *wall, opening, level, room, finish, tile, fixture, circuit, quantity, sheet, variant* — never *dataset, pipeline, lakehouse, bronze/silver/gold, refresh*. The *behaviour* is Fabric's (workspaces, items, lineage, status, versions, permissions); the *words* are the builder's.

9. **Variants are cheap; decisions are explicit.** Branching the whole house or one component takes one click. Decisions (which tile, which vanity) are recorded with options, who decided, when, and why, and they drive the model. A decision is a component, not a chat message.

10. **Phone is a first-class capture and approval device, not a shrunk desktop.** On the phone you measure, photograph, annotate, review, compare and approve. Heavy authoring (wall networks, sheet layout) is desktop-only by design and says so politely.

11. **Everything is undoable and versioned; nothing is lost.** Unlimited undo within a session, named versions per component, workspace history with restore, soft delete with 30-day recycle bin. Destructive actions need confirmation only when undo can't cover them.

12. **AI is a colleague with a pen, not a chatbot in a corner.** The assistant acts on the same components and connectors the user does, proposes changes as a *reviewable diff with impact preview*, and never commits on its own. It works in the background while the user keeps editing.

---

## 2. Information architecture

### 2.1 Object model

```
Tenant (the family account)
└── Workspace            one per property, e.g. "Dom Przykładowy"; can hold several buildings
    ├── Variant          workspace-wide branch: "main", "Wariant B – poddasze otwarte"
    │   └── Component    typed item: Floor plan · Parter, Cladding · Łazienka R07, Costs · Wykończenie
    │       ├── Elements     walls, openings, rooms, tiles, fixtures, circuits, plants, lines…
    │       ├── Ports        typed outputs and inputs (section 2.4)
    │       └── Versions     named snapshots + autosave history
    ├── Connector        typed wire: output port → input port, mode, mapping
    ├── Folder           optional grouping inside the workspace list
    ├── Flow canvas      0..n saved canvas layouts ("Całość", "Łazienka R07", "Ogród")
    └── Members & roles  Admin · Editor · Reviewer · Viewer
Library (tenant-wide)    products, materials, assemblies, symbols, templates — reusable across workspaces
Catalog                  read-only global browse of everything you can open (Fabric "OneLake catalog" analogue)
```

**Component vs. element.** A component is the unit you create, open, share, version and connect. An element is a thing inside a component. The workspace list and the canvas show components; editors show elements.

**Building model vs. floor plans (resolving the obvious ambiguity).** A *Floor plan* component owns the walls, openings and rooms of **one level**. The *Building model* component owns levels, heights, slabs, roof, stairs and other 3D-only elements and *composes* the floor plans through connectors. Editing a wall in the 3D editor writes to the owning floor plan (principle 1). This keeps each level an independently versioned, shareable component (the tiler gets "Parter", not the whole house) while the 3D editor still feels like one model.

### 2.2 Component types (catalog of 22)

Grouped by **category** (category = colour + icon family, section 7.4). Categories are a classification for browsing, not an order.

| Category | Component types (PL label) | Owns |
|---|---|---|
| **Sources** (slate) | Documents / uploads (Dokumentacja), Survey / measurements (Inwentaryzacja), Scaled PDF underlay (Podkład w skali), Photos & scans (Zdjęcia i skany) | files, measurement points/lines, calibrations, photos |
| **Building** (blue) | Floor plan per level (Rzut kondygnacji), Building model 3D (Model budynku), Section / elevation (Przekrój / elewacja) | walls, openings, rooms, levels, roof, stairs, cut definitions |
| **Interiors** (teal) | Room sheet (Karta pomieszczenia), Finishes & cladding (Okładziny), Furniture & fixtures (Umeblowanie i armatura), Kitchen design (Kuchnia), Bathroom design (Łazienka) | finish assignments, tile layouts, placed products, kitchen runs |
| **Services** (violet) | Lighting & electrical (Światło i elektryka), Plumbing & heating (Woda, kanalizacja, ogrzewanie) | fixtures, circuits, switches, sockets, pipes, risers |
| **Site** (green) | Site / plot (Działka), Garden (Ogród) | boundary, terrain, building placement, paths, plants, zones |
| **Quantities & money** (amber) | Schedule / quantities (Zestawienie), Costs / budget (Koszty i budżet) | schedule definitions, prices, budget lines |
| **Deliverables** (rose) | Drawing sheet set (Arkusze PDF), Decision board (Plansza decyzji), Render (Wizualizacja) | sheet layouts, options/decisions, camera + render jobs |
| **Assistant** (accent) | AI assistant session (Asystent) — also available as a pane everywhere | conversation, proposed diffs |

*Kitchen design* and *Bathroom design* are **composite components**: preset bundles of a room scope + cladding + furniture + plumbing points with a specialised editor. They own nothing new; under the hood they own the same element kinds as Cladding and Furniture, scoped to one room. This prevents two parallel ways of placing a washbasin.

### 2.3 Connectors

A connector is a typed wire from an **output port** of one component to an **input port** of another.

| Property | Values | Notes |
|---|---|---|
| Type | one of the port data types (2.4) | wire colour = data type |
| Mode | **Live** (default): changes flow immediately, dependent shows *Updating → Up to date*. **Pinned**: consumer stays on a source version until the user accepts, shows *Needs update*. **Manual**: data copied once, no further propagation (shown with a dashed wire). | Contractor-facing outputs (Sheets) default to Pinned |
| Scope / filter | e.g. "rooms: R07 only", "level: Parter", "category: wall finishes" | a filter chip on the wire |
| Mapping | field-to-field table with optional transform | e.g. survey line L14 → wall W12 length |
| Status | Up to date · Needs update · Updating · Conflict · Broken (source deleted / type mismatch) | |
| Provenance | created by, created at, last propagated | |

Rules: no cycles (the canvas refuses a wire that would create one, and explains which path closes the loop); one input port may accept many wires only if its type is a *list* (e.g. Costs ← Quantities ×n); every input shows whether it is satisfied.

### 2.4 Port data types (connector types)

| Data type | PL | Typical producer → consumer | Wire colour token |
|---|---|---|---|
| Measurements | Pomiary | Survey → Floor plan, Room sheet | `--dt-measure` #0E7490 (cyan 700) |
| Underlay | Podkład | PDF underlay → Floor plan, Site | `--dt-underlay` #6B7280 (grey) |
| Files / images | Pliki | Documents, Photos → Underlay, Decision board | `--dt-file` #4B5563 |
| Levels & shell | Bryła i kondygnacje | Floor plan → Building model; Model → Section | `--dt-shell` #1E4E8C (accent) |
| Rooms & surfaces | Pomieszczenia i powierzchnie | Model / Floor plan → Room sheet, Cladding, Lighting | `--dt-room` #0F766E (teal 700) |
| Products & materials | Produkty i materiały | Library → Cladding, Furniture, Lighting | `--dt-product` #7C3AED (violet 600) |
| Selections | Wybory | Decision board → Cladding/Furniture (chosen option) | `--dt-decision` #BE185D (rose 700) |
| Quantities | Ilości | Cladding, Furniture, Lighting, Schedule → Costs | `--dt-qty` #B45309 (amber 700) |
| Costs | Koszty | Costs → Decision board, Sheets | `--dt-cost` #92400E (amber 800) |
| Views | Widoki | Plan, Model, Section, Cladding, Render → Sheet, Board | `--dt-view` #9F1239 (rose 800) |
| Site | Teren | Site → Model (placement), Garden | `--dt-site` #15803D (green 700) |

Wire colour is always paired with a **port glyph** (shape) and a label on hover, so colour is never the only cue (WCAG 1.4.1).

### 2.5 Global navigation (left rail, Fabric-style)

> **Superseded by [`ux-v2.md`](./ux-v2.md) §3 (shell: top bar, rail, pages)** (owner, 2026-12-01). Kept for history; do not implement from this section.


```
Home            Strona główna
Create          Utwórz
Browse          Przeglądaj   (recent, favourites, shared with me, catalog)
Workspaces      Obszary robocze (flyout list)
Library         Biblioteka   (products, materials, assemblies, templates)
Approvals       Do akceptacji (badge with count)
──────────────
[open workspace]  e.g. "Dom Przykładowy"  (up to 3, colour-numbered like Fabric multitasking)
──────────────
Assistant       Asystent (toggles the right pane)
Settings (bottom), Help (bottom)
```

### 2.6 Workspace-level IA

Workspace header tabs: **Components** (list) · **Connections** (canvas) · **Variants** · **Changes** · **Members** · **Settings**. Default landing: Components list with the active flow canvas collapsed above it (Fabric's task-flow-above-list pattern), expandable.

### 2.7 Settings

- **Personal:** language (PL/EN), units (mm / cm / m; m² with 2 decimals), number format, theme density (Comfortable / Compact), keyboard scheme (my-house / SketchUp-like / AutoCAD-like), touch mode override.
- **Workspace:** name, address, location (for sun and north), default levels, currency (PLN), VAT rates (8 % / 23 %), default connector mode, members, sharing links, recycle bin.
- **Library:** suppliers, price lists, import.
- **Tenant:** account, storage, export everything (ZIP of YAML + files — the existing source-of-truth discipline stays).

### 2.8 URL scheme

Hash routing stays (GitHub Pages), but the paths are stable and deep-linkable. Every screen state worth sharing has a URL.

```
#/home
#/create                              ?ws=przykladowa  (preselect workspace)  &type=cladding
#/browse                              ?tab=recent|favourites|shared|catalog &q=…
#/library                             /products/{id} | /materials/{id} | /assemblies/{id}
#/approvals
#/w/{ws}                              Components list   ?folder=…&cat=interiors&status=needs-update
#/w/{ws}/connections                  Canvas            ?canvas={canvasId}&focus={componentId}&mode=lineage|wire
#/w/{ws}/variants                     /{variantId}/compare?with=main
#/w/{ws}/changes                      ?component={id}
#/w/{ws}/members  #/w/{ws}/settings
#/w/{ws}/c/{componentId}              Component editor
      ?v={variantId}                  variant (default main)
      &view=2d|3d|split|unfold|table|sheet
      &level={levelId}                for plan/model
      &sel=wall:W12,opening:D03       selection (shareable "look at this")
      &cam=…                          3D camera (compressed)
      &pane=props|io|tree|changes|ai
      &at={versionId}                 read-only historical view
#/w/{ws}/c/{componentId}/io           Inputs/Outputs full view
#/w/{ws}/k/{connectorId}              Connector mapping dialog (opens over canvas)
#/s/{shareToken}                      Reviewer link (phone approval, no account needed for view+comment)
#/settings/{section}
```

### 2.9 Glossary (UI nouns, PL / EN)

Obszar roboczy / Workspace · Komponent / Component · Połączenie / Connector · Wejście / Input · Wyjście / Output · Wariant / Variant · Wersja / Version · Kondygnacja / Level · Ściana / Wall · Otwór / Opening · Pomieszczenie / Room · Okładzina / Finish · Płytka / Tile · Rozwinięcie ścian / Wall unfolding · Zestawienie / Schedule · Przedmiar / Quantities · Arkusz / Sheet · Plansza decyzji / Decision board · Wizualizacja / Render · Biblioteka / Library · Wymaga aktualizacji / Needs update · Aktualne / Up to date · Konflikt / Conflict · Podgląd wpływu / Impact preview · Pomierzone / Measured · Z rysunku / From drawing · Założone / Assumed · Wyliczone / Computed.

---

## 3. Shell anatomy

> **Superseded by [`ux-v2.md`](./ux-v2.md) §3 (shell) and §11 (phone)** (owner, 2026-12-01). Kept for history; do not implement from this section.


### 3.1 Desktop (≥ 1280 px)

```
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ ▦ my-house   Dom Przykładowy › Łazienka R07 › Cladding     [ Search  Ctrl K ]   ⑂ main ▾  ● Saved  🔔 ? ◯ │ 48 px top bar
├────┬─────────────────────────────────────────────────────────────────────────────────────────┤
│ ⌂  │ [▣ Floor plan · Parter ×] [▦ Cladding · R07 ×] [◫ Costs ×]  +                            │ 36 px tabs (open components)
│ ＋ │─────────────────────────────────────────────────────────────────────────────────────────│
│ ▤  │                                                                                         │
│ ▥  │                         CONTENT AREA                                                    │
│ ◈  │   (page: Home / Create / Browse / Workspace)                                            │
│ ✓3 │   (or: full-screen component editor, section 4.9)                                       │
│────│                                                                                         │
│ ①G │                                                                                         │
│────│                                                                                         │
│ ✦  │                                                                                         │
│    │                                                                                         │
│ ⚙  │                                                                                         │
└────┴─────────────────────────────────────────────────────────────────────────────────────────┘
 56 px rail (icon + 11 px label under icon, Fabric style); expands to 240 px on hover-hold or pin
```

Elements:

- **App mark** (▦ my-house) → Home.
- **Breadcrumb**: Workspace › Folder › Component; each segment is a menu (siblings). Truncates middle segments first.
- **Search (Ctrl K)**: one command palette for navigation (components, rooms, elements by id like `W12`, `R07`), commands ("Add wall", "New variant"), library products, and help. Results grouped; arrow keys + Enter; `>` prefix = commands only.
- **Variant switcher** (⑂ main ▾): current workspace variant; shows "3 changes ahead of main" when on a branch. Coloured pill when not on main (warning tokens) so you never forget you are on a branch.
- **Save/sync state**: ● Saved · ◌ Saving… · ⚠ Offline – 4 changes queued · ✕ Sync error (click for details). Autosave always; there is no Save button.
- **Notifications** 🔔: approvals, comments, "Needs update" on components you own, AI job finished.
- **Help** ?, **Account** ◯ (avatar, settings, sign out).
- **Tabs row** (Fabric multitasking): every opened component is a tab with type icon, name, and workspace number badge if several workspaces are open. Middle-click closes; drag to reorder; drag a tab out to split the editor area vertically (two components side by side — essential for "plan left, cladding right"). Max 12 open; the 13th closes the least recently used unpinned tab with a toast.
- **Rail**: Home, Create, Browse, Workspaces (flyout), Library, Approvals (badge), open workspaces (numbered colour chips ①②③), Assistant, Settings, Help.
- **Object Explorer** (Ctrl Shift E): a 280 px left drawer listing all open workspaces → components tree; filter field; drag a component from it onto the canvas or into a Sheet.

### 3.2 Tablet (768–1279 px)

Rail stays at 56 px; right panes become overlays (slide over the canvas, pinned only if width ≥ 1024); tabs row scrolls horizontally; ribbon collapses to single-row "simplified ribbon" (Office pattern).

### 3.3 Phone (< 768 px)

```
┌─────────────────────────────┐
│ ‹  Łazienka R07   ⑂main  ⋯ │ 56 px app bar: back, title (component), variant, overflow
├─────────────────────────────┤
│                             │
│                             │
│         CANVAS / PAGE       │
│                             │
│                             │
│                             │
│  ┌──────────────────────┐   │
│  │ ▔▔  W12 · Ściana     │   │ bottom sheet (peek 96 px / half / full)
│  │ 2 680 mm  ● Pomierz. │   │ with properties of selection
│  └──────────────────────┘   │
├─────────────────────────────┤
│  ⌂     ▤     ⊕     ✓2   ◯  │ 64 px bottom nav: Home · Browse · Capture · Approvals · Me
└─────────────────────────────┘
```

- **Bottom nav** has five slots. The centre **Capture ⊕** is the phone's reason to exist: Measure, Photo, Laser (Bluetooth), Note, Scan room (LiDAR on supported iPhones), each writing into a Survey or Photos component of the current workspace.
- Inside an editor the bottom nav hides and the editor's **tool bar** (max 5 tools + "More") takes its place; the properties pane is a **bottom sheet** with three detents.
- Tabs are replaced by a **switcher** (swipe up from the app bar title → recent components).
- Touch targets 44 px (template rule), spacing 8 px minimum between targets.

---

## 4. Key screens

### 4.1 Home

```
┌────┬──────────────────────────────────────────────────────────────────────────────────────┐
│rail│ Dzień dobry, Radek                                     [ + New component ] [ Upload ] │
│    │                                                                                      │
│    │ NEEDS YOUR ATTENTION                                                                 │
│    │ ┌──────────────────────┐ ┌──────────────────────┐ ┌──────────────────────┐           │
│    │ │⚠ 3 components need   │ │✓ 2 approvals waiting │ │◌ AI: tile layout     │           │
│    │ │  update (Dom Przykładowy)│ │  Płytki R07 – wariant│ │  proposal ready      │           │
│    │ │  [Review impact]      │ │  [Open board]        │ │  [Review diff]       │           │
│    │ └──────────────────────┘ └──────────────────────┘ └──────────────────────┘           │
│    │                                                                                      │
│    │ WORKSPACES                                                    [See all]              │
│    │ ┌────────────────┐ ┌────────────────┐ ┌ ─ ─ ─ ─ ─ ─ ─ ┐                              │
│    │ │ ▒▒ thumbnail ▒ │ │ ▒▒ thumbnail ▒ │   + New workspace                               │
│    │ │ Dom Przykładowy   │ │ Dom nad morzem │ └ ─ ─ ─ ─ ─ ─ ─ ┘                              │
│    │ │ 24 comp · 2 ⚠  │ │ 3 comp         │                                                │
│    │ └────────────────┘ └────────────────┘                                                │
│    │                                                                                      │
│    │ RECENT          [Recent | Favourites | Shared with me]       [⌕ filter]             │
│    │ ┌──┬───────────────────────────┬──────────────┬────────────┬──────────┬────────┐    │
│    │ │  │ Name                      │ Type         │ Workspace  │ Status   │ Opened │    │
│    │ ├──┼───────────────────────────┼──────────────┼────────────┼──────────┼────────┤    │
│    │ │▦ │ Cladding · Łazienka R07   │ Okładziny    │ reference-house   │ ⚠ Needs  │ 10 min │    │
│    │ │▣ │ Floor plan · Parter       │ Rzut         │ reference-house   │ ✓        │ 1 h    │    │
│    │ └──┴───────────────────────────┴──────────────┴────────────┴──────────┴────────┘    │
│    │ START FROM                                                                           │
│    │ [ PDF of an existing house ] [ Measure on site ] [ Blank plot ] [ One room only ]    │
└────┴──────────────────────────────────────────────────────────────────────────────────────┘
```

- **Greeting row** with the two universal actions (New component, Upload). Upload accepts any file and asks *what is it* afterwards (PDF plan → offers Underlay; photo → Photos; price list → Library).
- **Needs your attention** — max 3 cards, ordered by urgency; disappears when empty (no "all good!" banner noise; a single muted line "Nothing waiting" instead).
- **Workspaces** — cards with 3D thumbnail (auto-rendered from Building model, else floor plan, else first image), counts and warnings.
- **Recent** — Fabric-style table; row hover shows ⋯ (Open, Open in new tab, Show in connections, Favourite, Share).
- **Start from** — templates that create a *set of components already wired* (section 5.1); they are shortcuts, not stages.

### 4.2 Create hub

```
┌────┬──────────────────────────────────────────────────────────────────────────────────────┐
│rail│ Create                           Workspace: [Dom Przykładowy ▾]   [⌕ Search types…]     │
│    │ [All] [Sources] [Building] [Interiors] [Services] [Site] [Quantities] [Deliverables] │
│    │                                                                                      │
│    │ RECOMMENDED FOR THIS WORKSPACE (based on what exists and what's unconnected)         │
│    │ ┌─────────────────────┐ ┌─────────────────────┐ ┌─────────────────────┐              │
│    │ │▣ Floor plan         │ │▦ Cladding           │ │€ Costs              │              │
│    │ │ "Piętro" has no plan│ │ R07 has no finishes │ │ 4 quantity outputs  │              │
│    │ │ yet                 │ │                     │ │ not used anywhere   │              │
│    │ └─────────────────────┘ └─────────────────────┘ └─────────────────────┘              │
│    │                                                                                      │
│    │ SOURCES                                                                              │
│    │ ┌────────────┐ ┌────────────┐ ┌────────────┐ ┌────────────┐                         │
│    │ │▤ Documents │ │⌖ Survey    │ │◫ PDF       │ │◩ Photos &  │                         │
│    │ │ Upload any │ │ Site       │ │ underlay   │ │ scans      │                         │
│    │ │ files      │ │ measures   │ │ to scale   │ │            │                         │
│    │ │ out: Files │ │ out: Meas. │ │ in: Files  │ │ out: Files │                         │
│    │ └────────────┘ └────────────┘ └────────────┘ └────────────┘                         │
│    │ BUILDING …   INTERIORS …   SERVICES …   SITE …   QUANTITIES …   DELIVERABLES …      │
│    │                                                                                      │
│    │ TEMPLATES (wired sets)  [ Existing house from PDF ] [ Bathroom fit-out ] [ Garden ]  │
└────┴──────────────────────────────────────────────────────────────────────────────────────┘
```

- **Cards** show icon (category colour), name, one-line purpose, and **port summary** (in/out data types as small coloured glyphs). No card is ever disabled.
- **Recommended** is computed from the graph: unsatisfied inputs, unused outputs, levels without plans, rooms without finishes. Max 3, dismissible.
- **Templates** create several components plus connectors in one go, then open the canvas so the user *sees* what was created.

### 4.3 Browse / Catalog

Tabs: **Recent · Favourites · Shared with me · Catalog**. Catalog is a filterable table of every component across workspaces you can open: columns Name, Type, Category, Workspace, Variant, Owner, Status, Modified, Endorsed (✓ *Approved for contractor* badge, the analogue of Fabric endorsement). Left filter pane: Workspace, Category, Type, Status, Owner, Has comments. Right detail pane on row select: thumbnail, description, ports, upstream/downstream mini-lineage, versions, "Open", "Open lineage". The same table component is reused in the Workspace list.

### 4.4 Workspace — list view

> **Superseded by [`ux-v2.md`](./ux-v2.md) §3.3 (Project page)** (owner, 2026-12-01). Kept for history; do not implement from this section.


```
┌────┬──────────────────────────────────────────────────────────────────────────────────────┐
│rail│ ▥ Dom Przykładowy  ⑂ main ▾       [+ New component ▾] [⇪ Upload] [⋯]   👤👤 Share        │
│    │ Components | Connections | Variants | Changes | Members | Settings                    │
│    │ ┌ Flow: [Całość ▾]  ───────────────────────────────────────────── [⤢ expand] [—] ┐  │
│    │ │  ⌖Survey ─▶ ▣Parter ─▶ ⬡Model ─▶ ▤R07 ─▶ ▦Cladding ─▶ €Costs ─▶ ▭Sheets       │  │ collapsed mini-canvas
│    │ │            ◫PDF ─┘              (click a node to filter the list below)        │  │ 120 px, resizable
│    │ └───────────────────────────────────────────────────────────────────────────────┘  │
│    │ [⌕ Filter]  Category ▾  Type ▾  Status ▾  Owner ▾    View: [≡ List] [▦ Cards]       │
│    │ ┌──┬────────────────────────────┬────────────┬────────┬─────────┬────────┬───────┐  │
│    │ │  │ Name                       │ Type       │ Inputs │ Status  │ Owner  │ Mod.  │  │
│    │ ├──┼────────────────────────────┼────────────┼────────┼─────────┼────────┼───────┤  │
│    │ │▸ │ 📁 Źródła (4)              │            │        │         │        │       │  │
│    │ │▣ │ Floor plan · Parter        │ Rzut       │ ●● 2/2 │ ✓       │ Radek  │ 1 h   │  │
│    │ │▣ │ Floor plan · Piętro        │ Rzut       │ ○ 0/2  │ Draft   │ Radek  │ 3 d   │  │
│    │ │⬡ │ Building model             │ Model      │ ●● 2/2 │ ✓       │ Radek  │ 1 h   │  │
│    │ │▦ │ Cladding · Łazienka R07    │ Okładziny  │ ●●● 3/3│ ⚠ Needs │ Radek  │ 2 h   │  │
│    │ │€ │ Costs · Wykończenie        │ Koszty     │ ●●●● 4 │ ⚠ Needs │ Spouse    │ 1 d   │  │
│    │ └──┴────────────────────────────┴────────────┴────────┴─────────┴────────┴───────┘  │
│    │ 24 components · 31 connections · 2 need update [Update all…]                         │
└────┴──────────────────────────────────────────────────────────────────────────────────────┘
```

- **Header**: workspace name, variant switcher, New component (split button: default opens Create filtered to this workspace; arrow lists types), Upload, Share, overflow (rename, export ZIP, recycle bin).
- **Flow strip**: a collapsed, read-only rendering of the active canvas (Fabric task-flow position). Clicking a node filters the list to that component and its direct neighbours; Expand opens the Connections tab.
- **Inputs column**: dots, one per input port, filled when satisfied, colour = data type. Hover lists them.
- **Status column**: Up to date ✓, Needs update ⚠ (warning tokens), Updating ◌, Conflict ✕ (danger), Draft (muted), Error.
- **Row ⋯ menu**: Open, Open in split, Show connections, Duplicate, Duplicate with inputs, Move to folder, Versions, Share, Delete.
- **Footer**: counts and bulk "Update all…" which opens the impact preview for all pinned dependents.

### 4.5 Workspace — connections canvas view

> **Superseded by [`ux-v2.md`](./ux-v2.md) §3.3 (Project – Dependencies)** (owner, 2026-12-01). Kept for history; do not implement from this section.


This is the signature screen: Fabric lineage + task flow + pipeline canvas + Grasshopper, in one.

```
┌────┬──────────────────────────────────────────────────────────────────────────────────────┐
│rail│ ▥ Dom Przykładowy › Connections   Canvas: [Całość ▾] [+]   Mode: (●Wire) (○Lineage)     │
│    │ ┌Toolbar─────────────────────────────────────────────────────────────────────────┐   │
│    │ │ ＋Add  ⌕Find  ⇲Auto-layout  ◧Group  ⧉Show: all|selected chain  ⚑Needs update  │   │
│    │ └────────────────────────────────────────────────────────────────────────────────┘   │
│    │ ┌─────────────────────────────────────────────────────────┬────────────────────────┐ │
│    │ │                                                         │ CONNECTOR              │ │
│    │ │ ┌──────────────┐                                        │ Survey → Floor plan    │ │
│    │ │ │⌖ Survey      │                                        │ Type: ● Measurements   │ │
│    │ │ │ Parter       │●━━━━━━━━━━━━━━━┓                       │ Mode: (●Live)(○Pinned) │ │
│    │ │ │ 46 meas. ✓   │ Measurements   ┃                       │       (○Manual)        │ │
│    │ │ └──────────────┘                ┃   ┌───────────────┐   │ Scope: level = Parter  │ │
│    │ │ ┌──────────────┐                ┗━━▶● ▣ Floor plan  │   │ Mapping: 38 of 46      │ │
│    │ │ │◫ PDF underlay│●━━━━━━━━━━━━━━━━━━▶●   Parter      │●━┓│  matched, 8 unmatched  │ │
│    │ │ │ 1:100 ✓      │ Underlay           │   ✓           │  ┃│  [Edit mapping…]       │ │
│    │ │ └──────────────┘                    └───────────────┘  ┃│ Last change: 2 h ago   │ │
│    │ │                         ┌────────────────┐             ┃│ [Disconnect] [Pin]     │ │
│    │ │   ┌──────────────┐      │⬡ Building model│◀━━━━━━━━━━━━┛│                        │ │
│    │ │   │◈ Library     │      │  ✓             │●━━┓          │ IMPACT IF REMOVED      │ │
│    │ │   │ Tiles (ext.) │●━━┓  └────────────────┘   ┃ Rooms    │ 5 components lose      │ │
│    │ │   └──────────────┘   ┃  ┌────────────────┐   ┃          │ an input               │ │
│    │ │                      ┗━▶● ▦ Cladding R07  │◀━━┛          │                        │ │
│    │ │                         │  ⚠ Needs update│●━━━━▶ € Costs│                        │ │
│    │ │                         └────────────────┘  Quantities  │                        │ │
│    │ │                                                    [– 100% +] [⛶] [▣ minimap]  │ │
│    │ └─────────────────────────────────────────────────────────┴────────────────────────┘ │
└────┴──────────────────────────────────────────────────────────────────────────────────────┘
```

**Canvas elements**

- **Node (component card)**, 200 × auto px, radius 10, surface white, 1 px `line` border; 4 px left stripe in category colour; header with type icon + name; one status line; thumbnail strip optional (toggle "Show previews", Grasshopper-style preview). Input ports on the left edge, output ports on the right edge; each port is a 12 px glyph whose shape encodes data type (circle measurements, square shell, diamond products, triangle quantities, hexagon views…) and whose fill encodes status (filled = connected, hollow = open, ring = required and missing).
- **Wire**: 2 px bezier in data-type colour; dashed = Manual; with a small "pin" glyph = Pinned; amber pulse dot travelling along = propagating; red with ✕ = broken. Hover shows label "Measurements · Live · 38 mapped". Click selects (right pane shows connector).
- **External nodes**: Library items and components from other workspaces appear as *ghost* cards (dashed border, workspace name label), like Fabric's external upstream cards.
- **Groups**: a rounded rectangle with title ("Łazienka R07") grouping nodes; collapse a group to a single node with aggregated ports.
- **Modes**: *Wire* (edit: drag ports, add nodes) and *Lineage* (read-only, auto-layout left→right by dependency depth, select a node to highlight upstream in accent and downstream in accent-strong, everything else dimmed to 30 %). Lineage mode is what Fabric users expect; Wire mode is what they wish they had.
- **Canvases**: multiple saved layouts per workspace (like Fabric multiple task-flow canvases): "Całość", "Łazienka R07", "Ogród". A node can appear on many canvases; the wiring is the same truth — only position and visibility differ.
- **Right pane**: context-sensitive — nothing selected = workspace summary (counts, broken wires, cycles prevented); node = component summary + ports + Open; wire = connector properties (above).
- **Bottom-right**: zoom, fit, full screen, minimap toggle.
- **Adding**: double-click empty canvas or `Space`-drag-release from a port opens the **quick add** palette filtered to compatible types (drag from Cladding's *Quantities* output and release → palette shows Costs, Schedule, Sheet). Creating from a port creates the component *and* the wire.

### 4.6 New component flow

> **Superseded by [`ux-v2.md`](./ux-v2.md) §3.3 (New part)** (owner, 2026-12-01). Kept for history; do not implement from this section.


A modal sheet (desktop 720 px wide, phone full-screen) with three steps, all skippable except the type.

```
┌ New component ───────────────────────────────────────────────────── ✕ ┐
│ 1 Type  ─  2 Inputs  ─  3 Details                                     │
├───────────────────────────────────────────────────────────────────────┤
│ Type: ▦ Cladding (Okładziny)                               [Change]   │
│                                                                       │
│ INPUTS (optional — you can connect later)                             │
│ ┌─────────────────────────────────────────────────────────────────┐   │
│ │ ■ Rooms & surfaces   [⬡ Building model ▾]  scope [R07 Łazienka ▾]│   │
│ │ ◆ Products           [◈ Library: Płytki ▾]                      │   │
│ │ ◆ Selections         [ — none — ▾]  (link a Decision board)     │   │
│ └─────────────────────────────────────────────────────────────────┘   │
│ ✓ Suggested automatically from your workspace. Review or clear.       │
│                                                                       │
│ Name  [ Cladding · Łazienka R07          ]   Folder [ Łazienka ▾ ]     │
│ Start from  (●) Empty  (○) Template: "Łazienka – płytki 60×120"       │
│             (○) Copy of: [ … ▾ ]                                       │
├───────────────────────────────────────────────────────────────────────┤
│ [Cancel]                         [Create]   [Create and open ▸]       │
└───────────────────────────────────────────────────────────────────────┘
```

- Entry points: Create hub, workspace "New", canvas quick-add, a port drag, an editor's "Inputs" empty slot ("Create a Survey for this"), the command palette.
- **Inputs step** auto-suggests the single obvious source for each port (only one Building model → preselected). If none exists, the slot shows "None yet — [Create one] or leave empty".
- **Create and open** is the primary button; on phone it's the only one.

### 4.7 Connector editing

> **Superseded by [`ux-v2.md`](./ux-v2.md) §3.3 (Dependencies)** (owner, 2026-12-01). Kept for history; do not implement from this section.


**(a) Canvas wiring.** Drag from an output port: compatible input ports on all nodes enlarge (16 px) and glow; incompatible ones fade. Release on a port → wire created in default mode. Release on a node body → **port picker**. Release on empty space → quick-add palette. Esc cancels. Dragging an existing wire's end re-targets it; dragging it to empty space and releasing deletes it (with undo toast).

**(b) Port picker** (popover anchored at drop point):

```
┌ Connect "Measurements" to Floor plan · Parter ─┐
│ ● Measurements (dimensions)        recommended  │
│ ○ Measurements (reference points)               │
│ ─ ─ ─ ─ ─ ─                                     │
│ Not compatible: Underlay, Products              │
│ [Cancel]                          [Connect]     │
└─────────────────────────────────────────────────┘
```

**(c) Mapping dialog** (`#/w/{ws}/k/{id}`) — opens for connectors whose type needs element-level mapping (Measurements → plan, Library → finish slots, Quantities → cost lines). Full-height side sheet, 640 px.

```
┌ Mapping · Survey Parter → Floor plan Parter ───────────────────────────── ✕ ┐
│ Mode (●Live) (○Pinned) (○Manual)    Tolerance [ 5 mm ]   [Auto-match]       │
│ ┌──────────┬──────────────────────┬───┬──────────────────┬──────────┬──────┐ │
│ │ Source   │ Value                │   │ Target           │ Current  │ Δ    │ │
│ ├──────────┼──────────────────────┼───┼──────────────────┼──────────┼──────┤ │
│ │ L14      │ 2 680 mm  ● measured │ → │ W12 length       │ 2 627 mm │ +53  │ │ ← amber row: exceeds tolerance
│ │ L15      │ 1 905 mm  ● measured │ → │ W13 length       │ 1 905 mm │ 0    │ │
│ │ H03      │ 2 850 mm  ● measured │ → │ R07 ceiling h.   │ 2 900 mm │ −50  │ │
│ │ L22      │ 812 mm               │ → │ [ pick target ▾ ]│          │      │ │ ← unmatched
│ └──────────┴──────────────────────┴───┴──────────────────┴──────────┴──────┘ │
│ Rule when source and plan disagree: (●) Source wins  (○) Ask each time        │
│                                     (○) Keep plan, flag conflict              │
│ Preview: 3 walls move, R07 area 5.62 → 5.71 m², affects 4 components [Show]   │
│ [Cancel]                                         [Apply mapping]              │
└──────────────────────────────────────────────────────────────────────────────┘
```

- Rows are selectable; selecting highlights the source line in a mini survey preview and the target element in a mini plan preview (two 160 px thumbnails above the table, toggleable).
- **Pick target** can also be done *in the plan*: click "Pick in plan" → the dialog minimises to a floating chip, the plan editor opens in pick mode, click a wall, return.
- **Auto-match** uses geometry proximity and naming; matches carry a confidence chip (High / Check).

### 4.8 Inputs/Outputs panel (inside every editor)

> **Superseded by [`ux-v2.md`](./ux-v2.md) §4.4 and §6 (panes)** (owner, 2026-12-01). Kept for history; do not implement from this section.


```
┌ Inputs & outputs ──────────────────── ✕ ┐
│ INPUTS                                   │
│ ■ Rooms & surfaces                       │
│   ⬡ Building model · R07   ✓ Live  ⋯    │
│ ◆ Products                               │
│   ◈ Library · Płytki       ✓ Live  ⋯    │
│ ◆ Selections                             │
│   ○ Not connected  [Connect…] [Create…] │
│                                          │
│ OUTPUTS                                  │
│ ▲ Quantities         used by 2           │
│   € Costs · Wykończenie   ⚠ Needs update │
│   ▤ Schedule · Płytki     ✓              │
│ ⬢ Views              used by 1           │
│   ▭ Sheets · Wykonawca   📌 Pinned v12   │
│                                          │
│ [Open in connections canvas ↗]           │
└──────────────────────────────────────────┘
```

Each row's ⋯: Open source, Change source, Edit mapping, Pin / Live, Disconnect, Show in canvas. Hovering a row highlights, in the editor's canvas, the elements that came through that wire (e.g. the room's surfaces).

### 4.9 Component editor template

> **Superseded by [`ux-v2.md`](./ux-v2.md) §4 (editor contract)** (owner, 2026-12-01). Kept for history; do not implement from this section.


```
┌────┬──────────────────────────────────────────────────────────────────────────────────────┐
│rail│ [tabs row]                                                                           │
│    │ ▦ Cladding · Łazienka R07   ⑂ main   ✓ Up to date   v14 · 2 min ago   [Share] [⋯]   │ 44 px header
│    │ Home | Insert | Layout | Analyze | View | Share                     [◧ 2D ◨ 3D ⊟ Split]│ ribbon tabs
│    │ ┌───────────────────────────────────────────────────────────────────────────────┐   │
│    │ │ ↶ ↷ │ ▭Select ✎Draw ⤢Move ⟲Rotate │ ⊞Grid ◫Pattern ✂Cut │ ⌖Snap▾ │ ⧉Copy finish │   │ 88 px ribbon (groups,
│    │ │ Edit│        Tools                │  Layout             │ Snap   │ Clipboard    │   │ labels under groups)
│    │ └───────────────────────────────────────────────────────────────────────────────┘   │
│    │ ┌Tree 240─────┬───────────────────────────────────────────────────┬Props 320──────┐ │
│    │ │⌕ filter     │                                                   │[Props][I/O]   │ │
│    │ │▾ R07 Łazienka│                                                  │[Changes][AI]  │ │
│    │ │  ▾ Ściany   │                                                   │───────────────│ │
│    │ │    W12 ●    │                 CANVAS                            │ Wall W12-in   │ │
│    │ │    W13      │                                                   │ Tile  60×120  │ │
│    │ │  ▸ Podłoga  │                                                   │ Joint 2 mm    │ │
│    │ │  ▸ Sufit    │                                                   │ Start ⌖ centre│ │
│    │ │             │                                         ┌──────┐  │ Area 6.12 m²  │ │
│    │ │             │                                         │ view │  │ ● measured    │ │
│    │ │             │                                         │ cube │  │               │ │
│    │ │             │                                         └──────┘  │               │ │
│    │ └─────────────┴───────────────────────────────────────────────────┴───────────────┘ │
│    │ ┌Status bar 28 ───────────────────────────────────────────────────────────────────┐ │
│    │ │ 3 selected · Snap: endpoint,grid 10 · 1:20 · x 1 240 y 860 │ ⚠ 2 dependents   │ │
│    │ │                                                      will change [Preview impact]│ │
│    │ └─────────────────────────────────────────────────────────────────────────────────┘ │
└────┴──────────────────────────────────────────────────────────────────────────────────────┘
```

**Header**: type icon, editable name (double-click), variant, status pill, version + time (click → Changes pane), Share, ⋯ (Duplicate, Export, Versions, Delete, Properties of component).

**Ribbon**: Office/Fabric ribbon, 88 px, grouped commands with labels; tabs common to all editors: **Home** (clipboard, undo, core tools), **Insert** (type-specific), **Analyze** (measure, check rules, clash), **View** (2D/3D/split/unfold, visibility, levels, styles), **Share** (export, sheet, comment, request approval). Type-specific tabs added per editor (e.g. *Layout* for cladding, *Circuits* for electrical). Collapsible to a single-row simplified ribbon (`Ctrl F1`). Every command has a tooltip with shortcut.

**Left pane — Model tree**: elements grouped by the type's natural hierarchy (Level › Room › Wall › Face). Eye toggle (visibility), lock toggle, provenance dot. Drag to reorder where order matters (layers, sheet order). Multi-select with Shift/Ctrl, mirrors canvas selection.

**Right pane — tabbed**: **Properties** (inspector rows, section 7.2), **Inputs & outputs** (4.8), **Changes** (4.27), **Assistant** (4.26). Width 320, resizable 280–480.

**Canvas**: 2D, 3D or split (vertical split default; synced selection and section box). View cube (3D), north arrow and scale bar (2D), minimap (large plans).

**Status bar**: selection count, active snaps, scale, cursor coordinates, measurement readout; on the right the **impact zone** — shows nothing when the component has no consumers or no pending output changes; otherwise "⚠ 2 dependents will change · Preview impact". During propagation: "◌ Updating Costs…". After: "✓ 3 dependents updated · Undo".

**Impact preview** (opens from status bar or automatically on commit of an output-affecting change when any dependent is Pinned or when the change is large):

```
┌ Impact of this change ──────────────────────────────────────────────── ✕ ┐
│ Change: W12 moved 53 mm east (Floor plan · Parter)                        │
│ ┌────────────────────────────┬───────────────────────────────┬──────────┐ │
│ │ Component                  │ What changes                  │ Mode     │ │
│ ├────────────────────────────┼───────────────────────────────┼──────────┤ │
│ │ ⬡ Building model           │ wall geometry                 │ Live     │ │
│ │ ▤ Room sheet R07           │ area 5.62 → 5.71 m²           │ Live     │ │
│ │ ▦ Cladding R07             │ tiles +0.42 m², 3 cuts change │ Live     │ │
│ │ € Costs · Wykończenie      │ +318 zł (tiles, adhesive)     │ Live     │ │
│ │ ▭ Sheets · Wykonawca       │ 2 sheets out of date          │ 📌Pinned │ │
│ └────────────────────────────┴───────────────────────────────┴──────────┘ │
│ ☐ Also update pinned components                                           │
│ [Cancel change]   [Save as new variant]   [Apply]                          │
└──────────────────────────────────────────────────────────────────────────┘
```

Small edits with only Live dependents don't interrupt: they apply immediately and the status bar offers *Undo* and *Show what changed*. The modal appears only when Pinned dependents exist, when an approved (endorsed) component would change, or when a cost delta exceeds the workspace threshold (default 500 zł). That rule keeps flow fast and the important moments visible.

### 4.10 Floor plan editor

Ribbon tabs: Home · **Draw** · **Rooms** · Annotate · Analyze · View · Share.

```
┌ ▣ Floor plan · Parter   Level [Parter ▾] (±0.00, h 2.85)   ✓ ──────────────────────────┐
│ Draw: ▭Select │ ━Wall ▾ ⌐Opening▾ ▢Room ◻Column ⌇Stair │ ⌗Dim ⟂Align │ ◫Underlay 40% ▾ │
├Tree──────────┬──────────────────────────────────────────────────────────┬Props─────────┤
│▾ Walls (34)  │      ┌─────────────W10───────────────┐                    │ Wall W12     │
│  W10 ext 44  │      │            ┃                  │                    │ Type [Ext 44▾]│
│  W12 int 12 ●│      │   R05      ┃   R07  ▒▒▒▒      │                    │ Length 2 680 │
│▾ Openings    │      │  Salon     ┃  Łazienka        │   2 680 mm         │  ● measured  │
│  D03 80×205  │      │  31.4 m²  ━┫◀────────────────▶│ ← live dimension   │ Thick  120   │
│▾ Rooms (11)  │      │            ┃   5.71 m²        │   (type to edit)   │ Height 2 850 │
│  R07 5.71 m² │      │      D03 ╱ ┃                  │                    │ Base   ±0    │
│▸ Underlay    │      └────────────┸──────────────────┘                    │ Loc. line ▾  │
│              │                         [⌖ snap: endpoint]                │ Joins  auto  │
│              │                                                          │ Owner: this  │
├──────────────┴──────────────────────────────────────────────────────────┴──────────────┤
│ Wall · click start · type length ⏎ · Tab = angle · Shift = ortho │ 1:50 │ ⚠ 3 dependents│
└────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Wall tool**: click-click chain; after first click, typing `2680⏎` sets length along cursor direction (SketchUp Measurements box, floating near the cursor); `Tab` jumps to angle field; `Shift` locks ortho; location line (centre / interior face / exterior face) in the props and ribbon dropdown. Walls auto-join at T and L.
- **Opening tool**: hover a wall to preview; offset dims to nearest corners shown live and typable; library chooser for door/window type with swing preview.
- **Room tool**: click inside a closed loop to create a room (auto boundary) or draw a polygon; name, number (R07), finish defaults; area and perimeter computed (provenance *computed* from walls whose provenance is shown).
- **Driving dimensions**: select any dimension and type a new value; choose which side moves (arrow chips at both ends: ◀ fixed / ▶ moves).
- **Underlay**: the connected PDF underlay appears as a locked, 40 % opacity layer; ribbon slider changes opacity; "Trace" mode snaps to vector lines from the PDF if present.
- **Survey overlay**: connected measurements show as thin cyan lines with values; discrepancies beyond tolerance get an amber Δ badge on the wall.
- **Level switcher** in header; ghost of level below at 15 % (toggle).

### 4.11 Building model 3D editor

Ribbon tabs: Home · **Model** (Level, Slab, Roof, Stair, Railing, Wall/opening at source) · **Views** (Section box, Saved views, Walk) · Analyze (Sun, Clash, Measure) · View · Share.

```
┌ ⬡ Building model   Levels: [Piwnica][●Parter][●Piętro][●Poddasze]   ✓ ───────────────────┐
│ Model: ⌂Roof ▤Slab ⌇Stair │ ⬚Section box │ ☀Sun 12:00 21 Jun │ 👁Walk │ ⧉Saved views ▾   │
├Tree──────────┬──────────────────────────────────────────────────────┬Props──────────────┤
│▾ Levels      │                ╱╲                                    │ Roof · Main      │
│  Poddasze    │              ╱    ╲       (3D orbit view)            │ Type  gable      │
│  Piętro  ↗src│            ╱________╲                                │ Pitch 38°        │
│  Parter  ↗src│           │ ▢    ▢   │                               │ Overhang 600     │
│▾ Roof        │           │   ▢   ▯  │                     ┌──┐      │ Material ◆ Dach  │
│  Main gable  │           └──────────┘                     │N │      │  (from Library)  │
│▸ Stairs      │      ═══════════════════  site ghost       └──┘      │                  │
├──────────────┴──────────────────────────────────────────────────────┴──────────────────┤
│ Orbit: drag · Pan: Shift-drag / middle · Zoom: wheel · F = frame selection │ ⚠ 0         │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

- Levels marked ↗src are owned by Floor plan components: selecting a wall shows an "Owned by Floor plan · Parter — editing writes there" banner at the top of the props pane, and edits work in place.
- **Push/pull** on faces of model-owned elements (slab edges, roof planes); for plan-owned walls push/pull changes height or thickness at source.
- **Section box** with six handles; saved views feed the *Views* output (used by Sheets, Render, Decision board).
- **Split view** 2D/3D: the left side shows the current level plan; selection is synced.
- **Sun**: date/time scrubber using the workspace location.

### 4.12 Survey editor (desktop and phone)

The survey owns raw evidence: measurement lines, heights, points, diagonals, photos with annotations, laser readings, LiDAR room scans.

```
DESKTOP
┌ ⌖ Survey · Parter   46 measurements · 12 photos · last on site 2026-11-20 ───────────────┐
│ Capture: ↔Line ↕Height ⌖Point ⤡Diagonal ◩Photo │ ⚡Laser: Bosch GLM ● connected │ ⇪Import│
├List 360────────────────────────┬──────────────────────────────────┬Props───────────────┤
│ ⌕  Room [All ▾]  [Unmapped ●8] │   sketch / plan with measurement  │ L14                │
│ L14  R07 wall N   2 680 ● laser │   lines over the connected plan   │ 2 680 mm           │
│ L15  R07 wall E   1 905 ● tape  │   (or free sketch if none)        │ Method laser       │
│ H03  R07 ceiling  2 850 ● laser │                                   │ By Radek 20.11     │
│ L22  ?            812   ○ unmap │                                   │ Photo ◩ IMG_0412   │
│ …                               │                                   │ Mapped to W12 ↗    │
├────────────────────────────────┴──────────────────────────────────┴────────────────────┤
│ Checks: 2 diagonals inconsistent (R05: 4 mm, OK · R07: 18 mm ⚠)                          │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Table-first** (the list is the truth), sketch second. Each measurement has value, unit, method (laser / tape / from drawing / LiDAR), who, when, photo, room, and mapping status.
- **Checks**: diagonal closure for rectangular rooms, sum-of-segments vs overall, outliers.
- Phone layout in 5.2.

### 4.13 PDF underlay calibration

```
┌ ◫ PDF underlay · Projekt budowlany PZT_PAB  Page [ 7 / 24 ▾ ]  "Rzut parteru" ─────────────┐
│ Calibrate: ①Pick two points  ②Enter real distance  ③Check   │ Rotate ⟲ │ Crop ⬚ │ Layers ▾ │
├Pages 160──┬─────────────────────────────────────────────────────────────┬Calibration────┤
│ ▢ 5       │                                                             │ Method        │
│ ▢ 6       │      ●A━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━●B                 │ (●) Two points│
│ ■ 7 Rzut  │      ┃                                    ┃                 │ (○) Scale bar │
│ ▢ 8       │      ┃       (PDF page, zoomable,         ┃                 │ (○) Declared  │
│           │      ┃        magnifier loupe on          ┃                 │     1:[100]   │
│           │      ┃        point placement)            ┃                 │ A→B [ 9 450 ] │
│           │                                                             │  mm           │
│           │                                                             │ Scale ≈ 1:98.7│
│           │                                                             │ ⚠ Declared    │
│           │                                                             │ 1:100 differs │
│           │                                                             │ by 1.3 %      │
│           │                                                             │ Check: [Add   │
│           │                                                             │ 2nd pair]     │
│           │                                                             │ Residual 0.2 %│
│           │                                                             │ [Done]        │
├───────────┴─────────────────────────────────────────────────────────────┴───────────────┤
│ Tip: pick points on a long, dimensioned line. Hold Alt for 8× loupe.                     │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

- Two-point calibration with **8× loupe** that follows the cursor and snaps to PDF vector endpoints when present; a second pair verifies and reports residual error; option to set rotation by aligning a line to horizontal.
- One underlay component can hold several calibrated pages (each page = an output: "Underlay: Rzut parteru", "Underlay: Rzut piętra").
- Outputs carry provenance *from drawing (PDF p.7, scale 1:98.7)* to everything traced from them.

### 4.14 Room sheet with wall unfoldings

The room sheet is the "everything about R07" component: dimensions, surfaces, finishes summary, fixtures, services points, photos, issues. Its signature view is the **unfolding** (rozwinięcie ścian): walls laid out flat around the floor.

```
┌ ▤ Room sheet · R07 Łazienka   5.71 m² · h 2.85 · perimeter 9.97 m ─────────────────────────┐
│ View: [Overview] [●Unfold] [3D] [Photos] [Issues]    Show: ☑ dims ☑ openings ☑ services   │
├──────────────────────────────────────────────────────────────────────────┬Props─────────┤
│               ┌──────────── Ceiling (C) ────────────┐                    │ Face W12-in  │
│               │                                     │                    │ 2 680 × 2 850│
│   ┌──W13──────┼───────────── W12 (N) ───────────────┼───W14──────┐       │ Net 6.12 m²  │
│   │  1 905    │  ▢ niche     ⌀ WC   ⊏ washbasin      │  1 905     │       │ Openings: –  │
│   │           │                    ⁞ socket h1200    │   ▯ D03    │       │ Finish ◆     │
│   │           │                                     │            │       │  Calacatta   │
│   └───────────┼──────────── Floor (F) ──────────────┼────────────┘       │  60×120 →    │
│               │        2 680 × 2 130                │                    │  open Cladding│
│               └──────────── W15 (S) ────────────────┘                    │ Services: 3  │
│                                                                          │ ● measured   │
├──────────────────────────────────────────────────────────────────────────┴──────────────┤
│ Unfold: cross layout · Start wall [W12 ▾] · Direction clockwise                          │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Cross layout** (floor centred, walls folded out, ceiling above) or **strip layout** (walls in sequence, good for printing).
- Each face shows openings, fixtures, service points (from Lighting/Plumbing via connectors) and finish summary; clicking a face's finish deep-links to the Cladding editor with that face selected.
- Owns: room metadata (name, function, required finishes, notes, checklist). Consumes: geometry, measurements, finishes, fixtures, services.

### 4.15 Finishes & cladding (tiles) editor

```
┌ ▦ Cladding · Łazienka R07   Surfaces 7 · Tiles 2 types · 9.8 m² + 10 % waste ──────────────┐
│ Layout: ⊞Grid ⧈Brick ⫽Herringbone ◇Diagonal │ ⌖Start point │ ⇔Joint 2 mm │ ✂Cuts │ ▦Variant▾│
├Surfaces 220─┬─────────────────────────────────┬──────────────────────────┬Props 300──────┤
│▾ R07        │  UNFOLD (2D)                    │   3D                     │ Surface W12-in│
│  F floor  ● │ ┌─┬─┬─┬─┬─┬─┐  W12              │    (room 3D with tiles,  │ Product ◆     │
│  W12 ●      │ ├─┼─┼─┼─┼─┼─┤  2 cuts 112 mm ⚠  │     orbit, same          │  Calacatta 60×│
│  W13        │ ├─┼─┼─┼─┼─┼─┤                   │     selection)           │  120 matt     │
│  W14        │ └─┴─┴─┴─┴─┴─┘                   │                          │ Pattern grid  │
│  W15        │  tile centre line ⌖              │                          │ Orientation ▯ │
│  C ceiling  │                                 │                          │ Start: centre │
│─────────────│                                 │                          │  of niche ▾   │
│ PRODUCTS    │                                 │                          │ Joint 2 mm    │
│ ▧ Calacatta │                                 │                          │ Min cut 1/3 ✓ │
│ ▧ Mozaika   │                                 │                          │ Height 0–2 400│
├─────────────┴─────────────────────────────────┴──────────────────────────┴───────────────┤
│ Quantities: Calacatta 9.8 m² → 15 boxes · cuts 23 · min cut 112 mm ⚠ (< 200) │ → Costs     │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Surface list** (from the connected room) with finish state dots; drag a product from the Products list (Library input) onto a surface or onto the 2D/3D canvas.
- **Start point / alignment**: drag the tile grid origin; snap origin to axis of niche, washbasin, window centre, wall centre; nudge with arrows (1 mm, Shift 10 mm).
- **Cut analysis**: cut tiles tinted; cuts below the minimum (default 1/3 tile or 200 mm, configurable) flagged in warning colour and listed; "Optimise start point" button proposes offset minimising small cuts (shows before/after count).
- **Height bands**: tile up to 2 400, paint above — bands per surface with their own product.
- **Variants** inside the component (ribbon *Variant ▾*): A/B/C layouts that can be sent to a Decision board in one click.
- Outputs: Quantities (per product, m², boxes, cuts, adhesive/grout derived), Views (unfold + 3D), Cut list (for the tiler sheet).
- *Bathroom design* composite = this editor + Furniture & fixtures + Plumbing points in one ribbon, scoped to one room.

### 4.16 Furniture & fixtures editor

- Canvas: plan (current level, rooms from input) + 3D split. Left: **catalog browser** (Library input) with search, filters (category, supplier, price, dimensions), thumbnails; drag into plan or 3D.
- Placement: snaps to walls (back-to-wall), to other objects (edge-to-edge), to clearance zones; **clearance overlay** shows required free space (e.g. 600 mm in front of WC, door swing) in a hatched warning colour when violated.
- Properties: product, variant (colour/finish), position/rotation typable, mounting height, linked service points (needs water / drain / socket → creates *requests* that appear in Lighting/Plumbing as unresolved points).
- Outputs: Quantities (count, price), Views, Service requests.
- *Kitchen design* composite adds a **run editor**: select a wall, define a cabinet run, insert units from a modular system, worktop auto-generated, front elevation view; ceiling-height and clearance rules warn (cabinet 2 900 under 2 850 ceiling → red).

### 4.17 Lighting & electrical editor (and Plumbing, same pattern)

```
┌ ✦ Lighting & electrical · Parter ─────────────────────────────────────────────────────────┐
│ Insert: ◎Light ⊡Socket ⊟Switch ⌁Circuit │ Lux ☀ calc │ Show: ☑ furniture ☑ requests (5) │
├Circuits──────┬───────────────────────────────────────────────────────────┬Props─────────┤
│▾ L1 Oświetl. │     ◎───◎        ⊟a                                       │ Light #12    │
│   ◎ ×6  ⊟ ×3 │     │   │ ╲ ╲ (switching arcs, dashed)                    │ Product ◆    │
│▾ G2 Gniazda  │     ◎   ◎   ╲⊟a                                           │ Downlight 7W │
│   ⊡ ×8       │       ⊡⊡ h300                                             │ Circuit L1   │
│ ○ Requests 5 │   ? washing machine socket (request from Furniture)        │ Switch a     │
│              │                                                           │ Height ceil. │
├──────────────┴───────────────────────────────────────────────────────────┴──────────────┤
│ Circuit L1: 6 lights · 42 W │ Lux R07 avg 310 lx ✓ (target 200) │ ⚠ 2 requests open        │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

- Symbols per standard Polish electrical plan conventions; drag switch → light to create switching (dashed arcs); circuits list with load.
- **Requests** from Furniture appear as hollow "?" symbols; resolving one places a real socket/outlet.
- Simple lux estimate per room (not a lighting simulation) with target per room function.
- Plumbing & heating: same layout; symbols for supply/drain points, risers, underfloor heating zones (draw zone polygon, pipe spacing), radiators.

### 4.18 Site & garden editor

- **Site**: plot boundary from PDF underlay (trace) or from coordinates (table of vertices with lengths/bearings); setbacks (offset lines with legal distance labels); north; terrain from spot heights (survey) → contour preview; building placement (drag footprint from Building model; distances to boundaries live).
- **Garden**: zones (lawn, beds, paving, gravel, terrace) as hatched polygons with materials; paths with width; plants from a plant library (symbol with mature canopy radius, flowering month, sun need); **season slider** (Mar → Nov) for 3D appearance; **sun/shade** overlay by hour using workspace location; irrigation lines (optional).
- Outputs: Quantities (m² paving, plants count, soil m³), Views, Site (placement for model).

### 4.19 Schedule / quantities editor

Power BI table/matrix visual meets Revit schedule.

```
┌ ▤ Schedule · Pomieszczenia   Source: ⬡ Building model + ▦ Cladding ×3   ✓ ───────────────┐
│ Fields ▾ │ Group by: Level ▸ Room │ Filter: function ≠ technical │ Σ Totals ☑ │ ⇩ Excel/CSV │
├Fields 240─────┬──────────────────────────────────────────────────────────────────────────┤
│⌕             │ Level  │ Room │ Name      │ Area m² │ Perim. │ Floor fin.  │ Wall fin. m²  │
│▾ Room        │────────┼──────┼───────────┼─────────┼────────┼─────────────┼───────────────│
│  ☑ Number    │ Parter │ R05  │ Salon     │  31.40  │ 23.10  │ Dąb 3-lam.  │ –             │
│  ☑ Name      │        │ R07  │ Łazienka  │   5.71● │  9.97  │ Calacatta   │ 21.40         │
│  ☑ Area      │        │      │ Σ Parter  │  92.30  │        │             │               │
│  ☐ Volume    │ Piętro │ …    │           │         │        │             │               │
│▾ Finish      │────────┴──────┴───────────┴─────────┴────────┴─────────────┴───────────────│
│  ☑ Floor fin.│ Σ Total                      128.70                                       │
│ + Calculated │ (● = value contains assumed inputs, hover for chain)                      │
└──────────────┴──────────────────────────────────────────────────────────────────────────┘
```

- Field list (drag to columns like Power BI), group/sort/filter, totals, **calculated fields** with a small formula language (`=Area * 1.1`, units-aware), conditional formatting.
- Read-only cells for consumed values; double-click shows source and offers "Edit at source".
- Outputs: Quantities (typed table) for Costs and Sheets.

### 4.20 Costs / budget editor

```
┌ € Costs · Wykończenie   Budget 180 000 zł · Planned 164 320 zł · Committed 92 100 zł ───────┐
│ [Budget lines] [By room] [By supplier] [Timeline]   Price list ▾   VAT ▾   ⇩ Export          │
├──────────────────────────────────────────────────────────────────────────┬Props──────────┤
│ Line                     │ Source        │ Qty     │ Unit price │ Net    │ Status│ Line   │
│▾ Łazienka R07            │               │         │            │ 24 310 │       │ Calac. │
│   Płytki Calacatta 60×120│ ▦ Cladding R07│ 15 box ⚡│ 389 zł/box │  5 835 │ ●Quote│ Qty ⚡  │
│   Klej / fuga            │ ▦ derived     │ 9.8 m²  │  28 zł/m²  │    274 │ Plan  │ live   │
│   Robocizna płytkarz     │ manual        │ 21.4 m² │ 160 zł/m²  │  3 424 │ Quote │ Price  │
│   Umywalka + szafka      │ ▣ Furniture   │ 1 ⚡     │ 2 890 zł   │  2 890 │ Order │ source:│
│▸ Kuchnia                 │               │         │            │ 41 200 │       │ quote  │
│──────────────────────────┴───────────────┴─────────┴────────────┴────────┴───────┤ PDF ↗  │
│ Bar: ████████████████████░░░░░ 91 % of budget          Δ since last week +1 240 zł│        │
└──────────────────────────────────────────────────────────────────────────────────┴────────┘
```

- ⚡ = live quantity from a connector; manual lines allowed; price from Library price list, quote (attach PDF from Documents), or typed.
- Status per line: Plan → Quote → Order → Paid; committed vs planned totals; **"Why did this change?"** link on any delta opens the Changes panel filtered to the causal edit (e.g., "W12 moved").
- Views: by room, by supplier, timeline (payment schedule). Outputs: Costs (to Decision board for option price comparison, to Sheets).

### 4.21 Drawing sheet set editor

Revit sheets with Power BI report-page feel.

```
┌ ▭ Sheets · Wykonawca – łazienka   6 sheets · A3 · 📌 pinned to v14 sources ────────────────┐
│ Insert: ▣View ▤Schedule ⌗Dims ✎Text ⊞Legend ▭Title block │ ⇩ Export PDF │ ✓ Request approval│
├Sheets 180─┬──────────────────────────────────────────────────────────────┬Views 260──────┤
│ ■ 01 Rzut │ ┌──────────────────────── A3 ──────────────────────────────┐ │ ⌕            │
│ ▢ 02 Rozw.│ │ ┌────────────────────┐  ┌──────────────────────────────┐ │ │ ▣ Parter 1:50│
│ ▢ 03 Rozw.│ │ │ viewport: Parter   │  │ viewport: R07 unfold W12     │ │ │ ▦ R07 unfold │
│ ▢ 04 Cięc.│ │ │ crop R07, 1:20     │  │ 1:20                         │ │ │ ▦ R07 3D     │
│ ▢ 05 Elek.│ │ └────────────────────┘  └──────────────────────────────┘ │ │ ▤ Cut list   │
│ ▢ 06 Zest.│ │ ┌────────────────────────────┐  ┌──────────────────────┐ │ │ ✦ Electrical │
│ + Sheet   │ │ │ schedule: tiles & cuts     │  │ title block  my-house│ │ │ (drag onto   │
│           │ │ └────────────────────────────┘  │ R07 · rev C · date   │ │ │  sheet)      │
│           │ └──────────────────────────────────┴──────────────────────┘ │ │              │
├───────────┴──────────────────────────────────────────────────────────────┴───────────────┤
│ ⚠ Source changed since pin: Cladding v15 (2 cuts) [Review & update]  · Revision C → D      │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

- Drag views (outputs of other components) onto the sheet → viewport with scale, crop, visibility overrides.
- Defaults to **Pinned**: what the contractor got stays stable; updates create a new **revision** with a revision cloud on changed areas (auto diff) and a revision table entry.
- Export PDF (vector, A4/A3/A2, multiple sheets), share link, request approval (spouse/contractor).

### 4.22 Decision board editor

Arcol boards + Fabric "app" + decision log.

```
┌ ◇ Decision board · Płytki łazienka R07   Status: ● Waiting for Spouse ──────────────────────┐
│ Insert: ▦Option ▣View ◩Image ✎Note €Cost │ Compare: side-by-side │ ✓ Request decision     │
├────────────────────────────────────────────────────────────────────────────────────────────┤
│  QUESTION: Which tile and layout for R07 walls?          Due: 15 Dec · Decides: Spouse, Radek │
│  ┌──────────── A ────────────┐ ┌──────────── B ────────────┐ ┌──────────── C ───────────┐ │
│  │ ▒▒ 3D render R07 ▒▒▒▒▒▒▒▒ │ │ ▒▒ 3D render ▒▒▒▒▒▒▒▒▒▒▒ │ │ ▒▒ 3D render ▒▒▒▒▒▒▒▒▒ │ │
│  │ Calacatta 60×120 matt     │ │ Calacatta 60×120 polished │ │ Terrazzo 60×60          │ │
│  │ grid, vertical            │ │ grid, horizontal          │ │ grid                    │ │
│  │ 5 835 zł · cuts 23        │ │ 5 835 zł · cuts 31        │ │ 4 120 zł · cuts 18      │ │
│  │ 👍 Radek                   │ │                           │ │ 💬 2                    │ │
│  └───────────────────────────┘ └───────────────────────────┘ └─────────────────────────┘ │
│  Moodboard ▒▒ ▒▒ ▒▒   Notes: "Matt is safer on wet floor" — Radek                          │
│  DECISION LOG: –                                                                            │
└────────────────────────────────────────────────────────────────────────────────────────────┘
```

- Options are **live references** to component variants (Cladding variant A/B/C), so renders, costs and cut counts update.
- **Decide** → selected option's output becomes the *Selections* output; consumers connected to it (Cladding, Costs) switch to the chosen variant automatically (with impact preview). Decision recorded in the log with who/when/comment; reversible ("Reopen decision").
- Shared via reviewer link; phone view in 5.5.

### 4.23 Render editor

- Inputs: Building model (or room), Furniture, Cladding, Lighting, Site/Garden, saved views.
- Canvas: viewport with camera; right pane: Camera (lens 16–50 mm, height 1.6 m eye level, two-point perspective correction), Light (sun from location/date, interior lights from Lighting component with on/off groups), Style (photoreal / white model / sketch / AI-styled with prompt), Resolution, Variant to render (main/A/B/C).
- **Queue**: renders run in the background; list of jobs with thumbnails; compare two renders with a swipe slider. Outputs: Images/Views for boards and sheets.

### 4.24 Section / elevation, Documents, Photos (brief)

- **Section/elevation**: draw a cut line on any plan (or pick a saved model view); editor shows the cut with poché, levels, dimensions and annotations; owns only the cut definition and annotations.
- **Documents**: file grid/list with preview pane, tags, version stack per file, "Use as…" (→ Underlay, → Library price list, → Costs quote).
- **Photos & scans**: gallery with map/plan pins (where taken), annotation tool (arrows, text, measurement overlay), linking a photo to elements.

### 4.25 Library (products & materials)

```
┌ ◈ Library   [Products] [Materials] [Assemblies] [Symbols] [Templates]   [+ Add ▾] [⇪ Import]┐
├Filters 220────┬──────────────────────────────────────────────────────┬Detail 360──────────┤
│ Category      │ ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐           │ ▧ Calacatta 60×120  │
│ ☑ Tiles       │ │ ▧▧▧▧ │ │ ▧▧▧▧ │ │ ▧▧▧▧ │ │ ▧▧▧▧ │ │ ▧▧▧▧ │           │ Supplier: …         │
│ ☐ Sanitary    │ │Calac.│ │Terraz│ │Mozaik│ │Beton │ │Dąb   │           │ Size 600×1200×9     │
│ Size          │ └──────┘ └──────┘ └──────┘ └──────┘ └──────┘           │ Finish matt R10     │
│ Supplier      │                                                         │ Box 1.44 m² / 2 pcs │
│ Price ▭──●──▭ │                                                         │ Price 389 zł/box    │
│ Used in WS ☐  │                                                         │  (list 2026-10)     │
│               │                                                         │ Texture ▒ (PBR)     │
│               │                                                         │ USED IN             │
│               │                                                         │ ▦ Cladding R07 (A,B)│
│               │                                                         │ € Costs (1 line)    │
└───────────────┴─────────────────────────────────────────────────────────┴────────────────────┘
```

- Tenant-wide, reusable across workspaces. Product = dimensions, packaging, price(s) with date and source, texture/material for 3D, 3D model or parametric box, documents (datasheet), tags.
- **Used in** = downstream lineage of a product: changing a price shows impact on every Costs component.
- Import: CSV/Excel price list mapping wizard; product page URL → AI-assisted extraction into a draft product for review.

### 4.26 AI assistant pane

```
┌ ✦ Assistant   context: Cladding · R07 (selection: W12) ─── ✕ ┐
│ ┌──────────────────────────────────────────────────────────┐ │
│ │ You: Minimise small cuts on W12 and W14, keep niche       │ │
│ │ centred.                                                  │ │
│ │ Assistant: Proposal ready (shift grid 37 mm left,          │ │
│ │ start row at 600 mm).                                     │ │
│ │ ┌ Proposed change ─────────────────────────────────────┐  │ │
│ │ │ Cladding R07: start point −37 mm                      │  │ │
│ │ │ Cuts < 200 mm: 4 → 0 · tiles −1 box · −389 zł         │  │ │
│ │ │ Impact: Costs (Live), Sheets (Pinned)                 │  │ │
│ │ │ [Preview on canvas] [Apply] [Apply as variant] [✕]    │  │ │
│ │ └──────────────────────────────────────────────────────┘  │ │
│ └──────────────────────────────────────────────────────────┘ │
│ Suggestions: "Check ceiling vs cabinets" "Create tiler sheet"│
│ [ Ask or describe a change…                         ] [➤]    │
│ ◌ Running: "Trace PDF page 7 into walls" 60 %  [View] [Stop] │
└──────────────────────────────────────────────────────────────┘
```

- Context chip shows component + selection; user can add components as context (@-mention: `@Costs`).
- Every action is a **Proposed change card** with a diff and impact preview; Preview on canvas renders it as a ghost overlay (green additions, red removals). Apply goes through the same commit and impact pipeline as a manual edit; it's attributed "via Assistant" in Changes.
- Long jobs (trace PDF to walls, furnish a room, build a cost estimate) run in the background with progress; the user keeps editing (Rayon pattern). Conflicting edits during a job → the job rebases or reports conflict.
- Also available as a standalone component type for saved threads ("Asystent · planowanie ogrodu").

### 4.27 Changes / versions panel

```
┌ Changes ─────────────────────────── ✕ ┐
│ [This component] [Workspace]  ⌕       │
│ TODAY                                  │
│ ● 14:20 Radek  W12 moved +53 mm        │
│   ↳ propagated to 4 components  ▸      │
│ ● 14:02 Assistant (by Radek)           │
│   start point −37 mm  ▸                │
│ ◆ 13:30 Version "Before tiler visit"   │
│ YESTERDAY                              │
│ ● 18:11 Spouse  decided option A  ▸       │
│ ───────────────────────────────────    │
│ [Name this version] [Compare…]         │
└───────────────────────────────────────┘
```

- Entries grouped by day; each expandable to element-level diff ("W12.length 2 627 → 2 680") and the propagation tree.
- Hover an entry → canvas shows the before state as a ghost; click **Restore** (creates a new change; history is append-only) or **Open at this version** (read-only, `?at=`).
- **Compare**: pick two versions or variants → split view with diff highlighting (added green, removed red, changed amber outline) and a change list.

---

## 5. Core user flows

Each flow lists steps, the screen, and the key UI moment. "→" means a click/tap.

### 5.1 Start a new house from a PDF (desktop)

1. Home → **Start from: PDF of an existing house**. Dialog: workspace name "Dom Przykładowy", address (for sun/north), drop the PDF.
2. Template creates and wires: Documents (with PDF) → PDF underlay → Floor plan · Parter → Building model → Room sheets (empty, will appear per room) → Schedule. The **Connections canvas opens** with these nodes laid out, a toast: "6 components created and connected. Next: calibrate the underlay."
3. Underlay node shows ring port "needs calibration" → open. Choose page 7, pick A/B on a dimensioned 9 450 mm line with loupe, enter 9450, add a check pair, residual 0.2 % → Done.
4. Status bar of underlay: "✓ Output ready — Floor plan · Parter updated". Open floor plan (tab).
5. Floor plan shows underlay at 40 %. Either trace walls with the Wall tool (snapping to PDF vectors) or click **Assistant → "Trace walls from underlay"**; continue working while the job runs; review proposal ghost; Apply.
6. Rooms tool: click inside each enclosed area → R01…R11 named from PDF labels (AI-suggested, editable).
7. Open Building model tab → 3D appears from the level; set level height 2 850; add gable roof.
8. Room sheets auto-populate (one per room via the Rooms output; user chooses "Create room sheets for all rooms" in a single confirm).
Key moment: the user never chose a stage; the canvas showed what exists and what needs input.

### 5.2 Capture site measurements on the phone

1. Phone → bottom nav **Capture ⊕** → Measure. Choose workspace (last used preselected) and Survey component (or "New survey · Parter").
2. Pick room R07 from list (or "unknown room"). Screen shows the room's plan outline (if a plan exists) with walls as tappable segments, else a blank sketch with "Draw rough shape".
3. Tap wall W12 segment → bottom sheet "Measure W12 length". Options: **Laser** (if Bosch/Stabila/Mileseey paired, the value arrives automatically with a haptic tick), **Type** (big numeric keypad, mm), **Photo** (attach).
4. Value appears on the segment: 2 680 ● measured. If it differs from the plan by > tolerance: amber Δ +53 with "Will be reviewed on desktop" (no plan edits from the field by default).
5. Swipe to next wall (the app suggests a clockwise order); ceiling height; diagonals (app prompts "Measure diagonal to verify squareness").
6. Offline in the basement: banner "Offline — 14 measurements saved on this phone". Sync on reconnect, with result toast.
7. Desktop later: Floor plan shows "8 new measurements from Survey · Parter" in the status bar → opens mapping.

### 5.3 Connect a survey to a floor plan (desktop)

1. Workspace → Connections. Drag from Survey · Parter's *Measurements* output to Floor plan · Parter's node body → port picker → "Measurements (dimensions)" → Connect.
2. Mapping dialog opens automatically (first connection of this type). Auto-match: 38 matched (High), 8 unmatched.
3. Rows exceeding tolerance are amber. Choose rule: **Source wins**. For L22 → "Pick in plan" → click wall W19 → return.
4. Preview line: "3 walls move, R07 5.62 → 5.71 m², affects 4 components" → Show → impact table.
5. Apply mapping. Floor plan walls adjust; provenance dots turn from *from drawing* to *measured*; dependents propagate (Live) — the Sheets node goes ⚠ Needs update (Pinned).

### 5.4 Change a wall and review impact

1. Floor plan · Parter, select W12, type new position via driving dimension: click the 1 905 dimension → type 1 850 ⏎ → choose "◀ fixed ▶ moves".
2. Because Sheets (Pinned) and an approved Cladding exist downstream, the impact preview modal appears: Model, Room sheet, Cladding (tiles −0.3 m², cut count +2), Costs (−210 zł), Sheets out of date.
3. Options: Apply · Save as new variant · Cancel. User picks **Save as new variant** → name "Wariant B – węższa łazienka". Variant pill switches to warning colour "⑂ Wariant B".
4. The change exists only in Wariant B; main remains untouched. The user continues to explore on the branch (5.11 merges it).

### 5.5 Design bathroom tiling with variants and let the spouse approve on the phone

1. Desktop: Create → **Template: Bathroom fit-out** with room R07 → creates Room sheet R07 (if missing), Cladding R07, Furniture R07, Plumbing points R07, Decision board, wired.
2. Cladding: drag Calacatta 60×120 onto walls; set start point to niche centre; "Optimise start point" → cuts < 200 mm 4 → 0.
3. Ribbon **Variant ▾ → Duplicate as B**: polished, horizontal. **C**: terrazzo 60×60.
4. **Send variants to Decision board** → board gets three options with auto-renders (Render jobs queued) and live costs.
5. Board → **Request decision** → choose Spouse → she gets a push/email with link `#/s/{token}`.
6. Phone (Spouse): board opens as a swipeable card stack: option A full-width render, price, cuts; pinch to zoom; tap "Open 3D" for an orbitable room; swipe for B, C; **Compare** shows two side by side with a split slider.
7. She taps **Choose A**, adds comment "Matt is safer". Confirmation sheet: "This will set Cladding R07 to variant A and update Costs (−0 zł). [Choose A]".
8. Desktop: notification "Spouse chose A". Board shows decision log; Cladding's active variant = A (the Selections connector); B and C kept as archived variants.

### 5.6 Produce a contractor PDF

1. Workspace → New component → Drawing sheet set "Wykonawca – łazienka" (inputs: none yet).
2. Sheet 01: drag *Parter 1:50* view from Views pane; crop to R07; scale 1:20. Sheet 02–03: drag *R07 unfold W12/W13…* views. Sheet 04: drag *Cut list* schedule. Sheet 05: Electrical R07 view.
3. Title block auto-fills workspace, room, revision A, date.
4. Pre-flight check runs on Export: "⚠ 2 values on these sheets are *assumed* (ceiling height R07). Tilers may cut wrong. [Show] [Export anyway]". User measures ceiling (5.2), returns, check passes.
5. **Export PDF** → A3 vector PDF, file stored in Documents; **Share** → link for contractor (view-only, comment allowed).
6. Sheets are now **Pinned** to the current source versions (revision A).

### 5.7 Compute costs

1. Create → Costs "Wykończenie" with inputs suggested: all unused Quantities outputs (Cladding R07, Furniture R07, Schedule, Garden). User keeps 4, removes Garden.
2. Lines auto-created per product/quantity with ⚡ live quantities and prices from Library price lists; missing prices shown as "– zł ⚠ no price".
3. User adds manual lines (labour per m² referencing a quantity: `= Cladding R07.walls_m2 * 160`), sets budget 180 000 zł.
4. Attach supplier quote PDF to tile line (from Documents) → status Quote.
5. Next week a wall moves; Costs shows "Δ +318 zł since last week · Why?" → Changes panel shows causal chain W12 → R07 area → tiles.

### 5.8 Branch a variant and merge

1. Variant switcher → **New variant from main** "Poddasze otwarte". Pill turns warning-coloured.
2. Edit Floor plan · Poddasze (remove two walls), Furniture, Lighting. Header shows "⑂ Poddasze otwarte · 7 changes ahead of main, main has 2 new changes".
3. Variants tab → **Compare with main**: split 3D views with diff colouring, change list grouped by component, cost delta.
4. Decide (optionally via Decision board) → **Merge into main** → merge dialog: per component, "take variant / keep main"; conflicts (both changed W40) shown with both values and a mini plan; resolve.
5. Impact preview for main → Apply → main updated, variant marked merged (kept read-only for history).

### 5.9 Furnish a room from the Library and resolve services

1. Furniture R07 → Library pane: filter Sanitary → drag WC onto wall W12 → snaps back-to-wall, clearance zone shown; typed offset 450 from corner.
2. Washbasin: props show "needs water + drain" → creates 2 requests.
3. Plumbing R07 (tab) shows 2 hollow request symbols → click → "Place supply point" at suggested height → resolved.
4. Room sheet unfold W12 now shows WC, basin, and service points with heights — ready for the plumber sheet.

### 5.10 Plan lighting and sockets

1. Lighting · Parter → Insert Light (downlight from Library) → click in R07 ×2; Insert Switch near door D03; drag switch to lights → circuit L1 created.
2. Lux check shows R07 average 310 lx ✓.
3. Furniture's washing machine request appears in R06 → resolve with socket h 1 100.
4. Electrical view goes to Sheets; quantities (lights, sockets, cable estimate) feed Costs.

### 5.11 Lay out the plot and garden

1. Site: Underlay page 2 (PZT) calibrated → trace plot boundary; bearings table auto-filled; set north.
2. Drag building footprint from Building model → distances to boundaries live (4.0 m minimum setback lines in warning colour if violated).
3. Garden: draw terrace (paving), lawn, beds; place 12 plants from plant library; season slider to see October; sun overlay at 17:00 in July shows terrace in shade.
4. Quantities → Costs (garden lines); Render a terrace view at sunset.

### 5.12 Recover from a broken connection

1. User deletes Survey · Piętro by accident. Toast "Survey · Piętro deleted · Undo" (10 s).
2. Missed it. Floor plan · Piętro shows status ✕ "Input missing: Measurements" (danger tokens) — but keeps last known values (never empties geometry).
3. Workspace list footer: "1 broken connection". Canvas shows red wire stub.
4. Settings → Recycle bin → Restore → wire reconnects automatically (connector kept in soft-deleted state for 30 days).

### 5.13 Ask the assistant for a check before ordering

1. Costs → Assistant: "Is anything risky before I order tiles?"
2. Assistant runs checks across connected components: assumed values on cut list (ceiling R07), cabinet height vs ceiling in Kitchen, 1 price older than 60 days.
3. Returns a checklist with deep links; each item has a fix proposal (e.g. "Create measurement task for H03 on phone" → appears in the phone's Capture as a to-do).

### 5.14 Review and comment on the phone as a contractor

1. Contractor opens shared sheet link (no account): PDF-like viewer with pinch zoom.
2. Long-press on a location → comment "Pion kanalizacji koliduje z wnęką?" with photo.
3. Comment appears pinned to the same spot in Sheets and in the Room sheet unfold (comments live on elements, not on pixels).

---

## 6. Interaction patterns

### 6.1 Selection

- Click selects; Shift-click adds/toggles; Ctrl/Cmd-click toggles without changing the anchor; drag left-to-right = **window** (fully inside), right-to-left = **crossing** (touches) — AutoCAD/Revit convention, with different marquee styles (solid vs dashed).
- `Tab` cycles overlapping candidates under the cursor (Revit); the candidate is pre-highlighted with a 1 px accent outline before click.
- Double-click enters a group / edits a wall's profile / opens a component from a canvas node.
- Selection is shared across 2D, 3D, tree, tables and props, and is in the URL (`&sel=`), so "send this link" means "look at this wall".
- Selection filter (ribbon dropdown and status bar): Walls / Openings / Rooms / Furniture / Annotations.
- Esc: cancel current tool → second Esc clears selection.
- Selected style: 2 px accent `#1E4E8C` outline + accent-tint fill at 30 %; hover: 1 px accent outline; locked: muted with lock glyph.

### 6.2 Snapping and inference

- Snaps: endpoint, midpoint, intersection, perpendicular, parallel, extension (dotted guide), centre, nearest-on-edge, grid, PDF vector, tile joint. Each snap shows a distinct glyph (□ endpoint, △ midpoint, ✕ intersection, ⊥ perpendicular) + text label at 11 px.
- Inference guides like SketchUp: coloured axis lines (red X, green Y, blue Z in 3D; in 2D accent dotted lines) when aligned to a previous point.
- Toggle all snaps `F3`; per-snap toggles in status bar dropdown; hold `Alt` to suppress snapping temporarily.
- Grid: 10 mm minor / 100 mm major at plan scale; adaptive to zoom.

### 6.3 Dimension typing

- During any drawing/move/rotate gesture, typing digits opens a floating **value box** beside the cursor (not in a far corner): `2680` ⏎. Supports units (`268cm`, `2.68m`, `8'6"` disabled by default), arithmetic (`2680-12`), and multiple fields with `Tab` (length, angle).
- After the gesture, the last value remains editable until another action (SketchUp behaviour): type a new number ⏎ to correct.
- Every dimension on canvas is clickable to edit (driving dimension); arrows choose which end moves.
- Properties pane numbers accept expressions and show units; scrubbing (drag label left/right) changes values in steps (1 mm, Shift 10 mm).

### 6.4 Multi-select and bulk edit

- Properties pane shows common properties; differing values display "— mixed —"; editing applies to all.
- Bulk actions in ribbon and context menu: Align, Distribute, Match properties (eyedropper: pick source → apply to many), Copy finish, Change type.
- Tables (schedules, survey, costs) support row multi-select, fill-down, paste from Excel.

### 6.5 Keyboard shortcuts (default scheme)

| Global | | Editor | |
|---|---|---|---|
| Ctrl K | command palette | V | select |
| Ctrl Z / Ctrl Shift Z | undo / redo | W | wall |
| Ctrl S | name a version (autosave is continuous) | D | door / opening |
| Ctrl Shift E | Object Explorer | R | room |
| Ctrl . | toggle right pane | M / C / Ro | move / copy / rotate |
| Ctrl , | toggle left pane | T | tape measure |
| F | focus mode | Dim: Ctrl D | dimension |
| ? | shortcut sheet | 1 / 2 / 3 | 2D / 3D / split |
| Alt 1…9 | switch tab | Z then F | zoom to fit; Z S selection |
| Ctrl Shift V | variant switcher | Space-drag | pan |
| Ctrl J | assistant | Arrows / Shift+Arrows | nudge 1 / 10 mm |
| Ctrl Shift I | Inputs & outputs | Delete | delete (undoable) |

Users can switch to a *SketchUp-like* or *AutoCAD-like* scheme in settings; shortcuts are shown in tooltips and the command palette.

### 6.6 Touch gestures

| Gesture | Action |
|---|---|
| Tap | select |
| Double-tap | zoom to element / enter |
| Long-press | context menu (radial on canvas, sheet on lists) |
| One-finger drag on empty | pan (2D); orbit (3D) |
| Two-finger drag | pan (3D) |
| Pinch | zoom |
| Two-finger rotate | rotate plan view (with snap to north / 0°) |
| Drag on selected | move (with magnifier loupe above the finger to avoid occlusion) |
| Three-finger swipe left/right | undo / redo (plus visible ↶ ↷ buttons — gestures are never the only way) |
| Pull up bottom sheet | properties |
| Edge swipe from left | back |

Precision on touch: drawing uses an **offset cursor** (crosshair 48 px above the finger) and the loupe; numeric entry via keypad is preferred over dragging.

### 6.7 Undo / redo

- Per-workspace undo stack in the session, covering edits across components including propagations (undoing "W12 moved" also reverts its propagated effects in one step).
- Undo is shown as a toast for destructive actions ("Deleted 3 walls · Undo").
- Across sessions: Changes panel restore (append-only).
- Undo is local to the user in multiplayer: you undo your own edits only.

### 6.8 Drag-to-connect

Specified in 4.7. Additional rules: autoscroll at canvas edges; while dragging, a tooltip shows "Measurements → ?"; on hover over a compatible port it shows "→ Floor plan · Parter: Measurements (dimensions)"; incompatible drop shows a shake + message "Floor plan doesn't accept Products. Did you mean Furniture?" with a one-click create.

### 6.9 Empty states

Every empty state = one sentence of what this is + one primary action + optional secondary. No illustrations larger than 120 px.

- Workspace with no components: "This workspace is empty. Start from a PDF, measure on site, or add any component." [Start from PDF] [New component]
- Editor with missing input: canvas shows a dashed placeholder region "No rooms connected. [Connect a building model] or [draw a free surface]" — the editor stays usable.
- Connections canvas empty: ghost node "Drag a component here from Object Explorer or double-click to add."
- Decision board with no options: "Add options from component variants or images."

### 6.10 Errors

- **Inline first**: invalid value in a field → field border warning/danger, message under it ("Thickness must be 50–600 mm"), previous value kept.
- **Geometry errors** (self-intersecting room, unjoined walls) → amber markers on canvas + Analyze tab list; never block saving.
- **Connector errors** → node status ✕ and red wire; component keeps last good data ("showing data from 14:20").
- **System errors** → non-modal banner under the header with retry; full-page error only if the workspace cannot load at all, with "Open last offline copy".
- Copy style: what happened, why, what to do. No codes in main text (details expander).

### 6.11 Loading

- Shell renders instantly (cached); component editors stream: chrome first, then tree, then canvas.
- Skeletons for tables/cards (line colour bars), never spinners in the middle of empty pages; spinners only inline (≤ 16 px) for actions.
- 3D: progressive — boxes first, then materials, then textures; a thin progress line under the header.
- Long jobs (render, AI, PDF trace) are background jobs in notifications with progress.

### 6.12 Offline

- The app is a PWA; each opened workspace is cached locally (IndexedDB) including library items used by it.
- Offline edits queue with per-change timestamps; header shows "Offline — 14 changes queued".
- On reconnect, changes replay; conflicts with others' edits are resolved per element (last-writer-wins for simple properties; for geometry conflicts a conflict entry appears in Changes with both versions and a "choose" action).
- Phone survey capture is designed offline-first (basements, plots without signal).

### 6.13 Multiplayer and comments

- Live cursors with name chips (Figma) in canvas editors and the connections canvas; element locks are soft (others see "Spouse is editing R07" outline in her colour).
- Comments pinned to elements (wall, tile surface, product, sheet viewport) visible across all components showing that element; resolve = hide with check (Arcol).

---

## 7. Design system extension

### 7.1 Tokens (zohelo template + extensions)

```
Colour — base (given)
--canvas        #F6F7F9    app background, editor canvas surroundings
--surface       #FFFFFF    cards, panes, dialogs, nodes
--line          #E3E6EA    borders, dividers, table rules
--line-strong   #D5D9DF    input borders, pane separators, focus-adjacent
--ink           #111827    primary text, icons
--ink-2         #374151    secondary text, ribbon labels
--ink-3         #4B5563    tertiary text, inactive icons
--muted         #6B7280    placeholders, metadata (≥ 4.5:1 on white: 4.83:1 ✓)
--accent        #1E4E8C    primary buttons, selection, links, focus ring
--accent-strong #163A69    hover/pressed primary, downstream highlight
--accent-tint   #EEF3FA    selected rows, active tab bg, hover on nav
--success-bg    #ECF7F1  --success-fg #1B5E3F
--warning-bg    #FDF6E7  --warning-fg #7A4E00

Extensions (proposed, matching template style)
--danger-bg     #FDEEEE  --danger-fg  #9B1C1C
--info-bg       #EEF3FA  --info-fg    #163A69   (reuse accent family)
--focus-ring    0 0 0 2px #FFFFFF, 0 0 0 4px #1E4E8C   (double ring, visible on any bg)
--overlay       rgba(17,24,39,.40)  modal scrim
--canvas-grid-minor #EDEFF2   --canvas-grid-major #E3E6EA
--sel-fill      rgba(30,78,140,.12)

Typography
Inter Tight  — display/headings: 24/32 page title (600), 18/24 section (600), 15/20 card title (600)
Inter        — UI: 14/20 body (400), 13/18 dense tables & props (400), 12/16 labels (500),
               11/14 rail labels & ribbon group labels (500, ink-3)
Tabular numbers (font-feature-settings: "tnum") everywhere numbers align: props, tables, costs, dims.

Shape & spacing
radius-card 10 (no shadow) · radius-control 6 · radius-pill 999
control height 36 (desktop) / 44 (touch) · spacing scale 4-8-12-16-24-32-48
Elevation: none for cards; dialogs and popovers use 1 px --line-strong border + shadow
  0 8px 24px rgba(17,24,39,.12) (the only shadow, needed to separate floating layers from canvas)
```

### 7.2 Component inventory (with states)

States for every interactive component: default, hover, pressed, focus-visible, selected/active, disabled, loading, error (where applicable). Disabled = `--muted` text on `--canvas` fill, no opacity tricks (contrast stays ≥ 3:1 for boundaries).

| Component | Spec |
|---|---|
| **Button – primary** | accent bg, white text 14/500, h36/44, r6, px 14; hover accent-strong; focus ring; loading = inline 14 px spinner replaces icon, label stays |
| **Button – secondary** | white bg, 1 px line-strong, ink text; hover canvas bg |
| **Button – ghost / icon** | transparent, ink-2 icon 20 px, 36×36 hit (44×44 touch); tooltip mandatory |
| **Split button** | primary/secondary + chevron segment separated by 1 px |
| **Ribbon** | 88 px; groups separated by 1 px line; large buttons (32 px icon + label below) and small buttons (16 px icon + label right, 3 per column); group label 11/14 ink-3 centred at bottom; simplified mode 40 px single row with overflow ⋯ |
| **Ribbon tab** | 13/500 ink-2; active = ink, 2 px accent underline |
| **Text input** | h36, r6, 1 px line-strong, focus accent border + ring; units suffix in muted; expression support; error border danger-fg + message 12 px |
| **Numeric/dimension input** | right-aligned tnum, unit suffix, scrub handle on label, provenance glyph at left (● measured success-fg, ◐ from drawing accent, ○ assumed warning-fg, ⨍ computed ink-3) |
| **Select / combobox** | as input + chevron; searchable when > 7 options |
| **Pill / chip** | r999, h24 (h32 touch), 12/500; variants: neutral (canvas bg, ink-2), accent (accent-tint, accent-strong), success, warning, danger; removable chip with ✕ |
| **Status pill** | Up to date (success), Needs update (warning, ⚠), Updating (accent-tint + spinner), Conflict/Broken (danger), Draft (neutral), Pinned (neutral + 📌 glyph) |
| **Tabs (page)** | 14/500, underline active, used in workspace header and right pane |
| **Open-component tab** | h36, type icon 16 + name 13 + close; active: surface bg with top 2 px accent; inactive: canvas bg; workspace number badge |
| **Pane** | surface, 1 px line separator, header 40 px (title 13/600 + actions), resizable 4 px grip (visible on hover), collapsible to 32 px strip with vertical label |
| **Tree** | rows h28 (h44 touch), indent 16, chevron, icon, label, trailing eye/lock/provenance; selected accent-tint row + accent text; keyboard: arrows, Home/End, `*` expand all, type-ahead |
| **Table** | header 12/600 ink-2 on canvas, rows h36 (dense h28), 1 px line rules, hover canvas, selected accent-tint; sticky header & first column; numeric right-aligned |
| **Inspector row** | label column 112 px 12/500 ink-2, value column flexible; section headers collapsible 12/600 uppercase ink-3; "mixed" state; source chip "from ⬡ Model ↗" for consumed values (read-only look: no border, canvas bg, edit-at-source icon on hover) |
| **Card** | surface, 1 px line, r10, no shadow, p16; hover line-strong; selected 2 px accent |
| **Canvas node** | card variant: 200 px, r10, 4 px category stripe left, header 13/600, status line 12, ports 12 px glyphs on edges at 24 px spacing; selected 2 px accent; dimmed 30 % in lineage focus; ghost (external) dashed line-strong |
| **Port** | 12 px (16 px on drag-hover, 24 px hit area / 44 touch); shape per data type; fill states: hollow (open), filled (connected), ring (required missing), ✕ (error) |
| **Wire** | 2 px (3 px hover/selected), bezier, data-type colour; dashed manual; pin glyph mid-wire for pinned; animated dot when propagating (disabled with reduced motion → static "updating" label) |
| **Dialog** | surface, r10, border + shadow, widths 480/720/960, header 18/600, footer right-aligned actions (primary rightmost), Esc closes, focus trap |
| **Side sheet** | 640 px right, same chrome as dialog, used for mapping, filters |
| **Bottom sheet (phone)** | detents 96 / 50 % / 92 %, grabber 32×4 line-strong, r10 top corners |
| **Toast** | ink bg, white text, r6, bottom-centre, 6 s (10 s with Undo), max 2 stacked |
| **Banner** | full-width under header, tokenised bg (info/warning/danger/success), icon + text + action |
| **Value box (canvas)** | floating 120×32 input near cursor, accent border, tnum |
| **Impact table** | table variant with component icon, change text, mode pill |
| **Comment bubble** | 24 px circle avatar on canvas, accent ring when unresolved |
| **Command palette** | 640 px centred, input 44 px, grouped results, kbd hints |
| **Swipe card (phone)** | full-width option card with render, title, price, actions |

### 7.3 Iconography per component type

Line icons, 1.5 px stroke at 20 px (16 px in dense contexts), rounded joins, drawn on a 24 grid; existing path data in `catalog.ts` is the starting point. Each type also has a **category stripe colour** (7.4) so icons stay monochrome (ink-2) in tables and coloured only on nodes and Create cards.

| Type | Icon idea |
|---|---|
| Documents | page with folded corner and lines |
| Survey | tape measure / diagonal ruler |
| PDF underlay | page with grid and scale bar |
| Photos & scans | camera with corner brackets |
| Floor plan | square with interior partition lines |
| Building model | isometric cube/house |
| Section / elevation | house outline with horizontal cut line |
| Room sheet | square with inner square (room in room) |
| Cladding | 2×2 tile grid |
| Furniture & fixtures | sofa / chair silhouette |
| Kitchen | cabinet run with hob circles |
| Bathroom | bathtub / basin |
| Lighting & electrical | bulb with spark |
| Plumbing & heating | pipe elbow with drop |
| Site | plot polygon with north arrow |
| Garden | sprout/leaf pair |
| Schedule | table grid |
| Costs | coin / zł-like currency stroke |
| Drawing sheets | sheet with title block band |
| Decision board | three option cards, one ticked |
| Render | camera aperture / sparkle frame |
| Assistant | four-point sparkle ✦ |

### 7.4 Category colours (component categories)

Muted, distinct hues used as **4 px stripes, 16 px icon tints and 8 px dots** — never as text colour on white below 4.5:1 or as large fills. Each has a tint (bg) and strong (fg) pair for pills.

| Category | Stripe / fg (≥ 4.5:1 on white) | Tint bg |
|---|---|---|
| Sources | #475569 slate | #F1F5F9 |
| Building | #1E4E8C accent | #EEF3FA |
| Interiors | #0F766E teal | #EAF6F4 |
| Services | #6D28D9 violet | #F3EEFC |
| Site | #15803D green | #ECF7F1 |
| Quantities & money | #B45309 amber | #FDF6E7 |
| Deliverables | #BE185D rose | #FCEEF4 |
| Assistant | #163A69 accent-strong | #EEF3FA |

Connector data-type colours are defined in 2.4; they share hue families with the producing category on purpose (quantities amber, products violet), so a wire "looks like" where it comes from. Every colour use pairs with a shape (port glyph) or text label.

### 7.5 Motion

- Durations: 120 ms (hover, press), 200 ms (panes, sheets), 300 ms (canvas fit/zoom), easing standard `cubic-bezier(.2,0,0,1)`.
- Propagation feedback: wire dot travel ≤ 600 ms; dependent node status cross-fades.
- `prefers-reduced-motion`: no travelling dots, no camera tweens (jump cuts), skeleton shimmer off.

### 7.6 Accessibility (WCAG 2.2 AA)

- **Contrast**: all text ≥ 4.5:1 (ink, ink-2, ink-3, muted pass on surface and canvas; muted #6B7280 on canvas #F6F7F9 ≈ 4.5:1 — use only ≥ 12 px and never for essential info on canvas bg; prefer ink-3). Status fg/bg pairs given meet 4.5:1. Non-text UI (borders of inputs, ports, focus) ≥ 3:1 — `line` #E3E6EA is decorative only; input borders use line-strong plus focus ring; port outlines use ink-3.
- **Not colour alone (1.4.1)**: status = icon + text; wires = colour + glyph + label; cut warnings = tint + hatch pattern.
- **Focus visible & not obscured (2.4.7, 2.4.11)**: double focus ring; sticky ribbon/panes must not cover the focused element (scroll into view with offset).
- **Target size (2.5.8)**: ≥ 24×24 CSS px everywhere (ports have 24 px invisible hit areas), 44×44 in touch mode.
- **Dragging movements (2.5.7)**: every drag has a non-drag alternative: connect via port picker menu ("Connect output to…"), move via typed coordinates or arrow nudges, reorder via menu "Move up/down", wire re-target via connector pane dropdowns.
- **Keyboard**: full canvas operability: Tab enters canvas, arrows move between nodes (spatial nav, plus DFS order like Fabric lineage), Enter opens, `C` starts a connection from the focused port, arrows choose target, Enter confirms. In drawing editors, the value box and commands make keyboard drawing possible (W, type 2680, Tab, 90, Enter).
- **Screen readers**: canvas nodes are an ARIA tree/grid with relationships announced ("Floor plan Parter, 2 inputs: Measurements from Survey Parter, Underlay from PDF; 3 outputs; status up to date"). Plan elements have a parallel accessible list (tree pane) with all properties; live regions announce propagation results ("3 components updated").
- **Consistent help (3.2.6)**: Help in the same place (rail bottom) on all pages.
- **Redundant entry (3.3.7)**: dialogs pre-fill previously entered values (address, units, last workspace).
- **Accessible authentication (3.3.8)**: passkeys / magic link, no cognitive puzzles; reviewer links need no login.
- **Reflow & zoom**: shell works at 400 % zoom by collapsing into tablet/phone layout; text spacing overrides don't clip.
- **ADHD-friendly calm** (also good for everyone): one primary action per area, the "Needs your attention" list capped at 3, no auto-playing motion, persistent progress for long jobs, and the ability to leave anything half-done without losing it.

---

## 8. Mobile strategy

### 8.1 Stance

The phone is for **capture, review, decide, and light edits**. It must be *excellent* at those, not mediocre at everything. Authoring that needs precision pointing over large drawings stays on desktop/tablet; the phone shows a friendly "Open on a computer to edit walls — you can still view, measure and comment here", plus a "Send link to my computer" action (email/push to self).

### 8.2 Editor capability matrix

| Component | Phone | Tablet (≥ 768) | Notes |
|---|---|---|---|
| Survey / measurements | **Full** (primary device) | Full | laser, LiDAR room scan, photo, offline |
| Photos & scans | **Full** | Full | annotate, pin to plan |
| Documents | Full (upload, view, tag) | Full | camera-scan to PDF |
| Decision board | **Full for deciding** (view, compare, choose, comment); create options desktop | Full | the spouse-approval flow |
| Room sheet | View + edit metadata, checklists, notes; unfold view-only | Full | |
| Costs / budget | View, change line status (Quote/Order/Paid), attach receipt photo, edit prices | Full | |
| Schedule | View, filter, export | Full | |
| Floor plan | **View + measure + comment + simple edits** (rename room, change a wall's type, move opening by typed offset) | Full (with pencil) | no wall drawing on phone |
| Building model 3D | View, orbit, walk, section box, saved views, comment | View + light edits | |
| Cladding / tiles | View 2D/3D, switch variant, change product from Library | Full | layout start point editing tablet+ |
| Furniture & fixtures | View, swap product, comment | Full | placement precision on tablet |
| Lighting / electrical, Plumbing | View, comment, mark "installed" on site | Full | site check-off mode |
| PDF underlay calibration | — (view underlay only) | Full | needs precise pointing |
| Site & garden | View, measure on map, place plant pins via GPS (optional), comment | Full | |
| Drawing sheets | View, pinch zoom, comment, approve revision | View + annotate | layout desktop |
| Render | View, compare, request a render of a saved view | Full | |
| Connections canvas | **Lineage view only** (vertical list-graph: upstream above, downstream below for the selected component) | View + simple wiring via port menus | no drag-wiring on phone |
| Inputs & outputs panel | View; Pin/Live toggle; "Update now" | Full | |
| Library | Browse, add product from photo/URL, edit prices | Full | |
| Assistant | **Full** (voice input) | Full | proposals still need review on canvas preview |

### 8.3 Phone-specific patterns

- **Capture-first home**: on phone, Home shows "Continue measuring R07 (8 of 12 walls)" and "2 decisions waiting" above everything else.
- **Field mode** toggle: higher contrast, 56 px targets, larger type (16 px base), screen kept awake, works with gloves (no small chips).
- **Approval card stack**: options as full-width swipe cards with explicit buttons (Choose / Comment / Compare) — swiping only browses, never decides.
- **Lineage on phone**: a vertical stack — upstream components above, the current one in the middle, downstream below — with status pills; tap to jump.
- **Reviewer links**: open without install or account; the viewer can comment and decide if the link grants "Decide" permission; identity confirmed by name + email once.
- **Notifications**: decisions requested, comments, measurement tasks assigned from desktop ("Measure H03 ceiling height in R07"); tapping a measurement task opens Capture directly on that wall.
- **Performance budget**: interactive in < 2.5 s on mid-range Android over 4G for cached workspaces; 3D on phone uses simplified materials and lazy textures.

---

## 9. What changes versus the current app (summary for the build team)

| Current (`app/src`) | Target |
|---|---|
| Stages (`STAGES`, `stage` field per type) drive navigation and Create grouping | Categories for browsing only; no stage order; optional saved flow canvases as templates |
| `basedOn` static list per type | Typed ports + user-editable connectors with mode, scope, mapping, status |
| `Links` page in `pages.tsx` (read-only lineage) | Connections canvas with Wire and Lineage modes, groups, multiple canvases, impact |
| `ItemHeader` + per-type editors with ad-hoc panels | One editor template: header, ribbon, tree, canvas, tabbed right pane (Props · I/O · Changes · AI), status bar with impact |
| `Bottom.tsx` history | Changes/versions panel with propagation trees, compare, restore |
| `NewItemDialog` | 3-step New component (Type → Inputs → Details) from many entry points |
| Hash routes `#/item/{id}` | `#/w/{ws}/c/{id}?view=&sel=&v=` deep links |
| Readiness labels (Gotowy/Podstawowy/Wkrótce) shown to users | Removed from UI; unfinished types simply aren't listed until usable |

---

## Sources consulted

- Microsoft Learn — Task flows in Microsoft Fabric: https://learn.microsoft.com/en-us/fabric/get-started/task-flow-overview
- Microsoft Learn — Lineage in Fabric: https://learn.microsoft.com/fabric/governance/lineage
- Microsoft Learn — Workspaces in Fabric and Power BI: https://learn.microsoft.com/fabric/get-started/workspaces
- Fabric Updates Blog — New multitasking features (horizontal tabs, multiple workspaces, Object Explorer): https://blog.fabric.microsoft.com/en-us/blog/supercharge-your-workflow-new-multitasking-features-coming-to-fabric
- AEC Magazine — Arcol unleashed: BIM 2.0: https://aecmag.com/bim/arcol-unleashed-bim-2-0/
- AEC Magazine — Rayon V4: a different bet on the future of CAD: https://aecmag.com/cad/rayon-v4-a-different-bet-on-the-future-of-cad/
- magicplan laser-measure integrations (Bosch, Stabila, Mileseey): https://magicplan.app/integrations/bosch-laser-measures
- Existing repository: `app/src/ui/catalog.ts` (type labels and icons), `docs/PRODUCT_DESIGN.md` (provenance statuses, thesis)
