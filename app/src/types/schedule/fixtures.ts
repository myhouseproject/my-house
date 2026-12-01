// Synthetic, anonymised fixtures generated from the floorplan/model plugins (scripts/gen-fixtures.ts).
import type { ComponentTypePlugin, FixtureSet, LoadedComponent } from '../../sdk';
import { partRefs } from '../../sdk';
import rooms from './fixture-rooms.json';
import semantic from './fixture-semantic.json';
import { emptySchedule } from './model';

const sq = (w: number, h: number): [number, number][] => [[0, 0], [w, 0], [w, h], [0, h]];
/** Synthetic FinishLayout (two wall surfaces and a floor in option A, one wall in option B) and a synthetic library. */
export const FINISHES = {
  options: [{ id: 'A', name: 'A', active: true }, { id: 'B', name: 'B', active: false }],
  finishes: [
    { surface: 'demo/plan-l0#R02.S1', room: 'demo/plan-l0#R02', option: 'A', outline: sq(3000, 2600), holes: [], bands: [{ id: 'B1', kind: 'tiles', product: 'tile-120x60', from_mm: 0, to_mm: 2600, pattern: 'grid', rotationDeg: 0 }], pieces: [],
      quantities: [{ product: 'tile-120x60', area_m2: 7.8, pieces: 12, fullPieces: 8, cutPieces: 4, smallCuts: 1, boxes: 6, wastePct: 10 }], status: 'measured' },
    { surface: 'demo/plan-l0#R02.S2', room: 'demo/plan-l0#R02', option: 'A', outline: sq(2000, 2600), holes: [], bands: [{ id: 'B1', kind: 'tiles', product: 'tile-120x60', from_mm: 0, to_mm: 2600, pattern: 'brick-1/2', rotationDeg: 0 }], pieces: [],
      quantities: [{ product: 'tile-120x60', area_m2: 5.2, pieces: 9, fullPieces: 5, cutPieces: 4, smallCuts: 2, boxes: 4, wastePct: 12 }], status: 'assumed' },
    { surface: 'demo/plan-l0#R02.F', room: 'demo/plan-l0#R02', option: 'A', outline: sq(3000, 2000), holes: [], bands: [{ id: 'B1', kind: 'tiles', product: 'tile-120x120', from_mm: 0, to_mm: 0, pattern: 'grid', rotationDeg: 0 }], pieces: [],
      quantities: [{ product: 'tile-120x120', area_m2: 6, pieces: 6, fullPieces: 2, cutPieces: 4, smallCuts: 0, boxes: 6, wastePct: 15 }], status: 'measured' },
    { surface: 'demo/plan-l0#R02.S1', room: 'demo/plan-l0#R02', option: 'B', outline: sq(3000, 2600), holes: [], bands: [{ id: 'B1', kind: 'paint', from_mm: 0, to_mm: 2600, rotationDeg: 0 }], pieces: [], quantities: [], status: 'measured' },
  ],
  status: 'assumed',
};
export const PRODUCTS = {
  product: { urn: 'demo/lib#tile-120x60', id: 'tile-120x60', name: 'Płytka demo 120×60', nominal: '120×60', pack: { pcs: 2, m2: 1.44 }, prices: [{ amount: 100, currency: 'PLN', unit: 'm2', date: '2026-01-01', source: 'demo' }], assets: [], tags: [], status: 'project' },
  products: [
    { urn: 'demo/lib#tile-120x60', id: 'tile-120x60', name: 'Płytka demo 120×60', nominal: '120×60', pack: { pcs: 2, m2: 1.44 }, prices: [{ amount: 100, currency: 'PLN', unit: 'm2', date: '2026-01-01', source: 'demo' }], assets: [], tags: [], status: 'project' },
  ],
};

