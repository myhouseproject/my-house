// Project page model (pure, tested in dependencies.test.ts / projectModel.test.ts): part groups and plain states,
// the facts row, the Dependencies diagram columns and table rows, and a small per-device cache of each project's stage
// (other projects are not loaded, so Home and Projects show the last stage seen on this device).
import type { ComponentId, ComponentStatus, Freshness, Problem, ProjectState } from '../../core/model';
import type { TypeRegistry } from '../../sdk/plugin';
import type { Graph, GraphNode } from '../canvas/graph';
import { dependencyDepth } from '../canvas/graph';
import { isToFix } from '../../flows/stages';

// ---------- groups ----------
export type PartGroup = 'building' | 'surroundings' | 'numbers' | 'sources';
export const PART_GROUPS: PartGroup[] = ['building', 'surroundings', 'numbers', 'sources'];
/** Building (building, interiors, services) · Surroundings (site) · Numbers and documents (money, deliverables) ·
 *  Files and measurements (sources, catalogue copies – shown collapsed). */
export function partGroup(category: string | undefined): PartGroup {
  switch (category) {
    case 'building': case 'interiors': case 'services': return 'building';
    case 'site': return 'surroundings';
    case 'sources': case 'library': return 'sources';
    default: return 'numbers';
  }
}

/** v2 part kind names (New-part entries, spec §9) by type id; other types use their manifest name. */
export const KIND_KEYS: Record<string, string> = {
  'myhouse.floorplan': 'kind.floorplan', 'myhouse.model': 'kind.model', 'myhouse.section': 'kind.section', 'myhouse.site': 'kind.site',
  'myhouse.garden': 'kind.site', 'myhouse.room': 'kind.room', 'myhouse.furnishing': 'kind.furnishing', 'myhouse.kitchen': 'kind.kitchen',
  'myhouse.bathroom': 'kind.bathroom', 'myhouse.lighting': 'kind.lighting', 'myhouse.plumbing': 'kind.plumbing', 'myhouse.cladding': 'kind.cladding',
  'myhouse.schedule': 'kind.schedule', 'myhouse.costs': 'kind.costs', 'myhouse.sheet': 'kind.sheet', 'myhouse.documents': 'kind.documents',
  'myhouse.underlay': 'kind.underlay', 'myhouse.photos': 'kind.photos', 'myhouse.survey': 'kind.survey', 'myhouse.render': 'kind.render',
};

// ---------- plain part states (spec §2: one pill per part) ----------
export type PartState =
  | { kind: 'fix'; n: number } | { kind: 'review' } | { kind: 'updating' } | { kind: 'not-started' }
  | { kind: 'loaded' } | { kind: 'up-to-date' } | { kind: 'later' };

/** Internal freshness + remarks → exactly one plain state (no raw state names in the UI). */
export function partState(o: { freshness: Freshness | undefined; toFix: number; empty: boolean; source: boolean; planned?: boolean }): PartState {
  if (o.planned || o.freshness === 'planned') return { kind: 'later' };
  if (o.toFix > 0) return { kind: 'fix', n: o.toFix };
  if (o.freshness === 'error' || o.freshness === 'blocked') return { kind: 'fix', n: 1 };
  if (o.freshness === 'computing') return { kind: 'updating' };
  if (o.freshness === 'stale' || o.freshness === 'pinned-behind' || o.freshness === 'to_verify') return { kind: 'review' };
  if (o.empty || o.freshness === 'incomplete') return { kind: 'not-started' };
  return o.source ? { kind: 'loaded' } : { kind: 'up-to-date' };
}

export function toFixCount(problems: Problem[], component?: ComponentId): number {
  return problems.filter(p => isToFix(p) && (!component || p.component === component)).length;
}

// ---------- facts ----------
export interface Facts {
  /** undefined = the part it depends on is missing → "—" with a hint, never zero. */
  netArea?: number; rooms?: number; cost?: number;
  /** Why a fact is missing: 'no-plan' | 'no-rooms' | 'no-cost'. */
  missing: { netArea?: 'no-plan' | 'no-rooms'; rooms?: 'no-plan' | 'no-rooms'; cost?: 'no-cost' };
  toFix: number;
}

