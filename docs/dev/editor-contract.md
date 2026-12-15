# Editor contract (ux-v2 S2) – frozen as version 1.0 at the end of S3

An editor **declares** its chrome; the shell **renders** it. The editor renders only its canvas. Spec:
[`ux-v2.md` §4–§6](../design/ux-v2.md), API: [`app/src/sdk/chrome.ts`](../../app/src/sdk/chrome.ts), reference
implementation: [`app/src/shell/dev/DemoEditor.tsx`](../../app/src/shell/dev/DemoEditor.tsx).

```
ribbon      [Tab][Tab][Tab] │ tool tool │ action  More tools ▾   trailing  Undo Redo  [variant] [Basic|Pro]   (one 40 px row)
canvas  ┌───────────────────────────────────────┐ ┌ pane (one) ┐ ┌ switcher ┐
        │   ┌ Actions for: Living room ───────┐ │ │ title      │ │Properties│
        │   └ 4 actions + More ───────────────┘ │ │ subtitle   │ │Check (2) │
        │ [view bar: level ▾ · toggle · − 100% + · Fit all]   │ │List      │
        └───────────────────────────────────────┘ └────────────┘ └──────────┘
status      hint / result of the user's action · Undo        updated elsewhere · facts · units
```

## Publish a declaration

Call `useEditorChrome(props, build)` once per render. There is **no dependency list**: `build` runs on every render and
the host always calls the latest handlers (the published copy holds stable trampolines that look the command up by
id). The host re-renders ribbon / toolbars / view bar / status only when the visible shape changes (ids, labels,
icons, enabled + reason, active, keys, tabs, values, hint, summary); otherwise only the open pane re-renders.
Command ids must be unique within a declaration.

```tsx
import { useEditorChrome, frameOf, type EditorProps } from '../../sdk';
import { PropsSection, NumberField, Input, ListRows, StateView } from '../../sdk/ui';

export default function PlanEditor(props: EditorProps) {
  const frame = frameOf(props);                        // undefined in tests / conformance: keep working without it
  const [tool, setTool] = useState<'select' | 'wall'>('select');
  const room = selectedRoom(props);                    // your own selection model (props.selection = URNs)

  // the on-object toolbar position has its own channel: call it on pan / zoom / drag (coalesced per frame)
  useLayoutEffect(() => { frame?.setObjectAnchor?.(room ? screenBoxOf(room) : null); });

  useEditorChrome(props, () => ({
    tabs: [
      { id: 'draw', label: 'Draw', commands: [
        { id: 'floorplan.select', label: 'Select', icon: ICON.select, kind: 'tool', action: 'tool.select', active: tool === 'select', run: () => setTool('select') },
        { id: 'floorplan.wall', label: 'Wall', icon: ICON.wall, kind: 'tool', action: 'tool.wall', active: tool === 'wall', run: () => setTool('wall') },
        { id: 'floorplan.more', label: 'More tools', icon: ICON.more, kind: 'menu', groupStart: true, items: [
          { id: 'floorplan.move', label: 'Move', icon: ICON.move, action: 'tool.move', run: startMove },
        ] },
      ] },
      { id: 'check', label: 'Check', commands: [
        { id: 'floorplan.recent', label: 'Show recent changes', icon: ICON.history, run: showRecent,
          disabled: hasHistory ? false : { reason: 'Nothing has changed yet.' } },   // a reason is mandatory
      ] },
    ],
    activeTab: tool === 'wall' ? 'draw' : undefined,  // applied whenever it changes; a user click holds until then
    objectToolbar: room && tool === 'select' ? {
      label: `Actions for: ${room.name}`,               // the position comes from frame.setObjectAnchor
      actions: [{ id: 'floorplan.rename', label: 'Rename', icon: ICON.edit, run: rename }],   // ≤ 4
      more: [{ id: 'floorplan.delete', label: 'Delete', icon: ICON.trash, run: remove }],     // Shift F10 opens it
    } : null,
    viewBar: {
      items: [{ type: 'select', id: 'level', label: 'Level', value: level, options: levels, onChange: openLevel }],
      zoom: { percent: Math.round(view.zoom * 100), zoomIn, zoomOut, fit: fitAll },   // the host draws − / % / + / Fit all
    },
    panes: {
      props: {
        subtitle: room ? 'Room selected on the plan' : undefined,
        render: ctx => room ? <>
          <PropsSection tier="main">                   {/* ≤ 6 fields – conformance counts them in Basic */}
            <Input label="Name" value={room.name} onChange={…} />
            <NumberField label="Height" value={room.height} unit="cm" onCommit={setHeight} />
          </PropsSection>
          <PropsSection tier="more" kind="room" marked={room.flooring !== 'default'}>…</PropsSection>
          <PropsSection tier="technical" mode={ctx.mode}>…</PropsSection>   {/* Pro only */}
        </> : <><StateView kind="nothing-selected" compact />{/* the part's own properties */}</>,
      },
      list: { render: () => <ListRows label="Plan" groups={groups} selected={room?.id} onSelect={selectAndReveal} /> },
      check: { actions: [] },                          // optional extra buttons at the top of the host's Check pane
    },
    status: { hint: tool === 'wall' ? 'Click the start of the wall, then type its length.' : 'Click an element to select it.',
              facts: [{ id: 'scale', text: '1:50', pro: true }] },
    canvasSummary: `Floor plan: ${rooms.length} rooms, ${windows.length} windows.`,
    more: [{ id: 'floorplan.shortcuts', label: 'Keyboard shortcuts', icon: ICON.help, run: openHelp }],  // Ctrl K only
    elementLabel: urn => nameOf(urn),                  // "Window O2" in Check / Comments
  }));

  // results of the user's own action → status bar (not a toast); Undo stays bound to that change
  const onEnlarge = () => { dispatch(…); frame?.report?.('Window O2 enlarged', { undo: true }); };
  // "Show on the plan" from the host's Check / Comments panes
  useEffect(() => frame?.onReveal?.(urns => zoomTo(urns)), [frame]);

  // mark the drawing surface: F6 and Esc (from the on-object toolbar) focus it
  return <svg data-canvas-focus tabIndex={0} role="application" aria-label="Floor plan drawing" … />;
}
```

