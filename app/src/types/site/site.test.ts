// Site context (R2 – G site-context): outputs in PCS, placement, setbacks, terrain, sun, commands, conformance, fuzz.
import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput, type LoadedComponent } from '../../sdk';
import { upgradeComponent } from '../../sdk/parts';
import { runConformance, formatReport } from '../../sdk/conformance';
import { runFuzz, formatFuzzReport } from '../../sdk/fuzz';
import { MapBackground, SiteFeatures, SitePlacement, Terrain, terrainHeightAt, terrainMesh, type SitePlacement as SP, type Terrain as T, type SiteFeatures as SF } from '../../contracts/site';
import { contracts } from '../../contracts';
import site, { garden, map, surroundings, terrain } from './index';
import { PLAN, SAMPLE, siteComponent } from './fixtures';
import { boundaryDistances, buildingOf, offsetPolygon, sitePart, wallOutline } from './compute';
import { polygonArea } from '../../contracts/geo';
import { checks, siteProblems } from './checks';
import { SitePartSchema, newParcelId, plotLabel } from './model';
import { prismShadow, shadowVector, sunPosition, sunTimes, warsawOffset } from './sun';

const comp = (part = SAMPLE) => siteComponent(site, 'site', part);
const inputs = { plan: [{ connectorId: 'c-plan', payload: PLAN }] };
const out = <X,>(c: LoadedComponent, port: string) => computeOutput(site, c, port, inputs) as X;

