// Connections-canvas model and layout logic (pure; tested in graph.test.ts). Lineage is derived ONLY from
// declared connectors (E05-F01-S01). Auto layout: left→right by dependency depth, barycenter ordering in columns.
import { isMappable } from '../../engine/fieldmap';
import { contracts } from '../../contracts/index';
import type { ComponentId, ComponentStatus, Freshness, ProjectState, RefreshPolicy } from '../../core/model';
import type { CategoryId, DataTypeId } from '../../ds/tokens';
import { dataTypeOf } from '../../ds/tokens';
import type { Localized, TypeRegistry } from '../../sdk/plugin';
import { parseContractRef, satisfies } from '../../contracts/types';
import { bridge } from '../../engine/adapters';

export interface PortInfo {
  name: string; label: Localized; contract: string; dataType: DataTypeId;
  required?: boolean; multi?: boolean; connected: boolean; defaultPolicy?: RefreshPolicy;
}
export interface GraphNode {
  id: string; name: string; typeId: string; typeName?: Localized; category: CategoryId; freshness: Freshness | undefined;
  inputs: PortInfo[]; outputs: PortInfo[]; planned: boolean; external: boolean; workspace?: string; problems: number;
}
export type EdgeState = 'ok' | 'stale' | 'pinned' | 'pinned-behind' | 'broken';
export interface GraphEdge {
  id: string; connectorId: string; policy: RefreshPolicy; state: EdgeState; dataType: DataTypeId; filtered: boolean;
  source: { component: string; port: string }; target: { component: ComponentId; port: string };
}
export interface Graph { nodes: GraphNode[]; edges: GraphEdge[] }

const CATEGORY_ORDER: CategoryId[] = ['sources', 'library', 'building', 'site', 'interiors', 'services', 'money', 'deliverables', 'assistant'];

/** Build nodes and edges from the open project. Soft-deleted components are excluded; their outgoing wires become broken. */
/** E05-F01-S02: names/types of cross-workspace sources (ghost cards), from runtime.externalComponents(). */
export type ExternalInfo = (ref: string) => { name: string; typeId: string; pinnedBehind?: (port: string, pin?: string) => boolean } | undefined;

