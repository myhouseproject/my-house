import { describe, expect, it } from 'vitest';
import { createFakeRegistry } from '../dev/fakeRegistry';
import { createFakeRuntime } from '../dev/fakeRuntime';
import {
  autoLayout, buildGraph, compatibleInputs, contractsCompatible, dependencyDepth, dfsOrder, fitView, lineageSets, nearestInDirection, nodeHeight,
  portPoint, wireMid, wirePath, zoomAt, type Graph, type GraphEdge, type GraphNode,
} from './graph';

const node = (id: string, ins = 1, outs = 1): GraphNode => ({
  id, name: id.toUpperCase(), typeId: 't', category: 'building', freshness: 'fresh', planned: false, external: false, problems: 0,
  inputs: Array.from({ length: ins }, (_, i) => ({ name: 'in' + i, label: { pl: 'in', en: 'in' }, contract: 'X@^1', dataType: 'shell', connected: false })),
  outputs: Array.from({ length: outs }, (_, i) => ({ name: 'out' + i, label: { pl: 'out', en: 'out' }, contract: 'X@1.0.0', dataType: 'shell', connected: false })),
});
const edge = (s: string, t: string, state: GraphEdge['state'] = 'ok'): GraphEdge =>
  ({ id: `${t}:${s}`, connectorId: s, policy: 'live', state, dataType: 'shell', filtered: false, source: { component: s, port: 'out0' }, target: { component: t, port: 'in0' } });

async function demoGraph(): Promise<Graph> {
  const registry = createFakeRegistry();
  const rt = createFakeRuntime(registry, { latencyMs: 0 });
  await rt.openWorkspace('dom-demo');
  const snap = rt.getSnapshot();
  return buildGraph(snap.current, snap.statuses, registry);
}

describe('contracts', () => {
  it('matches caret ranges by contract id and major version', () => {
    expect(contractsCompatible('Measurements@1.0.0', 'Measurements@^1')).toBe(true);
    expect(contractsCompatible('Measurements@1.4.2', 'Measurements@^1.2')).toBe(true);
    expect(contractsCompatible('Measurements@2.0.0', 'Measurements@^1')).toBe(false);
    expect(contractsCompatible('RoomSet@1.0.0', 'Measurements@^1')).toBe(false);
    expect(contractsCompatible('Table@1.0.0', 'Table')).toBe(true);
  });
});

describe('dependency depth & layout', () => {
  it('assigns depth by longest path (diamond)', () => {
    const nodes = ['a', 'b', 'c', 'd'].map(id => node(id));
    const d = dependencyDepth(nodes, [edge('a', 'b'), edge('a', 'c'), edge('b', 'd'), edge('c', 'd'), edge('a', 'd')]);
    expect(d).toEqual({ a: 0, b: 1, c: 1, d: 2 });
  });
  it('terminates on cycles and places cycle members after the rest', () => {
    const nodes = ['a', 'b', 'c'].map(id => node(id));
    const d = dependencyDepth(nodes, [edge('a', 'b'), edge('b', 'c'), edge('c', 'b')]);
    expect(d.a).toBe(0);
    expect(d.b).toBeGreaterThan(0); expect(d.c).toBeGreaterThan(0);
  });
  it('lays out columns left→right without overlaps', () => {
    const g: Graph = { nodes: ['a', 'b', 'c', 'd', 'e'].map((id, i) => node(id, 1 + (i % 3), 1)), edges: [edge('a', 'c'), edge('b', 'c'), edge('c', 'd'), edge('a', 'e')] };
    const { boxes, depth } = autoLayout(g);
    for (const e of g.edges) expect(boxes[e.target.component].x).toBeGreaterThan(boxes[e.source.component].x);
    const ids = Object.keys(boxes);
    for (const p of ids) for (const q of ids) {
      if (p >= q || depth[p] !== depth[q]) continue;
      const A = boxes[p], B = boxes[q];
      expect(A.y + A.h <= B.y || B.y + B.h <= A.y).toBe(true);
    }
    expect(boxes.a.h).toBe(nodeHeight(g.nodes[0]));
  });
  it('orders a column by the barycenter of its sources (fewer crossings)', () => {
    // sources z (top) and a (bottom after name sort?) – children should follow their parent order
    const g: Graph = { nodes: ['p1', 'p2', 'x', 'y'].map(id => node(id)), edges: [edge('p1', 'y'), edge('p2', 'x')] };
    const { boxes } = autoLayout(g);
    expect(boxes.y.y).toBeLessThan(boxes.x.y);   // y hangs off p1 (above p2), so it is placed above x
  });
  it('is deterministic', () => {
    const g: Graph = { nodes: ['a', 'b', 'c'].map(id => node(id)), edges: [edge('a', 'b'), edge('a', 'c')] };
    expect(autoLayout(g)).toEqual(autoLayout(g));
  });
});

