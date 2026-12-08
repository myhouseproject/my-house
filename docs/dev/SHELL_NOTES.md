# Shell & design system – R0 notes

> **Historical (R0).** Superseded by the v2 shell (`docs/design/ux-v2.md`, `docs/design/ux-v2-plan.md`) and the
> editor contract (`docs/dev/editor-contract.md`). `ds/` no longer exists: the one UI kit is `app/src/sdk/ui/kit`
> (S1a, shim removed in S7); the kit Ribbon, the v1 pages and panels named below are gone. Kept for history.

Owner: Shell agent. Branch `r0/shell`. Spec: `docs/design/ux.md` §1–4.9, 6, 7; backlog E01, E02, E05, E06-F04, E36 (R0).

## Run it
```
cd app
npx vite                     # then open http://localhost:5173/shell-demo.html
npx vite build               # builds index.html (old app, untouched) + shell-demo.html
npx tsc -b && npx vitest run # 8 files, 55 tests
```
`shell-demo.html` → `src/shell/dev/demo.tsx` mounts `ShellApp` on the **fake in-memory runtime** and the
**fake registry** (synthetic "Dom demonstracyjny" + "Biblioteka produktów" + empty "Piaskownica";
invented data only – no house data, no network). `vite.config.ts` now lists both HTML entries
(`rollupOptions.input`); that is the only change outside `ds/`, `shell/` and `shell-demo.html`.

## Integration (tech lead)
```tsx
import { ShellApp } from './shell/main';          // imports ds/tokens.css, ds/ds.css, shell/shell.css itself
<ShellApp runtime={runtime} registry={registry} />
```
`app/src/App.tsx` and `app/src/main.tsx` are untouched. `shell/main.tsx` does not import anything from
`shell/dev/`, so the fakes are not in the production bundle. The shell reaches data only through
`ProjectRuntime` and plugins only through `TypeRegistry`; it imports `contracts/types.ts` only for
`parseContractRef/satisfies`. Interface gaps and workarounds: `INTERFACE_REQUESTS.md`.

## Layout of the code
| Path | What |
|---|---|
| `ds/tokens.css`, `ds/tokens.ts` | zohelo tokens + extensions (danger, info, focus ring, overlay, grid, selection), 9 category colours, 12 data types (11 from ux.md §2.4 + "other") each with a **unique glyph shape**, freshness → label + glyph + tone, maturity, severity. `tokens.test.ts` keeps CSS and TS in sync. |
| `ds/icons.tsx` | line icons (1.5 px, 24 grid) and `PortGlyph` (filled / hollow / ring = required-missing / error ✕). |
| `ds/components.tsx`, `ds/ds.css` | Button (primary/secondary/ghost/danger, sm/md/lg, loading, disabled), IconButton (mandatory label → aria-label + tooltip, badge), Pill, StatusPill (all 9 Freshness states, glyph + text), MaturityBadge, Kbd, Input (suffix, hint, error), Select, SearchBox, Segmented, Tooltip, Dialog (focus trap, Esc, 480/720/960), Sheet (right / bottom), Menu ⋯ (arrow keys, Home/End, Esc), Tabs (roving tabindex, arrows), Toast (max 2, 6 s / 10 s with Undo), EmptyState, Banner, Skeleton, Table (sticky header, selectable rows, Enter), Ribbon (tabs, large/small commands, group labels, simplified mode), Pane (collapsible), Card. Gallery: `#/settings/ds`. |
| `shell/router.ts` | pure hash router, stable deep links, legacy redirects (`#/item/{id}`, `#/ws/{id}`, `#/ws/{id}/links`, `#/projects`). |
| `shell/i18n.ts` | PL-first string table with EN; `FORBIDDEN_UI_WORDS` (dataset, pipeline, lakehouse, refresh) enforced by `i18n.test.ts`; vocabulary Obszar roboczy / Składnik / Połączenie / Wejście / Wyjście ("komponent" never appears). |
| `shell/format.ts` | PL number/date formatting, relative time, local prefs (language, recent, favourites, pinned/open workspaces) in `localStorage` – not project data. |
| `shell/context.tsx` | `ShellProvider`: snapshot via `useSyncExternalStore`, route, overlays, opens the route's workspace in the runtime. |
| `shell/chrome.tsx` | rail, workspaces flyout, 48 px top bar (breadcrumb with sibling menus, Ctrl K, problems, undo/redo, save state), phone app bar and bottom nav. |
| `shell/overlays.tsx` | command palette, Problems panel, Save version dialog (with Discard draft), New workspace, Assistant placeholder. |
| `shell/NewComponentSheet.tsx` | 3-step sheet Type → Inputs → Details. |
| `shell/common.tsx` | type icons, input dots, port labels, workspace chips, **the shared ⋯ verbs** + rename / move dialogs. |
| `shell/pages/*` | Home, Create hub, Browse; workspace page + tabs; settings; placeholders. |
| `shell/canvas/graph.ts` | pure canvas model: build graph from connectors, contract compatibility, compatible inputs, lineage sets, depth layout with barycenter ordering, port anchors, bezier, fit/zoom, spatial keyboard nav, DFS order. Tested in `graph.test.ts`. |
| `shell/canvas/Canvas.tsx` | the connections canvas, port picker, quick-add, keyboard connect dialog, connector pane, node pane, legend. |
| `shell/editor/*` | editor host (lazy `registry.get(type).ui.editor()`, error boundary, fallback), Properties / Inputs & outputs / Changes panes. |
| `shell/dev/*` | fake runtime + registry + demo editor + demo entry; `fakeRuntime.test.ts`. |

