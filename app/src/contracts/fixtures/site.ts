// Synthetic site-context fixtures (R2 – G site-context). Invented coordinates near the PL-1992 central meridian
// (19° E, 52° N – an open field reference, not anyone's plot). No real parcel ids, addresses or heights.
import type { MapBackground, SiteFeatures, SitePlacement, Terrain } from '../site';

const stamp = { connector: 'gugik.uldk', source: 'Geoportal – ULDK', at: '2026-12-01T10:00:00Z', policy: 'import' as const, attribution: 'Źródło: Geoportal.gov.pl (GUGiK)', licence: 'Dane PZGiK udostępniane nieodpłatnie (art. 40a Prawa geodezyjnego)', request: '000000_0.0000.1' };
const geo = { crs: 'EPSG:2180' as const, heightDatum: 'PL-EVRF2007-NH' as const, origin: { e: 500010, n: 459320, h: 120 }, rotationDeg: 90, lonLat: [19.000146, 52.000096] as [number, number], convergenceDeg: 0, trueNorthDeg: 0, source: 'syntetyczne' };

export const sitePlacement: SitePlacement = {
  geo,
  parcels: [{ id: '000000_0.0000.1', urn: 'demo/site#parcel-000000_0.0000.1', number: '1', region: 'Obręb demo', outline: [[-10000, -20000], [30000, -20000], [30000, 15000], [-10000, 15000]], area_m2: 1400, role: 'own', source: stamp, status: 'measured' }],
  setbacks: [{ id: 's1', parcel: '000000_0.0000.1', distance_mm: 4000, label: '4,0 m od granicy' }],
  zoning: [{ id: 'z1', title: 'MPZP', text: 'MN – zabudowa mieszkaniowa jednorodzinna (przykład)', attrs: { symbol: 'MN' } }],
  footprint: [[0, 0], [12000, 0], [12000, 9000], [0, 9000]],
  status: 'measured',
};

export const terrain: Terrain = {
  origin: [-10000, -20000], colDir: [1, 0], rowDir: [0, 1], step_mm: 5000, cols: 3, rows: 3,
  z_mm: [-300, -200, -100, -250, -150, -50, -200, -100, 0], min_mm: -300, max_mm: 0, datum: 'PL-EVRF2007-NH', kind: 'dtm',
  source: { ...stamp, connector: 'gugik.nmt', source: 'Geoportal – NMT', request: 'grid 3×3 step 5 m' }, status: 'measured',
};

export const mapBackground: MapBackground = {
  layers: [
    { id: 'orto', title: 'Ortofotomapa', kind: 'raster', sourceId: 'src-orto', connector: 'gugik.orto', policy: 'live', visible: true, opacity: 1, attribution: 'Ortofotomapa © GUGiK', licence: 'PZGiK' },
    { id: 'g3d', title: 'Google 3D', kind: 'tiles3d', sourceId: 'src-g3d', connector: 'google.tiles3d', policy: 'live', visible: false, opacity: 1, attribution: 'Google' },
  ],
  geo,
};

export const siteFeatures: SiteFeatures = {
  features: [
    { id: 'b1', urn: 'demo/site#b1', kind: 'building', geometry: { type: 'polygon', coords: [[40000, 0], [50000, 0], [50000, 8000], [40000, 8000]] }, base_mm: -200, height_mm: 7500, attrs: { source_id: 'synthetic' }, source: { ...stamp, connector: 'osm.overpass', source: 'OpenStreetMap', licence: 'ODbL', attribution: '© OpenStreetMap contributors' }, status: 'assumed' },
    { id: 't1', urn: 'demo/site#t1', kind: 'tree', geometry: { type: 'point', coords: [20000, 12000] }, height_mm: 9000, attrs: {} },
    { id: 'r1', urn: 'demo/site#r1', kind: 'road', geometry: { type: 'line', coords: [[-20000, 20000], [60000, 20000]] }, name: 'ul. Przykładowa', attrs: { highway: 'residential' } },
  ],
};

export const SITE_DEMO: Record<string, unknown> = { SitePlacement: sitePlacement, Terrain: terrain, MapBackground: mapBackground, SiteFeatures: siteFeatures };
