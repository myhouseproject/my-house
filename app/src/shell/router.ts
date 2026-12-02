// Hash routing with stable deep links (ux.md §2.8, E01-F06-S01; ux-v2 S1b). Pure functions – no DOM access here.
//   #/home  #/projects  #/catalog  #/create?ws=&type=  #/capture?type=  #/help  #/settings/{section}  (#/settings/sources)
//   #/w/{ws}?folder=&cat=&type=&status=&q=     components list
//   #/w/{ws}/connections?mode=&focus=           canvas
//   #/w/{ws}/variants|changes|members|settings|recycle
//   #/w/{ws}/c/{id}?view=&sel=&pane=&level=&at= component editor
// Legacy links redirect to the new scheme (E01-F04-S03): #/item/{id}, #/ws/{id}, #/ws/{id}/links, and the v1 hubs
//   #/browse → #/projects, #/library → #/catalog, #/approvals → #/home (to-review parts are in Notifications),
//   #/sources → #/settings/sources.
// Adding a page (S5 and later): 1. add it to `Route` and to `parseRoute`/`formatRoute` below; 2. add its entry to the
// page table `PAGES` in shell/main.tsx (the compiler asks for it); 3. the rail marks it through `railKey` (chrome.tsx).
import type { ComponentId, WorkspaceId } from '../core/model';
// ---- S5 routes (Projects, Dependencies, History, Custom workflows; /connections → Dependencies) – ux-v2 plan S5 ----
import { formatS5Route, parseS5Route, type S5Route } from './pages/routes';
// ---- end S5 ----
// ---- S6p phone routes (#/walk, #/comments) – shell/phone/routes.ts ----
import { formatPhoneRoute, parsePhoneRoute, type PhoneRoute } from './phone/routes';
// ---- end S6p ----

export type WorkspaceTab = 'components' | 'connections' | 'variants' | 'changes' | 'members' | 'settings' | 'recycle';
export const WORKSPACE_TABS: WorkspaceTab[] = ['components', 'connections', 'variants', 'changes', 'members', 'settings', 'recycle'];
/** v2 panes (spec §6). The v1 panes are redirected (ux-v2 S2): ?pane=io → dialog=deps, yaml → text, changes → history. */
export type EditorPane = 'props' | 'check' | 'list' | 'catalog' | 'comments';
export const EDITOR_PANES: EditorPane[] = ['props', 'check', 'list', 'catalog', 'comments'];
/** Dialog-sized part views opened from Ctrl K until S5 gives them a home (Dependencies, Edit as text, History). */
export type EditorDialog = 'deps' | 'text' | 'history';
const V1_PANE_DIALOG: Record<string, EditorDialog> = { io: 'deps', yaml: 'text', changes: 'history' };
export type CanvasMode = 'lineage' | 'wire';
export type BrowseTab = 'recent' | 'favourites' | 'catalog';

export interface ListFilters { folder?: string; cat?: string; type?: string; status?: string; q?: string; flow?: string; /** H-01: workflow task filter 'flowId:taskId' */ task?: string }
export interface EditorParams {
  view?: string; sel?: string[]; pane?: EditorPane; level?: string; at?: string;
  /** ux-v2 S2: a part dialog to open (old ?pane=io|yaml|changes links land here). */
  dialog?: EditorDialog;
  /** R2 E08-F02-S03: compare view – 'A|B' (two options) or 'v:<version>' (a past version vs the draft). */
  compare?: string;
  /** R2 E01-F01-S05: second component shown side by side (split editor area). */
  split?: string;
  /** R2 E03-F03-S04: component details page tab (overview | deps | activity | perms). */
  details?: string;
}

export type Route =
  | { page: 'home' }
  | { page: 'projects' }
  | { page: 'catalog' }
  | { page: 'create'; ws?: WorkspaceId; type?: string }
  /** @deprecated v1 hub – parseRoute redirects #/browse to #/projects. */
  | { page: 'browse'; tab?: BrowseTab; q?: string }
  /** @deprecated v1 hub – parseRoute redirects #/library to #/catalog. */
  | { page: 'library' }
  /** @deprecated v1 hub – parseRoute redirects #/approvals to #/home. */
  | { page: 'approvals' }
  | { page: 'capture'; type?: string }
  | { page: 'help' }
  /** @deprecated parseRoute redirects #/sources to #/settings/sources. */
  | { page: 'sources' }
  | { page: 'settings'; section?: string }
  | { page: 'workspace'; ws: WorkspaceId; tab: 'components'; filters: ListFilters }
  | { page: 'workspace'; ws: WorkspaceId; tab: 'connections'; mode?: CanvasMode; focus?: ComponentId; canvas?: string }
  | { page: 'workspace'; ws: WorkspaceId; tab: Exclude<WorkspaceTab, 'components' | 'connections'> }
  | { page: 'component'; ws: WorkspaceId; id: ComponentId; params: EditorParams }
  | { page: 'notfound'; path: string }
  | S5Route   // S5
  | PhoneRoute;   // S6p