describe('lineage & keyboard navigation', () => {
  const g: Graph = { nodes: ['a', 'b', 'c', 'd', 'z'].map(id => node(id)), edges: [edge('a', 'b'), edge('b', 'c'), edge('d', 'c'), edge('z', 'a', 'broken')] };
  it('collects upstream and downstream transitively, ignoring broken wires', () => {
    const { up, down } = lineageSets(g.edges, 'b');
    expect([...up].sort()).toEqual(['a']);
    expect([...down].sort()).toEqual(['c']);
    expect([...lineageSets(g.edges, 'c').up].sort()).toEqual(['a', 'b', 'd']);
  });
  it('moves focus spatially', () => {
    const { boxes } = autoLayout(g);
    expect(nearestInDirection(boxes, 'a', 'right')).toBe('b');
    expect(nearestInDirection(boxes, 'b', 'left')).toBeDefined();
    expect(nearestInDirection(boxes, 'c', 'right')).toBeUndefined();
  });
  it('gives a depth-first order covering all nodes once', () => {
    const order = dfsOrder(g);
    expect(new Set(order).size).toBe(g.nodes.length);
    expect(order.indexOf('a')).toBeLessThan(order.indexOf('b'));
  });
});

describe('geometry helpers', () => {
  it('anchors ports on the edges and draws horizontal beziers', () => {
    const box = { x: 100, y: 50, w: 200, h: 120 };
    expect(portPoint(box, 'in', 0).x).toBe(100);
    expect(portPoint(box, 'out', 1).x).toBe(300);
    expect(portPoint(box, 'out', 1).y - portPoint(box, 'out', 0).y).toBe(24);
    expect(wirePath({ x: 0, y: 0 }, { x: 200, y: 100 })).toBe('M0,0 C100,0 100,100 200,100');
    expect(wireMid({ x: 0, y: 0 }, { x: 200, y: 100 })).toEqual({ x: 100, y: 50 });
  });
  it('fits content into the viewport and zooms around a point', () => {
    const v = fitView([{ x: 0, y: 0, w: 400, h: 200 }], 1000, 600);
    expect(v.k).toBeCloseTo(1.25);
    expect(v.x + 200 * v.k).toBeCloseTo(500);   // centred
    const big = fitView([{ x: 0, y: 0, w: 4000, h: 200 }], 1000, 600);
    expect(big.k).toBeCloseTo(0.55); expect(big.x).toBe(32);   // readable minimum, anchored left
    const z = zoomAt({ x: 0, y: 0, k: 1 }, 2, 100, 100);
    expect(z).toEqual({ k: 2, x: -100, y: -100 });   // the point under the cursor stays put
  });
});

describe('buildGraph on the demo workspace', () => {
  it('derives nodes and wires only from declared connectors', async () => {
    const g = await demoGraph();
    expect(g.nodes.filter(n => !n.external)).toHaveLength(12);
    expect(g.nodes.some(n => n.id === 'pomiary-szkic')).toBe(false);          // soft-deleted
    expect(g.edges.find(e => e.target.component === 'rzut-pietro')?.state).toBe('broken');
    const ghost = g.nodes.find(n => n.external);
    expect(ghost?.id).toBe('biblioteka/plytki');
    expect(g.edges.find(e => e.id === 'rzut-parter:c-measurements')?.state).toBe('stale');
    expect(g.edges.find(e => e.id === 'arkusze:c-view-p07')?.state).toBe('pinned-behind');
    expect(g.edges.find(e => e.id === 'arkusze:c-view-okl')?.state).toBe('pinned');
  });
  it('finds compatible inputs for an output', async () => {
    const g = await demoGraph();
    const q = compatibleInputs(g, { component: 'okladziny-p07', port: 'quantities' });
    expect(q.ok.some(o => o.component === 'koszty' || o.component === 'zestawienie')).toBe(false);   // already wired
    expect(q.no.some(o => o.component === 'model')).toBe(true);
    const t = compatibleInputs(g, { component: 'zestawienie', port: 'table' });
    expect(t.ok.map(o => `${o.component}.${o.port}`)).toEqual(['arkusze.table']);
  });
});

