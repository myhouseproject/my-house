// #857: exporting one workspace never carries the other workspaces of this browser, nor their files.
import { describe, expect, it } from 'vitest';
import { createRuntime } from './runtime';
import { fakeRegistry, FakeEngine } from './fakes';
import { MemoryStore } from '../store/versioned';
import { MemoryBlobStore } from '../store/browser';
import { MemoryDraftStore } from '../commands/drafts';
import { bundleWorkspaces, parseBundle } from '../store/bundle';
import { BLOB_MANIFEST } from '../store/layout';
import library from '../types/library';

describe('workspace export (#857)', () => {
  it('holds the exported workspace only, with only the files it uses', async () => {
    const registry = fakeRegistry();
    registry.register(library);
    let t = 0;
    const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry, engine: new FakeEngine(), drafts: new MemoryDraftStore(),
      clock: () => new Date(Date.UTC(2026, 1, 1, 0, 0, t++)).toISOString() });
    await rt.ready;
    const base = { prices: [], tags: [], status: 'project' };
    const add = async (wsName: string, file: string, bytes: number[]) => {
      const ws = await rt.createWorkspace({ name: wsName });
      if (rt.getSnapshot().current?.workspace.id !== ws) await rt.openWorkspace(ws);
      const lib = rt.createComponent({ type: 'myhouse.library', name: 'Catalog' });
      const f = await rt.stageFile(lib, new File([new Uint8Array(bytes)], file, { type: 'application/pdf' }));
      rt.dispatch({ type: 'library.putProduct', target: `${ws}/${lib}`, payload: { ...base, id: 'p', name: file, category: 'tile', assets: [{ kind: 'image', blob: f.path, name: file }] } });
      await rt.idle(); await rt.save();
      return { ws, blob: f.path };
    };
    const secret = await add('Private house', 'plan.pdf', [1, 2, 3]);
    const test = await add('Throwaway test', 'test.pdf', [4, 5, 6]);

    const b = parseBundle(await (await rt.exportBundle({ workspace: test.ws })).text());
    expect(bundleWorkspaces(b)).toEqual([test.ws]);
    expect(Object.keys(b.files).every(p => p.startsWith(`workspaces/${test.ws}/`) || p === BLOB_MANIFEST)).toBe(true);
    expect(Object.keys(b.blobs)).toEqual([test.blob]);
    expect(JSON.stringify(b)).not.toContain('Private house');
    expect(b.files[BLOB_MANIFEST]).not.toContain(secret.blob);

    // the whole-store export (internal backups and tests) still holds both
    const all = parseBundle(await (await rt.exportBundle()).text());
    expect(bundleWorkspaces(all).sort()).toEqual([secret.ws, test.ws].sort());
  });
});