Keep in mind: the zoom percent is part of the shape (round it); prefer `setObjectAnchor` over `objectToolbar.anchor`
for anything that moves. Host callbacks in `EditorProps` (`dispatch`, `select`, …) and the frame are identity-stable.

## Pilot: the floor plan (S3)

`app/src/types/floorplan/editor/` is the first real editor on the contract: `chrome.ts` (pure declaration builder,
unit-tested), `objectActions.ts` (on-object toolbar = context menu), `PropsPane.tsx` (tiers per selection kind),
`ListPane.tsx`, `CatalogPane.tsx`. The host also shows the selection's remarks at the top of the Properties pane, so
editors never read problems. Lessons: docs/dev/INTERFACE_REQUESTS.md "UXV2-S3".

## Rules (checked by `sdk/conformance.ts` for every registered type)

| Slot | Limit / rule |
|---|---|
| `tabs` | 1–3 tabs; ≤ 7 visible commands per tab, an optional last `kind: 'menu'` "More tools" holds the overflow |
| commands | label + 24×24 path icon always; `disabled` always has a `reason`; keys: `action` = a keyboard-scheme action id (sdk/ui/keyboard.ts – the user's scheme decides the keys: 'V', 'Space', 'Ctrl+D', 'W A'), or `shortcut` = one letter/digit, never F (focus mode); unknown actions fail conformance; no `run` → no command (do not show placeholders) |
| `objectToolbar` | one, ≤ 4 actions + `more` (Shift F10 / the context-menu key on the drawing opens it); only actions on the selection; `null` while nothing is selected or a tool is drawing (the host also hides it during `beginInteraction`…`endInteraction`); position through `frame.setObjectAnchor` |
| `viewBar.items` | ≤ 4 (select / segmented / toggle / menu "View options"); zoom is host-rendered |
| `trailing` | ≤ 1 (e.g. Sheets "Export ▾") |
| `panes.props` | required; ≤ 6 fields in `<PropsSection tier="main">` in Basic |
| Basic / Pro | the SAME command ids in both (`frame.mode` may only change density: `tier="technical"`, `pro` facts) |
| `canvasSummary` | non-empty text alternative of the canvas |

Over-limit declarations still render: the host moves the overflow to "More tools", "More", "View options" or Ctrl K
(`shell/editor/v2/chromeLimits.ts`). Every command of the declaration is published to Ctrl K
(`shell/commandRegistry.ts`, `chromeToActive`).

## Host-owned (do not build these in an editor)

Undo / Redo and Basic | Pro on the ribbon; the pane switcher; the **Check** pane (from `snap.problems`, `Problem.text`,
`Problem.basis`, `Problem.fix`) and the **Comments** pane; the status bar's right side (linked parts updated · Show
changes, facts, units); part commands (rename, edit as text, dependencies, history, compare, focus mode … in Ctrl K);
banners (past version, missing source, errors with a Details disclosure).

### Undo per part

The host's Undo / Redo in an editor work **per part** (ux-v2 §4.1 "Undo per part"); an editor does nothing special:

