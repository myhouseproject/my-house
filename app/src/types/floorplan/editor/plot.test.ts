// Land decision 1: the plot under the walls – display items, the plan's own inputs, one-click connection.
import { describe, expect, it } from 'vitest';
import { planInputs, plotConnectors, plotView, stairConnector } from './plot';
import plugin from '../index';
import { createBuiltinRegistry } from '../../../sdk/catalog';

const own = [[0, 0], [30000, 0], [30000, 40000], [0, 40000]];
const site = { parcels: [{ id: 'p1', urn: 'w/s#p1', outline: own, area_m2: 1200, role: 'own' }, { id: 'n1', urn: 'w/s#n1', outline: [[30000, 0], [50000, 0], [50000, 40000]], area_m2: 400, role: 'neighbour' }],
  setbacks: [{ id: 's1', parcel: 'p1', distance_mm: 4000, line: [[[4000, 4000], [26000, 4000], [26000, 36000], [4000, 36000]]] }], zoning: [], status: 'measured' };
const features = { features: [
  { id: 't', urn: 'w/s#t', kind: 'landuse', attrs: { surface: 'terrace' }, geometry: { type: 'polygon', coords: [[1000, 1000], [5000, 1000], [5000, 4000]] } },
  { id: 'f', urn: 'w/s#f', kind: 'fence', attrs: {}, geometry: { type: 'line', coords: [[0, 0], [30000, 0]] } },
  { id: 'tr', urn: 'w/s#tr', kind: 'tree', attrs: {}, geometry: { type: 'point', coords: [2000, 30000] } },
  { id: 'u', urn: 'w/s#u', kind: 'utility', attrs: {}, geometry: { type: 'polygon', coords: [[0, 0], [1, 0], [1, 1]] } },
], status: 'assumed' };
const inputs = { site: [{ connectorId: 'c-site', payload: site }], siteFeatures: [{ connectorId: 'c-siteFeatures', payload: features }], measurements: [] };

describe('plot under the walls', () => {
  it('draws surfaces, plots, building lines and trees; fits the own plot; snaps to plot, building line and fence edges', () => {
    const v = plotView(inputs as never);
    expect(v.hasPlot).toBe(true);
    expect(v.box).toEqual([0, 0, 30000, 40000]);
    expect(v.items).toHaveLength(6);                 // terrace, fence, neighbour plot, own plot, building line, tree (utility polygon skipped)
    expect(v.items[0]).toMatchObject({ k: 'path', closed: true, style: { fill: '#E8D3B0' } });
    expect(v.items.at(-1)).toMatchObject({ k: 'glyph' });
    expect(v.edges).toHaveLength(1 + 4 + 4);
  });
  it('is empty without a connected Land part, and tolerant of junk payloads', () => {
    expect(plotView({})).toEqual({ items: [], box: null, edges: [], hasPlot: false });
    expect(plotView({ site: [{ connectorId: 'x', payload: { parcels: [{ outline: 'no' }] } }] } as never).items).toEqual([]);
  });
  it('leaves the plot ports out of the inputs the plan solves with', () => {
    expect(Object.keys(planInputs(inputs as never))).toEqual(['measurements']);
  });
  it('offers the connectors still missing from the Land part', () => {
    // Land split (2026-12-10): the plot from the Plot, the features from every Surroundings and Garden item
    const project = { components: {
      land: { component: { id: 'land', type: { id: 'myhouse.site' }, lifecycle: {} } },
      env: { component: { id: 'env', type: { id: 'myhouse.surroundings' }, lifecycle: {} } },
      gdn: { component: { id: 'gdn', type: { id: 'myhouse.garden' }, lifecycle: {} } },
    } };
    expect(plotConnectors({ components: {} }, [])).toBeNull();
    expect(plotConnectors(project, [{ id: 'c-site', target: { port: 'underlay' } }])?.add).toEqual([
      { id: 'c-site-2', target: { port: 'site' }, source: { component: 'land', port: 'site' }, policy: 'live' },
      { id: 'c-siteFeatures', target: { port: 'siteFeatures' }, source: { component: 'env', port: 'features' }, policy: 'live' },
      { id: 'c-siteFeatures-2', target: { port: 'siteFeatures' }, source: { component: 'gdn', port: 'features' }, policy: 'live' },
    ]);
    expect(plotConnectors(project, [{ id: 'a', target: { port: 'site' } }, { id: 'b', target: { port: 'siteFeatures' }, source: { component: 'env' } }, { id: 'c', target: { port: 'siteFeatures' }, source: { component: 'gdn' } }])?.add).toEqual([]);
  });
  it('no output of the plan depends on the plot ports, so plan → Land → plan is not a cycle', () => {
    for (const o of Object.values(plugin.outputs)) expect(o.dependsOn.inputs ?? []).not.toContain('site');
    for (const o of Object.values(plugin.outputs)) expect(o.dependsOn.inputs ?? []).not.toContain('siteFeatures');
    expect(createBuiltinRegistry().get('myhouse.floorplan')?.manifest.ports.inputs.map(p => p.name)).toEqual(expect.arrayContaining(['site', 'siteFeatures']));
  });
});

describe('plot connectors follow the Land part already wired (review)', () => {
  it('uses the connected source for the missing port', () => {
    const project = { components: { a: { component: { id: 'a', type: { id: 'myhouse.site' }, lifecycle: {} } }, b: { component: { id: 'b', type: { id: 'myhouse.site' }, lifecycle: {} } } } };
    // the plan already reads Plot b: nothing more to add from the Plots (no Surroundings or Garden here)
    expect(plotConnectors(project, [{ id: 'c-site', target: { port: 'site' }, source: { component: 'b' } }])).toEqual({ source: 'b', add: [] });
    expect(plotConnectors(project, [{ id: 'x', target: { port: 'underlay' } }])?.add[0].source.component).toBe('a');
  });
});

describe('stairConnector (Building item 4)', () => {
  const comp = (id: string, type: string, connectors: unknown[] = []) => ({ component: { id, type: { id: type }, lifecycle: {}, connectors } });
  it('connects the model that reads this plan, once', () => {
    const project = { components: { plan: comp('plan', 'myhouse.floorplan'), m: comp('m', 'myhouse.model', [{ source: { component: 'plan' } }]) } };
    expect(stairConnector(project as never, 'plan', [])).toEqual({ id: 'c-building', target: { port: 'building' }, source: { component: 'm', port: 'building' }, policy: 'live' });
    expect(stairConnector(project as never, 'plan', [{ id: 'c-building', target: { port: 'building' } }])).toBeNull();
    expect(stairConnector(project as never, 'other', [])).toBeNull();
  });
});