## Routes
`#/home` · `#/create?ws=&type=` · `#/browse?tab=recent|favourites|catalog&q=` · `#/library` · `#/approvals` ·
`#/help` · `#/settings[/ds]` · `#/w/{ws}?folder=&cat=&type=&status=&q=` · `#/w/{ws}/connections?mode=wire|lineage&focus=` ·
`#/w/{ws}/variants|changes|members|settings|recycle` · `#/w/{ws}/c/{id}?view=&level=&sel=urn,urn&pane=props|io|changes&at=`.
Selection, pane and filters round-trip through the URL (`router.test.ts`); editors call `props.select(urns)`
which rewrites `&sel=` with `replace`.

## What is in each screen (vs. the brief)
- **Rail**: Home, Create, Browse, Workspaces flyout (pinned / open / all, pin toggle, New workspace), Library and
  Approvals (placeholders; Approvals badge = `to_verify` count as stand-in), up to 3 open workspaces as numbered
  colour chips, Assistant toggle (placeholder pane, Ctrl J), Settings, Help at the bottom.
- **Top bar**: breadcrumb Workspace › Folder › Component (workspace and component segments are sibling menus),
  Ctrl K palette (recent, components, elements by id via `runtime.find`, workspaces, "create type X", `>` commands),
  Problems (badge = errors + warnings), Undo / Redo (also Ctrl Z / Ctrl Shift Z / Ctrl Y), save state:
  ✓ Saved / ◌ Loading / ✕ error / **dirty → primary "Zapisz wersję"** (Ctrl S) with message + Discard draft.
- **Phone (< 768 px)**: app bar (back, title, search, save state, ⋯ with undo/redo/problems), bottom nav
  Start · Przeglądaj · Dodaj (opens New component) · Akceptacje · Ja; editor pane becomes a bottom sheet;
  canvas defaults to Lineage with the pane under it; list shows Name + Status only.
- **Home**: greeting + New component / Upload, "Wymaga uwagi" (max 3 cards, a muted line when empty),
  workspace cards + New workspace, Recent / Favourites table with ⋯.
- **Create**: every `registry.list()` type grouped by `manifest.category`, maturity badge, one-line purpose,
  in/out port glyphs, category chips, search, workspace picker, "Polecane" (max 3, from unsatisfied required
  inputs and unused outputs). No card is disabled; planned types create a planned placeholder.
