# my-house — UX specification v2 ("one shell, one editor layout")

Status: approved direction (owner, 2026-12-01). Supersedes `ux.md` §2.5, §3, §4.4–4.9 and the UI part of
`EXPERIENCE-MODES.md` where they differ. Implementation plan: [`ux-v2-plan.md`](./ux-v2-plan.md).

**Language.** The product UI is built in **English**. Polish (and other languages) come in a later translation
phase. Every string in this document is the English UI string; the Polish term from the mockups is kept in a
reference column only so the translation phase can reuse it. Regulation citations stay as written in the rule
packs ("WT 2026 §53 ust. 2").

**Mockups (source of truth for layout; their copy is Polish, this spec is the English copy).** They live outside
the repository (design export), at:

| # | Screen | File |
|---|---|---|
| 1 | Home | `/home/claude/mh-design-v2/project/Main.dc.html` |
| 2 | Project (parts and stages) | `/home/claude/mh-design-v2/project/Project.dc.html` |
| 3 | Project – Dependencies | `/home/claude/mh-design-v2/project/Lineage.dc.html` |
| 4 | Floor plan editor | `/home/claude/mh-design-v2/project/Plan.dc.html` |
| 5 | Massing and roof (3D, walkthrough) | `/home/claude/mh-design-v2/project/View3D.dc.html` |
| 6 | Plot and garden | `/home/claude/mh-design-v2/project/Site.dc.html` |
| 7 | Sheets (PDF, DWG, IFC) | `/home/claude/mh-design-v2/project/Sheets.dc.html` |
| 8 | Phone – measuring on site | `/home/claude/mh-design-v2/project/Phone.dc.html` |
| – | Board and principles (note `n1`) | `/home/claude/mh-design-v2/project/canvas.json` |

---

## 1. Principles

1. **One shell everywhere.** Top bar + left rail are identical on every page. No page invents navigation.
2. **One layout for every editor.** Ribbon → canvas (on-object toolbar, view bar) → one pane at a time → status bar.
   An editor fills slots; it never draws its own toolbar, side panel or status line.
3. **Each surface has one job.** The ribbon *creates and starts* things. The on-object toolbar *changes what is
   selected*. The pane *shows details*. `Ctrl K` *finds everything else*.
4. **Basic / Pro changes density, never capability.** Basic shows at most 6 fields; the rest sits under
   "More settings". Pro adds technical data. Nothing is locked in either mode.
5. **Plain construction words.** Project part, element, To fix, Comments (§2).
6. **Parts refresh themselves.** The status bar says what changed elsewhere; the Dependencies tab shows the effects.
7. **Calm.** One notification at a time. Remarks never block work. Every fix can be undone.
8. **The phone measures, views and comments.** It does not draw.
9. **Guidance, not gates.** Stages suggest the next step; every part can be opened and edited at any time.

## 2. Vocabulary

One term per concept, in UI, docs, tests and code identifiers for new code. "Old term" is what older code and UI
still use; `AGENTS.md` rule 6 lists the UI terms.

| Concept | UI term (English) | Polish reference (mockups) | Old term in code/UI | Notes |
|---|---|---|---|---|
| A house or renovation being designed | **Project** | Projekt | Workspace / Obszar roboczy | Route stays `#/w/{id}`; only the label changes |
| A document inside a project (floor plan, massing, sheets) | **Project part** ("part") | Część projektu | Component / Składnik | "New part", "Parts (7)" |
| A thing inside a part (wall, window, room, tree) | **Element** | Element | element | unchanged |
| A data link between parts | **Dependency** ("uses" / "affects") | Zależność ("korzysta z" / "wpływa na") | Connector / Połączenie, input/output port | Ports are not shown in Basic copy |
| The view of all dependencies | **Dependencies** | Zależności | Connections canvas, lineage | Project tab |
| Remark from a rule check that should be corrected | **To fix** | Do poprawy | Problem (error/warning) | Always with a basis line and, when possible, a one-click fix |
| Softer remark (good practice, no rule) | **To consider** | Do rozważenia | Problem (info) | Never counted in "To fix: n" |
| Notes written by people | **Comments** | Komentarze | – (new) | Pinned to a place on the drawing |
| Density modes | **Basic** / **Pro** | Podstawowy / Pro | ribbonSimple, density, experience modes | Default Basic, remembered per user |
| Guided sequence of work | **Stage** ("Stage 3 of 6") | Etap | Workflow task / lane | Derived, never a lock |
| Part state | **Up to date** · **To fix: n** · **To review** · **Updating…** · **Not started** · **Loaded** (sources) | Aktualna · Do poprawy: n · Do przejrzenia · Odświeżam · Nie zaczęto · Wczytany | Freshness pills (fresh/stale/to_verify…) | One pill per part |
| Panes | **Properties**, **Check**, **List**, **Catalog**, **Comments** | Właściwości, Sprawdzenie, Lista, Katalog, Komentarze | Properties / Inputs & outputs / YAML / Changes | §6 |
| Shell | **Home**, **Projects**, **Catalog**, **Help**, **Settings**, **Notifications**, **Share** | Start, Projekty, Katalog, Pomoc, Ustawienia, Powiadomienia, Udostępnij | Home, Create, Browse, Workspaces, Library, Approvals, Sources | §3 |
| Search field | **Search or type a command** (`Ctrl K`) | Szukaj lub wpisz polecenie | Command palette | placeholder: `Search or type a command, e.g. "add window"` |
| Save state | **Saved 19:42** · **Saving…** · **Not saved – retrying** | Zapisano 19:42 | Save-state pill | No toast |

