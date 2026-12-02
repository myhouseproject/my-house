// @myhouse/sdk – the editor contract (ux-v2 spec §4, plan S2). An editor DECLARES its chrome; the shell renders every
// region (ribbon, on-object toolbar, view bar, the one pane, pane switcher, status bar). The editor renders only its
// canvas. Publish the declaration with `useEditorChrome(props, build, deps)` from './frame'; docs/dev/editor-contract.md
// has a worked example. Limits below are enforced by sdk/conformance.ts (tests) and by the host (overflow → "More
// tools" / Ctrl K), so a declaration that is too big never breaks the layout.
//
// Rules of thumb:
//   · the ribbon CREATES and STARTS things (tools, insert actions); the on-object toolbar CHANGES the selection;
//     the pane SHOWS details; Ctrl K finds everything else (`more`).
//   · every label is a Text (plain English or { en, pl? }); disabled commands always carry a reason;
//   · Basic and Pro expose the SAME commands – Pro only adds density (Technical data, facts flagged `pro`).
import type { ReactNode } from 'react';
import type { Text } from './i18n';
import type { Urn } from '../core/model';

export interface ChromeCommand {
  /** Stable, namespaced: 'floorplan.wall'. The host renders data-testid="rcmd-<last segment>" in the ribbon. */
  id: string;
  /** Always shown (no icon-only commands). */
  label: Text;
  /** 24×24 path data (stroke icon). */
  icon: string;
  /** 'tool' stays active (aria-pressed, one-letter shortcut) · 'action' runs once / starts a flow · 'menu' opens `items`. */
  kind?: 'tool' | 'action' | 'menu';
  /** A single letter (not F – reserved for focus mode). The host binds it while focus is in the drawing area (the canvas
   *  region, outside the on-object toolbar and view bar) and shows it next to the label. Prefer `action` for commands
   *  that have an entry in the keyboard schemes. */
  shortcut?: string;
  /** Id of a keyboard-scheme action (sdk/ui/keyboard.ts ACTIONS, e.g. 'tool.wall'): the host binds the keys of the
   *  user's scheme (single keys, Space, modifiers such as Ctrl+D, sequences such as 'W A') and shows them. Wins over
   *  `shortcut`. */
  action?: string;
  /** Tools and toggles → aria-pressed. */
  active?: boolean;
  /** A reason is mandatory when disabled; it is shown as tooltip and accessible description. */
  disabled?: false | { reason: Text };
  /** Thin separator before this command (two logical groups in one tab; captions are not shown). */
  groupStart?: boolean;
  /** kind 'menu' (e.g. "More tools"). One level only. */
  items?: ChromeCommand[];
  /** Extra Ctrl K matches. */
  keywords?: string[];
  run?(): void;
}

/** ≤ 3 tabs, ≤ 7 commands per tab (a trailing "More tools" menu holds the overflow). */
export interface ChromeTab { id: string; label: Text; commands: ChromeCommand[] }

export interface ObjectAnchor { x: number; y: number; width: number; height: number }

export interface ObjectToolbar {
  /** "Actions for: Living room" – the toolbar's accessible name. */
  label: Text;
  /** Selection bounds in px, relative to the canvas area (the host region the editor fills). Prefer
   *  `frame.setObjectAnchor(rect)` – a separate channel that follows pan / zoom / drag without re-publishing the
   *  declaration; an anchor given here is used only when none was set through the channel. */
  anchor?: ObjectAnchor;
  /** ≤ 4 actions on the selection only. */
  actions: ChromeCommand[];
  /** "More": remaining selection actions, then Delete. Shift F10 / the context-menu key on the canvas opens it. */
  more?: ChromeCommand[];
}