export function buildGraph(state: ProjectState | null, statuses: Record<ComponentId, ComponentStatus>, registry: TypeRegistry, externalInfo?: ExternalInfo): Graph {
  if (!state) return { nodes: [], edges: [] };
  const ws = state.workspace.id;
  const nodes = new Map<string, GraphNode>();
  const live = Object.values(state.components).filter(c => !c.component.lifecycle.deleted);
  for (const { component: c } of live) {
    const plugin = registry.get(c.type.id);
    const m = plugin?.manifest;
    const connectedPorts = new Set(c.connectors.map(k => k.target.port));
    nodes.set(c.id, {
      id: c.id, name: c.name, typeId: c.type.id, typeName: m?.name, category: (m?.category ?? 'library') as CategoryId,
      freshness: statuses[c.id]?.freshness ?? (c.lifecycle.planned ? 'planned' : undefined),
      planned: !!c.lifecycle.planned || m?.maturity === 'planned', external: false, problems: statuses[c.id]?.problems ?? 0,
      inputs: (m?.ports.inputs ?? []).map(p => ({ name: p.name, label: p.label, contract: p.contract, dataType: dataTypeOf(p.contract).id, required: p.required, multi: p.cardinality.endsWith('n'), connected: connectedPorts.has(p.name), defaultPolicy: p.defaultPolicy })),
      outputs: (m?.ports.outputs ?? []).map(p => ({ name: p.name, label: p.label, contract: p.contract, dataType: dataTypeOf(p.contract).id, connected: false })),
    });
  }
  const edges: GraphEdge[] = [];
  for (const { component: c } of live) {
    const target = nodes.get(c.id)!;
    for (const k of c.connectors) {
      const srcRef = String(k.source.component);
      const slash = srcRef.indexOf('/');
      const srcWs = slash < 0 ? ws : srcRef.slice(0, slash);
      const srcId = slash < 0 ? srcRef : srcRef.slice(slash + 1);
      const external = srcWs !== ws;
      let sourceKey = srcId;
      const src = external ? undefined : state.components[srcId];
      if (external) {
        sourceKey = srcRef;
        if (!nodes.has(srcRef)) {
          const info = externalInfo?.(srcRef);
          const em = info ? registry.get(info.typeId)?.manifest : undefined;
          nodes.set(srcRef, { id: srcRef, name: info?.name ?? srcId, typeId: info?.typeId ?? '', typeName: em?.name, category: (em?.category ?? 'library') as CategoryId, freshness: undefined, planned: false, external: true, workspace: srcWs, problems: 0, inputs: [], outputs: [] });
        }
        const ext = nodes.get(srcRef)!;
        if (!ext.outputs.some(o => o.name === k.source.port)) {
          const inPort = target.inputs.find(p => p.name === k.target.port);
          ext.outputs.push({ name: k.source.port, label: { pl: k.source.port, en: k.source.port }, contract: inPort?.contract ?? '', dataType: inPort?.dataType ?? 'other', connected: true });
        }
      }
      const broken = !external && (!src || !!src.component.lifecycle.deleted);
      const inPort = target.inputs.find(p => p.name === k.target.port);
      const srcHash = src?.component.state?.outputs?.[k.source.port]?.hash;
      let st: EdgeState = 'ok';
      if (broken) st = 'broken';
      else if (k.policy === 'pinned') st = (k.pin && srcHash && k.pin.outputHash !== srcHash) || (external && externalInfo?.(srcRef)?.pinnedBehind?.(k.source.port, k.pin?.outputHash)) ? 'pinned-behind' : 'pinned';
      else if (k.policy === 'review' && srcHash && k.accepted?.outputHash !== srcHash) st = 'stale';
      else if (statuses[c.id]?.freshness === 'stale' && k.policy !== 'live') st = 'stale';
      edges.push({
        id: `${c.id}:${k.id}`, connectorId: k.id, policy: k.policy, state: st, filtered: !!k.filter,
        dataType: inPort?.dataType ?? 'other', source: { component: sourceKey, port: k.source.port }, target: { component: c.id, port: k.target.port },
      });
      const sn = nodes.get(sourceKey);
      const op = sn?.outputs.find(o => o.name === k.source.port);
      if (op && !broken) op.connected = true;
    }
  }
  return { nodes: [...nodes.values()], edges };
}

// ---------- compatibility ----------
/** Does an output contract ('Measurements@1.0.0') satisfy an input contract range ('Measurements@^1')? */
export function contractsCompatible(output: string, input: string): boolean {
  const o = parseContractRef(output), i = parseContractRef(input);
  if (!o.id || o.id !== i.id) return false;
  const version = o.range.replace(/^[\^~]/, '') || '0.0.0';
  const full = version === '*' ? '0.0.0' : version.split('.').concat(['0', '0']).slice(0, 3).join('.');
  return i.range === '*' || satisfies(full, i.range) || bridge(output, input).ok;   // minors bridged by adapters (E04-F01-S03)
}

/** E04-F02-S07: different contracts joinable through a connector field mapping (Table → Quantities …). */
export function contractsMappable(output: string, input: string): boolean {
  const o = parseContractRef(output), i = parseContractRef(input);
  return o.id !== i.id && isMappable(contracts.resolve(output), contracts.resolve(input));
}

