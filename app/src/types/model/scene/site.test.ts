import { describe, expect, it } from 'vitest';
import plugin from '../index';
import { normaliseScene } from './adapter';
import { contextScene, hasSiteContext, siteContextFromInputs, terrainGeometry, tilesBackdrop, withContext } from './site';

// Synthetic site (no real place): 5×5 grid, 5 m step, sloping 0 → 400 mm in x; geo origin made up.
const terrain = {
  origin: [-10000, -10000] as [number, number], colDir: [1, 0] as [number, number], rowDir: [0, 1] as [number, number], step_mm: 5000,
  cols: 5, rows: 5, z_mm: Array.from({ length: 25 }, (_, k) => (k % 5) * 100), min_mm: 0, max_mm: 400,
  datum: 'PL-EVRF2007-NH' as const, kind: 'dtm' as const, status: 'assumed' as const,
  source: { connector: 'file.asc', source: 'teren.asc', at: '2026-01-01T00:00:00Z', policy: 'file' as const, attribution: 'Dane testowe' },
};
const geo = { crs: 'EPSG:2180' as const, heightDatum: 'PL-EVRF2007-NH' as const, origin: { e: 500000, n: 500000, h: 100 }, rotationDeg: 0, lonLat: [19, 52] as [number, number], convergenceDeg: 0, trueNorthDeg: 12 };
const sitePayload = { geo, parcels: [{ id: 'P1', urn: 'ws/site#parcel-P1', outline: [[-8000, -8000], [8000, -8000], [8000, 8000], [-8000, 8000]], area_m2: 256, role: 'own' }, { id: 'P2', urn: 'ws/site#parcel-P2', outline: [[8000, -8000], [16000, -8000], [16000, 8000]], area_m2: 64, role: 'neighbour' }], setbacks: [], zoning: [], status: 'assumed' };
const ctxScene = {
  units: 'm', status: 'assumed',
  nodes: [
    { id: 'site', name: 'Otoczenie działki', layer: 'site' },
    { id: 'b1', parent: 'site', layer: 'site', kind: 'other', material: 'site-building', pick: 'ws/site#b1', geometry: { kind: 'extrusion', outline: [[12, 0], [18, 0], [18, 6], [12, 6]], z0: 0, z1: 7 } },
  ],
  materials: [{ id: 'site-building', color: '#e5e1d8' }],
};
const background = { layers: [{ id: 'g3d', title: 'Google 3D', kind: 'tiles3d', sourceId: 'google-1', connector: 'google.tiles3d', policy: 'live', visible: true, opacity: 1, attribution: 'Google' }], geo, status: 'assumed' };
const inp = (port: string, payload: unknown) => ({ [port]: [{ connectorId: `c-${port}`, payload }] });

describe('site context inputs of the building model (G-06)', () => {
  it('declares the optional site inputs, none required', () => {
    const ins = plugin.manifest.ports.inputs;
    for (const [name, contract] of [['site', 'SitePlacement@^1'], ['terrain', 'Terrain@^1'], ['context', 'Scene3D@^1'], ['background', 'MapBackground@^1']])
      expect(ins.find(i => i.name === name)).toMatchObject({ contract, cardinality: name === 'context' ? '0..n' : '0..1', required: false });   // context: Plot, Surroundings and Garden (Land split)
  });
  it('the published scene does not depend on the site inputs (building-only output)', () => {
    expect(plugin.outputs.scene.dependsOn.inputs).not.toContain('terrain');
    expect(plugin.outputs.scene.dependsOn.inputs).not.toContain('context');
  });
  it('without site inputs nothing changes', () => {
    const c = siteContextFromInputs({});
    expect(hasSiteContext(c)).toBe(false);
    const building = { units: 'm', nodes: [{ id: 'w' }], materials: [], status: 'assumed' };
    expect(withContext(building, c.scene)).toBe(building);
  });
  it('terrain mesh in metres; the cells under the house footprint are cut out', () => {
    const all = terrainGeometry(terrain)!;
    expect(all.indices.length).toBe(4 * 4 * 6);
    expect(all.positions[3 * 4]).toBeCloseTo(10);          // node (4,0): x = -10 + 4·5 m
    expect(all.positions[3 * 4 + 2]).toBeCloseTo(0.4);     // z = 400 mm
    const cut = terrainGeometry(terrain, [[[-5000, -5000], [5000, -5000], [5000, 5000], [-5000, 5000]]])!;
    expect(cut.indices.length).toBe(all.indices.length - 4 * 6);   // the 4 cells around the origin
    expect(terrainGeometry({ ...terrain, z_mm: [1, 2] })).toBeNull();
  });
  it('neighbour buildings join the scene in the site layer with prefixed ids and materials', () => {
    const s = contextScene(ctxScene)!;
    expect(s.nodes.map(n => n.id)).toEqual(['site:b1']);
    expect(s.nodes[0]).toMatchObject({ material: 'site:site-building', layer: 'site', pick: 'ws/site#b1' });
    const merged = withContext({ units: 'm', nodes: [{ id: 'b1', layer: 'structure', geometry: { kind: 'box', min: [0, 0, 0], max: [1, 1, 1] } }], materials: [{ id: 'site-building' }], status: 'assumed' }, s);
    const n = normaliseScene(merged);
    expect(n.items.map(i => [i.id, i.category])).toEqual([['b1', 'structure'], ['site:b1', 'site']]);
    expect(n.materials.has('site:site-building')).toBe(true);
  });
  it('3D tiles backdrop anchored at the project origin (EVRF height + undulation, true north)', () => {
    expect(tilesBackdrop(background.layers as never, geo, 31)).toEqual({ layerId: 'g3d', sourceId: 'google-1', title: 'Google 3D', attribution: 'Google', anchor: { lon: 19, lat: 52, height_m: 131 }, trueNorthDeg: 12 });
    expect(tilesBackdrop(background.layers as never, null)).toBeNull();
    expect(tilesBackdrop([{ ...background.layers[0], visible: false }] as never, geo)).toBeNull();
    expect(tilesBackdrop([{ ...background.layers[0], kind: 'raster' }] as never, geo)).toBeNull();
  });
  it('all inputs together: placement (identity), parcels, neighbours, attributions', () => {
    const c = siteContextFromInputs({ ...inp('site', sitePayload), ...inp('terrain', terrain), ...inp('context', ctxScene), ...inp('background', background) } as never);
    expect(hasSiteContext(c)).toBe(true);
    expect(c.placement).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    expect(c.parcels).toEqual([{ id: 'P1', outline: [[-8, -8], [8, -8], [8, 8], [-8, 8]], own: true }, { id: 'P2', outline: [[8, -8], [16, -8], [16, 8]], own: false }]);
    expect(c.neighbours).toBe(1);
    expect(c.geo?.trueNorthDeg).toBe(12);
    expect(c.tiles?.anchor.height_m).toBe(133);
    expect(c.attributions).toEqual(['Dane testowe']);
    expect(c.terrain?.kind).toBe('dtm');
  });
});
