// Site editor helpers: grid planning, DEM → terrain, file import mapping, contours, KML document.
import { describe, expect, it } from 'vitest';
import type { DemGrid, ImportedFile } from '../../contracts/external';
import { fromLonLat } from '../../contracts/geo';
import { SAMPLE } from './fixtures';
import { terrainToPcs } from './compute';
import { areaOfInterest, contours, demToTerrain, importedToPayloads, kmlDocument, planGrid, sampleDemAt, terrainFromHeights } from './plan';

const stamp = { connector: 'file.geo', source: 'nmt.asc', at: '2026-12-01T00:00:00Z', policy: 'file' as const };

describe('site editor helpers', () => {
  it('plans a node grid within the request budget (NMT service ≤ 1681 points)', () => {
    const g = planGrid([500000, 459300, 500120, 459400]);
    expect(g.cols * g.rows).toBeLessThanOrEqual(1681);
    expect(g.nodes[0]).toEqual(g.origin);
    expect(g.origin[0]).toBeLessThanOrEqual(500000);
    expect(g.origin[1]).toBeGreaterThanOrEqual(459400);
    expect(g.nodes[g.cols][1]).toBe(g.origin[1] - g.step);           // rows go south
    expect(() => terrainFromHeights('EPSG:2180', g, g.nodes.map(() => null))).toThrow(/Brak wysokości/);
  });
  it('area of interest from parcels + margin', () => {
    expect(areaOfInterest(SAMPLE, 'EPSG:2180', [], 10)).toEqual([499990, 459290, 500050, 459345]);
  });
  it('DEM file → terrain grid (same CRS and reprojected PL-2000 → PL-1992)', () => {
    const dem: DemGrid = { crs: 'EPSG:2180', x0: 499990, y0: 459350, dx: 1, dy: 1, cols: 61, rows: 61, z: Float32Array.from({ length: 61 * 61 }, (_, k) => 100 + (k % 61) * 0.1) };
    expect(sampleDemAt(dem, 'EPSG:2180', [500000, 459340])).toBeCloseTo(101, 4);
    const t = demToTerrain(dem, 'EPSG:2180', [500000, 459300, 500040, 459340], stamp);
    expect(t.h.filter(v => v !== null).length).toBeGreaterThan(t.cols * t.rows * 0.5);
    const p2000 = fromLonLat('EPSG:2177', [19.0001, 52.0003]);
    const d2: DemGrid = { ...dem, crs: 'EPSG:2177', x0: p2000[0] - 30, y0: p2000[1] + 30 };
    const t2 = demToTerrain(d2, 'EPSG:2180', null, stamp);
    expect(t2.crs).toBe('EPSG:2180');
    expect(t2.h.some(v => v !== null)).toBe(true);
  });
  it('imported file → parcels, features, terrain in the site CRS; unknown CRS refused', () => {
    const f: ImportedFile = { name: 'a.kml', format: 'kml', crs: 'EPSG:4326', warnings: [], features: [
      { id: 'k1', kind: 'parcel', name: 'Działka 12/3', geometry: { type: 'polygon', coords: [[19, 52], [19.0005, 52], [19.0005, 52.0004]] }, attrs: {} },
      { id: 'k2', kind: 'building', geometry: { type: 'polygon', coords: [[19.0001, 52.0001], [19.0002, 52.0001], [19.0002, 52.0002]] }, levels: 2, attrs: { a: 'b' } },
      { id: 'k2', kind: 'annotation', name: 'Wejście', geometry: { type: 'point', coords: [19.0001, 52.0001] }, attrs: {} },
    ] };
    const r = importedToPayloads(f, 'EPSG:2180', stamp);
    expect(r.parcels[0]).toMatchObject({ id: 'Dzia_ka 12/3', number: 'Działka 12/3', crs: 'EPSG:2180', role: 'own' });
    expect(r.parcels[0].outline[0][0]).toBeCloseTo(500000, 2);
    expect(r.features.map(x => x.id)).toEqual(['k2', 'k2-2']);
    expect(r.features[0]).toMatchObject({ kind: 'building', height_m: 7.5, status: 'assumed' });
    expect(() => importedToPayloads({ ...f, crs: 'unknown' }, 'EPSG:2180', stamp)).toThrow(/Nieznany układ/);
  });
  it('contours from the fixture terrain every 0.2 m', () => {
    const t = terrainToPcs(SAMPLE.geo!, SAMPLE.terrain!);
    const c = contours(t, 200);
    expect(c.length).toBeGreaterThan(5);
    expect(new Set(c.map(x => x.level))).toContain(200);
  });
  it('KML document: parcels, extruded building, neighbours, look-at the origin', () => {
    const k = kmlDocument(SAMPLE, 'Dom', [[0, 0], [12000, 0], [12000, 9000], [0, 9000]], 7500);
    expect(k.placemarks.map(p => p.name)).toEqual(['Działka 1', 'Dom', 'Budynek sąsiedni']);
    expect(k.placemarks[1].extrude_m).toBe(7.5);
    expect(k.lookAt!.lon).toBeCloseTo(19.000146, 5);
    expect(() => kmlDocument({ ...SAMPLE, geo: null }, 'x', null, 0)).toThrow(/osadź/);
  });
});