export interface PortTarget { component: string; port: string; label: Localized; contract: string; occupied: boolean }
/** Input ports in the graph that could accept the given output (excluding the source node itself). */
export function compatibleInputs(graph: Graph, source: { component: string; port: string }): { ok: PortTarget[]; no: PortTarget[] } {
  const src = graph.nodes.find(n => n.id === source.component);
  const out = src?.outputs.find(p => p.name === source.port);
  const ok: PortTarget[] = [], no: PortTarget[] = [];
  if (!out) return { ok, no };
  for (const n of graph.nodes) {
    if (n.id === source.component || n.external) continue;
    for (const p of n.inputs) {
      const occupied = !p.multi && graph.edges.some(e => e.target.component === n.id && e.target.port === p.name && e.state !== 'broken');
      const already = graph.edges.some(e => e.target.component === n.id && e.target.port === p.name && e.source.component === source.component && e.source.port === source.port);
      const t = { component: n.id, port: p.name, label: p.label, contract: p.contract, occupied };
      (contractsCompatible(out.contract, p.contract) && !already ? ok : no).push(t);
    }
  }
  return { ok, no };
}

// ---------- lineage ----------
/** Everything upstream (feeds) and downstream (depends on) of a node, transitively. */
export function lineageSets(edges: GraphEdge[], id: string): { up: Set<string>; down: Set<string> } {
  const walk = (start: string, next: (n: string) => string[]) => {
    const seen = new Set<string>(); const stack = [start];
    while (stack.length) { const n = stack.pop()!; for (const m of next(n)) if (!seen.has(m) && m !== start) { seen.add(m); stack.push(m); } }
    return seen;
  };
  const ok = edges.filter(e => e.state !== 'broken');
  return {
    up: walk(id, n => ok.filter(e => e.target.component === n).map(e => e.source.component)),
    down: walk(id, n => ok.filter(e => e.source.component === n).map(e => e.target.component)),
  };
}

// ---------- layout ----------
export const NODE_W = 208;
export const HEADER_H = 58;
export const PORT_GAP = 24;
export const GAP_X = 96;
export const GAP_Y = 28;
export const PAD = 40;

export interface Box { x: number; y: number; w: number; h: number }
export const nodeHeight = (n: Pick<GraphNode, 'inputs' | 'outputs'>) => HEADER_H + Math.max(1, n.inputs.length, n.outputs.length) * PORT_GAP + 10;

/** Dependency depth: 0 for nodes without incoming edges, else 1 + max depth of sources. Nodes on a cycle (should not exist) are placed after their reachable predecessors. */
export function dependencyDepth(nodes: { id: string }[], edges: Pick<GraphEdge, 'source' | 'target' | 'state'>[]): Record<string, number> {
  const ids = new Set(nodes.map(n => n.id));
  const es = edges.filter(e => ids.has(e.source.component) && ids.has(e.target.component) && e.source.component !== e.target.component);
  const indeg = new Map<string, number>([...ids].map(i => [i, 0]));
  for (const e of es) indeg.set(e.target.component, (indeg.get(e.target.component) ?? 0) + 1);
  const depth: Record<string, number> = {};
  const queue = [...ids].filter(i => indeg.get(i) === 0);
  for (const i of queue) depth[i] = 0;
  while (queue.length) {
    const n = queue.shift()!;
    for (const e of es.filter(x => x.source.component === n)) {
      const t = e.target.component;
      depth[t] = Math.max(depth[t] ?? 0, depth[n] + 1);
      indeg.set(t, indeg.get(t)! - 1);
      if (indeg.get(t) === 0) queue.push(t);
    }
  }
  const max = Math.max(0, ...Object.values(depth));
  for (const i of ids) if (depth[i] === undefined) depth[i] = max + 1;   // cycle remnants
  return depth;
}