describe('site context outputs (PCS)', () => {
  it('SitePlacement: geo-reference, parcel in PCS mm, area, footprint, setback line', () => {
    const p = out<SP>(comp(), 'site');
    expect(SitePlacement.schema.safeParse(p).success).toBe(true);
    expect(p.geo).toMatchObject({ crs: 'EPSG:2180', heightDatum: 'PL-EVRF2007-NH', origin: { e: 500010, n: 459330, h: 120 } });
    expect(p.geo!.lonLat[0]).toBeCloseTo(19.000146, 5);
    expect(Math.abs(p.geo!.trueNorthDeg) < 0.01 || Math.abs(p.geo!.trueNorthDeg - 360) < 0.01).toBe(true);
    // rotation 90: grid E → plan x, grid N → plan −y; parcel NW corner (500000, 459335) → (−10 m, −5 m)
    expect(p.parcels[0].outline).toContainEqual([-10000, -5000]);
    expect(p.parcels[0].outline).toContainEqual([30000, 30000]);
    expect(p.parcels[0].area_m2).toBe(1400);
    expect(p.parcels[0].urn).toBe('demo/site#parcel-000000_0.0000.1');
    expect(p.footprint).toHaveLength(4);
    const line = p.setbacks[0].line![0];
    expect(line).toContainEqual([-6000, -1000]);
    expect(line).toContainEqual([26000, 26000]);
  });
  // Land split (2026-12-10): terrain, features and base maps come from the Terrain, Surroundings, Garden and Map items,
  // placed by the Plot's SitePlacement – same numbers as the Plot published before
  const placed = () => ({ site: [{ connectorId: 'c-site', payload: out<SP>(comp(), 'site') }] });
  const item = (pl: typeof terrain, part: Record<string, unknown>, ins: Record<string, unknown> = placed()) =>
    (port: string) => computeOutput(pl, { component: { ...siteComponent(pl, pl.manifest.id, SitePartSchema.parse({}), false).component, parts: [] }, parts: { [Object.keys(pl.definition.parts)[0]]: part as never } }, port, ins as never);
  const terrainOf = item(terrain, { terrain: SAMPLE.terrain, pads: [] });
  it('raw canvas: no geo, flat assumed terrain, empty features – all outputs valid', () => {
    const c = siteComponent(site, 'e', SitePartSchema.parse({}), false);
    const p = computeOutput(site, c, 'site') as SP;
    expect(p.geo).toBeUndefined();
    const t = item(terrain, {}, {})('terrain') as T;
    expect(Terrain.schema.safeParse(t).success).toBe(true);
    expect(t.status).toBe('assumed');
    expect(SiteFeatures.schema.safeParse(item(surroundings, {}, {})('features')).success).toBe(true);
    expect(MapBackground.schema.safeParse(item(map, {}, {})('background')).success).toBe(true);
    expect(site.manifest.ports.outputs.map(o => o.name)).toEqual(['site', 'scene', 'drawing', 'balance']);
  });
  it('Terrain: grid rotated into PCS, heights relative to ±0.00, missing node kept, mesh', () => {
    const t = terrainOf('terrain') as T;
    expect(Terrain.schema.safeParse(t).success).toBe(true);
    expect(t.origin).toEqual([-30000, -30000]);                 // NW node (499980, 459360)
    expect(t.colDir).toEqual([1, 0]);                           // east = +x
    expect(t.rowDir).toEqual([0, 1]);                           // south = +y (plan y down)
    expect(t.step_mm).toBe(20000);
    expect(t.z_mm[0]).toBe(600);
    expect(t.z_mm[15]).toBeNull();
    expect(terrainHeightAt(t, [-30000, -30000])).toBeCloseTo(600, 6);
    expect(terrainHeightAt(t, [-20000, -30000])).toBeCloseTo(500, 6);
    expect(terrainMesh(t).indices.length).toBe(6 * 8);          // 9 cells − 1 touching the hole
  });
  it('SiteFeatures and Scene3D: neighbour extrusion on terrain, tree with assumed height', () => {
    const ins = { ...placed(), terrain: [{ connectorId: 'c-terrain', payload: terrainOf('terrain') }] };
    const env = item(surroundings, { features: SAMPLE.features.filter(f => !f.attrs?.surface) }, ins);
    const f = env('features') as SF;
    expect(SiteFeatures.schema.safeParse(f).success).toBe(true);
    const b = f.features.find(x => x.id === 'osm-w1')!;
    expect(b).toMatchObject({ kind: 'building', height_mm: 7500, urn: 'demo/myhouse.surroundings#osm-w1' });
    expect(b.base_mm).toBeUndefined();                         // outside the imported terrain grid
    const tree = f.features.find(x => x.id === 'osm-n2')!;
    expect(tree).toMatchObject({ height_mm: 8000, status: 'assumed' });
    expect(tree.base_mm).toBeGreaterThan(0);
    const scene = env('scene') as { nodes: { id: string; geometry?: { kind: string } }[] };
    expect(contracts.resolve('Scene3D@1.2.0')!.schema.safeParse(scene).success).toBe(true);
    expect(scene.nodes.find(n => n.id === 'osm-w1')?.geometry?.kind).toBe('extrusion');
    const plotScene = computeOutput(site, siteComponent(site, 'site', { ...SAMPLE, features: [], terrain: null }), 'scene', { ...inputs, terrain: ins.terrain } as never) as typeof scene;
    expect(plotScene.nodes.find(n => n.id === 'parcel-000000_0.0000.1')?.geometry?.kind).toBe('polygon');
    // the garden's lawn: published without a base height (the Terrain reads it for level areas)
    const lawn = (item(garden, { features: SAMPLE.features.filter(x => x.attrs?.surface) })('features') as SF).features[0];
    expect(lawn).toMatchObject({ id: 'lawn1', kind: 'landuse', attrs: { surface: 'lawn' } });
    expect(lawn.base_mm).toBeUndefined();
  });
  it('MapBackground: live layer reference without keys', () => {
    const bg = item(map, { layers: SAMPLE.layers })('background') as { layers: { sourceId?: string; policy: string }[]; geo?: unknown };
    expect(bg.layers[0]).toMatchObject({ sourceId: 'gugik-orto-1', policy: 'live' });
    expect(bg.geo).toBeTruthy();
    expect(JSON.stringify(bg)).not.toMatch(/key=/i);
  });
});

