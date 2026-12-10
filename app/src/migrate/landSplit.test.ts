// Land split into layer items (2026-12-10): an older project whose Plot holds the terrain, the surroundings, the garden
// and the base maps opens with them moved into Terrain, Surroundings, Garden and Map items – nothing dropped, readers
// re-connected, and the numbers the building model and the floor plan read unchanged. Synthetic data only.
import { beforeAll, describe, expect, it } from 'vitest';
import type { TypeUpgrade } from '../sdk/plugin';
import type { CommandEnvelope, LoadedComponent, ProjectState } from '../core/model';
import { applyCommand, createEnvelopes, type BusContext } from '../commands/bus';
import { createBuiltinRegistry } from '../sdk/catalog';
import { computeOutput } from '../sdk';
import { buildGraph, wouldCycleIn } from '../engine/graph';

const registry = createBuiltinRegistry();
const ctx: BusContext = { registry, validateConnect: (st, target, k) => {
  const r = wouldCycleIn(buildGraph(st, registry), st, registry, { component: String(k.source.component).split('/').pop()!, port: k.source.port }, { component: target, port: k.target.port });
  return r.ok ? { ok: true } : { ok: false, reason: 'cycle' };
} };
let tick = 0;
const env = createEnvelopes({ author: 'owner', clock: () => new Date(Date.UTC(2026, 11, 10, 0, 0, tick++)).toISOString(), ids: () => `id${tick++}`.padEnd(26, '0') });
const stamp = { at: '2026-12-01T00:00:00Z', by: 'owner' };
const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

const PLAN = {
  level: { id: 'L0', elevation_mm: 0 }, status: 'project', openings: [], rooms: [], slabs: [],
  walls: [rect(0, 0, 12000, 300), rect(11700, 0, 12000, 9000), rect(0, 8700, 12000, 9000), rect(0, 0, 300, 9000)].map((f, i) => ({ urn: `demo/plan#W${i}`, footprint: f, z_top_mm: 2900, kind: 'wall_core', thickness_mm: 300, z_bottom_mm: 0, status: 'project' })),
};
const drawn = { connector: 'drawn', source: 'Drawn by hand', at: '2026-12-09T12:00:00Z', policy: 'drawn' as const };
const OLD_PLOT = {
  geo: { crs: 'EPSG:2180', origin: { e: 500010, n: 459330, h: 120 }, rotationDeg: 90 },
  parcels: [{ id: 'p1', crs: 'EPSG:2180', outline: rect(500000, 459300, 500040, 459335), role: 'own', status: 'measured' }],
  features: [
    { id: 'osm-w1', kind: 'building', crs: 'EPSG:2180', geometry: { type: 'polygon', coords: rect(500050, 459300, 500060, 459310) }, height_m: 7.5, attrs: {}, status: 'assumed' },
    { id: 'osm-n2', kind: 'tree', crs: 'EPSG:2180', geometry: { type: 'point', coords: [500005, 459305] }, attrs: {}, status: 'assumed' },
    { id: 'terrace1', kind: 'landuse', crs: 'EPSG:2180', geometry: { type: 'polygon', coords: rect(500022, 459318, 500030, 459324) }, name: 'Terrace', attrs: { surface: 'terrace' }, source: drawn, status: 'project' },
    { id: 'lawn1', kind: 'landuse', crs: 'EPSG:2180', geometry: { type: 'polygon', coords: rect(500002, 459302, 500020, 459316) }, name: 'Lawn', attrs: { surface: 'lawn' }, source: drawn, status: 'project' },
  ],
  terrain: { crs: 'EPSG:2180', origin: [499980, 459360], step_m: 20, cols: 4, rows: 4, h: [120.6, 120.4, 120.2, 120.0, 120.5, 120.3, 120.1, 119.9, 120.4, 120.2, 120.0, 119.8, 120.3, 120.1, 119.9, null], kind: 'dtm', status: 'measured' },
  layers: [{ id: 'orto', title: 'Aerial photo', kind: 'raster', sourceId: 'orto-1', connector: 'gugik.orto', layer: 'standard', policy: 'live', visible: true, opacity: 1, attribution: 'GUGiK' }],
  setbacks: [], zoning: [], pads: [{ id: 'pad1', on: 'building', z_mm: -300, margin_mm: 1000, slope: 0.5 }, { id: 'pad2', on: 'feature:terrace1', z_mm: -150, margin_mm: 0, slope: 0.5 }],
  limits: { greenMin_pct: 60 }, sun: { date: '2026-06-21', time: '12:00' },
};
const comp = (id: string, type: string, parts: Record<string, unknown>, connectors: [string, string, string][] = []): LoadedComponent => ({
  component: { schema: 'myhouse.component/1', id, workspace: 'demo', type: { id: type, version: '1.0.0' }, name: id, parts: Object.keys(parts).map(path => ({ path, schema: `${path.replace('.yaml', '')}/1` })), settings: {},
    connectors: connectors.map(([port, src, srcPort]) => ({ id: `c-${port}`, target: { port }, source: { component: src, port: srcPort }, policy: 'live' as const })), lifecycle: { created: stamp, modified: stamp } },
  parts: parts as never,
});
/** An old house: the floor plan feeds the Plot; the model and the plan read the Plot's old ports. */
function oldState(): ProjectState {
  return {
    workspace: { schema: 'myhouse.workspace/1', id: 'demo', name: 'Demo', kind: 'house', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders: [], settings: {}, roles: [] },
    components: {
      site: comp('site', 'myhouse.site', { 'site.yaml': OLD_PLOT }, [['plan', 'plan', 'level']]),
      model: comp('model', 'myhouse.model', {}, [['site', 'site', 'site'], ['terrain', 'site', 'terrain'], ['context', 'site', 'scene'], ['background', 'site', 'background']]),
      plan: comp('plan', 'myhouse.floorplan', {}, [['site', 'site', 'site'], ['siteFeatures', 'site', 'features']]),
    },
  };
}