export interface ViewOption { value: string; label: Text }
export type ViewItem =
  | { type: 'select'; id: string; label: Text; value: string; options: ViewOption[]; onChange(v: string): void }
  | { type: 'segmented'; id: string; label: Text; value: string; options: ViewOption[]; onChange(v: string): void }
  | { type: 'toggle'; id: string; label: Text; on: boolean; onChange(on: boolean): void }
  /** "View options ▾": rare view toggles (heights, level below, snapping …). Commands with `active` render checked. */
  | { type: 'menu'; id: string; label: Text; commands: ChromeCommand[] };

export interface ViewBar {
  /** ≤ 4 editor items (level / view-mode switch, view toggles). */
  items: ViewItem[];
  /** Zoom controls are rendered by the host: − / percent / + / Fit all. */
  zoom?: { percent: number; zoomIn(): void; zoomOut(): void; fit(): void };
}

export type PaneId = 'props' | 'check' | 'list' | 'catalog' | 'comments';
export interface PaneContext {
  mode: 'basic' | 'pro';
  readOnly: boolean;
  locale: 'pl' | 'en';
}
export interface PaneSlot {
  /** One line naming the pane's subject: "Room selected on the plan". */
  subtitle?: Text;
  /** Pane content. Properties: kit <PropsSection tier="main|more|technical"> blocks (≤ 6 fields in "main"). */
  render(ctx: PaneContext): ReactNode;
}
export interface ChromePanes {
  /** Required. Nothing selected → the part's own properties plus the kit StateView 'nothing-selected' hint. */
  props: PaneSlot;
  /** Kit <ListRows>: everything in the part grouped by kind – the keyboard path into the canvas. */
  list?: PaneSlot;
  /** Kit <CatalogGrid>: click a product, then a place on the drawing. */
  catalog?: PaneSlot;
  /** Check and Comments are host-owned; an editor may add actions shown at the top of the Check pane. */
  check?: { actions?: ChromeCommand[] };
}

export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger';
export interface ChromeStatus {
  /** One sentence for the active tool / selection (left of the status bar). No ids, no buttons. */
  hint: Text;
  /** Tone of the hint (legacy status items carried one). */
  tone?: StatusTone;
  /** Short facts (units, scale, coordinates). `pro: true` facts show only in Pro. */
  facts?: { id: string; text: Text; pro?: boolean; tone?: StatusTone }[];
}

export interface EditorChrome {
  tabs: ChromeTab[];
  /** The editor's preferred tab. Applied whenever its value changes (also after the user clicked another tab); the
   *  user's click wins until the editor changes it again. */
  activeTab?: string;
  /** ≤ 1 command at the right of the ribbon, left of Undo / Redo (e.g. Sheets "Export ▾"). */
  trailing?: ChromeCommand[];
  /** Exactly one toolbar for the current selection; null/undefined when nothing is selected or a tool is drawing. */
  objectToolbar?: ObjectToolbar | null;
  viewBar?: ViewBar;
  panes: ChromePanes;
  status: ChromeStatus;
  /** Text alternative of the canvas for assistive tech ("Floor plan: 7 rooms, 5 windows, 6 doors"). */
  canvasSummary: Text;
  /** Rare commands: reachable only through Ctrl K. Every former ribbon command lands in a slot or here. */
  more?: ChromeCommand[];
  /** Names for Check / Comments / "Show on the plan" ("Window O2"). */
  elementLabel?(urn: Urn): Text | undefined;
}

/** Limits of spec §4.1 (conformance fails above them; the host moves the overflow to "More tools" / Ctrl K). */
export const CHROME_LIMITS = {
  tabs: 3,
  commandsPerTab: 7,
  objectActions: 4,
  viewItems: 4,
  trailing: 1,
  basicFields: 6,
} as const;

/** Visible commands of a tab: a trailing kind 'menu' command ("More tools") does not count against the limit. */
export const visibleCount = (t: ChromeTab): number => t.commands.length - (t.commands.at(-1)?.kind === 'menu' && t.commands.length > 1 ? 1 : 0);

/** Identity helper with type checking for a chrome declaration (no runtime effect). */
export const defineChrome = (c: EditorChrome): EditorChrome => c;

