# UX v2 — implementation plan

Spec: [`ux-v2.md`](./ux-v2.md). This plan is grounded in the code as of branch `ux-v2/spec`. Paths are relative to
`app/src/` unless they start with `docs/` or `app/`.

## 0. What the code looks like today (findings that shape the plan)

| Area | Finding | Consequence |
|---|---|---|
| Two UI kits | `ds/` (`components.tsx` 516 lines: Button, IconButton, Pill, Input, Select, Segmented, Tooltip, Dialog, Sheet, Menu, Tabs, Toast, EmptyState, Banner, Skeleton, Table, Ribbon, Pane, Card; `ds.css`, `tokens.css`) is used by the shell. Editors may not import it: `sdk/boundaries.ts` lists `ds` in `FORBIDDEN_FOR_TYPES` and `FORBIDDEN_FOR_SDK`. Editors use `sdk/ui` (canvas primitives, `InspectorRows`, `ValueBox`, `Overlays`) and legacy classes from `sdk/ui/editors.css` (`.mh-editor .btn`, `.icon-btn`, its own copy of the colour variables). | The single kit must live where both shell and types may import it: **`sdk/ui/kit/`**. No boundary rule has to be loosened. |
| Editor frame already exists | `sdk/frame.ts` defines an optional `EditorFrame` (`setRibbon(tabs, home)`, `setStatus(items)`, `notify()`, lifecycle, `readOnly`, `prefs`) passed next to the frozen `EditorProps` (`sdk/plugin.ts`). 11 editors call `setRibbon`; the shell merges their tabs into four common tabs (Home / Insert / Analyze / View) in `shell/editor/EditorHost.tsx` (546 lines). | v2 **extends the frame** (`setChrome`) instead of touching the frozen `EditorProps`. The old `setRibbon` keeps working through an adapter. |
| No layout contract | Editors render their own regions: `fp-inspector`, `fp-status`, `fp-toast` (floorplan), `me-pane`, `me-status`, `me-ribbon` (model), `st-toolbar`, `st-side` (site), `sh-bar` (sheet), `sc-bar`, `fu-toolbar`, `el-tools`, `wk-tools`, `ul-toolbar`, `ph-tools`, `ph-side`, `docs-bar`, `lib-bar`, `cl-panel`. `types/{bathroom,furnishing,kitchen,lighting,plumbing}/kitview.tsx` are byte-identical copies. | Migration is per editor folder → naturally parallel. |
| Global CSS | 27 CSS files, 2 352 lines; `shell/shell.css` 556 lines in one file; no stylelint/eslint in `app/package.json`. | S0 splits `shell.css` by area; S7 adds a dependency-free CSS lint as a vitest test (same pattern as `ds/tokens.test.ts`). |
| Three navigation systems | Rail with workspaces flyout (`shell/chrome.tsx`), open-component tab bar (`shell/TabBar.tsx`, `shell/tabs.ts`, max 12, LRU), breadcrumb; plus phone bottom nav and phone switcher. | Rail "open parts" group replaces the tab bar; `tabs.ts` state is reused. |
| Toasts | 86 `toast(` call sites in 19 shell files, ~25 `notify` calls in editors, `useAutosave` toasts on failure (`shell/overlays.tsx`). `frame.notify` is a toast. | S1 introduces a `notify` service with routing; call sites migrate by area. |
| Raw states / errors | `ErrorBanner` prints `snap.error`; editors show `(e as Error).message` in toasts; several `Suspense fallback={null}`. | Kit `StateView` + rules in S1/S2. |
| Language | Polish-first: `shell/i18n.ts` (634 lines) stores `[pl, en]` tuples; `Prefs` default `locale: 'pl'` (`shell/format.ts`); `app/index.html` `lang="pl"`; `locale = 'pl'` parameter defaults in `ds/components.tsx` and `sdk/ui/*`. | S0 switches the default to English and prepares English-only authoring (see S0). |
| Workflows | `flows/` holds 19 workflow definitions (DAG of tasks, `flows/status.ts` computes task state and `nextStep`); `shell/flows/WorkflowView.tsx`, `TaskPanel`, `WorkflowPicker`, `pages/FlowStrip.tsx` render lanes. | Stages are a presentation over two built-in definitions; engine code is reused. |
| Dependencies | `shell/canvas/Canvas.tsx` (784 lines) + `graph.ts` (lineage and wire modes); `shell/editor/IOPanel.tsx` + `shell/mapping/`. | Diagram view reuses `graph.ts`; IO panel logic moves behind the Dependencies tab. |

## 1. Stages at a glance

```
S0 prep (serial, small) ──► S1a kit+tokens ──┬─► S1b shell chrome ───────────────┬─► S5 project + home ──┐
                                            ├─► S2 editor contract + adapter ──► S3 floorplan (pilot) ─┼─► S7 cleanup
                                            │                                   ├─► S4a model           │
                                            │                                   ├─► S4b site            │
                                            │                                   ├─► S4c sheet           │
                                            │                                   └─► S6a–e other editors │
                                            └─► S6p phone (after S1b) ───────────────────────────────────┘
```

