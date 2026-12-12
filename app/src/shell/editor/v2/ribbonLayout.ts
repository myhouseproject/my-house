// One ribbon layout for every item type (owner feedback 2026-12-12: "like Excel, Word, Power BI / Fabric – each item
// has its own toolset, common actions always in the same place"). Editors still DECLARE only their own work (their
// tabs, view bar, panes); the host arranges the ribbon the same way for every item:
//
//   Home      the item's own main tools (the editor's first tab, whatever it called it: Draw, Bathroom, Layout …)
//   …         the item's further own tabs (Insert, Roof, Present …), unchanged
//   Review    Issues (the Check pane) and Comments, then the item's own checks (clearance zones, cut list …)
//   View      Panels (Properties · List · Catalog) │ the item's view options ▾ │ Basic · Pro · Full screen
//   Item      Rename · Details · Connections · History · Compare variants · Edit as text · Import (same for all items)
//
// Rules applied on the way:
//   · no "Select" button: nothing is armed by default; clicking the armed tool again (or Esc) puts it down. The
//     editor's own select command stays in Ctrl K and runs on that second click;
//   · commands that only opened a pane ("Check regulations", "Show remarks", "List everything") are not repeated –
//     Review › Issues and View › Panels open them, the same everywhere;
//   · the view bar's "View options ▾" moves into View as one menu (the view bar keeps level / room / view switches and zoom).
// Pure: EditorHost passes the handlers; tested in ribbonLayout.test.ts.
import type { ChromeCommand, ChromeTab, EditorChrome, PaneId } from '../../../sdk/chrome';
import { withMoreTools } from './chromeLimits';
import { tidOf } from './common';

export interface RibbonLabels {
  home: string; review: string; view: string; item: string;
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
  const ownTabs: ChromeTab[] = own.map((t, i) => ({ ...t, label: i === 0 ? x.labels.home : t.label, commands: tidy(t.commands) }));

  const has = (p: PaneId) => x.panes.find(q => q.id === p);
  const paneCmd = (p: PaneId, icon: string, label?: string, extra: Partial<ChromeCommand> = {}): ChromeCommand[] => {
    const e = has(p);
    return e ? [{ id: `view.pane-${p}`, label: label ?? e.label, icon, active: x.pane === p, run: () => x.onPane(x.pane === p ? null : p), ...extra }] : [];
  };

  const review: ChromeCommand[] = [
    ...paneCmd('check', ICON.issues, has('check')?.label, { id: 'review.issues', keywords: ['check', 'regulations', 'remarks', 'to fix', 'to consider', 'problems', 'warnings'] }),
    ...paneCmd('comments', ICON.comments, x.labels.comments, { id: 'review.comments' }),
    ...(checkTab?.commands ?? []).filter(cm => !PANE_OPENERS.has(tidOf(cm.id))).map((cm, i) => (i === 0 ? { ...cm, groupStart: true } : cm)),
  ];

  const viewMenus = (c.viewBar?.items ?? []).filter(v => v.type === 'menu');
  const viewOptions = viewMenus.flatMap(v => (v.type === 'menu' ? v.commands : []));
  const view: ChromeCommand[] = [
    ...paneCmd('props', ICON.props),
    ...paneCmd('list', ICON.list),
    ...paneCmd('catalog', ICON.catalog),
    // the item's view options stay ONE menu (a floor plan has a dozen), so Basic / Pro and Full screen stay visible
    ...(viewOptions.length ? [{ id: 'view.options', label: viewMenus.length === 1 && viewMenus[0].type === 'menu' ? viewMenus[0].label : x.labels.viewOptions, icon: ICON.options, kind: 'menu' as const, groupStart: true, items: viewOptions.map(cm => ({ ...cm, groupStart: undefined })), keywords: ['show', 'hide', 'layers'] }] : []),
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
    chrome: { ...c, tabs, viewBar, activeTab, more: [...(select ? [select] : []), ...(c.more ?? [])] },
    homeTab: ownTabs[0]?.id ?? tabs[0].id,
  };
}