describe('placement and setbacks (E24-F01-S03/S05)', () => {
  it('live distances to each boundary edge; moving the house north triggers the setback warning', () => {
    const d = boundaryDistances(SAMPLE, [PLAN]).map(x => x.distance_mm);
    expect(d).toEqual([21000, 18000, 5000, 10000]);           // S, E, N, W edges of the parcel ring
    expect(siteProblems(SAMPLE, 'site', out<SP>(comp(), 'site').footprint as [number, number][])).toEqual([]);
    const moved = applyCommand(site, comp(), 'site.nudgeGeo', { dn: 2 });
    const c2 = { ...comp(), parts: moved };
    const ps = siteProblems(sitePart(moved), 'site', out<SP>(c2, 'site').footprint as [number, number][]);
    expect(ps).toHaveLength(1);
    expect(ps[0]).toMatchObject({ severity: 'warning', id: 'site.boundary.000000_0.0000.1.2', urn: 'local/site#building', basis: { kind: 'regulation' } });
    expect(ps[0].message).toContain('3.00 m from boundary 3');
    expect(ps[0].fix?.command).toMatchObject({ type: 'site.nudgeGeo', payload: { de: 0, dn: -1.004 } });
    // the engine check reads the current placement from the outputs: rotate → the remark follows (finding m-k)
    const rot = applyCommand(site, c2, 'site.nudgeGeo', { dRot: -5 });
    const c3 = { ...comp(), parts: rot };
    const ps3 = checks[0].run({ typeVersion: '1', componentId: 'site', workspace: 'demo', settings: {}, log: () => undefined }, rot, { site: out<SP>(c3, 'site') });
    expect(ps3).toHaveLength(1);
    expect(ps3[0].urn).toBe('demo/site#building');
    expect(ps3[0].message).not.toBe(ps[0].message);
    const away = applyCommand(site, comp(), 'site.nudgeGeo', { de: 40 });
    expect(siteProblems(sitePart(away), 'site', out<SP>({ ...comp(), parts: away }, 'site').footprint as [number, number][])[0].id).toBe('site.outside');
  });
  it('offsets selected edges only; non-convex L-shape keeps its notch', () => {
    const sq: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    expect(offsetPolygon(sq, () => 1)).toEqual([[1, 1], [9, 1], [9, 9], [1, 9]]);
    expect(offsetPolygon(sq, i => (i === 0 ? 2 : 0))).toEqual([[0, 2], [10, 2], [10, 10], [0, 10]]);
    const L: [number, number][] = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]];
    expect(offsetPolygon(L, () => 1)).toContainEqual([3, 3]);
  });
  it('setGeo normalises rotation; clearGeo returns to a raw canvas', () => {
    const p = applyCommand(site, comp(), 'site.setGeo', { crs: 'EPSG:2177', origin: { e: 6500000.12345, n: 5763000, h: 210 }, rotationDeg: -30 });
    expect(sitePart(p).geo).toEqual({ crs: 'EPSG:2177', origin: { e: 6500000.123, n: 5763000, h: 210 }, rotationDeg: 330 });
    expect(sitePart(applyCommand(site, comp(), 'site.clearGeo', {})).geo).toBeNull();
    expect(() => applyCommand(site, siteComponent(site, 'e', SitePartSchema.parse({}), false), 'site.nudgeGeo', { de: 1 })).toThrow(/osadź/);
  });
  it('imports parcels with provenance, replaces by id, drops orphan setbacks on removal', () => {
    const stamp = { connector: 'gugik.uldk', source: 'ULDK', at: '2026-12-01T12:00:00Z', policy: 'import' };
    const p = applyCommand(site, comp(), 'site.importParcels', { parcels: [{ id: '000000_0.0000.2', crs: 'EPSG:2180', outline: [[500040, 459300], [500080, 459300], [500080, 459335]], role: 'neighbour' }], source: stamp });
    expect(sitePart(p).parcels[1]).toMatchObject({ id: '000000_0.0000.2', role: 'neighbour', source: { connector: 'gugik.uldk' }, status: 'measured' });
    const r = applyCommand(site, { ...comp(), parts: p }, 'site.removeParcel', { id: '000000_0.0000.1' });
    expect(sitePart(r).setbacks).toEqual([]);
    const drawn = applyCommand(site, comp(), 'site.drawParcel', { crs: 'EPSG:2180', outline: [[0, 0], [1, 0], [1, 1]] }, { at: '2026-12-02T00:00:00Z' });
    expect(sitePart(drawn).parcels.at(-1)).toMatchObject({ id: 'dz2', status: 'to_verify', source: { policy: 'drawn', at: '2026-12-02T00:00:00Z' } });
  });
  it('acceptance-5 review: an old history (drawParcel without id → dz2, removeParcel dz2) replays clean; new plots get plot<n> with no duplicate label', () => {
    const tri = { crs: 'EPSG:2180', outline: [[0, 0], [1, 0], [1, 1]] };
    const p1 = applyCommand(site, comp(), 'site.drawParcel', tri);
    expect(sitePart(p1).parcels.at(-1)!.id).toBe('dz2');
    const p2 = applyCommand(site, { ...comp(), parts: p1 }, 'site.removeParcel', { id: 'dz2' });
    expect(sitePart(p2).parcels.some(x => x.id === 'dz2')).toBe(false);
    // the editor passes newParcelId(): numbered after the largest dz… / plot…
    const id = newParcelId([...sitePart(p1).parcels, { id: 'plot1' }]);
    expect(id).toBe('plot3');
    const p3 = applyCommand(site, { ...comp(), parts: p1 }, 'site.drawParcel', { ...tri, id });
    const labels = sitePart(p3).parcels.filter(x => /^(dz|plot)\d+$/.test(x.id)).map(plotLabel);
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels).toContain('Plot 3');
  });
});

