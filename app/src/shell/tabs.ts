// Open project parts (E01-F01-S03; v2: the rail's "open parts" group, E01-F02-S04): pure state functions; the shell
// keeps the state in local prefs (per device). At most 5 per project (MAX_PER_PROJECT) and 12 overall; opening one
// more closes the least recently used UNPINNED, non-active part of that project (the caller tells the user once).
import type { ComponentId, WorkspaceId } from '../core/model';

export const MAX_TABS = 100;
/** Open parts kept per project for Alt-switching and editor lifecycles. The sidebar no longer shows this list (it
 *  lists every item of the workspace, usability round 1), so the cap is high enough never to close a part on its own. */
export const MAX_PER_PROJECT = 50;
export interface Tab { ws: WorkspaceId; id: ComponentId; name: string; type: string; pinned?: boolean; lastActive: number }
export interface TabsState { tabs: Tab[]; active?: string }

export const tabKey = (t: { ws: string; id: string }) => `${t.ws}/${t.id}`;
export const emptyTabs = (): TabsState => ({ tabs: [] });

/** `keep(key)`: never evict this part (its editor holds unfinished work). When no part can be evicted the new one is
 *  not added and `refused` is set – the caller says why. */
export function openTab(s: TabsState, t: Omit<Tab, 'lastActive' | 'pinned'>, now: number, keep: (key: string) => boolean = () => false): { state: TabsState; evicted?: Tab; refused?: boolean } {
  const key = tabKey(t);
  const existing = s.tabs.find(x => tabKey(x) === key);
  if (existing) return { state: { tabs: s.tabs.map(x => (x === existing ? { ...x, name: t.name, type: t.type, lastActive: now } : x)), active: key } };
  let tabs = [...s.tabs, { ...t, lastActive: now }];
  let evicted: Tab | undefined;
  let refused = false;
  const sameWs = tabs.filter(x => x.ws === t.ws);
  if (sameWs.length > MAX_PER_PROJECT || tabs.length > MAX_TABS) {
    const pool = sameWs.length > MAX_PER_PROJECT ? sameWs : tabs;
    const victims = pool.filter(x => !x.pinned && tabKey(x) !== key && tabKey(x) !== s.active && !keep(tabKey(x))).sort((a, b) => a.lastActive - b.lastActive);
    evicted = victims[0];
    if (evicted) tabs = tabs.filter(x => x !== evicted);
    else { tabs = tabs.slice(0, -1); refused = true; }   // all pinned or with unfinished work: do not add
  }
  return { state: { tabs, active: tabs.some(x => tabKey(x) === key) ? key : s.active }, evicted, ...(refused ? { refused } : {}) };
}

export function closeTab(s: TabsState, key: string): TabsState {
  const i = s.tabs.findIndex(x => tabKey(x) === key);
  if (i < 0) return s;
  const tabs = s.tabs.filter((_, j) => j !== i);
  let active = s.active;
  if (s.active === key) {
    const next = tabs[i] ?? tabs[i - 1];
    active = next ? tabKey(next) : undefined;
  }
  return { tabs, active };
}

export const activateTab = (s: TabsState, key: string, now: number): TabsState =>
  ({ tabs: s.tabs.map(x => (tabKey(x) === key ? { ...x, lastActive: now } : x)), active: key });

export function moveTab(s: TabsState, key: string, to: number): TabsState {
  const i = s.tabs.findIndex(x => tabKey(x) === key);
  if (i < 0) return s;
  const tabs = [...s.tabs];
  const [t] = tabs.splice(i, 1);
  tabs.splice(Math.max(0, Math.min(tabs.length, to)), 0, t);
  return { ...s, tabs };
}

/** The open parts of one project in a STABLE order – the order they were opened (the rail's "open parts" group and
 *  Alt 1…5); eviction is least-recently-used. */
export const openParts = (s: TabsState, ws: WorkspaceId): Tab[] => s.tabs.filter(x => x.ws === ws).slice(0, MAX_PER_PROJECT);

export const togglePinTab = (s: TabsState, key: string): TabsState => ({ ...s, tabs: s.tabs.map(x => (tabKey(x) === key ? { ...x, pinned: !x.pinned } : x)) });

/** Workspace number badge per tab: shown only when tabs of more than one workspace are open. */
export function workspaceBadges(s: TabsState): Map<string, number> | null {
  const order = [...new Set(s.tabs.map(t => t.ws))];
  return order.length > 1 ? new Map(order.map((w, i) => [w, i + 1])) : null;
}

/** Remove tabs whose component no longer exists (deleted) in an open workspace. */
export const pruneTabs = (s: TabsState, ws: WorkspaceId, alive: (id: ComponentId) => boolean): TabsState => {
  const gone = s.tabs.filter(t => t.ws === ws && !alive(t.id));
  return gone.reduce((acc, t) => closeTab(acc, tabKey(t)), s);
};
