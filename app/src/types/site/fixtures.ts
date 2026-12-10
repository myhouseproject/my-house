// Synthetic site fixtures – an invented 40 × 35 m parcel near the PL-1992 central meridian (19° E, 52° N), a
// synthetic 12 × 9 m house plan, invented terrain and neighbours. No real parcel ids, addresses or heights.
import type { ComponentTypePlugin, FixtureSet, Json, LoadedComponent } from '../../sdk';
import { partRefs } from '../../sdk';
import { SitePartSchema, type LevelInput, type SitePart } from './model';

const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
export const PLAN: LevelInput & { status: 'project'; openings: never[]; rooms: never[]; slabs: never[] } = {
  level: { id: 'L0', name: 'Parter', elevation_mm: 0 },
  walls: [
    { urn: 'demo/plan#W1', footprint: rect(0, 0, 12000, 300), z_top_mm: 2900, kind: 'wall_core' }, { urn: 'demo/plan#W2', footprint: rect(11700, 0, 12000, 9000), z_top_mm: 2900, kind: 'wall_core' },
    { urn: 'demo/plan#W3', footprint: rect(0, 8700, 12000, 9000), z_top_mm: 2900, kind: 'wall_core' }, { urn: 'demo/plan#W4', footprint: rect(0, 0, 300, 9000), z_top_mm: 2900, kind: 'wall_core' },
  ].map(w => ({ ...w, thickness_mm: 300, z_bottom_mm: 0, status: 'project' })) as never,
  openings: [], rooms: [], slabs: [], status: 'project',
};

const STAMP = { connector: 'gugik.uldk', source: 'Geoportal – ULDK', at: '2026-12-01T10:00:00Z', policy: 'import' as const, attribution: 'Źródło: Geoportal.gov.pl (GUGiK)', request: '000000_0.0000.1' };

export const SAMPLE: SitePart = SitePartSchema.parse({
  // rotation 90: plan x → east, plan y → south; the house's (0,0) sits 10 m east / 5 m south of the parcel's NW corner
  geo: { crs: 'EPSG:2180', origin: { e: 500010, n: 459330, h: 120 }, rotationDeg: 90, source: 'syntetyczne' },
  parcels: [{ id: '000000_0.0000.1', crs: 'EPSG:2180', outline: [[500000, 459300], [500040, 459300], [500040, 459335], [500000, 459335]], number: '1', region: 'Obręb demo', role: 'own', source: STAMP, status: 'measured' }],
  features: [
    { id: 'osm-w1', kind: 'building', crs: 'EPSG:2180', geometry: { type: 'polygon', coords: [[500050, 459300], [500060, 459300], [500060, 459310], [500050, 459310]] }, height_m: 7.5, source: { ...STAMP, connector: 'osm.overpass', source: 'OpenStreetMap', attribution: '© OpenStreetMap contributors', licence: 'ODbL' } },
    { id: 'osm-n2', kind: 'tree', crs: 'EPSG:2180', geometry: { type: 'point', coords: [500005, 459305] } },
    { id: 'osm-w3', kind: 'road', crs: 'EPSG:2180', geometry: { type: 'line', coords: [[499990, 459340], [500060, 459340]] }, name: 'ul. Przykładowa' },
    // Land decision 2: a lawn drawn by hand in the garden
    { id: 'lawn1', kind: 'landuse', crs: 'EPSG:2180', geometry: { type: 'polygon', coords: [[500002, 459302], [500008, 459302], [500008, 459310], [500002, 459310]] }, name: 'Lawn', attrs: { surface: 'lawn' }, source: { connector: 'drawn', source: 'Drawn by hand', at: '2026-12-09T12:00:00Z', policy: 'drawn' }, status: 'project' },
  ],
  terrain: { crs: 'EPSG:2180', origin: [499980, 459360], step_m: 20, cols: 4, rows: 4, h: [120.6, 120.4, 120.2, 120.0, 120.5, 120.3, 120.1, 119.9, 120.4, 120.2, 120.0, 119.8, 120.3, 120.1, 119.9, null], kind: 'dtm', status: 'measured', source: { ...STAMP, connector: 'gugik.nmt', source: 'Geoportal – NMT' } },
  layers: [{ id: 'orto', title: 'Ortofotomapa', kind: 'raster', sourceId: 'gugik-orto-1', connector: 'gugik.orto', layer: 'standard', policy: 'live', visible: true, opacity: 1, attribution: 'Źródło: Geoportal.gov.pl (GUGiK)' }],
  setbacks: [{ id: 's1', parcel: '000000_0.0000.1', distance_mm: 4000, label: '4,0 m' }],
  pads: [{ id: 'pad1', on: 'building', z_mm: -300, margin_mm: 1000, slope: 0.5 }],   // Land decision 3
  zoning: [{ id: 'z1', title: 'MPZP (przykład)', text: 'MN – zabudowa mieszkaniowa jednorodzinna', attrs: { symbol: 'MN' } }],
});

