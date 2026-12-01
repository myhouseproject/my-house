// SYNTHETIC fixtures (never real house data): a small bathroom R03 2650×2400×2550 tiled with 60×30 tiles, a product,
// the SurfaceSet the layout came from, one manual sheet with a plan view, and an issued revision that is behind.
import type { ComponentTypePlugin, FixtureSet, Json, LoadedComponent, ResolvedInputs } from '../../sdk';
import { partRefs } from '../../sdk';
import { DrawingBuilder, synthBathroom, synthLayout, type SynthSurface } from '../../sdk/drawing';
import { SheetSetSchema, type SheetSetPart } from './model';
import { summarizeSources } from './compute';

export const BATH = 'demo/plan-l0#R03';
export function bathSurfaces(W = 2650): SynthSurface[] { return synthBathroom(BATH, W); }
export const bathLayout = (W = 2650) => synthLayout(bathSurfaces(W), { tile: [600, 300], joint: 2, product: 'demo/library#tile-60x30', packPcs: 8, origin: [100, 0] });
export const bathProduct = { product: { urn: 'demo/library#tile-60x30', sku: 'DEMO-6030-W', name: 'Płytka ścienna biała mat', nominal: '30×60', actual_mm: { w: 598, h: 298 }, pack: { pcs: 8, m2: 1.44 }, prices: [], assets: [] }, status: 'project' };
export const bathSurfaceSet = (W = 2650) => ({
  surfaces: bathSurfaces(W).map(s => ({
    urn: s.surface, room: s.room, kind: 'wall', polygon2d: [[0, 0], [s.w, 0], [s.w, s.h], [0, s.h]], holes: (s.holes ?? []).map(h => [[h[0], h[1]], [h[0] + h[2], h[1]], [h[0] + h[2], h[1] + h[3]], [h[0], h[1] + h[3]]]),
    openings: (s.holes ?? []).map((h, i) => ({ urn: `demo/plan-l0#${s.surface.endsWith('S1') ? 'D01' : 'W0' + (i + 1)}`, x: h[0], y: h[1], w: h[2], h: h[3] })),
    netArea_m2: (s.w * s.h - (s.holes ?? []).reduce((a, h) => a + h[2] * h[3], 0)) / 1e6, status: s.status ?? 'project',
  })),
  status: 'project',
});
export function planView() {
  const b = new DrawingBuilder('pv');
  b.rect('walls', -120, -120, 2770, 0, { pen: 'cut', hatch: 'masonry' });
  b.rect('walls', -120, 2400, 2770, 2520, { pen: 'cut', hatch: 'masonry' });
  b.rect('walls', -120, 0, 0, 2400, { pen: 'cut', hatch: 'masonry' });
  b.rect('walls', 2650, 0, 2770, 2400, { pen: 'cut', hatch: 'partition' });
  b.text('tags', [1325, 1200], 'R03 Łazienka', { size: 3.5, bold: true });
  b.dim('dims', [0, 2520], [2650, 2520], -8);
  return b.drawing({ title: 'Rzut R03', status: 'project' });
}

const comp = (plugin: ComponentTypePlugin, part: SheetSetPart): LoadedComponent => ({
  component: {
    schema: 'myhouse.component/1', id: 'sheets-r03', workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Plan dla glazurnika R03',
    parts: partRefs(plugin), settings: {},
    connectors: [
      { id: 'c-finishes', target: { port: 'finishes' }, source: { component: 'cladding-r03', port: 'layout' }, policy: 'review' },
      { id: 'c-products', target: { port: 'products' }, source: { component: 'tile-6030', port: 'product' }, policy: 'review' },
      { id: 'c-surfaces', target: { port: 'surfaces' }, source: { component: 'model', port: 'surfaces' }, policy: 'review' },
      { id: 'c-view', target: { port: 'view' }, source: { component: 'room-r03', port: 'view' }, policy: 'review' },
      { id: 'c-table', target: { port: 'table' }, source: { component: 'schedule-r03', port: 'table' }, policy: 'review' },
    ],
    lifecycle: { created: { at: '2026-01-12T09:00:00Z', by: 'owner' }, modified: { at: '2026-01-12T09:00:00Z', by: 'owner' } },
  },
  parts: { 'sheets.yaml': part as unknown as Json },
});

const roomTable = { title: { pl: 'Powierzchnie R03', en: 'R03 surfaces' }, columns: [{ id: 's', label: { pl: 'Powierzchnia', en: 'Surface' }, type: 'string' }, { id: 'a', label: 'm²', type: 'number', digits: 2 }], rows: [{ id: 'S1', cells: { s: 'S1', a: 5.12 } }, { id: 'S4', cells: { s: 'S4', a: 6.12 }, status: 'assumed' }], totals: { s: 'Razem', a: 11.24 }, status: 'project' };
export const fixtureInputs = (W = 2650): ResolvedInputs => ({
  finishes: [{ connectorId: 'c-finishes', payload: bathLayout(W) }],
  products: [{ connectorId: 'c-products', payload: bathProduct }],
  surfaces: [{ connectorId: 'c-surfaces', payload: bathSurfaceSet(W) }],
  view: [{ connectorId: 'c-view', payload: planView() }],
  table: [{ connectorId: 'c-table', payload: roomTable }], image: [],
});

export const fixturePart = (): SheetSetPart => SheetSetSchema.parse({
  title: 'Plan dla glazurnika R03', room: 'R03 Łazienka', author: 'owner', template: 'tiling',
  sheets: [{ id: 'A01', title: 'Rzut łazienki', viewports: [{ id: 'V01', connector: 'c-view', x: 120, y: 120, w: 180, h: 150, scale: 25 }], tables: [{ id: 'T01', connector: 'c-table', x: 230, y: 30, w: 170 }] }],
});

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => {
  const issued = { ...fixturePart(), revisions: [{ id: 'A', at: '2026-02-01T10:00:00Z', by: 'owner', note: 'Do wykonania', provisional: false, sources: summarizeSources(fixtureInputs(2650)) }] };
  return {
    cases: [
      { name: 'tiler sheet set (R03, 60×30)', component: comp(plugin, fixturePart()), inputs: fixtureInputs() },
      { name: 'issued revision A, wall 10 mm wider since', component: comp(plugin, SheetSetSchema.parse(issued)), inputs: fixtureInputs(2660) },
      { name: 'no inputs', component: comp(plugin, SheetSetSchema.parse({ title: 'Pusty zestaw' })), inputs: {} },
    ],
  };
};
