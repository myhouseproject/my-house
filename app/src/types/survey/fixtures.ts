// Synthetic, anonymised survey fixtures (no real house data). Includes a v1 (document/2 `specs`) case to
// prove the part migration chain, and an invented bathroom 'R01' (2480 × 3950 mm) captured on a phone.
import type { ComponentTypePlugin, FixtureSet, Json, LoadedComponent } from '../../sdk';
import { partRefs } from '../../sdk';
import type { ReadingsPart } from './model';

export const SAMPLE: ReadingsPart = {
  evidence: 'blobs/demo/szkic-lazienki.jpg',
  readings: [
    { key: 'm1', label: 'Szerokość w świetle (na gotowo)', value_mm: 2650, status: 'measured', datum: 'finished', expression: '265cm', pin: [30, 40], method: 'tape', by: 'owner', at: '2026-01-12' },
    { key: 'm2', label: 'Ściana S3 do okna', value_mm: 2650, status: 'to_verify', expression: '75+100+90cm', pin: [55, 20] },
    { key: 'm3', label: 'Grubość tynku S2', value_mm: 12, status: 'assumed' },
  ],
};

/** Invented room R01 as recorded by phone Capture (with a diagonal that does not close: 18 mm). */
export const R01: ReadingsPart = {
  note: 'Pomiary syntetyczne do testów.',
  readings: [
    { key: 'm1', label: 'R01 S1 na gotowo', value_mm: 2480, status: 'measured', datum: 'finished', expression: '70+100+78cm', method: 'laser', by: 'owner', at: '2026-02-01T10:00:00Z', room: 'R01', target: { element: 'R01.S1', quantity: 'length' } },
    { key: 'm2', label: 'R01 S2 na gotowo', value_mm: 3950, status: 'measured', datum: 'finished', expression: '395cm', method: 'laser', by: 'owner', at: '2026-02-01T10:01:00Z', room: 'R01', target: { element: 'R01.S2', quantity: 'length' } },
    { key: 'm3', label: 'R01 S4 na gotowo', value_mm: 3950, status: 'measured', datum: 'finished', expression: '395cm', method: 'laser', by: 'owner', at: '2026-02-01T10:02:00Z', room: 'R01', target: { element: 'R01.S4', quantity: 'length' } },
    { key: 'm4', label: 'D1 od narożnika N1', value_mm: 700, status: 'measured', datum: 'finished', expression: '700', method: 'tape', by: 'owner', at: '2026-02-01T10:03:00Z', room: 'R01', target: { element: 'D1', quantity: 'offset', from: 'R01.N1' } },
    { key: 'm5', label: 'Ścianka P2 rdzeń', value_mm: 120, status: 'measured', datum: 'core', expression: '120', method: 'tape', by: 'owner', at: '2026-02-01T10:04:00Z', room: 'R01', target: { element: 'P2', quantity: 'thickness' } },
    { key: 'm6', label: 'R01 przekątna N1–N3', value_mm: 4682, status: 'measured', datum: 'finished', method: 'laser', by: 'owner', at: '2026-02-01T10:05:00Z', room: 'R01', target: { element: 'R01', quantity: 'diagonal', from: 'R01.N1', to: 'R01.N3' } },
  ],
};

const envelope = (plugin: ComponentTypePlugin, id: string, name = 'Inwentaryzacja', schemaOverride?: string): LoadedComponent['component'] => ({
  schema: 'myhouse.component/1', id, workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name,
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
        spec: { id: 'spec-demo', evidence: 'blobs/demo/szkic-lazienki.jpg' },
        readings: [
          { key: 'm1', label: 'Szerokość w świetle (na gotowo)', value_mm: 2650, status: 'measured', datum: 'finished', expression: '265cm', pin: [30, 40], evidence: 'blobs/demo/szkic-lazienki.jpg', method: 'tape', by: 'owner', at: '2026-01-12' },
          { key: 'm2', label: 'Ściana S3 do okna', value_mm: 2650, status: 'to_verify', datum: 'finished', expression: '75+100+90cm', pin: [55, 20], evidence: 'blobs/demo/szkic-lazienki.jpg' },
          { key: 'm3', label: 'Grubość tynku S2', value_mm: 12, status: 'assumed', datum: 'finished' },
        ],
        status: 'to_verify',
      } },
    },
    {
      name: 'legacy document/2 spec (part version 1)',
      component: {
        component: envelope(plugin, 'spec-legacy', 'Inwentaryzacja', 'readings.yaml/1'),
        parts: { 'readings.yaml': { id: 'spec-legacy', note: 'Szkic', measurements: [{ key: 'a', label: 'Długość', value: 1200, status: 'measured', expression: '120cm' }] } },
      },
      inputs: {},
      expected: { measurements: { spec: { id: 'spec-legacy', note: 'Szkic' }, readings: [{ key: 'a', label: 'Długość', value_mm: 1200, status: 'measured', datum: 'finished', expression: '120cm' }], status: 'measured' } },
    },
    {
      name: 'phone capture of room R01', component: { component: envelope(plugin, 'spec-r01', 'Pomiary R01'), parts: { 'readings.yaml': R01 as unknown as Json } },
      inputs: {},
    },
  ],
});