Words that never appear in the UI: workspace, component, connector, port, input/output, lineage, pipeline, refresh
policy, YAML (shown as "Edit as text"), stale, payload.

## 3. Shell

Mockups: `Main.dc.html`, `Project.dc.html` (header and `nav`).

### 3.1 Top bar — 48 px, white, bottom border `--line`

Left to right:

1. **Logo** (72 px wide cell, aligned with the rail) → Home. `aria-label="my-house – home"`.
2. **Breadcrumb** (`nav aria-label="Breadcrumb"`): `Projects / {project} / {part ▾}`. The last crumb in an editor is
   a **part switcher**: a menu button (`aria-haspopup="menu"`, label `"{part} – switch project part"`) listing the
   parts of the project grouped as on the project page, with the state pill, plus "All parts".
3. **Search / command field** (centred, max 400 px, 32 px high, `--control-border`): one field for search and
   commands, shortcut `Ctrl K` shown as a `kbd`. Scope order: commands of the open editor → parts and elements of the
   open project → other projects → catalog → help.
4. **Save state** (text, `role="status"`, polite): "Saved 19:42".
5. **Notifications** (button with count badge) — §7.
6. **Share** (secondary button; only inside a project) → sharing dialog (people, roles, view link).
7. **Account** (avatar menu: profile, language, Basic/Pro default, sign out).

Removed from the top bar: global Undo/Redo (moved to the ribbon's right side), the Problems button (replaced by the
Check pane and the project's "To fix" count), the Object explorer button (reachable through `Ctrl K` and the List
pane).

A "Skip to content" link is the first focusable element.

### 3.2 Left rail — 72 px, icon + label under it (12 px text); 48 px icons only while an editor is open

| Group | Items |
|---|---|
| Top | **Home**, **Projects**, **Catalog** |
| Open project (only when one is open; `aria-label="Open project: {name}"`) | **Project** (its page), then its **open parts** (in the order they were opened, max 5; the least recently used one closes first; short label e.g. "Floor plan", "3D", "Plot", "Sheets") |
| Bottom | **Help**, **Settings** |

The current item has `aria-current="page"`, tint `--accent-tint` and a 3 px accent bar. There is no flyout and no
tab strip above the page: the rail's open-parts group *is* the list of open parts. Closing a part: context menu or
`Ctrl W`. While an editor is open the rail narrows to 48 px and shows icons only (the label stays the accessible name
and the tooltip) – host-canvas density, E02-F01-S02.

### 3.3 Pages

- **Home** (`Main.dc.html`): "Continue working" card (project, last part, "Stage 3 of 6: Massing and roof",
  **Next step** sentence with one primary button, four facts: Net area, Rooms, To fix, Comments), other projects,
  "All projects (n)", then **Start a new project** — "Choose where you start. You can add the rest later, in any
  order." with four cards: *New house from scratch* ("Start drawing"), *I have a plan or a design* ("Upload a file"),
  *I am measuring an existing house* ("Start measuring"), *Plot and garden* ("Draw the plot"); and "Other options":
  One room to renovate · Ready house layout from the catalog · Open a project file (.myhouse).