const textOf = (t: Text | undefined): string => (t === undefined ? '' : typeof t === 'string' ? t : t.en ?? '');

/** Every command reachable from a declaration: tabs (and their menus), trailing, object toolbar (+ More), view-bar
 *  menus, check actions and `more`. */
export function chromeCommands(c: EditorChrome): ChromeCommand[] {
  const out: ChromeCommand[] = [];
  const add = (xs: ChromeCommand[] | undefined) => { for (const x of xs ?? []) { out.push(x); if (x.items) add(x.items); } };
  for (const t of c.tabs) add(t.commands);
  add(c.trailing);
  add(c.objectToolbar?.actions); add(c.objectToolbar?.more);
  for (const v of c.viewBar?.items ?? []) if (v.type === 'menu') add(v.commands);
  add(c.panes.check?.actions);
  add(c.more);
  return out;
}

/** Sorted, de-duplicated ids of every reachable command (Basic/Pro parity, "no lost command" checks). */
export const chromeCommandIds = (c: EditorChrome): string[] => [...new Set(chromeCommands(c).map(x => x.id))].sort();

/** Contract problems of a declaration (empty = conforms). Used by sdk/conformance.ts and by the host in dev mode. */
export function chromeProblems(c: EditorChrome): string[] {
  const p: string[] = [];
  const L = CHROME_LIMITS;
  if (!c.tabs.length) p.push('chrome.tabs: at least one tab');
  if (c.tabs.length > L.tabs) p.push(`chrome.tabs: ${c.tabs.length} tabs > ${L.tabs}`);
  for (const t of c.tabs) {
    if (!textOf(t.label).trim()) p.push(`tab ${t.id}: empty label`);
    const visible = visibleCount(t);
    if (visible > L.commandsPerTab) p.push(`tab ${t.id}: ${visible} commands > ${L.commandsPerTab} (put the rest in a "More tools" menu)`);
  }
  if ((c.trailing?.length ?? 0) > L.trailing) p.push(`chrome.trailing: ${c.trailing!.length} > ${L.trailing}`);
  if (c.objectToolbar) {
    if (c.objectToolbar.actions.length > L.objectActions) p.push(`objectToolbar: ${c.objectToolbar.actions.length} actions > ${L.objectActions}`);
    if (!textOf(c.objectToolbar.label).trim()) p.push('objectToolbar: empty label');
  }
  if ((c.viewBar?.items.length ?? 0) > L.viewItems) p.push(`viewBar: ${c.viewBar!.items.length} items > ${L.viewItems}`);
  if (!textOf(c.canvasSummary).trim()) p.push('canvasSummary: empty');
  if (typeof c.panes?.props?.render !== 'function') p.push('panes.props: required');
  const ids = new Map<string, number>();
  for (const x of chromeCommands(c)) {
    ids.set(x.id, (ids.get(x.id) ?? 0) + 1);
    if (!x.id) p.push('command without id');
    if (!textOf(x.label).trim()) p.push(`command ${x.id}: empty label`);
    if (!x.icon || x.icon.includes('<')) p.push(`command ${x.id}: icon must be 24×24 path data`);
    if (x.disabled && !textOf(x.disabled.reason).trim()) p.push(`command ${x.id}: disabled without a reason`);
    if (x.kind === 'menu' && !x.items?.length) p.push(`command ${x.id}: menu without items`);
    if (x.kind !== 'menu' && !x.run && !x.disabled) p.push(`command ${x.id}: no run() (commands that do not exist yet are not shown)`);
    if (x.shortcut && !/^[A-Za-z0-9]$/.test(x.shortcut)) p.push(`command ${x.id}: shortcut must be one letter or digit (use \`action\` for scheme keys)`);
    if (x.shortcut && /^f$/i.test(x.shortcut)) p.push(`command ${x.id}: F is reserved for focus mode`);
  }
  for (const [id, n] of ids) if (n > 1 && !isMenuCopy(c, id)) p.push(`command id ${id} declared ${n} times`);
  return p;
}

