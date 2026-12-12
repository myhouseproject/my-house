// S5 routes (ux-v2 plan S5): Projects page, the project tabs Dependencies / History, the hidden "Custom workflows"
// view, and the redirects of the pre-v2 project tabs. router.ts imports this table in ONE marked block, so the S1b
// router restructuring and S5 can merge independently. Pure functions – no DOM access.
//   (#/projects is S1b's route; S5 renders the page)
//   #/w/{ws}/deps?view=diagram|table|edit&sel=&mode=&canvas=   Dependencies (Diagram default; edit = "Edit connections")
//   #/w/{ws}/history                                History (changes, versions, project file, recycle bin)
//   #/w/{ws}/workflows                              Custom workflows (reachable through Ctrl K only)
//   #/w/{ws}/stages                                 Construction stages overview (2026-12-12)
// Redirects: #/w/{ws}/connections?focus=X → #/w/{ws}/deps?sel=X (Diagram); #/w/{ws}/changes|recycle → history.
import type { ComponentId, WorkspaceId } from '../../core/model';

export type DepsView = 'diagram' | 'table' | 'edit';
export type S5Route =
  | { page: 'workspace'; ws: WorkspaceId; tab: 'deps'; view?: DepsView; sel?: ComponentId; mode?: 'lineage' | 'wire'; canvas?: string }
  | { page: 'workspace'; ws: WorkspaceId; tab: 'history' }
  | { page: 'workspace'; ws: WorkspaceId; tab: 'workflows' }
  | { page: 'workspace'; ws: WorkspaceId; tab: 'stages' };

const enc = encodeURIComponent;
const opt = (v: string | null) => (v === null || v === '' ? undefined : v);
const qs = (entries: [string, string | undefined][]) => {
  const p = entries.filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${enc(v!)}`);
  return p.length ? '?' + p.join('&') : '';
};

/** Parse the S5 routes from decoded path parts and the query; undefined = not an S5 route. */
export function parseS5Route(parts: string[], q: URLSearchParams): { route: S5Route; redirect?: string } | undefined {
  const [a, b, c] = parts;
  if (a !== 'w' || !b) return undefined;
  if (c === 'deps' && parts.length === 3) {
    const v = q.get('view'), m = q.get('mode');
    return { route: { page: 'workspace', ws: b, tab: 'deps', view: v === 'table' || v === 'edit' || v === 'diagram' ? v : undefined, sel: opt(q.get('sel')), mode: m === 'wire' || m === 'lineage' ? m : undefined, canvas: opt(q.get('canvas')) } };
  }
  if ((c === 'history' || c === 'workflows' || c === 'stages') && parts.length === 3) return { route: { page: 'workspace', ws: b, tab: c } };
  if (c === 'connections' && parts.length === 3) {
    const route: S5Route = { page: 'workspace', ws: b, tab: 'deps', sel: opt(q.get('focus')) };
    return { route, redirect: formatS5Route(route) };
  }
  if ((c === 'changes' || c === 'recycle') && parts.length === 3) {
    const route: S5Route = { page: 'workspace', ws: b, tab: 'history' };
    return { route, redirect: formatS5Route(route) };
  }
  return undefined;
}

/** Canonical hash of an S5 route; undefined for any other route. */
export function formatS5Route(r: { page: string; ws?: WorkspaceId; tab?: string } & Partial<Record<string, unknown>>): string | undefined {
  if (r.page !== 'workspace' || !r.ws) return undefined;
  const base = `#/w/${enc(r.ws)}`;
  if (r.tab === 'deps') {
    const d = r as Extract<S5Route, { tab: 'deps' }>;
    return `${base}/deps` + qs([['view', d.view], ['sel', d.sel], ['mode', d.mode], ['canvas', d.canvas]]);
  }
  if (r.tab === 'history' || r.tab === 'workflows' || r.tab === 'stages') return `${base}/${r.tab}`;
  return undefined;
}

/** Route builders for S5 pages (R in router.ts is S1b's). */
export const RP = {
  /** #/projects is S1b's route (R.projects()); kept here for S5 callers. */
  projects: () => ({ page: 'projects' as const }),
  deps: (ws: WorkspaceId, o: { view?: DepsView; sel?: ComponentId; mode?: 'lineage' | 'wire'; canvas?: string } = {}): S5Route => ({ page: 'workspace', ws, tab: 'deps', ...o }),
  history: (ws: WorkspaceId): S5Route => ({ page: 'workspace', ws, tab: 'history' }),
  workflows: (ws: WorkspaceId): S5Route => ({ page: 'workspace', ws, tab: 'workflows' }),
  /** Construction stages overview (2026-12-12). */
  stages: (ws: WorkspaceId): S5Route => ({ page: 'workspace', ws, tab: 'stages' }),
};
