// Synthetic, anonymised survey fixtures (no real house data). Includes a v1 (document/2 `specs`) case to
// prove the part migration chain.
import type { ComponentTypePlugin, FixtureSet, Json, LoadedComponent } from '../../sdk';
import { partRefs } from '../../sdk';
import type { ReadingsPart } from './model';

export const SAMPLE: ReadingsPart = {
  evidence: 'blobs/demo/szkic-lazienki.jpg',
  readings: [
    { key: 'm1', label: 'Szerokość w świetle (na gotowo)', value_mm: 2650, status: 'measured', datum: 'finished', expression: '265cm', pin: [30, 40] },
    { key: 'm2', label: 'Ściana S3 do okna', value_mm: 2650, status: 'to_verify', expression: '75+100+90cm', pin: [55, 20] },
    { key: 'm3', label: 'Grubość tynku S2', value_mm: 12, status: 'assumed' },
  ],
};

const envelope = (plugin: ComponentTypePlugin, id: string, schemaOverride?: string): LoadedComponent['component'] => ({
  schema: 'myhouse.component/1', id, workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Inwentaryzacja',
  parts: partRefs(plugin).map(r => (schemaOverride ? { ...r, schema: schemaOverride } : r)), settings: {},
  connectors: [{ id: 'c-evidence', target: { port: 'evidence' }, source: { component: 'docs', port: 'files' }, policy: 'live' }],
  lifecycle: { created: { at: '2026-01-12T09:00:00Z', by: 'owner' }, modified: { at: '2026-01-12T09:00:00Z', by: 'owner' } },
});

const evidence = { files: [{ blob: 'blobs/demo/szkic-lazienki.jpg', name: 'szkic-lazienki.jpg', mime: 'image/jpeg', size: 210400, sha256: '2'.repeat(64) }] };

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [
    {
      name: 'three readings with photo pins', component: { component: envelope(plugin, 'spec-demo'), parts: { 'readings.yaml': SAMPLE as unknown as Json } },
      inputs: { evidence: [{ connectorId: 'c-evidence', payload: evidence }] },
      expected: { measurements: {
        readings: [
          { key: 'm1', label: 'Szerokość w świetle (na gotowo)', value_mm: 2650, status: 'measured', datum: 'finished', expression: '265cm', pin: [30, 40], evidence: 'blobs/demo/szkic-lazienki.jpg' },
          { key: 'm2', label: 'Ściana S3 do okna', value_mm: 2650, status: 'to_verify', datum: 'finished', expression: '75+100+90cm', pin: [55, 20], evidence: 'blobs/demo/szkic-lazienki.jpg' },
          { key: 'm3', label: 'Grubość tynku S2', value_mm: 12, status: 'assumed', datum: 'finished' },
        ],
        status: 'to_verify',
      } },
    },
    {
      name: 'legacy document/2 spec (part version 1)',
      component: {
        component: envelope(plugin, 'spec-legacy', 'readings.yaml/1'),
        parts: { 'readings.yaml': { id: 'spec-legacy', note: 'Szkic', measurements: [{ key: 'a', label: 'Długość', value: 1200, status: 'measured', expression: '120cm' }] } },
      },
      inputs: {},
      expected: { measurements: { readings: [{ key: 'a', label: 'Długość', value_mm: 1200, status: 'measured', datum: 'finished', expression: '120cm' }], status: 'measured' } },
    },
  ],
});