export interface LegacyContext { lastWorkspace?: WorkspaceId }

const enc = encodeURIComponent;
const dec = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
const opt = (v: string | null) => (v === null || v === '' ? undefined : v);

/** Parse a location.hash ('#/w/demo/c/plan?sel=W12'). Returns the route and, for legacy links, the canonical hash to redirect to. */
export function parseRoute(hash: string, legacy: LegacyContext = {}): { route: Route; redirect?: string } {
  const raw = hash.replace(/^#/, '');
  const qi = raw.indexOf('?');
  const path = qi < 0 ? raw : raw.slice(0, qi);
  const q = new URLSearchParams(qi < 0 ? '' : raw.slice(qi + 1));
  const parts = path.split('/').filter(Boolean).map(dec);
  const [a, b, c, d] = parts;
  { const s5 = parseS5Route(parts, q); if (s5) return s5; }   // S5 routes and redirects (pages/routes.ts)
  { const ph = parsePhoneRoute(parts); if (ph) return ph; }   // S6p

  // legacy scheme
  if (a === 'item' && b) {
    if (!legacy.lastWorkspace) return { route: { page: 'home' }, redirect: '#/home' };
    const route: Route = { page: 'component', ws: legacy.lastWorkspace, id: b, params: {} };
    return { route, redirect: formatRoute(route) };
  }
  if (a === 'ws' && b) {
    const route: Route = c === 'links' ? { page: 'workspace', ws: b, tab: 'connections', focus: opt(q.get('focus')) } : { page: 'workspace', ws: b, tab: 'components', filters: {} };
    return { route, redirect: formatRoute(route) };
  }
  if (a === 'projects') return { route: { page: 'projects' } };
  if (a === 'catalog') return { route: { page: 'catalog' } };
  // v1 hubs → their v2 place (E01-F04-S03)
  if (a === 'browse') return { route: { page: 'projects' }, redirect: '#/projects' };
  if (a === 'library') return { route: { page: 'catalog' }, redirect: '#/catalog' };
  if (a === 'approvals') return { route: { page: 'home' }, redirect: '#/home' };
  if (a === 'sources') return { route: { page: 'settings', section: 'sources' }, redirect: '#/settings/sources' };

  if (!a || a === 'home') return { route: { page: 'home' }, redirect: a ? undefined : '#/home' };
  if (a === 'create') return { route: { page: 'create', ws: opt(q.get('ws')), type: opt(q.get('type')) } };
  if (a === 'capture') return { route: { page: 'capture', type: opt(q.get('type')) } };
  if (a === 'help') return { route: { page: 'help' } };
  if (a === 'settings') return { route: { page: 'settings', section: b } };
  if (a === 'w' && b) {
    if (c === 'c' && d) {
      const pane = q.get('pane');
      const sel = q.get('sel');
      return {
        route: {
          page: 'component', ws: b, id: d,
          params: {
            view: opt(q.get('view')), level: opt(q.get('level')), at: opt(q.get('at')),
            compare: opt(q.get('compare')), split: opt(q.get('split')), details: opt(q.get('details')),
            pane: (EDITOR_PANES as (string | null)[]).includes(pane) ? pane as EditorPane : undefined,
            ...(pane && V1_PANE_DIALOG[pane] ? { dialog: V1_PANE_DIALOG[pane] } : q.get('dialog') && Object.values(V1_PANE_DIALOG).includes(q.get('dialog') as EditorDialog) ? { dialog: q.get('dialog') as EditorDialog } : {}),
            sel: sel ? sel.split(',').map(s => s.trim()).filter(Boolean) : undefined,
          },
        },
      };
    }
    if (!c) return { route: { page: 'workspace', ws: b, tab: 'components', filters: { folder: opt(q.get('folder')), cat: opt(q.get('cat')), type: opt(q.get('type')), status: opt(q.get('status')), q: opt(q.get('q')), flow: opt(q.get('flow')), task: opt(q.get('task')) } } };
    if (c === 'connections') {
      const mode = q.get('mode');
      return { route: { page: 'workspace', ws: b, tab: 'connections', mode: mode === 'wire' || mode === 'lineage' ? mode : undefined, focus: opt(q.get('focus')), canvas: opt(q.get('canvas')) } };
    }
    if (c === 'components') return { route: { page: 'workspace', ws: b, tab: 'components', filters: {} }, redirect: `#/w/${enc(b)}` };
    if ((WORKSPACE_TABS as string[]).includes(c)) return { route: { page: 'workspace', ws: b, tab: c as 'variants' } };
  }
  return { route: { page: 'notfound', path: path.replace(/^\/+/, '') } };
}

function qs(entries: [string, string | undefined][]): string {
  const p = entries.filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${k === 'sel' ? v!.split(',').map(enc).join(',') : enc(v!)}`);
  return p.length ? '?' + p.join('&') : '';
}

/** Canonical hash for a route; parseRoute(formatRoute(r)).route deep-equals r (for canonical routes). */
export function formatRoute(r: Route): string {
  switch (r.page) {
    case 'home': return '#/home';
    case 'projects': return '#/projects';
    case 'catalog': return '#/catalog';
    case 'create': return '#/create' + qs([['ws', r.ws], ['type', r.type]]);
    case 'browse': return '#/browse' + qs([['tab', r.tab], ['q', r.q]]);
    case 'library': return '#/library';
    case 'approvals': return '#/approvals';
    case 'capture': return '#/capture' + qs([['type', r.type]]);
    case 'help': return '#/help';
    case 'sources': return '#/sources';
    case 'settings': return '#/settings' + (r.section ? '/' + enc(r.section) : '');
    case 'workspace': {
      { const s5 = formatS5Route(r); if (s5) return s5; }   // S5
      const base = `#/w/${enc(r.ws)}`;
      if (r.tab === 'components') { const f = r.filters; return base + qs([['folder', f.folder], ['cat', f.cat], ['type', f.type], ['status', f.status], ['q', f.q], ['flow', f.flow], ['task', f.task]]); }
      if (r.tab === 'connections') return `${base}/connections` + qs([['mode', r.mode], ['focus', r.focus], ['canvas', r.canvas]]);
      return `${base}/${r.tab}`;
    }
    case 'component': {
      const p = r.params;
      return `#/w/${enc(r.ws)}/c/${enc(r.id)}` + qs([['view', p.view], ['level', p.level], ['sel', p.sel?.length ? p.sel.join(',') : undefined], ['pane', p.pane], ['dialog', p.dialog], ['at', p.at], ['compare', p.compare], ['split', p.split], ['details', p.details]]);
    }
    case 'notfound': return '#/' + r.path.replace(/^\//, '');
    case 'walk': case 'comments': return formatPhoneRoute(r)!;   // S6p
  }
}