/** Net area and rooms from the floor plans' room sets (measure `floorplan.roomArea`, port `rooms`), cost from any
 *  PLN measure; a missing part yields "—" with a reason. */
export function projectFacts(state: Pick<ProjectState, 'components'> | null | undefined, outputs: Record<ComponentId, Record<string, unknown>>, registry: TypeRegistry, problems: Problem[]): Facts {
  const live = Object.values(state?.components ?? {}).filter(c => !c.component.lifecycle.deleted);
  const missing: Facts['missing'] = {};
  let area = 0, rooms = 0, plans = 0, cost = 0, costParts = 0;
  for (const lc of live) {
    const p = registry.get(lc.component.type.id);
    for (const m of p?.measures ?? []) {
      const payload = outputs[lc.component.id]?.[m.port];
      if (m.id === 'floorplan.roomArea') {
        plans++;
        if (payload && typeof payload === 'object') {
          try { area += m.evaluate(payload); } catch { /* malformed payload: counts as no rooms */ }
          const list = (payload as { rooms?: unknown[] }).rooms;
          rooms += Array.isArray(list) ? list.length : 0;
        }
      } else if (/^(PLN|zł)$/i.test(m.unit)) {
        costParts++;
        if (payload !== undefined) { try { cost += m.evaluate(payload); } catch { /* ignore */ } }
      }
    }
  }
  const out: Facts = { missing, toFix: toFixCount(problems) };
  if (!plans) { missing.netArea = 'no-plan'; missing.rooms = 'no-plan'; }
  else if (!rooms) { missing.netArea = 'no-rooms'; missing.rooms = 'no-rooms'; }
  else { out.netArea = Math.round(area * 10) / 10; out.rooms = rooms; }
  if (!costParts) missing.cost = 'no-cost'; else out.cost = Math.round(cost);
  return out;
}

// ---------- Dependencies ----------
export type DepsColumn = 0 | 1 | 2 | 3;   // Sources → Base drawings → Made automatically → Results
const RESULTS = new Set(['myhouse.sheet', 'myhouse.costs', 'myhouse.render', 'myhouse.decision']);
const AUTO = new Set(['myhouse.model', 'myhouse.section', 'myhouse.schedule']);

const isSource = (n: Pick<GraphNode, 'category' | 'external'>) => n.external || n.category === 'sources' || n.category === 'library';
/** Column of a part: sources; results (sheets, cost, images); parts made automatically (massing, sections, schedules –
 *  and any other part that uses a drawing); the rest are base drawings (they use only sources, or nothing). */
export function depsColumnOf(n: Pick<GraphNode, 'id' | 'typeId' | 'category' | 'external'>, graph?: Graph): DepsColumn {
  if (isSource(n)) return 0;
  if (RESULTS.has(n.typeId)) return 3;
  if (AUTO.has(n.typeId)) return 2;
  const usesDrawing = graph?.edges.some(e => e.state !== 'broken' && e.target.component === n.id && graph.nodes.some(m => m.id === e.source.component && !isSource(m)));
  return usesDrawing ? 2 : 1;
}

/** Diagram columns: classification by role, ordered inside a column by dependency depth (graph.ts layering) and then
 *  by the order of what they feed (sources) or what feeds them (the rest), so lines cross less. */
export function depsColumns(graph: Graph): GraphNode[][] {
  const depth = dependencyDepth(graph.nodes, graph.edges);
  const cols: GraphNode[][] = [[], [], [], []];
  for (const n of graph.nodes) cols[depsColumnOf(n, graph)].push(n);
  const ok = graph.edges.filter(e => e.state !== 'broken');
  const pos = new Map<string, number>();
  const byName = (a: GraphNode, b: GraphNode) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  // base drawings first (depth, name), then each later column by the mean position of its sources
  cols[1].sort((a, b) => depth[a.id] - depth[b.id] || byName(a, b));
  cols[1].forEach((n, i) => pos.set(n.id, i));
  for (const c of [2, 3]) {
    const mean = (n: GraphNode) => { const xs = ok.filter(e => e.target.component === n.id).map(e => pos.get(e.source.component)).filter((x): x is number => x !== undefined); return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 1e6; };
    cols[c].sort((a, b) => mean(a) - mean(b) || depth[a.id] - depth[b.id] || byName(a, b));
    cols[c].forEach((n, i) => pos.set(n.id, i));
  }
  const firstUse = (n: GraphNode) => Math.min(1e6, ...ok.filter(e => e.source.component === n.id).map(e => (pos.get(e.target.component) ?? 1e5) + depsColumnOf(graph.nodes.find(x => x.id === e.target.component) ?? n, graph) * 1000));
  cols[0].sort((a, b) => firstUse(a) - firstUse(b) || byName(a, b));
  return cols;
}