export function siteComponent(plugin: ComponentTypePlugin, id: string, part: SitePart, withPlan = true): LoadedComponent {
  return {
    component: {
      schema: 'myhouse.component/1', id, workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Otoczenie działki',
      parts: partRefs(plugin), settings: {},
      connectors: withPlan ? [{ id: 'c-plan', target: { port: 'plan' }, source: { component: 'plan-l0', port: 'level' }, policy: 'live' }] : [],
      lifecycle: { created: { at: '2026-12-01T10:00:00Z', by: 'owner' }, modified: { at: '2026-12-01T10:00:00Z', by: 'owner' } },
    },
    parts: { 'site.yaml': part as unknown as Json },
  };
}

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [
    { name: 'placed house on an imported parcel with terrain, neighbours and an orthophoto layer', component: siteComponent(plugin, 'site', SAMPLE), inputs: { plan: [{ connectorId: 'c-plan', payload: PLAN }] } },
    { name: 'raw canvas (not geo-referenced)', component: siteComponent(plugin, 'site-empty', SitePartSchema.parse({}), false), inputs: {} },
  ],
});

// ---------- Land items (2026-12-10): the same synthetic site, split into its items ----------
export async function itemFixtures(plugin: ComponentTypePlugin, kind: 'map' | 'terrain' | 'surroundings' | 'garden'): Promise<FixtureSet> {
  const { ITEM_PART, gardenKindOf } = await import('./model');
  const { sitePlacement } = await import('./compute');
  const site = sitePlacement(SAMPLE, 'demo', 'site', [PLAN]);
  const part = {
    map: { layers: SAMPLE.layers }, terrain: { terrain: SAMPLE.terrain, pads: SAMPLE.pads ?? [] },
    surroundings: { features: SAMPLE.features.filter(f => !gardenKindOf(f)) }, garden: { features: SAMPLE.features.filter(f => gardenKindOf(f)) },
  }[kind];
  const comp = (id: string, parts: Record<string, unknown>, connectors: { port: string; from: string }[]): LoadedComponent => ({
    component: {
      schema: 'myhouse.component/1', id, workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: plugin.manifest.name.en,
      parts: partRefs(plugin), settings: {}, connectors: connectors.map(k => ({ id: `c-${k.port}`, target: { port: k.port }, source: { component: k.from, port: k.port }, policy: 'live' as const })),
      lifecycle: { created: { at: '2026-12-10T10:00:00Z', by: 'owner' }, modified: { at: '2026-12-10T10:00:00Z', by: 'owner' } },
    },
    parts: { [ITEM_PART[kind].path]: parts as unknown as Json },
  });
  return { cases: [
    { name: `${kind} of the synthetic site, placed by the Plot`, component: comp(kind, part, [{ port: 'site', from: 'site' }]), inputs: { site: [{ connectorId: 'c-site', payload: site as unknown as Json }] } },
    { name: `${kind} on its own (no Plot yet)`, component: comp(`${kind}-alone`, part, []), inputs: {} },
  ] };
}