- every change made through `props.dispatch`, `frame.dispatchGrouped`, `dispatchTo`, `transact` and a Check-pane fix
  carries `meta.origin` = the editor's part (`Runtime.withOrigin`), so routed edits of a façade are its own – this
  replaces the S6a `markRouted` tab-session map (removed) and survives a reload (the draft stores the meta);
- `frame.report(text, { undo: true })` binds Undo to exactly that changeset (`Runtime.undoStep({ changeset })`), and
  stays available while that change can still be undone (not only while it is the newest change of the project);
- one `dispatchGrouped` group (drag, arrow nudges) stays one undo step of the part.

Runtime API (`runtime/runtime.ts`, rules in `runtime/partUndo.ts`): `canUndo / canRedo({ part } | { changeset } | {})`
→ `{ ok, changeset, code: 'empty' | 'blocked' | 'invalid', blockedBy: { changeset, part } }`, `undoStep / redoStep`
(same targets, validated, state untouched on refusal), `ownsChangeset`, `changesetParts`. `undo()` / `redo()` =
project-wide newest step. Data model: the undo list stays one list in the real order; an out-of-order undo removes
the changeset from it (its inverse applied to the current state after a round-trip check, every later changeset
replayed on the state without it and compared); redo appends at the end. Persistence: no undone flags and no inverse
changesets – the draft keeps the unsaved changesets in order and an undo of an already-saved (autosaved) changeset
folds into the draft's `revert` patches (base → start of the unsaved changesets), exactly as undo past a saved version
already did; the redo list is per tab session, as before. Shell helpers: `shell/undoScope.ts` (`scopedStep`, `issueOf`
– the creation of the open part is not undone from its own editor) and `shell/undoBind.ts` (`bindUndo` for toasts and
notices – bound to the changeset just made; `stepChangeset` for "Undo this change everywhere" and its Redo;
`stepRoute` for the keyboard and Ctrl K: per part in an editor, project-wide elsewhere; refusals → a status message).
Save race: a commit keeps as saved only the longest prefix of the undo list that still matches the committed
changesets in order; when one of them was undone meanwhile, the draft's start is recomputed from the current state.

Check remarks: `severity` error|warning with `basis.kind` regulation/print (or no basis) → **To fix**; `info` or
`basis.kind: 'practice'` → **To consider**. Write `Problem.text` (English, `{ en, pl? }`) — a first line break splits
title and explanation — and `basis.label` ("WT 2026 §53 ust. 2").

## Keyboard (host)

`F6` / `Shift F6` cycle the regions marked `data-f6-region` (top bar, rail, ribbon, canvas, on-object toolbar, pane,
pane switcher, status bar). Entering the canvas region focuses the drawing surface: `[data-canvas-focus]`, else
`[role=application]`, `.mh-canvas`, a focusable `canvas` / `svg` – never the view bar or the on-object toolbar.
`Ctrl .` toggles the last pane · `Alt F10` focuses the on-object toolbar, `Esc` returns to the drawing surface ·
`Shift F10` opens its More menu · `F` focus mode. Tool keys (`action` / `shortcut`) fire while focus is in the
drawing area – the canvas region outside the on-object toolbar, the view bar and menus – never while typing and never
when the editor already handled the key (`event.preventDefault()`). Sequences ('W A') wait 900 ms for the next key.

## Parts without a declaration; messages

**The legacy adapter was removed in S7** (`shell/editor/v2/legacyAdapter.ts`, `EditorFrame.setRibbon` / `setStatus`
and the `FrameRibbon*` / `FrameStatusItem` types; every editor had migrated – INTERFACE_REQUESTS.md, UXV2-S7). A part
whose editor declares nothing – a planned or unknown type, or an editor before its first commit – gets the host's own
chrome: the type templates for the selected room in an "Insert" tab, the part commands in Ctrl K, the generic
Properties (`shell/editor/v2/panes/PartProps.tsx`) and the "Ready." hint. `frame.notify` stays and is routed by the
policy (success/neutral → status bar, warning → the single message, danger → the status bar of that part in the
danger tone – never a page banner that follows the user to other pages; remarks belong to the Check pane); results of
the user's own actions go to `frame.report`. A declaration with no tabs and no trailing command gets a slim ribbon
(Undo / Redo + Basic | Pro), never an empty command band.

Every editor calls `useEditorChrome` and renders nothing but the canvas; `sdk/ui/css-lint.test.ts` fails when a type
renders its own `role="toolbar"` or `<aside>`.

## Boot budget