/** Auto layout left→right by dependency depth; within a column, barycenter ordering reduces crossings. */
export function autoLayout(graph: Graph): { boxes: Record<string, Box>; depth: Record<string, number>; width: number; height: number } {
  const depth = dependencyDepth(graph.nodes, graph.edges);
  const cols = new Map<number, GraphNode[]>();
  for (const n of graph.nodes) { const d = depth[n.id]; if (!cols.has(d)) cols.set(d, []); cols.get(d)!.push(n); }
  const order = [...cols.keys()].sort((a, b) => a - b);
  const catRank = (n: GraphNode) => (n.external ? -1 : CATEGORY_ORDER.indexOf(n.category));
  for (const d of order) cols.get(d)!.sort((a, b) => catRank(a) - catRank(b) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  // two barycenter sweeps (left→right using predecessors, then right→left using successors)
  const index = () => { const m = new Map<string, number>(); for (const d of order) cols.get(d)!.forEach((n, i) => m.set(n.id, i)); return m; };
  const sweep = (cols2: number[], neighbours: (id: string) => string[]) => {
    for (const d of cols2) {
      const idx = index();
      const col = cols.get(d)!;
      const bary = new Map(col.map((n, i) => {
        const ns = neighbours(n.id).map(x => idx.get(x)).filter((x): x is number => x !== undefined);
        return [n.id, ns.length ? ns.reduce((s, x) => s + x, 0) / ns.length : i];
      }));
      col.sort((a, b) => bary.get(a.id)! - bary.get(b.id)! || catRank(a) - catRank(b) || a.name.localeCompare(b.name));
    }
  };
  sweep(order.slice(1), id => graph.edges.filter(e => e.target.component === id).map(e => e.source.component));
  sweep(order.slice(0, -1).reverse(), id => graph.edges.filter(e => e.source.component === id).map(e => e.target.component));

  const boxes: Record<string, Box> = {};
  let width = 0, height = 0;
  for (const d of order) {
    let y = PAD;
    const x = PAD + d * (NODE_W + GAP_X);
    for (const n of cols.get(d)!) {
      const h = nodeHeight(n);
      boxes[n.id] = { x, y, w: NODE_W, h };
      y += h + GAP_Y;
    }
    width = Math.max(width, x + NODE_W + PAD);
    height = Math.max(height, y - GAP_Y + PAD);
  }
  return { boxes, depth, width, height };
}

/** Port anchor in world coordinates. */
export function portPoint(box: Box, side: 'in' | 'out', index: number): { x: number; y: number } {
  return { x: side === 'in' ? box.x : box.x + box.w, y: box.y + HEADER_H + PORT_GAP / 2 + index * PORT_GAP };
}

/** Horizontal cubic bezier between two anchors (wire). */
export function wirePath(a: { x: number; y: number }, b: { x: number; y: number }): string {
  const dx = Math.max(48, Math.abs(b.x - a.x) / 2);
  return `M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`;
}
/** Point at t=0.5 on wirePath (for the pin glyph / ✕ marker). */
export function wireMid(a: { x: number; y: number }, b: { x: number; y: number }): { x: number; y: number } {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export interface View { x: number; y: number; k: number }
/** Transform that fits the bounds into the viewport. Zoom is clamped to [minK, 1.25] so cards stay readable;
 *  when the content is still larger than the viewport it is anchored top-left (pan to see the rest). */
export function fitView(boxes: Box[], vw: number, vh: number, pad = 32, minK = 0.55): View {
  if (!boxes.length || vw <= 0 || vh <= 0) return { x: 0, y: 0, k: 1 };
  const minX = Math.min(...boxes.map(b => b.x)), minY = Math.min(...boxes.map(b => b.y));
  const maxX = Math.max(...boxes.map(b => b.x + b.w)), maxY = Math.max(...boxes.map(b => b.y + b.h));
  const k = clamp(Math.min((vw - 2 * pad) / (maxX - minX), (vh - 2 * pad) / (maxY - minY)), Math.min(minK, 1.25), 1.25);
  const w = (maxX - minX) * k, h = (maxY - minY) * k;
  return { k, x: (w <= vw - 2 * pad ? (vw - w) / 2 : pad) - minX * k, y: (h <= vh - 2 * pad ? (vh - h) / 2 : pad) - minY * k };
}
/** Zoom around a screen point. */
export function zoomAt(v: View, factor: number, sx: number, sy: number): View {
  const k = clamp(v.k * factor, 0.3, 2);
  const f = k / v.k;
  return { k, x: sx - (sx - v.x) * f, y: sy - (sy - v.y) * f };
}
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Spatial keyboard navigation between nodes: nearest node whose centre lies in the arrow's direction. */
export function nearestInDirection(boxes: Record<string, Box>, from: string, dir: 'left' | 'right' | 'up' | 'down'): string | undefined {
  const a = boxes[from]; if (!a) return undefined;
  const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  let best: string | undefined, bestScore = Infinity;
  for (const [id, b] of Object.entries(boxes)) {
    if (id === from) continue;
    const dx = b.x + b.w / 2 - ca.x, dy = b.y + b.h / 2 - ca.y;
    const along = dir === 'left' ? -dx : dir === 'right' ? dx : dir === 'up' ? -dy : dy;
    const across = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx);
    if (along <= 1) continue;
    const score = along + across * 2;
    if (score < bestScore) { bestScore = score; best = id; }
  }
  return best;
}

/** Depth-first order from sources (Fabric lineage keyboard order). */
export function dfsOrder(graph: Graph): string[] {
  const depth = dependencyDepth(graph.nodes, graph.edges);
  const roots = graph.nodes.filter(n => depth[n.id] === 0).map(n => n.id).sort();
  const out: string[] = []; const seen = new Set<string>();
  const visit = (id: string) => {
    if (seen.has(id)) return; seen.add(id); out.push(id);
    graph.edges.filter(e => e.source.component === id).map(e => e.target.component).sort().forEach(visit);
  };
  roots.forEach(visit);
  graph.nodes.forEach(n => visit(n.id));
  return out;
}

// ---------- keyboard order & screen-reader text (E05-F01-S03) ----------

/**
 * Depth-first order like Fabric's lineage: roots (no incoming non-broken wire) top-to-bottom/left-to-right, then each
 * node's consumers in layout order before the next root. Every node appears once; `level` is the DFS depth (1-based).
 */
export function keyboardOrder(graph: Graph, boxes: Record<string, Box>): { id: string; level: number }[] {
  const pos = (id: string) => boxes[id] ?? { x: 0, y: 0, w: 0, h: 0 };
  const byPos = (a: string, b: string) => pos(a).x - pos(b).x || pos(a).y - pos(b).y || a.localeCompare(b);
  const ok = graph.edges.filter(e => e.state !== 'broken');
  const out = new Map<string, string[]>();
  const indeg = new Map<string, number>(graph.nodes.map(n => [n.id, 0]));
  for (const e of ok) {
    if (!indeg.has(e.source.component) || !indeg.has(e.target.component)) continue;
    (out.get(e.source.component) ?? out.set(e.source.component, []).get(e.source.component)!).push(e.target.component);
    indeg.set(e.target.component, (indeg.get(e.target.component) ?? 0) + 1);
  }
  const seen = new Set<string>(), order: { id: string; level: number }[] = [];
  const visit = (id: string, level: number) => {
    if (seen.has(id)) return;
    seen.add(id); order.push({ id, level });
    for (const m of [...new Set(out.get(id) ?? [])].sort(byPos)) visit(m, level + 1);
  };
  const ids = graph.nodes.map(n => n.id);
  for (const r of ids.filter(id => !indeg.get(id)).sort(byPos)) visit(r, 1);
  for (const id of [...ids].sort(byPos)) visit(id, 1);          // cycles / nodes only reachable through cycles
  return order;
}

/** Spoken description of a node: "Floor plan Parter, 2 inputs: Measurements from Survey Parter, …; status up to date". */
export function nodeDescription(graph: Graph, id: string, o: { locale: 'pl' | 'en'; L: (l: Localized) => string; typeName: (typeId: string) => string; status: (f: Freshness | undefined) => string }): string {
  const n = graph.nodes.find(x => x.id === id);
  if (!n) return id;
  const pl = o.locale === 'pl';
  const nameOf = (cid: string) => graph.nodes.find(x => x.id === cid)?.name ?? cid;
  const ins = n.inputs.map(p => {
    const srcs = graph.edges.filter(e => e.target.component === id && e.target.port === p.name).map(e => nameOf(e.source.component) + (e.state === 'broken' ? (pl ? ' (zerwane)' : ' (broken)') : e.state === 'stale' ? (pl ? ' (do aktualizacji)' : ' (needs update)') : ''));
    return `${o.L(p.label)} ${srcs.length ? (pl ? 'z ' : 'from ') + srcs.join(', ') : (pl ? 'niepodłączone' : 'not connected')}`;
  });
  const consumers = [...new Set(graph.edges.filter(e => e.source.component === id).map(e => nameOf(e.target.component)))];
  const kind = n.external ? (pl ? `z obszaru ${n.workspace}, tylko do odczytu` : `from workspace ${n.workspace}, read-only`) : o.typeName(n.typeId);
  const parts = [
    `${n.name}, ${kind}`,
    n.inputs.length ? `${n.inputs.length} ${pl ? (n.inputs.length === 1 ? 'wejście' : n.inputs.length < 5 ? 'wejścia' : 'wejść') : n.inputs.length === 1 ? 'input' : 'inputs'}: ${ins.join('; ')}` : (pl ? 'bez wejść' : 'no inputs'),
    consumers.length ? `${pl ? 'zasila' : 'feeds'} ${consumers.join(', ')}` : '',
    `${pl ? 'stan' : 'status'} ${o.status(n.freshness)}`,
  ];
  return parts.filter(Boolean).join('; ');
}

// ---------- incompatible drop explanation (E05-F02-S07) ----------

/** Types that would accept `sourceContract` (ranked: same category as the refused target, ready before basic/planned). */
export function suggestConsumers(registry: TypeRegistry, sourceContract: string, refusedTypeId?: string, max = 3): string[] {
  const refused = refusedTypeId ? registry.get(refusedTypeId) : undefined;
  const rank = { ready: 0, basic: 1, preview: 2, planned: 3 } as const;
  return registry.list()
    .filter(p => p.manifest.id !== refusedTypeId && p.manifest.ports.inputs.some(i => contractsCompatible(sourceContract, i.contract)))
    .sort((a, b) => Number(b.manifest.category === refused?.manifest.category) - Number(a.manifest.category === refused?.manifest.category)
      || rank[a.manifest.maturity] - rank[b.manifest.maturity] || a.manifest.id.localeCompare(b.manifest.id))
    .slice(0, max).map(p => p.manifest.id);
}

/** "Rzut kondygnacji nie przyjmuje danych: Produkty. Czy chodziło o: Wyposażenie?" */
export function explainRefusal(registry: TypeRegistry, targetTypeId: string, sourceContract: string, locale: 'pl' | 'en'): { text: string; suggestions: string[] } {
  const L = (l: Localized | undefined) => (l ? l[locale] : '');
  const target = registry.get(targetTypeId);
  const dt = dataTypeOf(sourceContract).label[locale];
  const suggestions = suggestConsumers(registry, sourceContract, targetTypeId);
  const names = suggestions.map(id => L(registry.get(id)?.manifest.name));
  const tn = L(target?.manifest.name) || targetTypeId;
  const text = locale === 'pl'
    ? `${tn} nie przyjmuje danych: ${dt}.${names.length ? ` Czy chodziło o: ${names.join(' / ')}?` : ''}`
    : `${tn} doesn't accept ${dt}.${names.length ? ` Did you mean ${names.join(' / ')}?` : ''}`;
  return { text, suggestions };
}