describe('auto-layout is deterministic (E05-F03-S02)', () => {
  it('same graph in any node/edge order → same boxes', () => {
    const nodes = ['a', 'b', 'c', 'd', 'e'].map(id => node(id));
    const edges = [edge('a', 'b'), edge('a', 'c'), edge('b', 'd'), edge('c', 'd'), edge('d', 'e')];
    const one = autoLayout({ nodes, edges }).boxes;
    const two = autoLayout({ nodes: [...nodes].reverse(), edges: [...edges].reverse() }).boxes;
    expect(two).toEqual(one);
  });
});

describe('keyboard order and spoken description (E05-F01-S03)', () => {
  it('DFS order: roots by position, consumers before the next root; description names sources and status', async () => {
    const { keyboardOrder, nodeDescription } = await import('./keyboard');
    const node = (id: string, name: string, ins: string[] = []) => ({ id, name, typeId: 't.' + id, category: 'building' as const, freshness: 'fresh' as const, planned: false, external: false, problems: 0,
      inputs: ins.map(p => ({ name: p, label: { pl: p === 'm' ? 'Pomiary' : p, en: p === 'm' ? 'Measurements' : p }, contract: 'X@^1', dataType: 'other' as const, required: true, multi: false, connected: true, defaultPolicy: 'live' as const })), outputs: [] });
    const edge = (src: string, dst: string, port: string) => ({ id: `${src}-${dst}`, connectorId: 'c', policy: 'live' as const, state: 'ok' as const, dataType: 'other' as const, filtered: false, source: { component: src, port: 'o' }, target: { component: dst, port } });
    const g = { nodes: [node('plan', 'Rzut Parter', ['m']), node('survey', 'Inwentaryzacja Parter'), node('sched', 'Zestawienie', ['m']), node('pdf', 'Dokumenty')], edges: [edge('survey', 'plan', 'm'), edge('plan', 'sched', 'm')] };
    const boxes = { survey: { x: 0, y: 0, w: 1, h: 1 }, pdf: { x: 0, y: 200, w: 1, h: 1 }, plan: { x: 300, y: 0, w: 1, h: 1 }, sched: { x: 600, y: 0, w: 1, h: 1 } };
    expect(keyboardOrder(g as never, boxes).map(o => `${o.id}:${o.level}`)).toEqual(['survey:1', 'plan:2', 'sched:3', 'pdf:1']);
    const d = nodeDescription(g as never, 'plan', { locale: 'en', L: l => l.en, typeName: () => 'Floor plan', status: () => 'up to date' });
    expect(d).toBe('Rzut Parter, Floor plan; 1 input: Measurements from Inwentaryzacja Parter; feeds Zestawienie; status up to date');
  });
});

describe('incompatible drop explanation (E05-F02-S07)', () => {
  it('names the refused type, the data type and suggests types with a compatible input', async () => {
    const { explainRefusal } = await import('./keyboard');
    const { createRegistry } = await import('../../sdk/define');
    const { BUILTIN_TYPES } = await import('../../sdk/catalog');
    const reg = createRegistry(BUILTIN_TYPES);
    const r = explainRefusal(reg, 'myhouse.floorplan', 'ProductRef@1.0.0', 'pl');
    expect(r.text).toMatch(/nie przyjmuje danych: .+\. Czy chodziło o: /);
    expect(r.suggestions.length).toBeGreaterThan(0);
    for (const id of r.suggestions) expect(reg.get(id)!.manifest.ports.inputs.some(i => i.contract.startsWith('ProductRef'))).toBe(true);
    expect(explainRefusal(reg, 'myhouse.floorplan', 'ProductRef@1.0.0', 'en').text).toMatch(/doesn't accept .+\. Did you mean/);
  });
});