Everything `types/<name>/index.ts` imports **statically** is in the boot chunk: the registry builds every built-in
type before the first workspace paints, and compute and checks run synchronously at boot. Budgets
(`docs/dev/perf/bundle-size.mjs`, CI job `bench`): boot ≤ **320 KB gz** (310 until 2026-12-14; a 5–10 KB trim pass is backlog item #839), and no single `types/<name>` folder may put
more than **28 KB gz** into boot (`TYPE_BOOT_BUDGET_KB` in `docs/dev/perf/boot-cost.mjs`). Ranked table of what each
type and module costs: `node docs/dev/perf/boot-cost.mjs app/dist` (`--files` per file). `sdk/bootgraph.test.ts` fails
without a build when a type statically reaches fixtures or React files, an editor-only module (list in the test,
`types/*/labels.ts`, `types/*/editorStrings.ts`) or the editor UI kit (`sdk/ui/*` other than `sdk/ui/pole.ts`).

| May be in boot (static imports of `index.ts`) | Must stay lazy (`() => import('./…')`) |
|---|---|
| manifest, part schemas + migrations, `create`, `outputs[].compute`, `checks`, `commands` (apply, schema, describe, examples – the palette reads them), `templates[].plan` | `ui.editor` and every `.tsx` / React view, `fixtures` and synthetic data (`fixture-house.ts`, demo catalogues), export writers only the editor calls (XLSX/PDF/DXF), large tables only an editor shows |

- **Command bodies** may go lazy when a type's commands are heavy: keep the catalogue (`type`, `schema`, `describe`,
  `rights`, `examples`) in boot with `apply: bodies.apply(type)`, put the bodies in `commands.impl.ts`
  (`body<P>({ update })` entries, `bodies.install(table)` at the end), and set `loadCommands: bodies.load` on the plugin
  (`sdk/define.ts lazyCommandBodies`). The editor imports `commands.impl` statically, the runtime awaits
  `loadCommandBodies` before it replays a stored draft and starts it in the background when a workspace opens, and
  vitest installs them in `src/test-setup.ts`. A command applied before its bodies arrive throws a readable error and
  writes nothing. The floor plan does this (10 KB gz out of boot); since the Land split (2026-12-10) also Land
  (site + its items), sheets, library, underlay, building model and finishes (boot 312.4 → 305.9 KB gz).
- **Fixtures**: `fixtures: async () => (await import('./fixtures')).fixtures(plugin)()` (the scaffold generates it).
- **Compute and checks**: keep them pure and lean; put an editor-only helper (an export, a preview, a picker table)
  in its own module imported by the editor directly, not in (or re-exported from) `compute.ts` – a module the boot
  chunk imports drags along everything it imports, re-exports or exports to another chunk (schedule `toXlsx`
  moved to `xlsx.ts` for this).
- **Exports a lazy chunk uses stay in their module's chunk**: when an editor imports a helper from a module the boot
  chunk also imports (model.ts, compute.ts, pages.ts, a kernel or sdk module), the helper ships in boot. Give
  editor-only helpers their own module (boot-trim2 moved page rendering to `sheet/render.ts` and `sdk/drawing/sheetPrims.ts`,
  slot finding to `sheet/arrange.ts`, the editor's resistance test to `floorplan/resistance.ts`, room-height readings to
  `floorplan/roomHeights.ts`, CSV and field pickers to `schedule/csv.ts` / `fields.ts`, label tables to `types/*/labels.ts`).
- **String tables**: `types/<name>/strings.ts` holds only the keys compute writes into outputs; editor, chrome and
  property texts live in `editorStrings.ts` (spreads the output keys), imported by the editor.
- **Label placement in compute** uses `sdk/ui/pole.ts` (pure), never `sdk/ui/geom2d.ts` / `labels.ts`.
- **Shared code between types** goes to `kernel/` (types never import each other), not into copies: copies are
  bundled once per type (the interiors kit was 5 × 2.5 KB gz until it moved to `kernel/interiors/kit.ts`; the
  per-type `kit.ts` is now a one-line re-export).
- **Remark texts**: `Problem.message` / `text` / `hint` / `basis` stay populated by the check (the Check pane, CLI,
  nightly and AI read them; `Problem` is frozen). Keep each check's texts short – one sentence of message, one of
  hint – and build them from a small per-rule table with parameters instead of repeating prose per element. Long
  explanations (background, how-to, citations beyond the `basis` label) belong in the editor's or the Check pane's
  lazily loaded help, not in `checks`.
- Over budget? Look at the table first: usually a fixture, an editor helper or a copied module was imported by
  `index.ts` / `compute.ts`. Raising the per-type budget needs the tech lead.
