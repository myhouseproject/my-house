import { describe, expect, it } from 'vitest';
import type { Graph, GraphEdge, GraphNode } from '../canvas/graph';
import { chainOf, changesetKey, depsColumns, depsRows, impactEffects, impactMatches, projectFacts, readStageCache, removeStageCache, writeStageCache } from './projectModel';
import type { TypeRegistry } from '../../sdk/plugin';

const node = (id: string, type: string, category: string): GraphNode => ({ id, name: id, typeId: `myhouse.${type}`, category: category as never, freshness: 'fresh', inputs: [], outputs: [], planned: false, external: false, problems: 0 });
const edge = (from: string, to: string, state: GraphEdge['state'] = 'ok'): GraphEdge => ({ id: `${to}:${from}`, connectorId: from, policy: 'live', state, dataType: 'other' as never, filtered: false, source: { component: from, port: 'o' }, target: { component: to, port: 'i' } });

// synthetic house: phone survey + PDF underlay → plan → massing, section, schedule → sheets, costs; plot map → plot → massing
const graph: Graph = {
  nodes: [node('survey', 'survey', 'sources'), node('underlay', 'underlay', 'sources'), node('map', 'documents', 'sources'), node('plan', 'floorplan', 'building'),
    node('plot', 'site', 'site'), node('massing', 'model', 'building'), node('section', 'section', 'building'), node('schedule', 'schedule', 'deliverables'),
    node('sheets', 'sheet', 'deliverables'), node('costs', 'costs', 'money')],
  edges: [edge('survey', 'plan'), edge('underlay', 'plan'), edge('map', 'plot'), edge('plan', 'massing'), edge('plot', 'massing'), edge('plan', 'section'), edge('plan', 'schedule'),
    edge('massing', 'sheets'), edge('section', 'sheets'), edge('schedule', 'costs'), edge('massing', 'costs'), edge('plan', 'sheets', 'broken')],
};

describe('Dependencies (diagram columns and table rows)', () => {
  it('places parts in Sources → Base drawings → Made automatically → Results', () => {
    const cols = depsColumns(graph).map(c => c.map(n => n.id));
    expect([...cols[0]].sort()).toEqual(['map', 'survey', 'underlay']);
    expect(cols[1]).toEqual(['plan', 'plot']);
    expect([...cols[2]].sort()).toEqual(['massing', 'schedule', 'section']);
    expect([...cols[3]].sort()).toEqual(['costs', 'sheets']);
    // sources follow what they feed: the plan's sources come before the plot map
    expect(cols[0].indexOf('map')).toBe(2);
  });
  it('builds Part / Uses / Affects rows (broken links ignored) in reading order', () => {
    const rows = depsRows(graph);
    const r = Object.fromEntries(rows.map(x => [x.id, x]));
    expect(r.plan.uses.sort()).toEqual(['survey', 'underlay']);
    expect(r.plan.affects.sort()).toEqual(['massing', 'schedule', 'section']);
    expect(r.costs.affects).toEqual([]);
    expect(r.massing.uses.sort()).toEqual(['plan', 'plot']);
    expect(rows.map(x => x.column)).toEqual([...rows.map(x => x.column)].sort());
  });
  it('highlights the whole chain of one part', () => {
    expect([...chainOf(graph, 'plot')].sort()).toEqual(['costs', 'map', 'massing', 'plot', 'sheets']);
  });
});

describe('project page model', () => {
  it('facts: "—" (with a reason) instead of zero when the part is missing', () => {
    const measure = { id: 'floorplan.roomArea', label: { pl: '', en: '' }, unit: 'm2', port: 'rooms', evaluate: (p: unknown) => (p as { rooms: { area_m2: number }[] }).rooms.reduce((s, r) => s + r.area_m2, 0) };
    const registry = { get: (id: string) => (id === 'myhouse.floorplan' ? { measures: [measure] } : { measures: [] }), list: () => [] } as unknown as TypeRegistry;
    const st = (ids: string[]) => ({ components: Object.fromEntries(ids.map(id => [id, { component: { id, type: { id: `myhouse.${id}` }, lifecycle: {} } }])) }) as never;
    const none = projectFacts(st(['site']), {}, registry, []);
    expect(none.netArea).toBeUndefined(); expect(none.missing).toEqual({ netArea: 'no-plan', rooms: 'no-plan', cost: 'no-cost' });
    expect(projectFacts(st(['floorplan']), { floorplan: { rooms: { rooms: [] } } }, registry, []).missing.rooms).toBe('no-rooms');
    const ok = projectFacts(st(['floorplan']), { floorplan: { rooms: { rooms: [{ area_m2: 20.04 }, { area_m2: 17.7 }] } } }, registry, [{ id: 'p', component: 'floorplan', severity: 'warning', message: 'x' }, { id: 'q', component: 'floorplan', severity: 'info', message: 'y' }]);
    expect(ok).toMatchObject({ netArea: 37.7, rooms: 2, toFix: 1 });
  });
  it('caches the stage of a project on this device', () => {
    const mem = new Map<string, string>();
    const s = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } };
    writeStageCache('a', { index: 1, total: 3, label: 'Finishes', toFix: 0, at: '2026-01-01', starting: 'renovation' }, s);
    expect(readStageCache(s).a.label).toBe('Finishes');
    removeStageCache('a', s);
    expect(readStageCache(s).a).toBeUndefined();
  });
});

describe('"Undo this change everywhere" describes exactly what Undo reverts', () => {
  const cs = (id: string, n: number) => ({ id, commands: Array.from({ length: n }, (_, i) => i) });
  it('matches only the current top changeset, including commands merged into it', () => {
    expect(impactMatches({ changeset: cs('a', 1) }, cs('a', 1))).toBe(true);
    expect(impactMatches({ changeset: cs('a', 1) }, cs('b', 1))).toBe(false);      // a newer changeset landed
    expect(impactMatches({ changeset: cs('a', 1) }, cs('a', 2))).toBe(false);      // a command merged into the top one
    expect(impactMatches(null, cs('a', 1))).toBe(false);
    expect(impactMatches({ changeset: cs('a', 1) }, undefined)).toBe(false);       // nothing left to undo
    expect(changesetKey(cs('a', 2))).not.toBe(changesetKey(cs('a', 1)));            // the effect re-runs on a merge
  });
});

describe('effects of the last change (design wording, every affected part)', () => {
  it('one entry per part with element counts; parts drawing from a changed part follow; the edited part is left out', () => {
    const report = { items: [
      { component: 'plan', change: 'recomputed', recordsChanged: 1 },
      { component: 'massing', change: 'recomputed', recordsChanged: 1 },
      { component: 'massing', change: 'recomputed', recordsChanged: 2 },
      { component: 'schedule', change: 'needs-update' },
      { component: 'costs', change: 'unchanged' },
    ] };
    const out = impactEffects(report, graph, 'plan');
    const by = Object.fromEntries(out.map(e => [e.component, e]));
    expect(by.plan).toBeUndefined();
    expect(by.massing).toEqual({ component: 'massing', change: 'recomputed', elements: 3 });
    expect(by.schedule.change).toBe('needs-update');
    // the sheets (results unchanged, but they draw the massing and the section) and costs are listed as following
    expect(by.sheets.change).toBe('follows');
    expect(by.costs.change).toBe('follows');
    expect(by.section.change).toBe('follows');
  });
  it('nothing changed → nothing listed', () => {
    expect(impactEffects({ items: [{ component: 'plan', change: 'unchanged' }] }, graph, 'plan')).toEqual([]);
  });
});
