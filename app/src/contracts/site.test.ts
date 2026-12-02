// Site contracts + geodesy (R2 – G site-context). Reference values computed with PROJ (proj4js 2.x) for public
// test locations (Warsaw centre, the PL-1992 origin meridian, corners of Poland) – no project data.
import { describe, expect, it } from 'vitest';
import { contracts, CHANGELOG } from './index';
import {
  convergenceDeg, fromLonLat, gridToProject, lonLatToTile, pl2000For, projectToGrid, tileToLonLat, tilesForBox, toLonLat, transform,
  trueNorthOnPlanDeg, zoomForResolution, type SiteFrame, type XY,
} from './geo';
import { MapBackground, SiteFeatures, SitePlacement, Terrain, terrainHeightAt, terrainMesh, type Terrain as TerrainT } from './site';
import { projectToGeo, geoToProject } from '../kernel/coords';

const REF: { ll: XY; e2180: XY; z: Record<number, XY> }[] = [
  { ll: [21.0122, 52.2297], e2180: [637382.2044361834, 486757.2094808053], z: { 5: [5910568.825860133, 5805511.512846341], 7: [7500833.512392671, 5788456.486539315] } },
  { ll: [19, 52], e2180: [500000, 459309.2094016103], z: { 6: [6568671.8876236435, 5763372.02894869] } },
  { ll: [14.2, 53.9], e2180: [184816.09511240624, 681281.2864153069], z: { 5: [5447418.301701209, 5974622.175486575] } },
  { ll: [23.9, 49.1], e2180: [857510.8342511582, 148508.3431872353], z: { 8: [8492698.043448118, 5440334.581558363] } },
  { ll: [15.57, 54.17], e2180: [276191.3556618984, 706068.8738210881], z: { 5: [5537222.675115619, 6004525.891281069] } },
  { ll: [19.12, 50.81], e2180: [508452.1565432306, 327014.0914388234], z: { 6: [6578934.9794089785, 5631113.300259066] } },
];

describe('geodesy (contracts/geo.ts)', () => {
  it('WGS84 → PL-1992 / PL-2000 matches PROJ within 1 mm, and back within 1e-8°', () => {
    for (const r of REF) {
      const p = fromLonLat('EPSG:2180', r.ll);
      expect(Math.abs(p[0] - r.e2180[0])).toBeLessThan(0.001);
      expect(Math.abs(p[1] - r.e2180[1])).toBeLessThan(0.001);
      const back = toLonLat('EPSG:2180', r.e2180);
      expect(Math.abs(back[0] - r.ll[0])).toBeLessThan(1e-8);
      expect(Math.abs(back[1] - r.ll[1])).toBeLessThan(1e-8);
      for (const [z, q] of Object.entries(r.z)) {
        const crs = `EPSG:${2171 + Number(z)}` as const;
        const g = fromLonLat(crs as 'EPSG:2176', r.ll);
        expect(Math.hypot(g[0] - q[0], g[1] - q[1])).toBeLessThan(0.001);
        const t = transform('EPSG:2180', crs as 'EPSG:2176', r.e2180);
        expect(Math.hypot(t[0] - q[0], t[1] - q[1])).toBeLessThan(0.002);
      }
    }
  });
  it('suggests the PL-2000 zone by longitude', () => {
    expect(pl2000For(15.6)).toBe('EPSG:2176');
    expect(pl2000For(19.1)).toBe('EPSG:2177');
    expect(pl2000For(21.0)).toBe('EPSG:2178');
    expect(pl2000For(23.9)).toBe('EPSG:2179');
  });
  it('grid convergence is zero on the central meridian and grows east/west of it', () => {
    expect(Math.abs(convergenceDeg('EPSG:2180', [19, 52]))).toBeLessThan(1e-6);
    // east of λ0 grid north points east of true north: true bearing = grid bearing + γ with γ < 0 east
    const g = convergenceDeg('EPSG:2180', [21.0122, 52.2297]);
    expect(Math.abs(Math.abs(g) - Math.abs((21.0122 - 19) * Math.sin(52.2297 * Math.PI / 180)))).toBeLessThan(0.01);
  });
  it('project frame matches kernel/coords.ts (same convention) and round-trips', () => {
    for (const rot of [0, 33.3, 90, 181, 270]) {
      const f: SiteFrame = { crs: 'EPSG:2177', origin: { e: 6568000, n: 5763000, h: 120 }, rotationDeg: rot };
      for (const p of [[0, 0], [12000, 0], [0, 8000], [-3456.7, 9876.5]] as XY[]) {
        const g = projectToGrid(f, p), k = projectToGeo({ ...f, crs: 'EPSG:2177' }, [p[0], p[1], 0]);
        expect(Math.abs(g[0] - k.e)).toBeLessThan(1e-6);
        expect(Math.abs(g[1] - k.n)).toBeLessThan(1e-6);
        const back = gridToProject(f, g), kb = geoToProject({ ...f, crs: 'EPSG:2177' }, { e: g[0], n: g[1], h: 120 });
        expect(Math.hypot(back[0] - p[0], back[1] - p[1])).toBeLessThan(1e-6);
        expect(Math.hypot(kb[0] - p[0], kb[1] - p[1])).toBeLessThan(1e-6);
      }
    }
    // rotation 90: x → east, plan y (down) → south; true north on the plan is "up" ± convergence
    const f: SiteFrame = { crs: 'EPSG:2180', origin: { e: 500000, n: 459309.2, h: 0 }, rotationDeg: 90 };
    expect(projectToGrid(f, [1000, 0])[0]).toBeCloseTo(500001, 6);
    expect(projectToGrid(f, [0, 1000])[1]).toBeCloseTo(459308.2, 6);
    expect(trueNorthOnPlanDeg(f)).toBeCloseTo(0, 4);
    expect(trueNorthOnPlanDeg({ ...f, rotationDeg: 120 })).toBeCloseTo(330, 4);
  });
  it('web mercator tiles', () => {
    const t = lonLatToTile([21.0122, 52.2297], 15);
    expect(Math.floor(t[0])).toBe(18296);
    expect(Math.floor(t[1])).toBe(10789);
    const ll = tileToLonLat(Math.floor(t[0]), Math.floor(t[1]), 15);
    expect(ll[0]).toBeLessThanOrEqual(21.0122);
    expect(tilesForBox([21.01, 52.22], [21.02, 52.23], 16).length).toBeGreaterThan(1);
    expect(zoomForResolution(0.3, 52)).toBeGreaterThanOrEqual(18);
  });
});