describe('sun study', () => {
  it('Polish civil time offsets (CET/CEST)', () => {
    expect(warsawOffset('2026-01-15')).toBe(1);
    expect(warsawOffset('2026-06-21')).toBe(2);
    expect(warsawOffset('2026-03-29', '03:00')).toBe(2);
    expect(warsawOffset('2026-10-25', '04:00')).toBe(1);
  });
  it('noon elevation at Warsaw: ≈ 61.2° in June, ≈ 14.3° in December; azimuth ≈ south at solar noon', () => {
    const peak = (date: string) => { let best = { azimuth: 0, elevation: -90 }; for (let m = 10 * 60; m <= 15 * 60; m += 2) { const s = sunPosition(21.0122, 52.2297, date, `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`); if (s.elevation > best.elevation) best = s; } return best; };
    const jun = peak('2026-06-21'), dec = peak('2026-12-21');
    expect(jun.elevation).toBeGreaterThan(60.9); expect(jun.elevation).toBeLessThan(61.6);
    expect(dec.elevation).toBeGreaterThan(14.0); expect(dec.elevation).toBeLessThan(14.8);
    expect(Math.abs(jun.azimuth - 180)).toBeLessThan(3);
    const t = sunTimes(21.0122, 52.2297, '2026-06-21');
    expect(t.sunrise).toMatch(/^04:1\d$/);
    expect(t.sunset).toMatch(/^21:0\d$/);
  });
  it('shadow vector points away from the sun on the plan; prism shadow quads', () => {
    // sun due south (180°), true north = plan up → shadow towards plan up (−y)
    const v = shadowVector(180, 45, 0)!;
    expect(v[0]).toBeCloseTo(0, 9); expect(v[1]).toBeCloseTo(-1, 9);
    expect(shadowVector(90, 0.2, 0)).toBeNull();
    const sh = prismShadow([[0, 0], [10, 0], [10, 10], [0, 10]], 5, v);
    sh[0].forEach((p, i) => { expect(p[0]).toBeCloseTo([0, 10, 10, 0][i], 9); expect(p[1]).toBeCloseTo([-5, -5, 5, 5][i], 9); });
    expect(sh).toHaveLength(5);
  });
});

describe('site context plugin', () => {
  it('passes the conformance kit', async () => {
    const r = await runConformance(site);
    expect(r.ok, formatReport(r)).toBe(true);
  }, 30_000);
  it('300-step fuzz', async () => {
    const fx = (await site.fixtures!()).cases[0];
    const r = runFuzz(site, { fixture: { component: fx.component, inputs: fx.inputs }, steps: 300, seed: 7 });
    expect(r.ok, formatFuzzReport(r)).toBe(true);
    expect(r.applied).toBeGreaterThan(100);
  }, 60_000);
});