- **New component sheet**: Type (search, grouped) → Inputs (per input port, candidates are other components'
  outputs whose contract satisfies the port; preselected when there is one obvious source or a manifest
  `suggestedSources` match; "None yet" otherwise) → Details (name, folder). "Utwórz i otwórz" is primary; on
  phone it is the only create button. Reachable from Create, Home, workspace header, phone "Dodaj", palette
  ("create type X"), canvas quick-add ("Nowy składnik…" keeps the dragged source), I/O panel "Utwórz źródło…"
  (pre-wires the new component's output into the empty input).
- **Workspace**: header (chip, name, attention pill, Upload, New component) + tabs Składniki | Połączenia |
  Warianty (placeholder) | Zmiany | Członkowie (placeholder, shows role bindings) | Ustawienia | Kosz.
  List: Name, Type, Inputs (one glyph per input port: filled / ring = required missing / hollow / ✕ broken,
  coloured by data type, hover lists sources), Status pill, Modified, ⋯. Filters category / type / status / text
  in the URL; folders (click to enter, path + Up, New folder with Fabric naming rules, delete only when empty);
  footer counts. Zmiany: unsaved changesets, saved versions, export / import bundle. Ustawienia: name,
  description, stage (informational – **no stages strip anywhere**), folders, delete with typed confirmation.
  Kosz: restore (connectors come back), purge with typed name.
- **⋯ verbs (same everywhere)**: Otwórz, Pokaż połączenia, Ulubione, Duplikuj, Duplikuj z wejściami, Przenieś do
  folderu…, Zmień nazwę…, Usuń do kosza – destructive/structural ones show an Undo toast.
- **Connections canvas**: nodes 208 px, 4 px category stripe, type icon, name, status pill, inputs left /
  outputs right with glyph + label; ghost (dashed) nodes for cross-workspace sources; planned nodes dashed.
  Wires: 2 px bezier in data-type colour; pinned = pin badge mid-wire; broken = red + ✕ badge (stub when the
  source is gone); needs update / pinned-behind = dashed amber overlay; filtered connectors = funnel badge;
  `<title>` gives "type · policy". **Lineage** (read-only, auto layout by dependency depth, select highlights
  upstream and downstream, rest at 30 %). **Wire**: drag from an output glyph – compatible inputs grow and glow,
  others fade, a tooltip says "Ilości → ?"; drop on a port → `canConnect` / `connect`; drop on a node → port
  picker; drop on empty space or double-click → quick-add of compatible types (creates component + wire at the
  drop point); Esc cancels. Nodes can be dragged in Wire mode (positions in localStorage per workspace;
  "Ułóż automatycznie" resets). Pan (drag background), wheel zoom at cursor, zoom buttons, fit.
  Right pane: summary (counts, broken, needs update, legend) / node (ports, sources, consumers, Open,
  "Połącz z…") / connector (from, to, data type, scope/filter, last accepted + pin label, policy
  Na bieżąco / Po przeglądzie / Przypięte, Accept changes, Pin, Disconnect, **impact if removed** via
  `runtime.impact([core.disconnect])`). **Cycle refusal**: dialog with the closing path A → B → A, nodes
  outlined in red. **Keyboard**: nodes are focusable (roving), arrows move spatially, Enter opens, `C` opens
  "Połącz wyjście…" (choose output, then a target input from a list of compatible / not compatible ports),
  Delete on a selected wire disconnects (Undo toast).
- **Editor host**: header (tinted type icon, double-click-to-rename name, type, status, "v{type} · changed …"
  → Changes pane, canvas shortcut, pane toggle, ⋯ verbs), editor body = lazy plugin editor inside Suspense +
  error boundary (renders its own `ds/Ribbon`), right pane tabs Właściwości | Wejścia i wyjścia | Zmiany in
  `&pane=`. I/O panel: per input port its connectors with source, filter, policy pill, Accept when behind,
  ⋯ (open source, Live / Review, Pin, Accept, show in canvas, Disconnect), empty ports with "Połącz…" and
  "Utwórz źródło…"; per output its consumers with status and policy. Fallback editor for planned and unknown
  types with "Wejścia i wyjścia" as the one primary action.
- **Problems panel**: drawer (dialog on phone) aggregating `snapshot.problems` with severity pill
  (glyph + text), filters by severity and component, link to the owning editor with `&sel=urn`, Fix button
  dispatching `problem.fix.command` (Undo toast). Never blocks anything.

## Calm-UI checklist (E36-F02-S04) – review every screen against it
1. One primary (accent) button per area; everything else secondary or ghost.
2. "Needs attention" capped at 3 cards; when empty, one muted line – no celebration banners.
3. No auto-playing motion; the only animation is the inline status spinner glyph (stops under
   `prefers-reduced-motion`) and 120–200 ms transitions (0 ms under reduced motion).
4. Skeletons for loading tables/canvas/editors, never a spinner in the middle of a page.
5. Anything can be left half-done: drafts survive navigation (runtime draft), dialogs never destroy work,
   destructive actions are undoable via toast; confirmation only where undo can't help (purge, delete workspace).
6. Colour never alone: status = glyph + text, data type = colour + glyph shape + label, wires = colour + badge.
7. Empty state = one sentence + one primary action (+ optional secondary).
8. Native vocabulary only (test-enforced word list).

## Accessibility notes
Double focus ring on everything focusable (`--focus-ring`), skip link, landmarks (nav / main / complementary),
`aria-current` in rail and breadcrumb, dialog focus trap + restore, menus with arrow keys, tabs with roving
tabindex, table rows Enter-activatable, IconButton labels mandatory, tooltips also on keyboard focus, 44 px
controls on coarse pointers, port hit areas 20–28 px, every drag has a non-drag alternative (Connect dialog,
I/O panel "Połącz…", connector pane dropdowns, Auto layout instead of moving nodes).

## Known gaps / deviations (deliberate, R0)
- Rail is 64 px (not 56) so Polish labels ("Akceptacje", "Ustawienia") fit at 11 px; no hover-expand to 240 px.
- No multitasking tabs row, Object Explorer, variant switcher, notifications bell, minimap, canvas groups or
  multiple saved canvases yet (not in the R0 brief); Members / Variants / Library / Approvals are placeholders.
- Create hub shows planned types with a "Planowany" badge (brief) – E01-F04-S01 says hide them; flip with one
  filter in `CreatePage` if the tech lead prefers.
- Browse › Catalog is limited to the open workspace (request 4). Recent statuses only for the open workspace.
- Quick-add / New component wiring is two undo steps (request 1).
- Connector "mapping" dialog (`#/w/{ws}/k/{id}`) and the Cards view of the list are not built.
- Fonts load from Google Fonts like the existing app; offline they fall back to system UI fonts.

## Screenshots
`/home/claude/r0-shell/screens/` (not committed – repository holds code only): `desk-01…20-*.png` at 1440×900,
`phone-01…06-*.png` at 390×844 (DPR 2), plus `desk-09-canvas-wire-drag-dragging.png` (mid-drag with glowing /
faded ports). Produced from the production build served by `python3 -m http.server`.
