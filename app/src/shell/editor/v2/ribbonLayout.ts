// One ribbon layout for every item type (owner feedback 2026-12-12: "like Excel, Word, Power BI / Fabric – each item
// has its own toolset, common actions always in the same place"). Editors still DECLARE only their own work (their
// tabs, view bar, panes); the host arranges the ribbon the same way for every item:
//
//   Home      the item's own main tools (the editor's first tab, whatever it called it: Draw, Bathroom, Layout …)
//   Insert    always second: the item's own Insert tab, then Import a file
//   …         the item's further own tabs (Roof, Present …), unchanged
//   Review    Issues (the Check pane) and Comments, then the item's own checks (clearance zones, cut list …)
//   View      Panels (Properties · List · Catalog) │ the item's view options ▾ │ Basic · Pro · Full screen
//   Item      Rename · Details · Dependencies · History · Compare variants · Edit as text (same for all items)
// Panels and View options an item does not have stay in View, greyed with a reason, so every item shows the same tabs.
//
// Rules applied on the way:
//   · no "Select" button: nothing is armed by default; clicking the armed tool again (or Esc) puts it down. The
//     editor's own select command (still in Ctrl K and on its key) runs on that second click;
//   · commands that only opened a pane ("Check regulations", "Show remarks", "List everything") are not repeated –
//     Review › Issues and View › Panels open them, the same everywhere;
//   · the view bar's "View options ▾" moves into View as one menu (the view bar keeps level / room / view switches and zoom).
// Pure: EditorHost passes the handlers; tested in ribbonLayout.test.ts.
import type { ChromeCommand, ChromeTab, EditorChrome, PaneId } from '../../../sdk/chrome';
import { withMoreTools } from './chromeLimits';
import { tidOf } from './common';

export interface RibbonLabels {
  home: string; insert: string; review: string; view: string; item: string; noPane: string; noViewOptions: string; list: string; catalog: string;
  issues: string; comments: string; basic: string; pro: string; fullScreen: string; more: string; viewOptions: string;
}
export interface RibbonContext {
  labels: RibbonLabels;
  /** Panes the item has, with their labels (Properties, List, Catalog, Check, Comments). */
  panes: { id: PaneId; label: string }[];
  pane: PaneId | null;
  onPane(p: PaneId | null): void;
  mode: 'basic' | 'pro';
  onMode(m: 'basic' | 'pro'): void;
  focusMode: boolean;
  onFocusMode(): void;
  /** Host commands shown on the Item tab (already labelled). */
  item: ChromeCommand[];
  /** Host commands added at the end of Insert (Import a file). */
  insert: ChromeCommand[];
}

const ICON = {
  issues: 'M12 4l9 16H3zM12 10v4M12 17v.01',
  comments: 'M4 5h16v11H9l-5 4z',
  props: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  catalog: 'M4 5h16v14H4zM4 10h16M10 10v9',
  basic: 'M5 12h14',
  pro: 'M5 8h14M5 12h14M5 16h14',
  full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  options: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
} as const;

/** Commands of an editor's Check tab that only open a pane – Review › Issues and View › Panels replace them. */
const PANE_OPENERS = new Set(['check', 'remarks', 'list', 'checkCalibration', 'checkDistances']);
/** An overflow menu the host already made (enforceLimits) is opened back up before limits are applied again. */
const unpack = (cmds: ChromeCommand[]): ChromeCommand[] => {
  const last = cmds.at(-1);
  return last?.kind === 'menu' && last.id.endsWith('.more-tools') ? [...cmds.slice(0, -1), ...(last.items ?? []).map(c => ({ ...c, groupStart: undefined }))] : cmds;
};
const isSelect = (c: ChromeCommand) => c.kind === 'tool' && (c.action === 'tool.select' || tidOf(c.id) === 'select');

export interface RibbonLayout { chrome: EditorChrome; homeTab: string }