- **Projects**: table of projects (name, kind, stage, state, changed).
- **Catalog**: products, layouts, plants, materials (replaces Library and Browse › Catalog).
- **Project page** (`Project.dc.html`): header (name, kind, changed; **Export**, **New part** menu), facts row
  (Stage, Net area, Rooms, Estimated cost, To fix), **stage strip**, **Next step** banner, tabs
  **Parts (n)** · **Dependencies** · **Variants** · **History**.
  - *Parts* is a table grouped by **Building**, **Surroundings**, **Numbers and documents** with columns Name, Kind,
    State, Changed, Actions. Footer hint: "Parts refresh themselves. A change to the floor plan goes straight to the
    massing, sections, schedules and sheets. **See dependencies**".
  - *Dependencies* (`Lineage.dc.html`): "What is made from what" with a **Diagram | Table** switch. Diagram columns:
    **Sources** → **Base drawings** → **Made automatically** → **Results**. Table columns: Part, Uses, Affects,
    State. Selecting a part shows the **last change** and what it did to each dependent part ("Massing and roof –
    Done – Wall moved, roof unchanged"), with **Review sheet A-01** and **Undo this change everywhere**.
  - Members and project settings move into **Share** and **Settings**; the recycle bin moves under History.
- **New part menu** (10 entries; each maps to one or more component types, §9): Floor plan · Massing and roof ·
  Sections and elevations · Plot and garden · Room interior · Tile layout · Schedule · Cost estimate · Sheets for
  print · File or measurement.

### 3.4 Stages (guidance, never a lock)

Stages depend on the project's **starting point** and are computed from the state of its parts.

| Starting point | Stages |
|---|---|
| New house (from scratch, from a file, from measurements, from a plot) | 1 Plot · 2 Floor plan · 3 Massing and roof · 4 Interiors · 5 Services · 6 Documentation |
| Renovation (one room, e.g. a bathroom) | 1 Measurement · 2 Finishes · 3 Quantities and documents |

(Polish reference: 1 Działka · 2 Rzut · 3 Bryła i dach · 4 Wnętrza · 5 Instalacje · 6 Dokumentacja; the mockup shows
only stage 2 "Wykończenia" of the renovation set — the names of stages 1 and 3 are this spec's proposal.)

Each stage chip shows a state: **Done**, **n remarks**, **In progress**, **Not started**. The current stage is the
first one that is not Done. Clicking a chip filters the Parts table to that stage; it never disables anything.
"Next step" is one sentence about the most useful action, with one primary button ("Fix on the floor plan") and one
secondary ("Show both remarks").

## 4. Editor contract

Mockups: `Plan.dc.html` (reference), `View3D.dc.html`, `Site.dc.html`, `Sheets.dc.html`.

```
┌ top bar ───────────────────────────────────────────────────────────────────────┐
│ rail │ RIBBON [Tab][Tab][Tab] │ tool tool tool │ action …   Undo Redo [Basic|Pro] │
│      ├──────────────────────────────────────────────┬───────────────┬─────────┤
│      │ CANVAS                                        │ PANE (one)    │ PANE    │
│      │   ┌ on-object toolbar: 4 actions + More ┐     │ 260–320 px    │ SWITCHER│
│      │   └─────────────────────────────────────┘     │               │ 72 px   │
│      │ [view bar: bottom-left]                       │               │         │
│      ├──────────────────────────────────────────────┴───────────────┴─────────┤
│      │ STATUS BAR  tool hint …                 what refreshed elsewhere · units │
└──────┴────────────────────────────────────────────────────────────────────────┘
```

### 4.1 Slots an editor plugin provides

The host (shell) renders every region. The editor declares content for the slots below and renders only the canvas.
The API is specified in `ux-v2-plan.md` §S2 (`EditorChrome`).

| Slot | What the editor declares | Limits (enforced by a conformance test) |
|---|---|---|
| **Ribbon tabs** | 1–3 task tabs, each with a label and commands | ≤ 3 tabs; ≤ 7 visible commands per tab; an optional last command "More tools" (menu) holds the overflow |
| **Ribbon commands** | `tool` (stays active, has a one-letter shortcut, `aria-pressed`), `action` (runs once / starts a flow), `menu` | label always visible (icon + text); 32 px high; no icon-only commands |
| **On-object actions** | For the current selection: a label ("Actions for: Living room"), ≤ 4 actions and a "More" menu | exactly one toolbar; hidden when nothing is selected or a tool is drawing |
| **View bar** | Bottom-left: level / view-mode switch, view toggles; zoom and "Fit all" are provided by the host | ≤ 4 editor items + zoom |
| **Panes** | Content for **Properties** (required), **List** (optional), **Catalog** (optional). **Check** and **Comments** are host-owned; the editor may add check actions | Properties in Basic: ≤ 6 fields before "More settings" |
| **Status hints** | One sentence for the active tool / selection; optional short facts (units, scale, coordinates in Pro) | one line, no buttons except host links |
| **Canvas summary** | A text alternative of the canvas for assistive tech | required |
| **More commands** | Anything rare: reachable only through `Ctrl K` | every former ribbon command must land in a slot or here |

Host-owned, same in every editor: Undo (`Ctrl Z`) / Redo (`Ctrl Shift Z`) and the **Basic | Pro** segmented control
on the right of the ribbon; the pane switcher; the status bar's right side ("Updated 5 linked parts · **Show
changes**", "Matches the floor plan · **Show dependencies**", "Units: mm"); zoom controls; the Check and Comments
panes.

**Undo per part** (owner decision, finding m-c). In an editor, Undo / Redo (ribbon, `Ctrl Z` / `Ctrl Shift Z` /
`Ctrl Y`, the status bar's report Undo) step back and forward through *that part's own* changes, even when other
parts were edited since – like most design tools. A part's own changes are the changes that altered it plus the
changes made from its editor (a façade such as the bathroom routes its edits to its member parts). A change that
touched several parts at once (one transaction, a routed edit, "Undo this change everywhere", a template, connect +
pin) is one unit: undoing it from any of them undoes it everywhere – but only when no later change touched one of
those parts; otherwise Undo is disabled with the reason "Undo first: *change* in *part*". Redo is symmetric ("Redo
first: …"); a new edit clears the redo of the parts it touched only. An undo is the inverse applied to the current
state and validated; when a later change depends on it (for example a connection to the part it created), it is
refused with a message and nothing changes. The creation of the part itself is not undone from its own editor
("Undo it from the project page or its History"). Ctrl K's Undo / Redo follow the same rule. A message's Undo (toast, status
bar) always undoes the change it reports. Outside an editor Undo / Redo stay project-wide (newest first);
History keeps the real order. Rules and data: `app/src/runtime/partUndo.ts`, docs/dev/editor-contract.md.

### 4.2 Ribbon

- **One 40 px row** (host-canvas density, E02-F01-S02): tabs, then the active tab's commands, then the trailing
  command, Undo / Redo and Basic | Pro. *Mockup parity:* the mockups draw the tabs above the commands (two rows,
  ~83 px); v2 puts them in one row like the Office simplified ribbon / Fabric command bar so the canvas keeps ≥ 60 %
  (pane open) / ≥ 80 % (closed) of a 1440×900 window. When the row does not fit it wraps; below 1360 px of ribbon
  width the tool letters and the Undo / Redo words hide first (still in the tooltip and the accessible name).
- Tabs are a `tablist` (roving tabindex, arrows move, `Home`/`End`); the command row is a `toolbar` labelled with
  the tab name. The first tab holds the drawing tools; the conventional last tab is **Check**.
- A **tool** shows its shortcut letter next to the label (V, W, R, D, O, M) and exposes it via `aria-keyshortcuts`.
- A thin separator may split a tab into two logical groups; group captions are not shown.
- The ribbon never hides commands by mode: Basic and Pro show the same commands.

### 4.3 Canvas, on-object toolbar, view bar

- The on-object toolbar floats above the selection (flips below when there is no room), `role="toolbar"`,
  labelled "Actions for: {element name}". Example for a room: **Rename · Split · Add window · Finish · More**.
  It contains only actions on the selection — nothing that creates unrelated things.
- "More" lists the remaining selection actions, then Delete; the same list is the context menu (`Shift F10`).
- View bar (bottom-left, `group` labelled "View"): floor plan — level picker "Ground floor ▾", "3D preview
  alongside", zoom "100%" with − / +, "Fit all". 3D — Outside | Walk | Top, "Sun: 21 June, 12:00". Plot — Plan |
  Terrain 3D, "Map in background", "Shadow at 12:00".
- Double-click a dimension to type it. Typed values are always possible wherever dragging is.

### 4.4 Pane and pane switcher

- A vertical, **labelled** switcher (icon + word) sits at the far right: Properties, Check (n), List, Catalog,
  Comments. Exactly **one** pane is open. Clicking the active item collapses the pane (`aria-expanded`,
  `aria-controls`); `Ctrl .` toggles the last pane.
- Pane width: 20.5 % of the window between 260 and 320 px by default (295 px at 1440, 262 px at 1280); the splitter
  resizes it 260–640 by pointer or keyboard (arrows 20 px, Shift 80 px, `Home`/`End` narrowest/widest, `Enter` or
  double-click = default) and the width is remembered per user and editor type. Under 1024 px the pane overlays the
  canvas.
- Each pane has a title and a one-line subtitle naming its subject ("Room selected on the plan").
- Selecting an element opens Properties only if a pane is already open; it never steals focus from the canvas.

### 4.5 Status bar

One 24 px line (links inside it are 24 px high).

Left: the tool hint ("Selected: Living room. Double-click a dimension to type it."). Right: what happened
elsewhere as a result of the user's work ("Updated 5 linked parts · **Show changes**", "Updating A-02, a few
seconds left"), then units. It is a polite live region; messages replace each other, they do not stack.

## 5. Progressive disclosure

| Layer | Basic | Pro |
|---|---|---|
| Ribbon, on-object toolbar, view bar, panes, `Ctrl K` | identical | identical |
| Properties pane | ≤ 6 fields, then a **More settings ▾** disclosure (closed by default, state remembered per element kind) | the same, plus a **Technical data** section (numbers, sources, perimeter, volume, structural data) shown expanded |
| Lists and tables | name + one key value | adds id, numbering and technical columns |
| Status bar | hint + refresh message + units | adds scale, coordinates, snap name |
| Check pane | remark, basis, fix | adds rule id and the measured values |
| Dependencies | Diagram | Table is one click away in both; Pro remembers Table |

Rules:

1. Basic/Pro is one user preference (default **Basic**), switched from any ribbon or the account menu, remembered
   per user across projects and devices. It is not a property of a project.
2. Switching never changes data, never hides an existing value that has a remark, and never disables a command.
   A field holding a non-default value that lives under "More settings" shows a dot on the disclosure.
3. Anything that would be a 4th tab or an 8th command goes to "More tools" or `Ctrl K`.
4. "Edit as text" (the YAML view), history of one part, dependency editing and developer tools are `Ctrl K`
   commands in both modes.

## 6. Pane catalogue

| Pane | Owner | Content | Empty / nothing selected |
|---|---|---|---|
| **Properties** | editor | Fields of the selection in three tiers (main ≤ 6, More settings, Technical data). A read-only fact block may follow (e.g. "Plot balance"). An inline **To fix** card appears when the selection has a remark, with its one-click fix. | "Nothing selected. Click an element on the drawing, or pick one in the List." + properties of the part itself (name, level height…) |
| **Check** | host (from the part's checks) | Header "Checked 34 rules, today 19:42". Cards grouped **To fix** then **To consider**: title ("Living room: too little daylight"), plain explanation with numbers, **Basis: WT 2026 §53 ust. 2**, primary fix button ("Enlarge window O2 to 180 × 150 cm"), "Show on the plan". Footer: "Remarks do not block your work. Undo any fix with Ctrl Z." | "No remarks. Checked 34 rules, today 19:42." |
| **List** | editor (optional) | Everything in the part, grouped by kind with counts (Rooms (7), Windows (5), Doors (6)); one key value per row; selecting a row selects and reveals the element. This is the keyboard path into the canvas. | "Nothing drawn yet." + the first-step button |
| **Catalog** | editor (optional) | Search, category chips, product cards. "Click a product, then a place on the drawing. Dragging works too." | "Nothing matches "{query}"." + Clear search |
| **Comments** | host | Threads pinned to places; **Add comment**. | "No comments yet. Share the project with family, an architect or a contractor. A comment is pinned to a place on the drawing." + **Share project** |

Not panes any more: Inputs & outputs (→ project **Dependencies**), YAML (→ `Ctrl K` "Edit as text", opens as a
dialog-sized editor), Changes (→ project **History**; "Show recent changes" in the Check tab).

## 7. Notification policy

| Kind | Where it appears | Example |
|---|---|---|
| Result of the user's own action | **Status bar** (live region), with Undo where applicable | "Window O2 enlarged · Undo" |
| Something updated elsewhere | **Status bar**, right side | "Updated 5 linked parts · Show changes" |
| A decision is needed | **Notifications** list (top bar, count badge) **and** a banner on the affected part | "This sheet changed together with the floor plan. The wall between the living room and the hall moved by 12 cm. Check the labels before printing. **Show what changed** · **Reviewed**" |
| Save | Top bar save state only | "Saved 19:42" |
| Failure that blocks the current action | Inline next to the control, or a banner at the top of the page for page-level failures | §8 |
| Destructive confirmation | Dialog, only when the action cannot be undone | deleting a project |

Rules: **one transient message at a time** (a new one replaces the old); **no autosave toasts**; no toast for
anything already visible in place; an autosave failure changes the save state to "Not saved – retrying" and, after
the third failure, raises one notification. Toasts as a component remain only for messages that have no place on
screen (e.g. "Link copied") and are limited to one, 5 s, with no stacking.

## 8. States

Every page, pane and editor implements all four. Copy pattern: what is the case → why → the next step (a button).

| State | Rule | Example copy |
|---|---|---|
| **Empty** | Explain what belongs here and give the first step as a primary button. Never a blank canvas. | Floor plan: "The plan is empty. Draw the first wall, or start from a file." **Draw walls** · **Upload a plan** |
| **Loading** | Skeleton that matches the final layout; after 1 s a sentence saying what is loading; the shell stays usable. | "Opening the 3D model…" |
| **Updating** | Old content stays visible and usable; a status-bar message and a subtle badge on the affected item. | "Updating A-02, a few seconds left" |
| **Error** | Human sentence + what was kept + one action; the technical message sits in a collapsed "Details". Never a raw exception, code or stack on the surface. | "The 3D view could not start on this device. Your project is safe. **Try again** · **Open the floor plan**" |
| **Nothing selected** | The Properties pane shows the part's own properties and a hint; the on-object toolbar is hidden; the status bar gives the tool hint. | "Nothing selected. Click an element on the drawing, or pick one in the List." |
| **Read-only** (past version, viewer role) | Banner at the top of the part; commands that write are disabled with a reason in the tooltip and accessible description. | "You are viewing the version from 28 Nov, 14:10. **Restore this version** · **Back to current**" |
| **Offline** | Save state "Saved on this device"; a single banner line. | "No connection. Changes are kept on this device and sent when you are back online." |

## 9. Mapping of current component types to v2

Sources: `app/src/types/*/index.ts` manifests and editors. "Tabs" lists ribbon tabs with their visible commands
(tools first, then actions after `|`); "⋯" marks commands that move to "More tools" / `Ctrl K`. Panes: P Properties,
C Check, L List, K Catalog, M Comments. All editors get C and M from the host.

| Type (`types/…`) | Part name in v2 (New-part entry) | Ribbon tabs → commands | Panes | View bar | Notes on today's editor |
|---|---|---|---|---|---|
| `floorplan` | **Floor plan** | **Draw**: Select V, Wall W, Room R, Door D, Window O, Dimension M, More tools ▾ (Move, Copy, Rotate, Mirror, Array, Match properties, Trace underlay) · **Insert**: Stairs with railing, Furniture, From catalog, Text \| PDF or DWG underlay, Phone measurement · **Check**: Check regulations, Show recent changes, Compare variants \| Room schedule | P C L K M | Level ▾, 3D preview alongside, zoom, Fit all; ⋯ Heights, Level below, Underlay, Snapping, Selection filter, Shortcuts | Today: Home groups Draw/Modify, tabs Insert/Analyze/View with ~20 commands, own `fp-inspector`, own `fp-status`, own `fp-toast`. The single "opening" tool splits into Door and Window. On-object (room): Rename, Split, Add window, Finish, More. |
| `model` | **Massing and roof** | **Roof**: Select V \| Roof shape, Dormer, Roof window, Chimney \| Facade, More tools ▾ (Slab, Stair, Section box) · **Present**: Walk through the house, 360° panorama, Sun and shadow \| View snapshot, Walkthrough link · **Check**: Check regulations, Show recent changes, Compare variants | P C K M | Outside \| Walk \| Top, Sun date and time, zoom, Fit all; ⋯ 2D/3D/split, levels, cutaway, named views, edges, X-ray, heights, categories, 3D quality, saved views | Today: ~35 commands in Layout/Model/3D view/3D analysis, own `me-pane`, `me-status`, `me-ribbon` fallback. On-object (roof plane): Presentation mode, Pitch 35°, Add roof window, Add dormer, Covering, More. Banner in Properties: "The roof was made automatically from the wall outline. Change only what you want to change." |
| `section` | **Sections and elevations** | **Section**: Select V \| New section line, New elevation, Flip direction · **Check**: Check regulations, Show recent changes | P C L M | Section/elevation ▾, zoom, Fit all | Mostly derived; small editor (100 lines). |
| `site` | **Plot and garden** | **Draw**: Select V, Boundary G, Terrain T, Driveway and path P, Terrace A, Fence F, Dimension M · **Insert**: Plants, Gazebo, garage, shed, From catalog \| Survey map, Neighbour's building · **Check**: Check distances, Plot balance, Sun and shadow \| Compare variants | P C L K M | Plan \| Terrain 3D, Map in background, Shadow at 12:00, zoom, Fit all | Today: tools Pan, Move building, Place building, Pick parcel, Info, Draw parcel; own `st-toolbar`, `st-side` tab panel. Existing tools map to Select/Boundary and ⋯ (Place building, Pick parcel from map). Properties ends with the read-only "Plot balance" block. |
| `garden` | part of **Plot and garden** | – | – | – | Planned stub (manifest only). Not a separate part in v2; its scope is the Draw/Insert tabs of Plot and garden. |
| `sheet` | **Sheets for print** | **Sheet**: Select V \| New sheet, Add drawing, Schedule, Text \| Title block, More tools ▾ (Arrange one per sheet, Arrange in a grid, Issue revision) · **Check**: Check before print, Show recent changes, Compare with previous version · ribbon right: **Export ▾** (PDF for print, DWG for consultants, IFC model, Preview link) | P C M | Sheet thumbnails strip (left of canvas), zoom, Fit all | Today: one tab "Sheets" (Set, Arrange automatically, Issue), own `sh-bar`, 5 toasts. Decision banner on a changed sheet (§7). |
| `schedule` | **Schedule** | **Table**: Add column, Group, Filter \| Export to Excel · **Check**: Show recent changes | P C M | – (table, no zoom) | Table editor; the "canvas" is a data grid with full keyboard support. |
| `costs` | **Cost estimate** | **Estimate**: Add item, Price list \| Export · **Check**: Show recent changes, Compare variants | P C M | – | Planned stub. |
| `room` | **Room interior** (room card) | **Room**: Select V \| Wall finish, Floor finish, Ceiling \| Room sheets for all rooms · **Check** | P C L K M | Wall ▾ (unfolding), zoom, Fit all | |
| `furnishing` | **Room interior** › Furniture | **Furnish**: Select V \| Furniture, Fixtures, From catalog · **Check** | P C L K M | Room ▾, 3D preview alongside, zoom | Today: own `fu-toolbar`; `kitview.tsx` is duplicated byte-for-byte in five types. |
| `kitchen` | **Room interior** › Kitchen | **Kitchen**: Select V \| Cabinets, Appliances, Worktop, From catalog · **Check** | P C L K M | as above | shares the kit view |
| `bathroom` | **Room interior** › Bathroom | **Bathroom**: Select V \| Fixtures, Tiles, Lighting points, From catalog · **Check** | P C L K M | as above | Today: three type tabs `bath-*`; they collapse into one tab. |
| `lighting` | **Room interior** › Lighting and electrics | **Electrics**: Select V \| Light, Socket, Switch, Circuit · **Check** | P C L K M | as above | own `el-tools` |
| `plumbing` | **Room interior** › Plumbing | **Plumbing**: Select V \| Water point, Drain, Riser · **Check** | P C L K M | as above | own `wk-tools` |
| `cladding` | **Tile layout** | **Layout**: Select V \| Pattern, Start point, Grout, Tile from catalog · **Check**: Check cuts, Show recent changes, Compare variants \| Quantities | P C L K M | Surface ▾, zoom, Fit all | Today: variant options bar in the editor header, seven `cl-panel` blocks. Variants move to "Compare variants" and the project's Variants tab. |
| `documents` | **File or measurement** › Files | **Files**: Upload file, Use as… (underlay, plot map) · **Check** | P L M | Page ▾, zoom | 8 toasts today → status bar. |
| `underlay` | **File or measurement** › Underlay | **Underlay**: Select V \| Set scale, Crop, Rotate, Trace walls · **Check** | P M | Page ▾, zoom, Fit all | own `ul-toolbar` |
| `photos` | **File or measurement** › Photos and scans | **Photos**: Add photos, Pin to plan · **Check** | P L M | zoom | own `ph-tools`, `ph-side` |
| `survey` | **File or measurement** › Phone measurement | **Measure**: Add wall, Add opening, Connect laser meter · **Check**: Check measurements | P C L M | Room ▾, zoom | Desktop reviews; capture happens on the phone (§11). |
| `render` | reached from **Massing and roof › Present** | **Render**: New image, Lighting preset · **Check** | P M | zoom | Not in the New-part menu; a result of "View snapshot". |
| `library` | **Catalog** (shell page), not a project part | **Catalog**: Add product, Import, Assemblies | P L | – | Edited from the Catalog page. |
| `assistant` | – | – | – | – | Planned stub. Reached through `Ctrl K` ("Ask…"); no rail item in v2. |
| `decision` | – (Variants tab of the project) | – | – | – | Planned stub. |

Command lists for types other than floor plan, massing, plot and sheets are proposals to be confirmed against each
editor during its migration; the limits (≤ 3 tabs, ≤ 7 commands) are binding.

## 10. Removed or moved

| Today | v2 |
|---|---|
| Common ribbon tabs **Home / Insert / Analyze / View** injected by the shell, plus type tabs (`x:*`) | Removed. An editor declares ≤ 3 task tabs. |
| Ribbon group captions, large/small command sizes, "Simplified ribbon" (`Ctrl F1`) | Removed; one command size with label. |
| Home › Edit: Undo, Redo, Name version | Undo/Redo on the ribbon's right. "Name this version" → `Ctrl K` and project History (`Ctrl S` still opens it). |
| Insert › Wiring: Connect, Create source, Import file, New consumer; "Use in new…" header button | **Dependencies** tab ("Uses" / "Affects", **Add a part that uses this**); file import → Insert tab of the editor or New part › File or measurement. |
| Insert › Templates (per selected room) | On-object "More" for a room ("Design this bathroom"). |
| Analyze › Impact: Show what changed, Compare, Problems, Show in canvas, Verify dependencies | Status bar "Show changes"; Check tab: Show recent changes, Compare variants; Check pane; `Ctrl K` for developer checks. |
| View › Layout: Focus mode, Pane, Simplified, History | Focus mode → `Ctrl K` / `F` where free; pane via the switcher / `Ctrl .`. |
| Editor header row (type icon, name, variant pill, status pill, version, rename, details, canvas, more) | Removed. Name and switching → breadcrumb part switcher; state → Check count and status bar; details/history → `Ctrl K` and the project page. |
| **Inputs & outputs panel** (IO panel, mapping dialog, missing-input bar) | **Dependencies** tab of the project. A part with a missing source shows one banner: "This part needs a floor plan. **Choose one**". |
| YAML pane, Changes pane | `Ctrl K` "Edit as text"; project **History**. |
| **Connections canvas** as a project tab and default landing for some templates | Becomes the **Diagram** view inside Dependencies; free wiring ("Edit connections") is a command there. New projects land in the first part's editor. |
| **Workflow lane / flow strip / task panel** above the parts list; workflow picker | **Stages** (strip + Next step). Custom workflows remain reachable through `Ctrl K` until a later decision. |
| Rail: Create, Browse, Workspaces flyout, Library, Approvals, Assistant, Sources | Home (start cards), Projects, Catalog; approvals → Notifications; Assistant → `Ctrl K`; Sources → Settings › Data sources. |
| Open-components **tab bar** (max 12, drag reorder, `Alt 1…9`) and phone switcher | Rail "open parts" group; `Alt 1…5` switches. Split view remains as "3D preview alongside". |
| Global **Problems panel** | Check pane per part + "To fix" count on the project page. |
| **Toasts** (86 call sites in the shell, ~25 in editors; autosave failure toast) | §7: status bar, Notifications, banners. One toast at a time for the rest. |
| Editor-local toolbars, inspectors, status lines and toasts (`fp-inspector`, `fp-status`, `fp-toast`, `me-pane`, `me-status`, `st-toolbar`, `st-side`, `sh-bar`, `sc-bar`, `fu-toolbar`, `el-tools`, `wk-tools`, `ul-toolbar`, `ph-tools`, `ph-side`, `docs-bar`, `lib-bar`, `cl-panel`) | Replaced by the editor contract slots. |
| Two UI kits (`ds`, `sdk/ui`) and the legacy `.btn` / `.icon-btn` editor classes | One kit (§12). |
| Polish-first strings, hard-coded Polish | English-first keyed strings (plan §S0/S1). |

## 11. Phone

Mockup: `Phone.dc.html` (390 × 844). The phone layout applies below 768 px.

- **Scope: measure, view, walk through, comment.** No drawing tools, no ribbon, no pane switcher. Opening a part
  on the phone shows it read-only with zoom/pan, element tap → a bottom sheet with its Basic properties and its
  comments. A line at the top of a viewed part: "Drawing works on a computer or tablet. Here you can measure, view
  and comment."
- **Bottom navigation (4 items, labelled):** Project · Measure · 3D walkthrough · Comments.
- **Measure** (the reference screen): header "Measuring: Bathroom", state "Saved on this phone", progress "Wall 3 of
  4. No signal — we will send the measurements when you are connected." One large numeric field ("Length of wall 3",
  unit mm, numeric keypad), an instant plausibility line ("Matches the opposite wall (2,140 mm). A 5 mm difference
  is within tolerance."), an inline device warning ("The laser meter disconnected. Turn on Bluetooth on the meter or
  type the dimension." **Connect laser meter**), **Add photo**, primary **Save and go to wall 4**, secondary **Back
  to wall 2**, **Skip this wall**.
- One primary action per screen, at the bottom, full width, ≥ 48 px high; all targets ≥ 44 × 44 px.
- Offline-first: every measurement is stored locally first; the save state says where it is.
- Tablet (768–1279 px): the desktop layout; the pane overlays below 1024 px; touch targets 44 px.

## 12. Visual tokens

The zohelo tokens stay (`app/src/ds/tokens.css`). One addition:

| Token | Value | Use | Contrast |
|---|---|---|---|
| `--control-border` | `#7D8694` | Border of every input, select, search field, checkbox, radio, segmented control and unfilled button | 3.68:1 on `#FFFFFF`, 3.43:1 on `#F6F7F9` (WCAG 1.4.11 ≥ 3:1) |

`--line` (`#E3E6EA`) and `--line-strong` (`#D5D9DF`) remain for dividers and card outlines only — they must not be
the only boundary of an interactive control. Text colours: `--ink` `#111827`, `--ink-2` `#374151`, `--ink-3`
`#4B5563` on white/canvas; `--muted` `#6B7280` only on white and only for ≥ 12 px secondary text (4.83:1);
`#9AA3AF` and lighter are never used for text. Status colours: To fix = warning pair (`#7A4E00` on `#FDF6E7`),
Up to date / Done = success pair (`#1B5E3F`), always with a word, never colour alone.

Dimensions: top bar 48, rail 72 (48 while an editor is open), ribbon 40 (one row), command 32, pane switcher 72,
pane 260–320 by default (resizable to 640), status bar 24, segmented control 26 (inside a ≥ 32 px row). Canvas share
at 1440×900: ≥ 60 % with the pane open, ≥ 80 % closed (e2e `host-canvas`).

## 13. Keyboard and accessibility (WCAG 2.2 AA)

### 13.1 Requirements

| Criterion | Requirement in my-house |
|---|---|
| 1.3.1, 4.1.2 Structure, name/role/value | Landmarks: `header`, `nav` "Main", `nav` "Breadcrumb", `main`, `aside` per pane, `footer` status. Ribbon = `tablist` + `tabpanel` containing a `toolbar`; pane switcher = `toolbar` (vertical) of buttons with `aria-expanded`/`aria-controls`; tools use `aria-pressed`; Basic/Pro is a labelled group of two `aria-pressed` buttons; every control has a visible text label or `aria-label`. |
| 1.4.1 Use of colour | State is always word + glyph; selection on canvas uses outline weight and handles, not hue alone. |
| 1.4.3 Contrast (text) | ≥ 4.5:1 (≥ 3:1 for ≥ 24 px or ≥ 18.66 px bold). Placeholder text uses `--ink-3`. |
| 1.4.11 Non-text contrast | Control borders `--control-border`; focus ring, selected-tab bar, canvas selection outline, icons that carry meaning ≥ 3:1 against adjacent colours. |
| 1.4.10 / 1.4.4 Reflow, resize | Document pages reflow at 320 CSS px; text scales to 200 % without loss. Editors (two-dimensional content) are exempt for the canvas but ribbon and panes must stay operable at 200 %. |
| 1.4.12, 1.4.13 | No clipped text with increased spacing; tooltips are dismissable (`Esc`), hoverable and persistent. |
| 2.1.1 Keyboard | Everything, including the canvas path in §13.2. No keyboard traps (2.1.2): `Esc` leaves any tool, menu, pane field or dialog. |
| 2.1.4 Character key shortcuts | Single-letter tool shortcuts are active only while focus is in the canvas, and can be turned off or remapped in Settings › Keyboard. |
| 2.4.1, 2.4.3 | "Skip to content" link; focus order: top bar → rail → ribbon → canvas → pane → pane switcher → status bar. `F6` / `Shift F6` cycles these regions. |
| 2.4.7, 2.4.11 Focus visible / not obscured | 2 px `--accent` outline with 2 px offset on every focusable element; sticky bars and the on-object toolbar never cover the focused element (the canvas scrolls the focused element into the free area). |
| 2.4.13 (AAA, adopted) | Focus indicator ≥ 2 px thick, ≥ 3:1. |
| 2.5.7 Dragging | Every drag has a non-drag alternative: click–click placement, arrow-key nudging, typed dimensions, "Move by…" in the on-object More menu; pane resize by keyboard; catalog "click a product, then a place". |
| 2.5.8 Target size | Every target ≥ 24 × 24 CSS px (design sizes: 32 px commands, 26 px segmented inside 32 px rows); ≥ 44 px on touch. Canvas handles ≥ 24 px hit area regardless of zoom. |
| 3.2.3, 3.2.4, 3.2.6 Consistency | Same shell and same pane order everywhere; Help is always the same rail item. |
| 3.3.1, 3.3.3 Errors | Field errors are text next to the field, linked with `aria-describedby`, saying how to fix ("Enter a width between 60 and 300 cm"). |
| 3.3.7 Redundant entry | Measurements and project data are never asked twice. |
| 4.1.3 Status messages | Status bar and save state are `role="status"` (polite); blocking errors `role="alert"`. No focus move for status. |
| 2.2.2 / 2.3.3 Motion | `prefers-reduced-motion` removes transitions; nothing auto-moves for more than 5 s. |
| Language | `lang` attribute follows the UI language (`en` by default). |

### 13.2 Canvas keyboard path and alternatives

The canvas is one tab stop (`role="application"` with `aria-roledescription="drawing"`, labelled by the **canvas
summary**, e.g. "Ground floor plan: 7 rooms. Selected: living room, 37.73 m². The full list of rooms is in the List
pane.").

| Keys | Action |
|---|---|
| `Tab` into canvas, then arrows | Move between elements in reading order (spatial); `Enter` selects; `Shift`+arrows extend |
| `Alt`+arrows / arrows with a selection | Nudge by the grid step; `Shift` = ×10; `Ctrl` = fine |
| `Enter` on a selected element / on a dimension | Edit its main value in a typed box |
| `Shift F10` or `Menu` | On-object "More" menu |
| `Alt F10` | Focus the on-object toolbar |
| `Esc` | Cancel the tool → clear selection → leave the canvas region (in that order) |
| Tool letters (V, W, R, D, O, M …) | Activate a tool; with a tool active, arrows move a crosshair, `Enter` places a point, typed numbers set length and angle (`Tab` switches field) |
| `+` / `−` / `0` | Zoom in / out / Fit all |
| `Ctrl K` | Any command by name |
| `Ctrl .` | Toggle the pane; `F6` cycles regions |
| `?` | Shortcut sheet |

**Equivalent non-canvas path (required for every editor):** the **List** pane (or, for editors without a List, the
Properties pane of the part) lists every element; selecting a row selects the element, and every property —
position and size included — is editable as a typed field. Creating elements without pointing: `Ctrl K` commands
such as "Add window to Living room, south wall" open a small form. 3D: orbit with arrows, walk with arrows in Walk
mode ("Orbit: drag or arrow keys. In the walkthrough you move with the arrow keys or click a spot on the floor.");
named views (Outside, Top) give deterministic camera positions.

### 13.3 Verification

`docs/dev/a11y/audit.mjs` (contrast, focus, target size, names, reflow, focus not obscured) must report zero
violations on: Home, Projects, Project (Parts, Dependencies), each migrated editor with each pane open, in Basic
and Pro, and the phone Measure screen. Manual checks per stage: keyboard-only walkthrough of the stage's flows and a
screen-reader pass (NVDA + Firefox, VoiceOver + Safari) of the editor contract regions.

## 14. Open points

1. Comments, Notifications and Share need a data model and commands that do not exist yet (plan §S5/S6 risks).
2. The renovation stage names 1 and 3 need owner confirmation (§3.4).
3. Several mockup commands are new features, not relabelled ones (dormer, roof window, chimney, walkthrough link,
   360° panorama, terrain, driveway, terrace, fence, plants, DWG/IFC export, stairs in the floor plan). The redesign
   ships the layout with the commands that exist; new capabilities are separate backlog items and appear when ready
   (never as disabled placeholders).
4. `EXPERIENCE-MODES.md` describes three experience modes (Basic, Detailed, Building); v2 defines only the
   Basic/Pro density switch. "Building" mode is not part of v2.