const terrain = (): TerrainT => ({
  origin: [0, 0], colDir: [1, 0], rowDir: [0, 1], step_mm: 1000, cols: 3, rows: 3,
  z_mm: [0, 100, 200, 0, 100, 200, 0, 100, null], min_mm: 0, max_mm: 200, datum: 'PL-EVRF2007-NH', kind: 'dtm',
});

describe('site contracts', () => {
  it('are registered with a changelog', () => {
    for (const c of [SitePlacement, Terrain, MapBackground, SiteFeatures]) {
      expect(contracts.get(c.id)?.version).toBe(c.id === 'SitePlacement' ? '1.1.0' : '1.0.0');
      expect(CHANGELOG[c.id]?.[0]?.version).toBe('1.0.0');
    }
    // ux-v2 S4b: SitePlacement 1.1.0 adds optional `facades`; 1.0.0 stays registered
    expect(CHANGELOG.SitePlacement.at(-1)?.version).toBe('1.1.0');
    expect(contracts.resolve('SitePlacement@1.0.0')?.version).toBe('1.0.0');
    expect(SitePlacement.schema.safeParse({ parcels: [], status: 'assumed', facades: [{ footprint: [[0, 0], [1, 0], [1, 1]], openings: null }] }).success).toBe(true);
  });
  it('terrain: grid size is validated, bilinear height, mesh skips missing cells', () => {
    expect(Terrain.schema.safeParse(terrain()).success).toBe(true);
    expect(Terrain.schema.safeParse({ ...terrain(), z_mm: [1, 2] }).success).toBe(false);
    expect(terrainHeightAt(terrain(), [500, 500])).toBeCloseTo(50, 6);
    expect(terrainHeightAt(terrain(), [1500, 1500])).toBeNull();
    expect(terrainHeightAt(terrain(), [5000, 0])).toBeNull();
    const m = terrainMesh(terrain());
    expect(m.positions.length).toBe(27);
    expect(m.indices.length).toBe(3 * 6);   // 3 of 4 cells
  });
});