// convenience builders
export const R = {
  home: (): Route => ({ page: 'home' }),
  projects: (): Route => ({ page: 'projects' }),
  catalog: (): Route => ({ page: 'catalog' }),
  help: (): Route => ({ page: 'help' }),
  settings: (section?: string): Route => ({ page: 'settings', section }),
  create: (ws?: WorkspaceId, type?: string): Route => ({ page: 'create', ws, type }),
  browse: (tab?: BrowseTab): Route => ({ page: 'browse', tab }),
  capture: (type?: string): Route => ({ page: 'capture', type }),
  ws: (ws: WorkspaceId, filters: ListFilters = {}): Route => ({ page: 'workspace', ws, tab: 'components', filters }),
  wsTab: (ws: WorkspaceId, tab: WorkspaceTab): Route =>
    tab === 'components' ? { page: 'workspace', ws, tab, filters: {} } : tab === 'connections' ? { page: 'workspace', ws, tab } : { page: 'workspace', ws, tab },
  connections: (ws: WorkspaceId, focus?: ComponentId, mode?: CanvasMode, canvas?: string): Route => ({ page: 'workspace', ws, tab: 'connections', focus, mode, ...(canvas ? { canvas } : {}) }),
  component: (ws: WorkspaceId, id: ComponentId, params: EditorParams = {}): Route => ({ page: 'component', ws, id, params }),
};
export const href = (r: Route) => formatRoute(r);

/** Workspace the route belongs to (for the rail, breadcrumb and runtime.openWorkspace). */
export const routeWorkspace = (r: Route): WorkspaceId | undefined =>
  r.page === 'workspace' || r.page === 'component' ? r.ws : r.page === 'create' ? r.ws : undefined;

/** Element URN 'ws/comp#P12.1' → owning component and element id. */
export function parseUrn(urn: string): { workspace?: WorkspaceId; component?: ComponentId; element?: string } {
  const h = urn.indexOf('#');
  const head = h < 0 ? urn : urn.slice(0, h);
  const element = h < 0 ? undefined : urn.slice(h + 1);
  const s = head.indexOf('/');
  if (s < 0) return { component: head || undefined, element };
  return { workspace: head.slice(0, s), component: head.slice(s + 1) || undefined, element };
}
