// Canvas keyboard order, spoken descriptions (E05-F01-S03) and incompatible-drop explanations (E05-F02-S07).
// Separate from graph.ts so they load with the (lazy) canvas chunk only.
import type { Freshness } from '../../core/model';
import type { Localized, TypeRegistry } from '../../sdk/plugin';
import { dataTypeOf } from '../../ds/tokens';
import { contractsCompatible, type Box, type Graph } from './graph';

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