| Stage | Goal | Depends on | Can run in parallel with | Owns (exclusive write) |
|---|---|---|---|---|
| **S0** | Mechanical prep: split shared files, English default, decisions recorded | – | nothing (serial, ≤ 1 day) | `AGENTS.md`, `shell/shell.css` split, `shell/i18n*`, `sdk/i18n.ts`, prefs default |
| **S1a** | Tokens + one UI kit | S0 | – (short; unblocks all) | `sdk/ui/kit/**`, `ds/**`, `sdk/boundaries.ts` |
| **S1b** | Shell: top bar, rail, breadcrumb, Ctrl K, notification service | S1a | S2, S6p (after its own shell parts land) | `shell/chrome.tsx`, `shell/main.tsx`, `shell/overlays.tsx`, `shell/router.ts`, `shell/TabBar.tsx`, `shell/tabs.ts`, `shell/notify/**`, `shell/parts.ts` (S5 reads it), `shell/css/chrome.css`, `shell/i18n/shell.ts` |
| **S2** | Editor contract (`EditorChrome`), frame v2 host, pane switcher, status bar, legacy adapter | S1a | S1b, S5 | `sdk/chrome.ts`, `sdk/frame.ts`, `sdk/conformance.ts`, `shell/editor/**`, `shell/commandRegistry.ts`, `shell/css/editor.css`, `shell/i18n/editor.ts` |
| **S3** | Floor plan editor on the contract (pilot; API freeze at the end) | S2 | S1b, S5 | `types/floorplan/**` |
| **S4a/b/c** | Model, Site, Sheet editors | S3 API freeze | each other, S5, S6 | `types/model/**` · `types/site/**` · `types/sheet/**` |
| **S5** | Project page (Parts, stages, Dependencies), Home, Projects | S1b | S2, S3, S4, S6 | `shell/pages/**`, `shell/canvas/**`, `shell/flows/**`, `shell/templates.ts`, `flows/stages.ts`, `shell/css/pages.css`, `shell/i18n/project.ts` |
| **S6a–e** | Remaining editors (five groups) | S3 API freeze | each other, S4, S5 | one group of `types/*` folders each |
| **S6p** | Phone layout (measure, view, walkthrough, comments) | S1b | S3–S6 | `shell/phone/**`, `types/survey/capture/**`, `shell/css/phone.css` |
| **S7** | Remove old kit, adapter, dead code; CSS lint | all | nothing (serial) | everything |

Rule for parallel agents: an agent writes only inside its "Owns" column. Anything needed in another agent's area is
requested through `docs/dev/INTERFACE_REQUESTS.md` (existing practice). `shell/i18n` and `shell/shell.css` are split
in S0 precisely so no two stages edit the same file.

Gate for every stage (AGENTS.md rule 5 plus UX gates):

```
cd app && npm run typecheck && npm test && npm run build
node docs/dev/e2e/run.mjs app/dist          # all flows, desktop + phone viewports
node docs/dev/a11y/audit.mjs app/dist       # zero violations
```

Tests use synthetic fixtures only (AGENTS.md rule 1); no project data, PDFs or photos are added in any stage.

---

## S0 — Prep: language, vocabulary, file splits

**Goal.** Make the later stages conflict-free and switch the product to English-first without changing layout.

**Changes**