describe('legacy site component (R1 bundle: planned, type myhouse.site 1.0.0, no site part)', () => {
  it('is promoted on load and gets an empty site part, so the real editor opens', () => {
    const legacy: LoadedComponent = {
      component: { schema: 'myhouse.component/1', id: 'site', workspace: 'demo', type: { id: 'myhouse.site', version: '1.0.0' }, name: 'Działka', parts: [], settings: {}, connectors: [],
        lifecycle: { created: { at: '2026-01-01T00:00:00Z', by: 'owner' }, modified: { at: '2026-01-01T00:00:00Z', by: 'owner' }, planned: true } },
      parts: {},
    };
    const r = upgradeComponent(site, legacy);
    expect(r.changed).toBe(true);
    expect(r.loaded.component.lifecycle.planned).toBeUndefined();
    expect(r.loaded.component.parts).toEqual([{ path: 'site.yaml', schema: 'site.yaml/1' }]);
    expect(sitePart(r.loaded.parts)).toEqual(SitePartSchema.parse({}));
    // commands work on it (undo-able path)
    const next = applyCommand(site, r.loaded, 'site.setSun', { date: '2026-03-21', time: '09:00' });
    expect(sitePart(next).sun).toEqual({ date: '2026-03-21', time: '09:00' });
  });
});

describe('building footprint on the plot (rebuild bug 1)', () => {
  const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  it('follows the notch of an L-shaped house instead of its convex hull', () => {
    // 10×10 m with a 5×5 m corner cut out, 300 mm outer walls
    const lv = { level: { elevation_mm: 0 }, walls: [
      { kind: 'exterior', footprint: rect(0, 0, 10000, 300), z_top_mm: 2800 },
      { kind: 'exterior', footprint: rect(9700, 0, 10000, 5000), z_top_mm: 2800 },
      { kind: 'exterior', footprint: rect(5000, 4700, 10000, 5000), z_top_mm: 2800 },
      { kind: 'exterior', footprint: rect(5000, 4700, 5300, 10000), z_top_mm: 2800 },
      { kind: 'exterior', footprint: rect(0, 9700, 5300, 10000), z_top_mm: 2800 },
      { kind: 'exterior', footprint: rect(0, 0, 300, 10000), z_top_mm: 2800 },
      { kind: 'partition', footprint: rect(2000, 300, 2100, 9700), z_top_mm: 2800 },
    ] } as never;
    const b = buildingOf([lv])!;
    expect(Math.abs(polygonArea(b.outline)) / 1e6).toBeCloseTo(100 - 4.7 * 5, 6);   // the convex hull would give 100 − 4.7 × 5 / 2
    expect(b.outline).toHaveLength(6);
  });
  it('falls back to the convex hull for a connected C of walls that encloses nothing (fourth side a partition)', () => {
    const lv = { level: { elevation_mm: 0 }, walls: [
      { kind: 'exterior', footprint: rect(0, 0, 10000, 300), z_top_mm: 2800 },
      { kind: 'exterior', footprint: rect(9700, 0, 10000, 8000), z_top_mm: 2800 },
      { kind: 'exterior', footprint: rect(0, 0, 300, 8000), z_top_mm: 2800 },
      { kind: 'partition', footprint: rect(0, 7700, 10000, 8000), z_top_mm: 2800 },
    ] } as never;
    expect(Math.abs(polygonArea(buildingOf([lv])!.outline)) / 1e6).toBeCloseTo(80, 6);
  });
  it('falls back to the convex hull when the walls do not close', () => {
    const lv = { level: { elevation_mm: 0 }, walls: [
      { kind: 'exterior', footprint: rect(0, 0, 4000, 300), z_top_mm: 2800 },
      { kind: 'exterior', footprint: rect(0, 3000, 4000, 3300), z_top_mm: 2800 },
    ] } as never;
    expect(wallOutline(buildingOf([lv])!.walls)).toBeNull();
    expect(Math.abs(polygonArea(buildingOf([lv])!.outline))).toBeCloseTo(4000 * 3300, 0);
  });
});