/** A tiny evaluator: the plan's level is the fixture; every other output from the inputs it depends on. */
function evaluate(st: ProjectState, id: string, port: string): unknown {
  if (id === 'plan' && port === 'level') return PLAN;
  const lc = st.components[id], pl = registry.get(lc.component.type.id)!;
  const inputs: Record<string, { connectorId: string; payload: unknown }[]> = {};
  const deps = pl.outputs[port].dependsOn.inputs ?? [];
  for (const k of lc.component.connectors) if (deps.includes(k.target.port)) (inputs[k.target.port] ??= []).push({ connectorId: k.id, payload: evaluate(st, String(k.source.component), k.source.port) });
  return computeOutput(pl, lc, port, inputs as never);
}
const run = (st: ProjectState, cmds: { type: string; target: string; payload: unknown }[]) =>
  cmds.reduce((s, c) => applyCommand(s, env.envelope(c as never) as CommandEnvelope, ctx), st);

describe('Land split into layer items', () => {
  const plot = registry.get('myhouse.site')!;
  const upgrade = async (s: ProjectState) => (await plot.upgrade!(s)) as TypeUpgrade | null;
  const st0 = oldState();
  let plan: TypeUpgrade, st: ProjectState;
  beforeAll(async () => { plan = (await upgrade(st0))!; st = run(st0, plan.commands); });
  const ofType = (t: string) => Object.values(st.components).filter(c => c.component.type.id === t).map(c => c.component);

  it('moves every piece into its own item and empties the Plot of them', () => {
    expect(plan.label).toMatch(/Land split/);
    for (const t of ['myhouse.map', 'myhouse.terrain', 'myhouse.surroundings', 'myhouse.garden']) expect(ofType(t)).toHaveLength(1);
    const p = st.components.site.parts['site.yaml'] as unknown as typeof OLD_PLOT;
    expect(p.features).toEqual([]); expect(p.terrain).toBeNull(); expect(p.layers).toEqual([]); expect(p.pads).toBeUndefined();
    expect(p.parcels).toEqual(OLD_PLOT.parcels); expect(p.limits).toEqual(OLD_PLOT.limits);
    const parts = (t: string) => st.components[ofType(t)[0].id].parts;
    expect((parts('myhouse.surroundings')['surroundings.yaml'] as { features: { id: string }[] }).features.map(f => f.id)).toEqual(['osm-w1', 'osm-n2']);
    expect((parts('myhouse.garden')['garden.yaml'] as { features: { id: string }[] }).features.map(f => f.id)).toEqual(['terrace1', 'lawn1']);
    expect((parts('myhouse.terrain')['terrain.yaml'] as { pads: unknown[] }).pads).toHaveLength(2);
    expect((parts('myhouse.map')['map.yaml'] as { layers: unknown[] }).layers).toEqual(OLD_PLOT.layers);
  });

  it('re-connects the readers and runs once', async () => {
    const src = (id: string, port: string) => st.components[id].component.connectors.filter(k => k.target.port === port).map(k => `${registry.get(st.components[String(k.source.component)].component.type.id)!.manifest.id}.${k.source.port}`).sort();
    expect(src('model', 'terrain')).toEqual(['myhouse.terrain.terrain']);
    expect(src('model', 'background')).toEqual(['myhouse.map.background']);
    expect(src('model', 'context')).toEqual(['myhouse.garden.scene', 'myhouse.site.scene', 'myhouse.surroundings.scene']);
    expect(src('plan', 'siteFeatures')).toEqual(['myhouse.garden.features', 'myhouse.surroundings.features']);
    expect(await upgrade(st)).toBeNull();
    expect((await upgrade(oldState()))!.commands).toEqual(plan.commands);   // deterministic
  });

  it('publishes the same terrain, base map and features as the old Plot did', () => {
    expect(evaluate(st, 'site', 'site')).toEqual(evaluate(st0, 'site', 'site'));   // the placement itself does not move
    const terrain = evaluate(st, ofType('myhouse.terrain')[0].id, 'terrain') as { z_mm: (number | null)[]; status: string; origin: number[] };
    expect(terrain.origin).toEqual([-30000, -30000]);
    expect(terrain.z_mm[15]).toBeNull();
    const garden = evaluate(st, ofType('myhouse.garden')[0].id, 'scene') as { meshes?: unknown[] } | null;
    expect(garden).toBeTruthy();
    const feats = (evaluate(st, ofType('myhouse.surroundings')[0].id, 'features') as { features: { id: string; height_mm?: number }[] }).features;
    expect(feats.find(f => f.id === 'osm-w1')?.height_mm).toBe(7500);
    const bg = evaluate(st, ofType('myhouse.map')[0].id, 'background') as { layers: { id: string }[]; geo?: unknown };
    expect(bg.layers.map(l => l.id)).toEqual(['orto']);
    expect(bg.geo).toBeTruthy();
  });

  it('keeps the plot balance and the green-area check working through the Garden', () => {
    const bal = evaluate(st, 'site', 'balance') as { rows: { id: string; cells: { area_m2: number | null } }[] };
    const v = (id: string) => bal.rows.find(r => r.id === id)!.cells.area_m2;
    expect(v('plot')).toBe(1400);
    expect(v('green')).toBeCloseTo(252, 0);          // the 18 × 14 m lawn
    expect(v('paved')).toBeCloseTo(48, 0);           // the 8 × 6 m terrace
    const outs = { site: evaluate(st, 'site', 'site'), balance: bal };
    const probs = plot.checks!.flatMap(c => c.run({ typeVersion: '1.0.0', componentId: 'site', workspace: 'demo', settings: {}, log: () => undefined }, st.components.site.parts, outs));
    expect(probs.map(p => p.id)).toContain('site.limit.green');   // 18 % green against a 60 % minimum
  });

  it('does not bring back an item the owner deleted', async () => {
    const st1 = run(st, [{ type: 'core.deleteComponent', target: `demo/${ofType('myhouse.terrain')[0].id}`, payload: {} }]);
    const wiring = await upgrade(st1);
    expect(wiring).toBeNull();
  });
});