const comp = (plugin: ComponentTypePlugin, connectors: LoadedComponent['component']['connectors'], parts: Record<string, unknown> = { 'schedule.yaml': emptySchedule() }): LoadedComponent => ({
  component: {
    schema: 'myhouse.component/1', id: 'schedule', workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Zestawienie powierzchni',
    parts: partRefs(plugin), settings: {}, connectors,
    lifecycle: { created: { at: '2026-01-12T09:00:00Z', by: 'owner' }, modified: { at: '2026-01-12T09:00:00Z', by: 'owner' } },
  },
  parts: parts as LoadedComponent['parts'],
});

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [
    { name: 'from semantic model', component: comp(plugin, [{ id: 'c-sem', target: { port: 'semantic' }, source: { component: 'model', port: 'semantic' }, policy: 'live' }]), inputs: { semantic: [{ connectorId: 'c-sem', payload: semantic }] } },
    { name: 'from room set', component: comp(plugin, [{ id: 'c-rooms', target: { port: 'rooms' }, source: { component: 'plan-l0', port: 'rooms' }, policy: 'live' }]), inputs: { rooms: [{ connectorId: 'c-rooms', payload: rooms }] } },
    { name: 'nothing connected', component: comp(plugin, []), inputs: {} },
    {
      name: 'openings with a filter and a calculated column',
      component: comp(plugin, [{ id: 'c-sem', target: { port: 'semantic' }, source: { component: 'model', port: 'semantic' }, policy: 'live' }], { 'schedule.yaml': {
        ...emptySchedule(), hidden: [], title: 'Okna', template: 'openings', sort: { column: 'area_m2', dir: 'desc' }, filter: "kind = 'window'",
        columns: [{ id: 'glass_m2', label: { pl: 'Szyba (≈80%)', en: 'Glass (≈80%)' }, expr: 'area_m2 * 0.8', unit: 'm²', digits: 2, total: 'sum' }],
      } }),
      inputs: { semantic: [{ connectorId: 'c-sem', payload: semantic }] },
    },
    {
      name: 'doors grouped by level',
      component: comp(plugin, [{ id: 'c-sem', target: { port: 'semantic' }, source: { component: 'model', port: 'semantic' }, policy: 'live' }], { 'schedule.yaml': { ...emptySchedule(), title: 'Drzwi', template: 'doors', hidden: [], groupBy: ['level'], sort: { column: 'opening', dir: 'asc' } } }),
      inputs: { semantic: [{ connectorId: 'c-sem', payload: semantic }] },
    },
    {
      name: 'tiles from the finish layout with prices',
      component: comp(plugin, [{ id: 'c-fin', target: { port: 'finishes' }, source: { component: 'cladding', port: 'layout' }, policy: 'live' }, { id: 'c-prod', target: { port: 'products' }, source: { component: 'lib', port: 'products' }, policy: 'live' }],
        { 'schedule.yaml': { ...emptySchedule(), title: 'Płytki', template: 'tiles', hidden: [], sort: { column: 'product', dir: 'asc' } } }),
      inputs: { finishes: [{ connectorId: 'c-fin', payload: FINISHES }], products: [{ connectorId: 'c-prod', payload: PRODUCTS }] },
    },
    {
      name: 'finishes per surface grouped by room',
      component: comp(plugin, [{ id: 'c-fin', target: { port: 'finishes' }, source: { component: 'cladding', port: 'layout' }, policy: 'live' }], { 'schedule.yaml': { ...emptySchedule(), title: 'Wykończenia', template: 'finishes', hidden: [], groupBy: ['room'], sort: { column: 'surface', dir: 'asc' } } }),
      inputs: { finishes: [{ connectorId: 'c-fin', payload: FINISHES }] },
    },
    {
      name: 'schedule.yaml v1 (migrated on load)',
      component: (() => { const c = comp(plugin, [{ id: 'c-sem', target: { port: 'semantic' }, source: { component: 'model', port: 'semantic' }, policy: 'live' }], { 'schedule.yaml': { sort: 'area', title: 'Stare zestawienie' } }); return { ...c, component: { ...c.component, parts: [{ path: 'schedule.yaml', schema: 'schedule.yaml/1' }] } }; })(),
      inputs: { semantic: [{ connectorId: 'c-sem', payload: semantic }] },
    },
  ],
});