/** The same command may legitimately appear in the object toolbar's More menu and in `more` (Ctrl K) – duplicates are
 *  only reported inside the ribbon. */
function isMenuCopy(c: EditorChrome, id: string): boolean {
  let inRibbon = 0;
  const walk = (xs: ChromeCommand[] | undefined) => { for (const x of xs ?? []) { if (x.id === id) inRibbon++; walk(x.items); } };
  for (const t of c.tabs) walk(t.commands);
  walk(c.trailing);
  return inRibbon <= 1;
}

// ---------- publishing (used by useEditorChrome in ./frame) ----------

/** Everything visible outside the pane content: ids, labels, icons, enabled / reasons, active, shortcuts, tabs,
 *  view-bar values, zoom percent, status, summary, pane presence and subtitles. Functions are left out (render /
 *  elementLabel only count as present), so a new closure alone never re-publishes. */
export function chromeSignature(c: EditorChrome): string {
  return JSON.stringify(c, (k, v) => (typeof v === 'function' ? (k === 'render' || k === 'elementLabel' ? 1 : undefined) : v));
}

/** A copy of the declaration whose handlers are stable trampolines: each resolves the LATEST handler (by command id,
 *  view item id, pane) through `get` when it runs, so editors never act on stale closures. */
export function trampolined(get: () => EditorChrome): EditorChrome {
  const c = get();
  const cmdById = (id: string) => chromeCommands(get()).find(x => x.id === id);
  const viewById = (id: string) => get().viewBar?.items.find(v => v.id === id);
  const cmd = (x: ChromeCommand): ChromeCommand => ({
    ...x,
    ...(x.run ? { run: () => cmdById(x.id)?.run?.() } : {}),
    ...(x.items ? { items: x.items.map(cmd) } : {}),
  });
  const view = (v: ViewItem): ViewItem => {
    if (v.type === 'menu') return { ...v, commands: v.commands.map(cmd) };
    if (v.type === 'toggle') return { ...v, onChange: (on: boolean) => { const n = viewById(v.id); if (n?.type === 'toggle') n.onChange(on); } };
    return { ...v, onChange: (val: string) => { const n = viewById(v.id); if (n && (n.type === 'select' || n.type === 'segmented')) n.onChange(val); } };
  };
  const slot = (name: 'props' | 'list' | 'catalog'): PaneSlot | undefined => {
    const s = c.panes[name];
    return s ? { subtitle: s.subtitle, render: ctx => get().panes[name]?.render(ctx) ?? null } : undefined;
  };
  const z = c.viewBar?.zoom;
  return {
    ...c,
    tabs: c.tabs.map(t => ({ ...t, commands: t.commands.map(cmd) })),
    trailing: c.trailing?.map(cmd),
    objectToolbar: c.objectToolbar ? { ...c.objectToolbar, actions: c.objectToolbar.actions.map(cmd), more: c.objectToolbar.more?.map(cmd) } : c.objectToolbar,
    viewBar: c.viewBar ? {
      items: c.viewBar.items.map(view),
      ...(z ? { zoom: { percent: z.percent, zoomIn: () => get().viewBar?.zoom?.zoomIn(), zoomOut: () => get().viewBar?.zoom?.zoomOut(), fit: () => get().viewBar?.zoom?.fit() } } : {}),
    } : undefined,
    panes: {
      props: slot('props')!,
      ...(c.panes.list ? { list: slot('list') } : {}),
      ...(c.panes.catalog ? { catalog: slot('catalog') } : {}),
      ...(c.panes.check ? { check: { actions: c.panes.check.actions?.map(cmd) } } : {}),
    },
    more: c.more?.map(cmd),
    elementLabel: c.elementLabel ? (urn: Urn) => get().elementLabel?.(urn) : undefined,
  };
}