describe('Land split – the less tidy workspaces', () => {
  const plot = registry.get('myhouse.site')!;
  const upgrade = async (s: ProjectState) => (await plot.upgrade!(s)) as TypeUpgrade | null;
  const PARCELS_ONLY = { geo: OLD_PLOT.geo, parcels: OLD_PLOT.parcels, features: [], terrain: null, layers: [], setbacks: [], zoning: [], limits: {}, sun: OLD_PLOT.sun };
  const srcOf = (st: ProjectState, id: string, port: string) => st.components[id].component.connectors.filter(k => k.target.port === port)
    .map(k => `${st.components[String(k.source.component)]?.component.type.id ?? String(k.source.component)}.${k.source.port}`).sort();

  it('a Plot with only its parcels: readers of the old ports are moved, the model keeps its flat ground', async () => {
    const st0 = oldState();
    st0.components.site = comp('site', 'myhouse.site', { 'site.yaml': PARCELS_ONLY }, [['plan', 'plan', 'level']]);
    const plan = (await upgrade(st0))!;
    const st = run(st0, plan.commands);
    expect(srcOf(st, 'model', 'terrain')).toEqual(['myhouse.terrain.terrain']);
    expect(srcOf(st, 'model', 'background')).toEqual([]);
    expect(srcOf(st, 'plan', 'siteFeatures')).toEqual([]);
    const t = Object.values(st.components).find(c => c.component.type.id === 'myhouse.terrain')!;
    expect((evaluate(st, t.component.id, 'terrain') as { z_mm: unknown[] }).z_mm.length).toBeGreaterThan(0);
    expect(await upgrade(st)).toBeNull();
  });

  it('a Plot with nothing to move and no readers is left alone', async () => {
    const st0 = oldState();
    st0.components.site = comp('site', 'myhouse.site', { 'site.yaml': PARCELS_ONLY }, [['plan', 'plan', 'level']]);
    st0.components.model.component.connectors = st0.components.model.component.connectors.filter(k => k.target.port === 'site');
    st0.components.plan.component.connectors = st0.components.plan.component.connectors.filter(k => k.target.port === 'site');
    expect(await upgrade(st0)).toBeNull();
  });

  it('two Plots: each one gets its own items, connected to it', async () => {
    const st0 = oldState();
    st0.components.site2 = comp('site2', 'myhouse.site', { 'site.yaml': { ...OLD_PLOT, layers: [] } });
    const st = run(st0, (await upgrade(st0))!.commands);
    for (const [plotId, n] of [['site', 4], ['site2', 3]] as const) {
      const items = Object.values(st.components).filter(c => c.component.id.startsWith(`${plotId}-`));
      expect(items).toHaveLength(n);
      for (const it of items) expect(it.component.connectors.find(k => k.target.port === 'site')?.source.component).toBe(plotId);
      expect(srcOf(st, plotId, 'features')).toEqual(['myhouse.garden.features', 'myhouse.surroundings.features']);
    }
  });

  it('an old planned Garden placeholder receives the garden instead of a second Garden', async () => {
    const st0 = oldState();
    st0.components.garden = comp('garden', 'myhouse.garden', { 'notes.yaml': { text: '' } }, [['building', 'model', 'semantic']]);
    const st = run(st0, (await upgrade(st0))!.commands);
    const gardens = Object.values(st.components).filter(c => c.component.type.id === 'myhouse.garden');
    expect(gardens.map(g => g.component.id)).toEqual(['garden']);
    expect((st.components.garden.parts['garden.yaml'] as { features: { id: string }[] }).features.map(f => f.id)).toEqual(['terrace1', 'lawn1']);
    expect(st.components.garden.component.connectors.map(k => k.target.port).sort()).toEqual(['site', 'terrain']);
  });

  it('keeps a pinned reader under review and leaves another workspace\'s Plot alone', async () => {
    const st0 = oldState();
    const m = st0.components.model.component;
    m.connectors = m.connectors.map(k => k.target.port === 'terrain' ? { ...k, policy: 'pinned' as const, pin: { outputHash: 'h', at: stamp.at } }
      : k.target.port === 'background' ? { ...k, source: { component: 'other/site' as never, port: 'background' } } : k);
    const st = run(st0, (await upgrade(st0))!.commands);
    const ks = st.components.model.component.connectors;
    expect(ks.find(k => k.target.port === 'terrain')?.policy).toBe('review');
    expect(ks.filter(k => k.target.port === 'background').map(k => String(k.source.component))).toContain('other/site');
  });
});