1. **`AGENTS.md` rule 6** (needs the owner's explicit approval because it is a working rule): replace "Polish UI:
   Obszar roboczy, Składnik, Połączenie, Wejście/Wyjście" with "English UI: Project, Project part, Element,
   Dependency; see docs/design/ux-v2.md §2". Update the header comment of `shell/i18n.ts` the same way.
2. **English default.** `shell/format.ts` `DEFAULT.locale: 'en'`; `app/index.html` `lang="en"`; `locale = 'pl'`
   parameter defaults → `'en'` in `ds/components.tsx` (`StatusPill`, `MaturityBadge`) and `sdk/ui/{Overlays,
   ProvenanceGlyph,ValueBox,InspectorRows}.tsx`. Users with a stored `locale: 'pl'` keep Polish; a language choice
   stays in the account menu / Settings.
3. **i18n layer stays, English is the source.**
   - New `sdk/i18n.ts`: `type Text = string | { en: string; pl?: string }`, `msg(locale, text)` with **fallback to
     English**. `sdk/plugin.ts` `Localized` becomes `{ en: string; pl?: string }` (a loosening, additive – needs the
     tech lead's sign-off because the file is marked frozen).
   - `shell/i18n.ts` is split into `shell/i18n/{index,shell,editor,project,legacy}.ts`. New v2 keys are
     `key: 'English text'` (English only). Existing `[pl, en]` tuples move unchanged into `legacy.ts` and are deleted
     as their screens are replaced. `t()` resolves: v2 key → English (Polish overlay file `i18n/pl.ts` may exist but
     **is not maintained for new strings until the translation phase**).
   - New strings are written in English only, always through a key (`t('…')`) in the shell or a `Text` in plugins.
     `shell/i18n.test.ts` gains a check: no v2 key has an empty English value.
4. **Hard-coded Polish to move to keys** (inventory; each owner stage fixes its own area):

   | Where | What | Fixed in |
   |---|---|---|
   | `shell/**` | 77 `locale === 'pl' ? '…' : '…'` ternaries (e.g. `shell/chrome.tsx` "Eksplorator obiektów", `shell/main.tsx` "Przejdź do treści", `EditorHost.tsx` "Szablony", "Utworzono …", "Szczegóły składnika", "Zamknij podział", "Importuj plik…") | S1b, S2, S5 by file ownership |
   | `shell/undoScope.ts` | `OUT_OF_SCOPE_PL` / `_EN` constants | S1b |
   | `shell/format.ts` | `'przed chwilą'`, `pl-PL` number/date formats chosen by ternary | S0 (use `Intl` with the locale tag) |
   | `ds/components.tsx` | Polish default props: `removeLabel = 'Usuń'`, `closeLabel = 'Zamknij'` (Dialog, Sheet), `label = 'Wstążka'` (Ribbon ×2), `collapseLabel = 'Zwiń panel'`, `expandLabel = 'Rozwiń panel'` | S1a (kit components take labels from a kit string table) |
   | `sdk/ui/i18n.ts` and editors | `L(locale)(pl, en)` helper with Polish first; 12 editor files define `const t = (pl, en) => …`; 46 ternaries in `types/**`, 12 in `sdk/**` | each editor's migration stage (S3, S4, S6) switches to `msg()` with English first |
   | `types/sheet/**` | a Polish-only helper `const t = (pl: string) => pl` | S4c |
   | `flows/model.ts`, `flows/library.ts` | task-kind **ids** in Polish (`'zmierz'`, `'wyceń'`, `'udokumentuj'` …), workflow ids (`'rzut-2d'`, `'remont'`), `slugify(…, 'zadanie')`, import errors matched by `/wersja/` in tests | ids are persisted in workspace settings → **do not rename** (would need a migration); only labels and error texts move to keys (S5) |
   | Check messages | `Problem.message` (`core/model.ts`) is one plain string produced by plugin checks, not localisable | S2: additive `Problem.text?: Text` and `basis?`; checks emit English (S3–S6 per type) |
   | `docs/dev/e2e/run.mjs`, `docs/dev/a11y/audit.mjs`, `docs/dev/perf/lib.mjs` | flows find controls by Polish labels ("Nowy dom (projekt od zera)") | S0: scripts set the locale explicitly and select by `data-testid`; S1b/S5 update labels |

5. **Split `shell/shell.css`** into `shell/css/{base,chrome,editor,pages,phone}.css` (pure move, imported from
   `shell/main.tsx` in the same order).
6. Record the decisions that conflict with existing docs: mark `ux.md` §2.5/§3/§4.4–4.9 and the UI section of
   `EXPERIENCE-MODES.md` as superseded by `ux-v2.md`.

**Tests.** Existing suite unchanged; `shell/i18n.test.ts` extended; e2e runs with `locale=en` and again with
`locale=pl` (smoke) to prove the fallback.

**Acceptance.** App starts in English for a fresh profile; no visual change other than language; gates green.

**Risk.** Low. English strings of the legacy screens are of mixed quality (they were the secondary language) – they
are replaced with the screens in S1b–S6, not polished here.

---

## S1a — Tokens and one UI kit

**Goal.** One kit importable by shell and editors; `--control-border` in place.

**Files**

- `ds/tokens.css`, `ds/tokens.ts`: add `--control-border: #7D8694` / `controlBorder` (kept in sync by
  `ds/tokens.test.ts`); add `--status-bar-h: 28px`, `--rail-w: 72px`, `--topbar-h: 48px`, `--pane-w: 340px`.
- **Create `sdk/ui/kit/`**: `index.ts`, `kit.css`, `tokens.css` (moved), `strings.ts` (English default labels,
  overridable), and components. Move from `ds/components.tsx`: Button, IconButton, Pill, StatusPill, Kbd, Input,
  Select, SearchBox, Segmented, Tooltip, Dialog, Sheet, Menu, Tabs, EmptyState, Banner, Skeleton, Table, Card, hooks.
  New: `Field` / `FieldRow` (label, hint, error, `aria-describedby`), `Checkbox`, `NumberField` (unit suffix, typed
  dimensions; absorbs `sdk/ui/ValueBox`), `Disclosure` ("More settings"), `StateView` (empty / loading / error /
  nothing-selected with the copy pattern of spec §8), `RemarkCard` (To fix / To consider), `ListRows`, `CatalogGrid`,
  `PageStrip`, `Toolbar` (roving tabindex), `Icon` (merge `ds/icons.tsx` and `sdk/ui/Icon.tsx`).
- `ds/index.ts` becomes a re-export shim of `sdk/ui/kit` (so the shell compiles unchanged); `sdk/ui/index.ts`
  re-exports the kit. `InspectorRows`, `ParamRow`, `InspectorHeader` become thin wrappers over `Field`.
- `sdk/boundaries.ts`: no rule change needed (types may import `sdk/`); add a rule that `sdk/ui/kit` imports nothing
  outside `sdk/` and React.
- `sdk/ui/editors.css`: the duplicated colour variables are replaced by the tokens; `.btn`, `.icon-btn` are
  aliased to kit classes (deleted in S7).
- All inputs, selects, search boxes, checkboxes, segmented controls and secondary buttons use
  `--control-border`.

**Tests.** `sdk/ui/kit/kit.test.tsx` (roles, names, keyboard for Tabs, Menu, Toolbar, Disclosure, Segmented);
`ds/tokens.test.ts` extended with a contrast table test (every text/background pair and `--control-border` computed
≥ required ratio); snapshot of the gallery (`SettingsPage` › `DsGallery`).

**Acceptance.** Shell and editors render from one stylesheet for buttons/inputs; audit passes (1.4.11 now checks
control borders – extend `docs/dev/a11y/audit.mjs` with a border-contrast rule for form controls); bundle size
within `scripts/check-dist.mjs` budgets.

**Risk.** Medium: visual regressions across all editors when `.btn` is aliased. Mitigation: alias first (no markup
change), screenshot diff of each editor from `docs/dev/agents/browser.mjs`.

---

## S1b — Shell: top bar, rail, breadcrumb, Ctrl K, notifications

**Goal.** The v2 shell on every page; one navigation system; the notification policy in code.

**Files**

- `shell/chrome.tsx`: rewrite `TopBar` (logo cell, `Breadcrumb` with part switcher menu, search/command field,
  save state, Notifications, Share, account) and `Rail` (Home, Projects, Catalog · open project + open parts · Help,
  Settings). Remove the workspaces flyout, Assistant, Approvals, Sources, Create, Browse items; remove Undo/Redo,
  Problems and Object-explorer buttons from the top bar.
- `shell/TabBar.tsx` → deleted from the layout; `shell/tabs.ts` keeps the open-parts model (limit 5 per project in
  the rail, same LRU logic and lifecycle prompts). `PhoneSwitcher` goes to S6p.
- `shell/router.ts`: new routes `#/projects`, `#/catalog`; `WorkspaceTab` `'components' → 'parts'`,
  `'connections' → 'dependencies'`, `'changes' → 'history'`; `EditorPane = 'props' | 'check' | 'list' | 'catalog' |
  'comments'`. Old hashes (`#/create`, `#/browse`, `#/library`, `#/approvals`, `#/sources`, `/connections`,
  `?pane=io|yaml|changes`) redirect through the existing legacy-redirect path in `parseRoute`; `router.test.ts`
  covers each.
- `shell/overlays.tsx`: `CommandPalette` becomes the dropdown of the top-bar field (same component, anchored;
  sources: `commandRegistry` editor commands → parts/elements → projects → catalog → help). `ProblemsPanel` removed
  from the layout (logic reused by the Check pane in S2). `useAutosave`: no toast – sets save state, raises a
  notification after the third failure.
- **Create `shell/notify/`**: `notify.ts`, `NotificationsMenu.tsx`, `PartBanner.tsx`, `notify.test.ts`.

  ```ts
  type Notice =
    | { kind: 'result'; text: Text; undo?: () => void }                      // → status bar (or page status line)
    | { kind: 'refreshed'; text: Text; action?: { label: Text; run(): void } } // → status bar, right side
    | { kind: 'decision'; id: string; part?: ComponentId; title: Text; body: Text;
        actions: { label: Text; run(): void; primary?: boolean }[] }           // → Notifications + banner on the part
    | { kind: 'error'; text: Text; details?: string; action?: { label: Text; run(): void } } // → inline/banner
    | { kind: 'transient'; text: Text };                                        // → the single toast
  notify(n: Notice): void
  ```

  One transient at a time (replace, not stack). `ToastProvider`/`useToast` stay exported but `useToast` becomes a
  wrapper that classifies: `action` present or tone success/neutral → `result`; tone `danger` → `error`. This makes
  all 86 call sites obey the policy on day one; S1b/S2/S5 then replace them with explicit `notify()` in their own
  files.
- `shell/main.tsx`: mount `NotificationsMenu`, remove `TabBar`, Assistant pane toggle moves to a `Ctrl K` command
  (`Ctrl J` kept).
- `shell/context.tsx`, `shell/format.ts`: preference `mode: 'basic' | 'pro'` (default `'basic'`); remove
  `ribbonSimple` (migrate stored value: ignore). Stored in the per-user prefs store (the `PrefsStore` the host
  passes in) so it follows the user; `exportPrefs`/`importPrefs` include it.
- `shell/css/chrome.css`, `shell/i18n/shell.ts`.

**Share / Notifications scope in this stage.** Share opens the existing members UI (`MembersTab` content) in a
dialog. Notifications lists `decision` notices raised by the app (to-review parts, save failures, pinned-dependent
impact that today opens `impactModal`). Cross-user notifications need server support and are out of scope.

**Tests.** `router.test.ts` (new routes + redirects), `notify.test.ts` (routing table, one-at-a-time, autosave
policy), `chrome.test.tsx` (landmarks, `aria-current`, breadcrumb switcher keyboard), e2e: new flow `shell-nav`
(Home → Projects → project → part via rail → switch part via breadcrumb → Ctrl K "floor plan" → Enter).

**Acceptance.** Every page shows the same 48 px bar and 72 px rail; no tab strip; no toast on autosave; at most one
transient message visible in any e2e flow; audit zero violations on Home, Projects, project page, settings; old
deep links still open the right screen.

**Risk.** Medium. Power users lose the 12-tab bar (mitigation: `Alt 1…5`, Ctrl K recents). Legacy pages still
contain Polish-era layouts until S5.

---

## S2 — Editor contract, pane switcher, status bar, adapter

**Goal.** One frame for every editor; editors declare chrome instead of rendering it; old editors keep working.

### New SDK API (`sdk/chrome.ts`, exported from `sdk/index.ts`)

```ts
import type { ReactNode } from 'react';
import type { Text } from './i18n';
import type { Urn } from '../core/model';

export interface ChromeCommand {
  id: string;                       // stable, namespaced: 'floorplan.wall'
  label: Text;                      // always shown
  icon: string;                     // 24×24 path data
  kind?: 'tool' | 'action' | 'menu';       // default 'action'
  shortcut?: string;                // tools: single letter, active only while the canvas has focus
  active?: boolean;                 // tools / toggles → aria-pressed
  disabled?: false | { reason: Text };     // a reason is mandatory when disabled
  groupStart?: boolean;             // thin separator before this command
  items?: ChromeCommand[];          // kind 'menu' (e.g. "More tools")
  keywords?: string[];              // extra Ctrl K matches
  run?(): void;
}

export interface ChromeTab { id: string; label: Text; commands: ChromeCommand[] }      // ≤ 3 tabs, ≤ 7 commands

export interface ObjectToolbar {
  label: Text;                                              // "Actions for: Living room"
  anchor: { x: number; y: number; width: number; height: number };   // selection bounds, px in the canvas box
  actions: ChromeCommand[];                                 // ≤ 4
  more?: ChromeCommand[];                                   // "More" menu = context menu
}

export type ViewItem =
  | { type: 'select'; id: string; label: Text; value: string; options: { value: string; label: Text }[]; onChange(v: string): void }
  | { type: 'segmented'; id: string; label: Text; value: string; options: { value: string; label: Text }[]; onChange(v: string): void }
  | { type: 'toggle'; id: string; label: Text; on: boolean; onChange(on: boolean): void };
export interface ViewBar {
  items: ViewItem[];                                        // ≤ 4
  zoom?: { percent: number; zoomIn(): void; zoomOut(): void; fit(): void };   // host renders the controls
}

export type PaneId = 'props' | 'check' | 'list' | 'catalog' | 'comments';
export interface PaneContext { mode: 'basic' | 'pro'; readOnly: boolean }
export interface PaneSlot { subtitle?: Text; render(ctx: PaneContext): ReactNode }
export interface ChromePanes {
  props: PaneSlot;                  // required; content built from kit <PropsSection tier="main|more|technical">
  list?: PaneSlot;                  // kit <ListRows>
  catalog?: PaneSlot;               // kit <CatalogGrid>
  check?: { actions?: ChromeCommand[] };     // Check and Comments are host-owned
}

export interface ChromeStatus {
  hint: Text;                                              // tool / selection hint (left)
  facts?: { id: string; text: Text; pro?: boolean }[];    // units, scale, coordinates (pro-only when flagged)
}

export interface EditorChrome {
  tabs: ChromeTab[];
  activeTab?: string;               // editor may switch tabs (e.g. after choosing a tool)
  trailing?: ChromeCommand[];       // ≤ 1, e.g. Sheets "Export ▾" (left of Undo/Redo)
  objectToolbar?: ObjectToolbar | null;
  viewBar?: ViewBar;
  panes: ChromePanes;
  status: ChromeStatus;
  canvasSummary: Text;              // accessible description of the canvas
  more?: ChromeCommand[];           // Ctrl K only
  elementLabel?(urn: Urn): Text | undefined;   // names for Check / Comments / "Show on the plan"
}
```

`sdk/frame.ts` additions (optional members, non-breaking; `EditorProps` is untouched):

```ts
export interface EditorFrame {
  // …existing members…
  /** v2: declare the whole chrome. Calling it switches the host from the legacy adapter to the contract. */
  setChrome?(chrome: EditorChrome): void;
  readonly mode?: 'basic' | 'pro';
  openPane?(pane: PaneId | null): void;
  /** Result of the user's own action → status bar (replaces notify for results). */
  report?(text: Text, opts?: { undo?: boolean }): void;
  /** Reveal elements from host panes ("Show on the plan"): the editor registers how. */
  onReveal?(handler: (urns: Urn[]) => void): () => void;
}
/** Hook for editors: memoises, publishes on change, clears on unmount. */
export function useEditorChrome(props: EditorProps, build: () => EditorChrome, deps: unknown[]): EditorFrame | undefined;
```

`core/model.ts` `Problem` (additive): `text?: Text`, `basis?: { kind: 'regulation' | 'practice' | 'print'; label:
string }`. Check-pane mapping: `severity: 'error' | 'warning'` with `basis.kind !== 'practice'` → **To fix**;
`'info'` or `practice` → **To consider**. The existing `fix: { label, command }` drives the one-click fix button and
`source.label` the "Basis:" line.

### Host (`shell/editor/`)

- **Create** `shell/editor/v2/EditorFrameV2.tsx` (layout grid: ribbon / canvas / pane / switcher / status),
  `RibbonV2.tsx` (tablist + toolbar, Undo/Redo, Basic|Pro), `ObjectToolbarLayer.tsx` (positions, flips, hides while
  a tool is busy), `ViewBarHost.tsx`, `PaneSwitcher.tsx`, `panes/{PropsPane,CheckPane,ListPane,CatalogPane,
  CommentsPane}.tsx`, `StatusBar.tsx`, `legacyAdapter.ts`, `chromeLimits.ts`.
- `shell/editor/EditorHost.tsx` shrinks to data wiring (component loading, past versions, dispatch guards, frame
  object, impact) and renders `EditorFrameV2`. Removed from it: header row (`sh-edhead`), common ribbon tabs,
  `Tabs` pane header with io/yaml/changes, `PhoneToolbar` (S6p), missing-input bar (→ one `PartBanner`).
  `IOPanel`, `YamlPanel`, `ChangesPanel`, `DetailsPage`, `OptionsBar` stay as files and open from `Ctrl K`
  (dialog-sized) until S5 gives Dependencies and History their homes.
- `CheckPane` uses `snap.problems` filtered by component (logic lifted from `ProblemsPanel`), fix buttons dispatch
  `Problem.fix.command`, "Show on the plan" calls the `onReveal` handler.
- `CommentsPane`: empty state + **Share project** only (no comment model yet; see risks).
- `shell/commandRegistry.ts`: publishes `ChromeCommand`s (tabs, object toolbar, `more`) to Ctrl K.
- `StatusBar`: left `chrome.status.hint`, then `report()` results; right: impact line (existing `LastImpact`
  logic: "Refreshed n linked parts · Show changes"), units. `frame.notify` routes to `notify()` (S1b).
- Keyboard: `F6`/`Shift F6` region cycling, `Ctrl .` pane, `Alt F10` object toolbar, tool letters only while the
  canvas has focus (uses `sdk/ui/keyboard.ts` schemes).

### Migration approach — the adapter

`legacyAdapter.ts` builds an `EditorChrome` for any editor that has **not** called `setChrome`:

| Legacy input | Adapted to |
|---|---|
| `setRibbon(tabs, home)` – home groups | tab 1 "Tools": first 7 commands, the rest in "More tools" |
| legacy tabs with id `insert` | tab "Insert" (7 + More tools) |
| legacy tabs with id `analyze` | tab "Check" |
| legacy tabs with id `view` and any further tabs | `more` (Ctrl K) and a "View options" menu in the view bar |
| `setStatus(items)` | `status.facts`; hint = first item |
| `notify(msg, tone)` | `notify()` routing |
| no props slot | Properties pane shows the existing generic `PropsPanel` (part-level properties); the editor's own side panel stays inside its canvas area until migrated |

An editor is "migrated" when it calls `useEditorChrome` and renders nothing but the canvas. A dev-mode badge
("legacy chrome") marks adapted editors; `sdk/conformance.ts` reports the status per type.

### Tests

- `sdk/conformance.ts`: new checks for migrated editors, run in `sdk/conformance.test.ts` for every plugin –
  `chrome.tabs ≤ 3`, `≤ 7` commands per tab, object toolbar `≤ 4` actions, every command has label + icon,
  disabled has a reason, `canvasSummary` non-empty, props pane renders ≤ 6 main-tier fields in Basic for each
  fixture selection, Basic and Pro expose the same command ids.
- `shell/editor/v2/*.test.tsx`: pane switcher (one pane, click active collapses, `aria-expanded`), ribbon keyboard,
  status bar live region, adapter mapping table, limits.
- e2e: `editor-contract` flow on the demo editor (`shell/dev/DemoEditor.tsx` is migrated here as the reference
  implementation) and on one legacy editor through the adapter.
- `docs/dev/a11y/audit.mjs`: add editor states (each pane open, Basic and Pro).

**Acceptance.** All 20 real editors open inside the new frame through the adapter with no lost command (a test
asserts every legacy command id is reachable in a tab, the More tools menu or Ctrl K); the demo editor uses
`setChrome`; gates green.

**Risk.** High (largest refactor: `EditorHost.tsx`). Legacy editors show two side panels during the transition.
Split view (`SplitHost`, `?split=`) must keep working: the secondary frame renders without pane switcher. The
frozen-interface rule in `sdk/plugin.ts`/`sdk/frame.ts` requires the tech lead's approval of the additions.

---

## S3 — Floor plan editor (pilot, then API freeze)

**Goal.** `types/floorplan` matches `Plan.dc.html`; lessons fold back into the API before others start.

**Files.** `types/floorplan/editor/Editor.tsx` (633 lines): replace the `frame.setRibbon` block (lines ~390–418)
with `useEditorChrome`; delete `fp-inspector`, `fp-status`, `fp-toast`, the snaps/filter `<details>` and the phone
`BottomSheet` branch. `Inspector.tsx` → `PropsPane` content with tiers (main: Name, Function, Area, Height; more:
Ventilation, Flooring, Clear height; technical: Room number, Dimension source, Perimeter, Volume). New
`editor/chrome.ts` (tabs per spec §9), `editor/ListPane.tsx` (rooms, windows, doors), `editor/CatalogPane.tsx`
(uses `library.ts`), `editor/objectActions.ts` (per element kind; reuses `ctxItems`). `editor/editor.css` loses
toolbar/inspector rules. `RoomHeight.tsx` popover → Properties field + on-object action.

**Mapping of today's commands.** select/wall/room → Draw; `opening` → two commands Door / Window (same tool,
preset kind); dimension → Draw; move/copy/rotate/mirror/array/match/trace → More tools; text → Insert; underlay
toggles, ghost level, heights, snapping, snap kinds, selection filter, shortcuts → view bar "View options" /
Ctrl K; levels → view-bar level picker (`openLevel`). Insert › "Stairs with railing", "Furniture", "Room schedule",
"Phone measurement" start flows in *other* parts via `props.transact` / `props.openComponent` (types cannot import
each other); they appear only when the target type is registered.

**Tests.** Existing `editor.test.ts`, `ux-plan.test.ts`, `snapshots.test.ts` updated; new `chrome.test.ts`
(conformance limits, tool ↔ `aria-pressed`, object actions per kind); e2e `new-house` and `r07-replay` rewritten
to the new chrome; new e2e `plan-keyboard` (select a room from the List pane, change its name and a dimension by
keyboard, apply a Check fix, undo).

**Acceptance.** Screen matches the mockup regions; no editor-owned toolbar/panel/status remains; Check pane fix
"Enlarge window…"-style commands work for every check that has `fix`; keyboard-only path passes; audit zero
violations with each pane open; performance budget of `docs/dev/perf` unchanged (chrome updates must not re-render
the canvas: `useEditorChrome` deps are explicit).

**API freeze.** At the end of S3 `sdk/chrome.ts` is declared stable in `docs/dev/INTERFACE_REQUESTS.md`; S4 and S6
start from that version.

**Risk.** Medium–high: the busiest editor; ribbon re-publishing on every tool change (today keyed by
`ribbonKey`) can cause render churn.

---

## S4 — Model, Site, Sheet (three parallel agents)

| | S4a `types/model` | S4b `types/site` | S4c `types/sheet` |
|---|---|---|---|
| Mockup | `View3D.dc.html` | `Site.dc.html` | `Sheets.dc.html` |
| Main files | `editor/ModelEditor.tsx` (766), `editor/Panels.tsx`, `HeightPanel.tsx`, `SitePanel.tsx`, `ViewCube.tsx`, `model.css` | `editor.tsx` (679), `MapView.tsx`, `View3D.tsx`, `site.css` | `editor/SheetEditor.tsx` (312), `sheet.css` |
| Chrome | Tabs Roof / Present / Check; view bar Outside \| Walk \| Top + sun; panes P C K M | Tabs Draw / Insert / Check; view bar Plan \| Terrain 3D, map, shadow; panes P C L K M; "Plot balance" block | Tabs Sheet / Check; trailing Export ▾; page strip; panes P C M; decision banner via `notify({kind:'decision'})` |
| Moves to view bar / Ctrl K | 2D/3D/split, levels, cutaway, camera views, quality, edges, X-ray, categories, saved views, PNG | pan (default gesture), info, CRS/coordinates → status facts (Pro) | arrange per sheet / grid, issue revision → More tools |
| Removes | `me-pane`, `me-status`, `me-ribbon`, `me-navbtns` | `st-toolbar`, `st-side` tab panel | `sh-bar`, 5 `notify` toasts |
| Extra | canvas keyboard: orbit with arrows, Walk mode; WebGL failure → `StateView` error | map keyboard pan/zoom; offline map notice → banner | "To review" state after upstream change |

**Tests.** Each: `chrome.test.ts`, updated type tests, e2e flow (`model-roof`, `site-plot`, `sheet-export`), audit
with panes open. **Acceptance** as S3. **Risk.** Mockups contain commands with no implementation today (dormer,
roof window, chimney, walkthrough link, panorama; terrain, driveway, terrace, fence, plants; DWG/IFC export). These
are *not* part of S4: ship existing commands in the new layout, list the gaps in `docs/design/backlog.csv`.

---

## S5 — Project page, Dependencies, stages, Home

**Goal.** `Main.dc.html`, `Project.dc.html`, `Lineage.dc.html`.

**Files**

- `shell/pages/hubs.tsx`: `HomePage` (Continue working, facts, Start a new project cards mapped to
  `shell/templates.ts` ids `new-house`, `existing-pdf`, `measure`, `blank-plot`, other: `one-room`, open file; "Ready
  layout from the catalog" only when a catalog template exists); `CreatePage` and `BrowsePage` removed (routes
  redirect); new `ProjectsPage`.
- `shell/pages/workspace.tsx` → project page: header + facts + `StageStrip` + `NextStep` + tabs Parts /
  Dependencies / Variants / History. Parts table grouped Building / Surroundings / Numbers and documents (derived
  from manifest `category`: building; site; money + deliverables; interiors and services under Building; sources
  listed under a collapsed "Files and measurements"). Members/Settings/Recycle tabs move to Share / Settings /
  History.
- **Create `flows/stages.ts`** (pure): `StageSet` for `'new-house'` (6) and `'renovation'` (3), each stage = a set of
  type ids + completion rule; `stageStatus(state, statuses)` built on `flows/status.ts`; `nextStep()` reuses
  `flows/status.ts nextStep` and the top "To fix" problem. Starting point stored as
  `workspace.settings.startingPoint` (settings is an open `Record<string, Json>`; written by the template plan in
  `shell/templates.ts`; default for existing projects: `'renovation'` when created from `one-room`, else
  `'new-house'`, inferred from the parts present).
- `shell/flows/{WorkflowView,TaskPanel,WorkflowPicker}.tsx`, `pages/FlowStrip.tsx`, `flowsMount.tsx`
  (`WorkflowAutoAssign`): removed from the page; kept reachable via Ctrl K ("Custom workflows") until the owner
  decides their fate. Stored workflow instances are not migrated or deleted.
- **Create `shell/pages/Dependencies.tsx`**: Diagram (four columns Sources → Base drawings → Made automatically →
  Results, from `shell/canvas/graph.ts` layering) and Table (Part / Uses / Affects / State); selection panel with
  the last change and per-dependent effect (data: existing `rx.lastImpact()` / `LastImpact.summary`), "Undo this
  change everywhere" (= `runtime.undo()` of that changeset), "Review sheet …". Editing dependencies: "Uses" cell
  opens the picker built from `IOPanel` logic and `shell/mapping`. `shell/canvas/Canvas.tsx` stays as "Edit
  connections" (command inside Dependencies), no longer a tab or a landing page.
- `shell/NewComponentSheet.tsx` → "New part" menu with the 10 entries; an entry creates a type or a template
  (several types in one `transact`).
- `shell/typeTemplates.tsx`, `shell/templates.ts`: templates land in the first part's editor (never the canvas).

**Tests.** `flows/stages.test.ts` (stage sets, status, never-locks: every part opens regardless of stage),
`pages/dependencies.test.ts` (table rows from a synthetic graph), `templates.test.ts` (starting point), e2e:
`new-house`, `pdf-start` (lands in the editor, not the canvas), new `deps-review` (move a wall → Dependencies shows
effects → undo everywhere), `canvas-keys` retargeted to the Diagram.

**Acceptance.** Mockup parity for the three pages; no "workflow" wording; Dependencies is the default view of
relations; old `/connections` links open Dependencies › Diagram; audit zero violations incl. reflow at 320 px.

**Risk.** Medium. "Estimated cost", "Net area", "Rooms" facts depend on parts that may not exist (show "—" with a
hint, never zero). Per-dependent change descriptions ("Living room +0.42 m²") need each type to describe its diff;
start with counts and state, add descriptions per type later.

---

## S6 — Remaining editors and phone

Five editor groups, one agent each, plus the phone agent; all parallel.

| Group | Folders | Notes |
|---|---|---|
| S6a interiors kit | `types/{bathroom,furnishing,kitchen,lighting,plumbing}` | The five identical `kitview.tsx` copies collapse into one `sdk/ui/KitView.tsx` (request to the S2 owner of `sdk/`); one shared chrome builder per type. |
| S6b finishes | `types/{cladding,room}` | Variant `OptionsBar` → "Compare variants" + Variants tab. |
| S6c sources | `types/{documents,underlay,photos,survey}` | 8 + 2 toasts → `report()`; upload errors inline. |
| S6d derived | `types/{section,schedule,render}` | Schedule: data grid is the canvas; full grid keyboard pattern. |
| S6e catalog | `types/library` + `shell/pages/misc.tsx` `LibraryPage` → Catalog page | |
| Stubs | `types/{assistant,costs,decision,garden}` | Planned placeholders: `sdk/ui/PlannedEditor.tsx` adopts `StateView`; hidden from "New part" unless `maturity !== 'planned'`. |

**S6p phone** (`shell/phone/**` new: `PhoneShell.tsx`, `PhoneNav.tsx` (Project · Measure · 3D walkthrough ·
Comments), `PartViewer.tsx` read-only viewer with bottom sheet; `shell/pages/capture.tsx` and
`types/survey/capture/**` → Measure screen per `Phone.dc.html`). Removes `BottomNav`, `PhoneSwitcher`, `PhoneToolbar`
and editor phone branches (`sdk/ui/Overlays.tsx useIsPhone` consumers render read-only). `frame.readOnly` is forced
on phones, so editors need no phone code.

**Tests.** Per group as S4. Phone: e2e flows on the 390 × 844 viewport are redefined – `phone-capture` (measure
four walls offline, sync), `phone-view` (open plan read-only, tap room, see properties, add comment placeholder),
`phone-walk`; desktop-only flows stop running on the phone viewport. Audit on the phone viewport (targets ≥ 44 px).

**Acceptance.** No legacy-chrome badge on any registered type; phone shows no drawing tools; gates green.

**Risk.** Phone: this **removes** working phone editing (floor plan touch editing, keypad value box,
`PhoneToolbar`). It follows the owner's decision but is a functional regression for anyone drawing on a phone;
tablets keep full editing. Comments on the phone have no backend yet.

---

## S7 — Cleanup and guard rails (serial)

> **Done 2026-12-08** (branch `v2/s7-cleanup`). What was removed, kept and left as follow-ups:
> `docs/dev/INTERFACE_REQUESTS.md` › "UXV2-S7 – cleanup". Guards: `app/src/sdk/ui/css-lint.test.ts`,
> `app/src/deadcode.test.ts`.

- Delete `ds/` (shim), `sdk/ui/editors.css` legacy classes, `legacyAdapter.ts`, `EditorFrame.setRibbon` /
  `setStatus` / `notify` (major bump of the SDK surface, noted in `docs/dev/INTERFACE_REQUESTS.md`),
  `shell/TabBar.tsx`, `shell/flows/*` views if the owner confirms, `shell/i18n/legacy.ts`, `ToastProvider` stacking,
  `FORBIDDEN_*` entry `ds`.
- **CSS lint as a test** (`sdk/ui/kit/css-lint.test.ts`, no new dependency): (1) no hex/rgb colour literals outside
  `tokens.css`; (2) every selector in `types/<name>/*.css` starts with that type's prefix class and contains no
  element-only selectors; (3) no `.btn`, `.icon-btn`, toolbar/inspector/status class names in `types/**`; (4) no
  `!important`; (5) font sizes and radii only from tokens; (6) `shell/css/*` selectors start with `.sh-`.
- **Boundary/contract tests**: `sdk/boundaries.test.ts` – types may not import `react-dom` portals for chrome; a
  test greps `types/**` for `role="toolbar"`, `<aside`, `role="status"` (must come from the host).
- i18n test: no `locale === 'pl'` ternaries and no `(pl, en)` helpers left in `shell/**`, `sdk/**`, `types/**`.
- Docs: retire `ux.md` sections, update `docs/dev/SHELL_NOTES.md`, `PLUGINS_NOTES.md`, `types/README.md`
  ("how to declare chrome").

**Acceptance.** Gates green; bundle smaller than before S1 (one kit); the three lint tests fail on a seeded
violation.

**Risk.** Low, but only after every editor is migrated; removing `setRibbon` breaks any out-of-tree plugin.

---

## 2. Cross-cutting acceptance (definition of done for v2)

1. Every page uses the v2 shell; every editor uses the contract; conformance limits pass for all types.
2. `node docs/dev/a11y/audit.mjs app/dist` reports zero violations for: Home, Projects, Project (Parts,
   Dependencies), every editor × every pane × Basic/Pro, phone Measure. Manual keyboard-only and screen-reader pass
   recorded per stage in `docs/dev/a11y/`.
3. `node docs/dev/e2e/run.mjs app/dist` passes; flows never see more than one transient message; no flow depends
   on Polish labels.
4. No toast on autosave; no raw error text outside a "Details" disclosure (a test renders each `StateView` error
   with a synthetic exception).
5. Basic/Pro: identical command sets; preference survives reload and project switch.
6. English is the default; switching to Polish shows English for any untranslated v2 string (no missing keys).
7. No project data in the repository (AGENTS.md rule 1): fixtures are synthetic.

## 3. Risks and decisions that conflict with the code

| # | Decision / spec item | What the code says | Proposed resolution |
|---|---|---|---|
| 1 | English UI, vocabulary "Project / Project part" | `AGENTS.md` rule 6 and `shell/i18n.ts` mandate Polish UI with Obszar roboczy / Składnik / Połączenie | Owner updates rule 6 in S0; internal identifiers (workspace, component, connector) stay in code and data. |
| 2 | Editors declare chrome through the SDK | `sdk/plugin.ts` is a "FROZEN INTERFACE"; frame extras are optional | Extend `EditorFrame` only (optional members); tech-lead approval; remove legacy members in S7 as a major change. |
| 3 | One UI kit | Types are forbidden to import `ds` (`sdk/boundaries.ts`) | Kit lives in `sdk/ui/kit`; `ds` becomes a shim, then is deleted. |
| 4 | Basic/Pro = density only, per user | `EXPERIENCE-MODES.md` (same date) defines three modes where Basic *generates and hides* data, plus a "Building" mode; prefs already have `ribbonSimple` and `display.density` | v2 switch replaces `ribbonSimple`; `density` stays a separate comfort setting; the three-mode document needs an owner decision (flagged, not implemented). |
| 5 | Stages per starting point (6 / 3) | `Workspace.kind` is `'house' \| 'library' \| 'sandbox'`; no starting point; 19 free-form workflows with Polish ids, several instances per project | `settings.startingPoint` + `flows/stages.ts`; workflows hidden, data kept. Renovation stage names 1 and 3 are not in the mockups. |
| 6 | Comments pane, Notifications, Share | No comment model, no notification store; sharing = roles table in the members tab; Approvals is a placeholder page | Ship panes/menus with honest empty states in S2/S1b; a comment contract (versioned, through commands – AGENTS.md rules 3–4) is separate backend work and blocks "phone comments". |
| 7 | Rail lists open parts; no tab bar | `TabBar` supports 12 tabs across projects, drag reorder, drag-to-split | Rail shows ≤ 5 parts of the open project; split view survives as "3D preview alongside". |
| 8 | Dependencies replaces the connections canvas and IO panel | Wiring, field mapping, refresh policy and "create source/consumer" live in `IOPanel`, `shell/mapping`, `Canvas.tsx` wire mode; e2e `pdf-start` expects to land on the canvas | Keep the canvas as "Edit connections" inside Dependencies; move pickers to the table; update e2e. |
| 9 | ≤ 3 tabs / ≤ 7 commands | Model publishes ~35 commands, floor plan ~20, shell adds 4 common tabs | "More tools", view bar, Ctrl K; conformance test enforces. |
| 10 | Mockup commands | Many do not exist (see S4 risk); stairs sit in the model editor while the mockup puts them in the floor plan; furniture/schedule belong to other types and types cannot import each other | Cross-part commands start flows via `transact`/`openComponent`; new capabilities are backlog, not redesign. |
| 11 | "New part" has 10 entries; Plot **and garden** is one part | 24 type folders (4 are planned stubs incl. `garden`); interiors are five separate types | Menu entries map to types/templates (spec §9); no type merge. |
| 12 | Phone = measure, view, walkthrough, comments | Phone editing exists (`PhoneToolbar`, floor plan touch tools, bottom-sheet inspector); every e2e flow runs on the phone viewport; "phone" also matches landscape phones < 1024 px wide | Remove phone editing in S6p (regression acknowledged); redefine phone e2e. |
| 13 | To fix / To consider with basis and one-click fix | `Problem` has `severity`, single-string `message`, optional `fix` and `source`; no "practice vs regulation" flag; messages are not localisable | Additive `text`, `basis` fields; checks updated per type. |
| 14 | No autosave toasts; one notification at a time | 86 toast call sites; `frame.notify` = toast; floor plan has its own `fp-toast` | `useToast` reclassifying wrapper in S1b, explicit `notify()` afterwards. |
| 15 | Accessibility audit must pass on editors | `audit.mjs` covers home, list, canvas, one editor, changes, settings, create; routes will change | Update the page list in S1b/S2/S5; add pane-open and Basic/Pro states and a control-border rule. |
| 16 | English-only new strings | Persisted ids are Polish words (workflow/task-kind ids) | Keep ids; translate labels only. |
