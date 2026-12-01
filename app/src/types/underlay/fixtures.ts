// Synthetic underlay fixtures (no real drawings): an A3 sheet stated 1:100 but printed at ≈ 1:98.7, an image page,
// an image page calibrated and left unlocked, and a fresh underlay showing the first connected PDF page uncalibrated.
import type { ComponentTypePlugin, FixtureSet, Json, LoadedComponent } from '../../sdk';
import { partRefs } from '../../sdk';
import type { UnderlayPart } from './model';

export const CALIBRATED: UnderlayPart = {
  pages: [
    { id: 'p1', name: 'Rzut parteru', source: { kind: 'pdf', blob: 'blobs/demo/projekt.pdf', page: 7, size: [1190.6, 841.9], name: 'projekt.pdf' }, declaredScale: 100,
      calibration: { mode: 'two-point', pair: { a: [150, 200], b: [421.4, 200], distance_mm: 9450, expression: '9450' }, check: { a: [150, 200], b: [150, 401.04], distance_mm: 7000 } },
      rotationDeg: 0, opacity: 0.4, locked: true },
    { id: 'p2', name: 'Rzut piętra', source: { kind: 'pdf', blob: 'blobs/demo/projekt.pdf', page: 8, size: [1190.6, 841.9], name: 'projekt.pdf' }, declaredScale: 100,
      calibration: { mode: 'declared', scale: 100 }, rotationDeg: 0, opacity: 0.4, locked: true },
  ],
};

export const IMAGE: UnderlayPart = {
  pages: [{ id: 'p1', name: 'Szkic działki', source: { kind: 'image', blob: 'blobs/demo/dzialka.jpg', page: 1, size: [2000, 1500], name: 'dzialka.jpg' },
    calibration: { mode: 'two-point', pair: { a: [200, 1300], b: [1800, 1300], distance_mm: 32000, expression: '32m' } }, rotationDeg: 0, opacity: 0.5, locked: false }],
};

const envelope = (plugin: ComponentTypePlugin, id: string): LoadedComponent['component'] => ({
  schema: 'myhouse.component/1', id, workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Podkład',
  parts: partRefs(plugin), settings: {},
  connectors: [{ id: 'c-source', target: { port: 'source' }, source: { component: 'docs', port: 'pages' }, policy: 'live' }],
  lifecycle: { created: { at: '2026-01-12T09:00:00Z', by: 'owner' }, modified: { at: '2026-01-12T09:00:00Z', by: 'owner' } },
});

const pages = { pages: [{ blob: 'blobs/demo/projekt.pdf', page: 7, sizePt: [1190.6, 841.9], vector: true }, { blob: 'blobs/demo/projekt.pdf', page: 8, sizePt: [1190.6, 841.9], vector: true }] };

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [
    { name: 'two calibrated PDF pages (stated 1:100, printed ≈ 1:98.7)', component: { component: envelope(plugin, 'underlay-demo'), parts: { 'underlay.yaml': CALIBRATED as unknown as Json } }, inputs: { source: [{ connectorId: 'c-source', payload: pages }] } },
    { name: 'image page, calibrated but unlocked', component: { component: envelope(plugin, 'underlay-img'), parts: { 'underlay.yaml': IMAGE as unknown as Json } }, inputs: {} },
    { name: 'new underlay shows the first connected page', component: { component: envelope(plugin, 'underlay-new'), parts: { 'underlay.yaml': { pages: [] } } }, inputs: { source: [{ connectorId: 'c-source', payload: pages }] } },
  ],
});
