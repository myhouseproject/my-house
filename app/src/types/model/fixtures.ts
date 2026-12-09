// Synthetic, anonymised fixtures: Geometry.Level payloads as published by a floor plan (fixture-level.json is
// generated from the floorplan plugin's synthetic plan; the catalog pipeline test checks it never drifts). The
// two-storey case stacks a copy of it as an attic under a gable roof with a straight stair.
import type { ComponentTypePlugin, FixtureSet, Json, LoadedComponent } from '../../sdk';
import { computeOutput, partRefs } from '../../sdk';
import { BATH_PRODUCTS, LIVING_PRODUCTS, bathLayout, bathPlacements, livingLayout } from './fixtures-interiors';
import level from './fixture-level.json';
import type { PlanSolution } from '../../kernel/api';
import type { GeometryLevel, ModelPart, SurfaceSet } from './model';

export const DEMO_LEVEL = level;

/** The ground floor re-published as an attic storey (other component, level id, elevation, knee walls). */
export function atticLevel(): GeometryLevel {
  const text = JSON.stringify(level).replaceAll('demo/plan-l0#', 'demo/plan-l1#');
  const g = JSON.parse(text) as GeometryLevel & { level: { wall_top_mm?: number } };
  g.level = { ...g.level, id: 'L1', name: 'Poddasze', elevation_mm: 2950, ceiling_mm: 2400, wall_top_mm: 1200 } as GeometryLevel['level'];
  g.walls = g.walls.map(w => ({ ...w, z_top_mm: w.kind === 'partition' ? 2400 : 1200 }));
  g.openings = g.openings.map(o => (o.type === 'window' ? { ...o, sill_mm: 300, head_mm: 1100 } : o));
  g.rooms = g.rooms.map(r => ({ ...r, id: r.id.replace('R0', 'R1'), number: r.number + 10, urn: r.urn.replace('#R0', '#R1'), name: `${r.name} (poddasze)`, clearHeight_mm: 2400 }));
  if (g.solution) {
    // the floor plan's kernel solution of the same storey, re-labelled as the attic (room ids R1x, level L1, knee walls)
    const sol = JSON.parse(JSON.stringify(g.solution).replace(/"R0(\d)/g, '"R1$1')) as PlanSolution;
    sol.level = { ...sol.level, id: 'L1', name: 'Poddasze', elevation: { v: 2950, status: 'project' }, ceiling: { v: 2400, status: 'project' }, wallTop: { v: 1200, status: 'project' } };
    sol.walls = sol.walls.map(w => ({ ...w, top: { ...w.top, v: w.kind === 'partition' ? 2400 : 1200 } }));
    sol.openings = sol.openings.map(o => (o.kind === 'window' ? { ...o, sill: { ...o.sill, v: 300 }, head: { ...o.head, v: 1100 } } : o));
    sol.rooms = sol.rooms.map(r => ({ ...r, name: `${r.name} (poddasze)`, number: r.number + 10 }));
    g.solution = sol;
  }
  return g;
}

export const TWO_STOREY_MODEL: ModelPart = {
  cut_mm: null, surfaceDatum: 'core', autoSlabs: true,
  levels: [{ id: 'L1', name: 'Poddasze', elevation_mm: { value: 2950, status: 'project' }, ceiling_mm: { value: 2400, status: 'project' }, wallTop_mm: { value: 1200, status: 'project' } }],
  slabs: [],
  roofs: [{ id: 'RF1', level: 'L1', kind: 'gable', pitchDeg: { value: 40, status: 'project' }, overhang_mm: { value: 500, status: 'assumed' }, ridgeAxis: 'x',
    windows: [{ id: 'RW1', side: 'S', along_mm: 0, up_mm: 1000, width_mm: 780, height_mm: 1180 }] }],
  stairs: [{ id: 'ST1', from: 'L0', to: 'L1', kind: 'straight', path: [[700, 900], [700, 4800]], width_mm: { value: 900, status: 'project' }, going_mm: { value: 260, status: 'project' } }],
  views: [],
};

const comp = (plugin: ComponentTypePlugin, parts: Json, levels: string[]): LoadedComponent => ({
  component: {
    schema: 'myhouse.component/1', id: 'model', workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Model budynku',
    parts: partRefs(plugin), settings: {}, connectors: levels.map(l => ({ id: `c-${l}`, target: { port: 'levels' }, source: { component: `plan-${l}`, port: 'level' }, policy: 'live' as const })),
    lifecycle: { created: { at: '2026-01-12T09:00:00Z', by: 'owner' }, modified: { at: '2026-01-12T09:00:00Z', by: 'owner' } },
  },
  parts: { 'model.yaml': parts },
});

/** The synthetic storey with room R02 used as a bathroom (name only). */
export const bathLevel = (): GeometryLevel => JSON.parse(JSON.stringify(level).replaceAll('Sypialnia', 'Łazienka')) as GeometryLevel;
export const BATH_VIEW = { id: 'V1', name: 'Łazienka od drzwi', camera: { target: [8.1, 1.4, 0.9], position: [5.4, 5.45, 1.6], fovDeg: 62, verticalCorrection: true }, section: null,
  categories: ['structure', 'openings', 'finishes', 'furniture'], level: null, cutaway: false } as ModelPart['views'][number];

export const LIVING_VIEW = { id: 'V2', name: 'Pokój dzienny – wykończenia', camera: { target: [1.2, 2.2, 1.2], position: [4.6, 5.55, 1.55], fovDeg: 62, verticalCorrection: true }, section: null,
  categories: ['structure', 'openings', 'finishes', 'furniture'], level: null, cutaway: false } as ModelPart['views'][number];

/** Bathroom case: level + two-option tile layout (FinishLayout) + products + WC/basin (PlacementSet) + a saved view. */
export function bathCase(plugin: ComponentTypePlugin) {
  const lvl = bathLevel();
  const part: ModelPart = { cut_mm: null, surfaceDatum: 'core', autoSlabs: true, levels: [], slabs: [], roofs: [], stairs: [], views: [BATH_VIEW, LIVING_VIEW] };
  const component = comp(plugin, part as unknown as Json, ['l0']);
  component.component = { ...component.component, connectors: [...component.component.connectors,
    { id: 'c-tiles', target: { port: 'finishes' }, source: { component: 'cladding-r02', port: 'layout' }, policy: 'live' as const },
    { id: 'c-furn', target: { port: 'placements' }, source: { component: 'furnishing', port: 'placements' }, policy: 'live' as const },
    { id: 'c-living', target: { port: 'finishes' }, source: { component: 'cladding-r01', port: 'layout' }, policy: 'live' as const },
    { id: 'c-plib', target: { port: 'products' }, source: { component: 'library-floor', port: 'products' }, policy: 'pinned' as const },
    ...BATH_PRODUCTS.map((_, i) => ({ id: `c-p${i}`, target: { port: 'products' }, source: { component: 'library', port: 'products' }, policy: 'pinned' as const })),
  ] };
  const levels = [{ connectorId: 'c-l0', payload: lvl }];
  const surfaces = (computeOutput(plugin, component, 'surfaces', { levels }) as SurfaceSet).surfaces;
  const room = 'demo/plan-l0#R02';
  return {
    name: 'bathroom: tiles in two options, furniture, saved view',
    component,
    inputs: { levels, finishes: [{ connectorId: 'c-tiles', payload: bathLayout(surfaces, room) }, { connectorId: 'c-living', payload: livingLayout(surfaces, 'demo/plan-l0#R01') }], placements: [{ connectorId: 'c-furn', payload: bathPlacements(room) }],
      products: [...BATH_PRODUCTS.map((p, i) => ({ connectorId: `c-p${i}`, payload: p })), { connectorId: 'c-plib', payload: { product: LIVING_PRODUCTS[0].product, products: LIVING_PRODUCTS.map(p => p.product) } }] },
  };
}

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [
    {
      name: 'one level, two rooms',
      component: comp(plugin, { cut_mm: 1600, surfaceDatum: 'core', autoSlabs: true, levels: [], slabs: [], roofs: [], stairs: [], views: [] }, ['l0']),
      inputs: { levels: [{ connectorId: 'c-l0', payload: level }] },
    },
    {
      name: 'two storeys, gable roof, stair',
      component: comp(plugin, TWO_STOREY_MODEL as unknown as Json, ['l0', 'l1']),
      inputs: { levels: [{ connectorId: 'c-l1', payload: atticLevel() }, { connectorId: 'c-l0', payload: level }] },
    },
    {
      name: 'model.yaml v1 (migrated on load)',
      component: { ...comp(plugin, { cut_mm: 1600, surfaceDatum: 'core' }, ['l0']), component: { ...comp(plugin, {}, ['l0']).component, parts: [{ path: 'model.yaml', schema: 'model.yaml/1' }] } },
      inputs: { levels: [{ connectorId: 'c-l0', payload: level }] },
    },
    bathCase(plugin) as FixtureSet['cases'][number],
  ],
});
