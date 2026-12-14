// LIB-SRC-007: the full workspace export (.myhouse.json) leaves out files whose licence forbids sharing.
import { describe, expect, it } from 'vitest';
import { createRuntime } from './runtime';
import { fakeRegistry, FakeEngine } from './fakes';
import { MemoryStore } from '../store/versioned';
import { MemoryBlobStore } from '../store/browser';
import { MemoryDraftStore } from '../commands/drafts';
import { parseBundle } from '../store/bundle';
import { BLOB_MANIFEST } from '../store/layout';
import library from '../types/library';
import { LICENCES } from '../types/library/sources/licence';

describe('full workspace export and licences', () => {
  it('a BIM portal file is not in the workspace export; your own files are', async () => {
    const registry = fakeRegistry();
    registry.register(library);
    let t = 0;
    const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry, engine: new FakeEngine(), drafts: new MemoryDraftStore(),
      clock: () => new Date(Date.UTC(2026, 1, 1, 0, 0, t++)).toISOString() });
    await rt.ready;
    await rt.createWorkspace({ name: 'Export test' });
    const lib = rt.createComponent({ type: 'myhouse.library', name: 'Catalog' });
    const bim = await rt.stageFile(lib, new File([new Uint8Array([1, 2, 3])], 'chair.ifc', { type: 'application/octet-stream' }));
    const mine = await rt.stageFile(lib, new File([new Uint8Array([4, 5, 6])], 'tile.jpg', { type: 'image/jpeg' }));
    const base = { prices: [], tags: [], status: 'project' };
    rt.dispatch({ type: 'library.putProduct', target: `export-test/${lib}`, payload: { ...base, id: 'bim-chair', name: 'BIM chair', category: 'furniture',
      assets: [{ kind: 'model', blob: bim.path, name: 'chair.ifc' }], source: { kind: 'external', channel: 'bim', licence: LICENCES.bim } } });
    rt.dispatch({ type: 'library.putProduct', target: `export-test/${lib}`, payload: { ...base, id: 'my-tile', name: 'My tile', category: 'tile',
      assets: [{ kind: 'image', blob: mine.path, name: 'tile.jpg' }] } });
    await rt.idle();
    await rt.save();

    const b = parseBundle(await (await rt.exportBundle()).text());
    expect(Object.keys(b.blobs)).toContain(mine.path);
    expect(Object.keys(b.blobs)).not.toContain(bim.path);
    expect(b.files[BLOB_MANIFEST]).not.toContain(bim.path);
    const libFile = Object.entries(b.files).find(([p]) => p.endsWith(`/${lib}/library.yaml`))![1];
    expect(libFile).toContain('bim-chair');          // the product (facts, link) stays
    expect(libFile).not.toContain(bim.path);         // its file does not
    expect(libFile).toContain(mine.path);

    // the workspace ZIP leaves the project too: same rule
    const { readZip, entryText } = await import('../store/zip');
    const zip = readZip(new Uint8Array(await (await rt.exportWorkspaceZip!()).arrayBuffer()));
    const paths = zip.map(e => e.path);
    expect(paths).toContain(mine.path);
    expect(paths).not.toContain(bim.path);
    expect(entryText(zip.find(e => e.path.endsWith(`/${lib}/library.yaml`))!)).not.toContain(bim.path);
  });
});
