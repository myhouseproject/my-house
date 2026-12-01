// Synthetic, anonymised fixtures (owner decision 2026-12-01: no real house data in the repository).
import type { FixtureSet, LoadedComponent } from '../../sdk';
import { partRefs } from '../../sdk';
import type { FilesPart } from './model';

export const SAMPLE_FILES: FilesPart = {
  files: [
    { path: 'blobs/demo/rzut-parteru.pdf', name: 'rzut-parteru.pdf', mime: 'application/pdf', size: 482113, sha256: '1'.repeat(64), added: '2026-01-10', pages: [{ sizePt: [1190.6, 841.9], vector: true }, { sizePt: [841.9, 595.3], vector: true }] },
    { path: 'blobs/demo/szkic-lazienki.jpg', name: 'szkic-lazienki.jpg', mime: 'image/jpeg', size: 210400, sha256: '2'.repeat(64), added: '2026-01-11', note: 'Szkic wykonawcy z wymiarami' },
  ],
};

export function component(id: string, files: FilesPart, plugin: Parameters<typeof partRefs>[0]): LoadedComponent {
  return {
    component: {
      schema: 'myhouse.component/1', id, workspace: 'demo', type: { id: 'myhouse.documents', version: plugin.manifest.version }, name: 'Dokumentacja',
      parts: partRefs(plugin), settings: {}, connectors: [],
      lifecycle: { created: { at: '2026-01-10T10:00:00Z', by: 'owner' }, modified: { at: '2026-01-10T10:00:00Z', by: 'owner' } },
    },
    parts: { 'files.yaml': files as never },
  };
}

export const fixtures = (plugin: Parameters<typeof partRefs>[0]) => async (): Promise<FixtureSet> => ({
  cases: [
    { name: 'pdf + photo', component: component('docs', SAMPLE_FILES, plugin), inputs: {},
      expected: { pages: { pages: [
        { blob: 'blobs/demo/rzut-parteru.pdf', page: 1, sizePt: [1190.6, 841.9], vector: true },
        { blob: 'blobs/demo/rzut-parteru.pdf', page: 2, sizePt: [841.9, 595.3], vector: true },
      ] } } },
    { name: 'version stack and tags', component: component('docs-v', { files: [{ ...SAMPLE_FILES.files[0], path: 'blobs/demo/rzut-parteru-v3.pdf', sha256: '3'.repeat(64), added: '2026-03-01', tags: ['parter', 'rev C'], kind: 'drawing',
      history: [{ path: 'blobs/demo/rzut-parteru-v2.pdf', name: 'rzut-parteru.pdf', mime: 'application/pdf', size: 470000, sha256: '4'.repeat(64), added: '2026-02-01' }, { path: 'blobs/demo/rzut-parteru.pdf', name: 'rzut-parteru.pdf', mime: 'application/pdf', size: 482113, sha256: '1'.repeat(64), added: '2026-01-10' }] }] }, plugin), inputs: {} },
    { name: 'empty', component: component('docs-empty', { files: [] }, plugin), inputs: {}, expected: { files: { files: [] }, pages: { pages: [] } } },
  ],
});