export interface DepsRow { id: string; name: string; uses: string[]; affects: string[]; column: DepsColumn; node: GraphNode }
/** Table rows (Part / Uses / Affects / State) in diagram reading order (left to right, top to bottom). */
export function depsRows(graph: Graph): DepsRow[] {
  const ok = graph.edges.filter(e => e.state !== 'broken');
  const name = (id: string) => graph.nodes.find(n => n.id === id)?.name ?? id;
  const uniq = (xs: string[]) => [...new Set(xs)];
  return depsColumns(graph).flatMap((col, c) => col.map(n => ({
    id: n.id, name: n.name, column: c as DepsColumn, node: n,
    uses: uniq(ok.filter(e => e.target.component === n.id).map(e => e.source.component)).map(name),
    affects: uniq(ok.filter(e => e.source.component === n.id).map(e => e.target.component)).map(name),
  })));
}

/** Upstream and downstream of one part (direct and transitive), for highlighting a chain. */
export function chainOf(graph: Graph, id: string): Set<string> {
  const ok = graph.edges.filter(e => e.state !== 'broken');
  const out = new Set([id]);
  const walk = (start: string, dir: 'up' | 'down') => {
    const stack = [start];
    while (stack.length) {
      const n = stack.pop()!;
      for (const e of ok) {
        const m = dir === 'up' ? (e.target.component === n ? e.source.component : undefined) : (e.source.component === n ? e.target.component : undefined);
        if (m && !out.has(m)) { out.add(m); stack.push(m); }
      }
    }
  };
  walk(id, 'up'); walk(id, 'down');
  return out;
}

// ---------- last change (Dependencies selection panel) ----------
/** Revision key of the top undo entry: changes when a new changeset lands AND when commands merge into the same one. */
export const changesetKey = (cs: { id: string; commands: readonly unknown[] } | undefined) => (cs ? `${cs.id}:${cs.commands.length}` : '');
/** The computed impact may be shown (and "Undo this change everywhere" offered) only while it describes exactly the
 *  changeset Undo would revert: the current top of the undo stack, same id and same commands. */
export function impactMatches(impact: { changeset: { id: string; commands: readonly unknown[] } } | null | undefined, top: { id: string; commands: readonly unknown[] } | undefined): boolean {
  return !!impact && !!top && changesetKey(impact.changeset) === changesetKey(top);
}

// ---------- stage cache (per device) ----------
export interface StageCacheEntry { index: number; total: number; label: string; toFix: number; at: string; starting: 'new-house' | 'renovation' }
const CACHE_KEY = 'myhouse.s5.stages';
type Store = Pick<Storage, 'getItem' | 'setItem'> | null;
const store = (): Store => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } };
export function readStageCache(s: Store = store()): Record<string, StageCacheEntry> {
  try { const v = JSON.parse(s?.getItem(CACHE_KEY) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
export function writeStageCache(ws: string, e: StageCacheEntry, s: Store = store()): void {
  const all = readStageCache(s);
  const prev = all[ws];
  if (prev && prev.index === e.index && prev.total === e.total && prev.label === e.label && prev.toFix === e.toFix) return;
  all[ws] = e;
  try { s?.setItem(CACHE_KEY, JSON.stringify(all)); } catch { /* quota */ }
}

export function removeStageCache(ws: string, s: Store = store()): void {
  const all = readStageCache(s);
  if (!(ws in all)) return;
  delete all[ws];
  try { s?.setItem(CACHE_KEY, JSON.stringify(all)); } catch { /* quota */ }
}

export type StatusMap = Record<ComponentId, ComponentStatus | undefined>;
