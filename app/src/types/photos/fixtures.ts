// Synthetic photos and a synthetic two-room plan (no real house data).
import type { ComponentTypePlugin, FixtureSet, Json, LoadedComponent } from '../../sdk';
import { partRefs } from '../../sdk';
import type { LevelGeom, PhotosPart } from './model';

const rect = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
export const PLAN: LevelGeom & { status: 'project'; openings: never[] } = {
  level: { id: 'L0', name: 'Parter' },
  walls: [
    { urn: 'demo/plan-l0#W1', footprint: rect(-240, -240, 8240, 0) }, { urn: 'demo/plan-l0#W2', footprint: rect(8000, 0, 8240, 5000) },
    { urn: 'demo/plan-l0#W3', footprint: rect(-240, 5000, 8240, 5240) }, { urn: 'demo/plan-l0#W4', footprint: rect(-240, 0, 0, 5000) },
    { urn: 'demo/plan-l0#W5', footprint: rect(4880, 0, 5000, 5000) },
  ].map(w => ({ ...w, kind: 'wall_core', thickness_mm: 240, z_bottom_mm: 0, z_top_mm: 2700, status: 'project' })) as never,
  rooms: [{ urn: 'demo/plan-l0#R01', polygon: rect(0, 0, 4880, 5000), status: 'project' }, { urn: 'demo/plan-l0#R02', polygon: rect(5000, 0, 8000, 5000), status: 'project' }] as never,
  openings: [],
  status: 'project',
};

export const SAMPLE: PhotosPart = {
  photos: [
    { id: 'f1', path: 'blobs/demo/zdjecie-1.jpg', name: 'IMG_0001.jpg', mime: 'image/jpeg', size: 182000, sha256: '5'.repeat(64), takenAt: '2026-02-10T09:15:00', orientation: 6, width: 4032, height: 3024,
      caption: 'Ściana z oknem przed tynkowaniem', kind: 'photo', tags: ['stan surowy'], level: 'L0', pin: [1200, 4000], heading_deg: 90, elements: ['demo/plan-l0#R01'],
      annotations: [{ id: 'a1', kind: 'measure', a: [0.1, 0.6], b: [0.9, 0.6], value_mm: 4880, status: 'measured' }, { id: 'a2', kind: 'arrow', a: [0.5, 0.2], b: [0.6, 0.4], text: 'pęknięcie' }] },
    { id: 'f2', path: 'blobs/demo/szkic.png', name: 'szkic.png', mime: 'image/png', size: 52000, sha256: '6'.repeat(64), takenAt: '2026-02-11T10:00:00', kind: 'scan', tags: [], elements: [], annotations: [] },
  ],
};

export function photosComponent(plugin: ComponentTypePlugin, id: string, part: PhotosPart, withPlan = true): LoadedComponent {
  return {
    component: {
      schema: 'myhouse.component/1', id, workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Zdjęcia z budowy',
      parts: partRefs(plugin), settings: {},
      connectors: withPlan ? [{ id: 'c-plan', target: { port: 'plan' }, source: { component: 'plan-l0', port: 'level' }, policy: 'live' }] : [],
      lifecycle: { created: { at: '2026-02-10T10:00:00Z', by: 'owner' }, modified: { at: '2026-02-10T10:00:00Z', by: 'owner' } },
    },
    parts: { 'photos.yaml': part as unknown as Json },
  };
}

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [
    { name: 'pinned photo with annotations and a scan', component: photosComponent(plugin, 'photos', SAMPLE), inputs: { plan: [{ connectorId: 'c-plan', payload: PLAN }] } },
    { name: 'empty gallery', component: photosComponent(plugin, 'photos-empty', { photos: [] }, false), inputs: {}, expected: { photos: { files: [] }, pins: { photos: [] } } },
  ],
});