export function layoutRibbon(c: EditorChrome, x: RibbonContext): RibbonLayout {
  const own = c.tabs.filter(t => t.id !== 'check');
  const checkTab = c.tabs.find(t => t.id === 'check');
  // the editor's select command: off the ribbon, run when the armed tool is clicked again
  const select = own.flatMap(t => t.commands).find(isSelect);
  const putDown = (cmd: ChromeCommand): ChromeCommand =>
    cmd.kind === 'tool' && cmd.active && select && cmd.run ? { ...cmd, run: () => select.run?.() } : cmd;
  const tidy = (cmds: ChromeCommand[]): ChromeCommand[] => {
    const out = cmds.filter(cm => !isSelect(cm)).map(cm => (cm.items ? { ...cm, items: cm.items.filter(i => !isSelect(i)).map(putDown) } : putDown(cm)));
    return out.map((cm, i) => (i === 0 && cm.groupStart ? { ...cm, groupStart: undefined } : cm));
  };
  const tidied: ChromeTab[] = own.map((t, i) => ({ ...t, label: i === 0 && t.id !== 'insert' ? x.labels.home : t.label, commands: tidy(t.commands) }));
  // Insert is always the second tab (Office): the item's own Insert tab, or a host one; Import a file ends it. An item
  // whose only tab is Insert (planned types: the room templates) gets no Home.
  const insertAt = tidied.findIndex(t => t.id === 'insert');
  const insertOwn = insertAt >= 0 ? unpack(tidied[insertAt].commands) : [];
  const insertCmds: ChromeCommand[] = [
    ...insertOwn,
    ...x.insert.map((cm, i) => (i === 0 ? { ...cm, groupStart: true } : cm)),
  ];
  const first = tidied.slice(0, 1).filter(t => t.id !== 'insert');
  const ownTabs: ChromeTab[] = [
    ...first,
    ...(insertCmds.length ? [{ id: 'insert', label: x.labels.insert, commands: withMoreTools('insert', insertCmds.map((cm, i) => (i === 0 ? { ...cm, groupStart: undefined } : cm)), x.labels.more) }] : []),
    ...tidied.slice(1).filter(t => t.id !== 'insert'),
  ];

  const has = (p: PaneId) => x.panes.find(q => q.id === p);
  const paneCmd = (p: PaneId, icon: string, label?: string, extra: Partial<ChromeCommand> = {}, fallback?: string): ChromeCommand[] => {
    const e = has(p);
    // a panel this item has no use for stays visible, greyed, with the reason (the tabs look the same everywhere)
    if (!e) return fallback ? [{ id: `view.pane-${p}`, label: fallback, icon, disabled: { reason: x.labels.noPane }, ...extra }] : [];
    return [{ id: `view.pane-${p}`, label: label ?? e.label, icon, active: x.pane === p, run: () => x.onPane(x.pane === p ? null : p), ...extra }];
  };

  const review: ChromeCommand[] = [
    ...paneCmd('check', ICON.issues, has('check')?.label, { id: 'review.issues', keywords: ['check', 'regulations', 'remarks', 'to fix', 'to consider', 'problems', 'warnings'] }),
    ...paneCmd('comments', ICON.comments, x.labels.comments, { id: 'review.comments' }),
    ...unpack(checkTab?.commands ?? []).filter(cm => !PANE_OPENERS.has(tidOf(cm.id))).map((cm, i) => (i === 0 ? { ...cm, groupStart: true } : cm)),
  ];

  const viewMenus = (c.viewBar?.items ?? []).filter(v => v.type === 'menu');
  const viewOptions = viewMenus.flatMap(v => (v.type === 'menu' ? v.commands : []));
  const view: ChromeCommand[] = [
    ...paneCmd('props', ICON.props),
    ...paneCmd('list', ICON.list, undefined, {}, x.labels.list),
    ...paneCmd('catalog', ICON.catalog, undefined, { keywords: ['from catalog', 'product', 'window', 'door'] }, x.labels.catalog),
    // the item's view options stay ONE menu (a floor plan has a dozen), so Basic / Pro and Full screen stay visible
    viewOptions.length
      ? { id: 'view.options', label: x.labels.viewOptions, icon: ICON.options, kind: 'menu' as const, groupStart: true, items: viewOptions.map(cm => ({ ...cm, groupStart: undefined })), keywords: ['show', 'hide', 'layers'] }
      : { id: 'view.options', label: x.labels.viewOptions, icon: ICON.options, groupStart: true, disabled: { reason: x.labels.noViewOptions } },
    { id: 'view.mode-basic', label: x.labels.basic, icon: ICON.basic, active: x.mode === 'basic', run: () => x.onMode('basic'), groupStart: true, keywords: ['simple', 'density'] },
    { id: 'view.mode-pro', label: x.labels.pro, icon: ICON.pro, active: x.mode === 'pro', run: () => x.onMode('pro'), keywords: ['technical', 'details', 'density'] },
    { id: 'view.fullscreen', label: x.labels.fullScreen, icon: ICON.full, active: x.focusMode, run: x.onFocusMode, shortcut: 'F', keywords: ['focus mode', 'hide toolbars'] },
  ];

  const fit = (id: string, cmds: ChromeCommand[]) => withMoreTools(id, cmds, x.labels.more);
  const tabs: ChromeTab[] = [
    ...ownTabs,
    ...(review.length ? [{ id: 'review', label: x.labels.review, commands: fit('review', review) }] : []),
    { id: 'view', label: x.labels.view, commands: fit('view', view) },
    ...(x.item.length ? [{ id: 'item', label: x.labels.item, commands: fit('item', x.item) }] : []),
  ];
  const viewBar = c.viewBar ? { ...c.viewBar, items: c.viewBar.items.filter(v => v.type !== 'menu') } : c.viewBar;
  // an editor that asks for its Check tab (cladding's cut list) gets Review
  const activeTab = c.activeTab === 'check' ? 'review' : c.activeTab;
  return {
    chrome: { ...c, tabs, viewBar, activeTab },
    homeTab: ownTabs[0]?.id ?? tabs[0].id,
  };
}
