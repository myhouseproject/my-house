// #857: exporting a workspace hands over that workspace only (synthetic data).
import { describe, expect, it } from 'vitest';
import { createRuntime } from './runtime';
import { fakeRegistry } from './fakes';
import { MemoryStore } from '../store/versioned';
import { MemoryBlobStore } from '../store/browser';
import { MemoryDraftStore } from '../commands/drafts';
import { createEngine } from '../engine/engine';
import { bundleWorkspaces, parseBundle } from '../store/bundle';
import { workspaceBundle } from './transfer';

const SHA_A = 'a'.repeat(64), SHA_B = 'b'.repeat(64);

async function twoWorkspaces() {
  const store = new MemoryStore();
  const rt = createRuntime({ store, blobs: new MemoryBlobStore(), registry: fakeRegistry(), engine: createEngine({ purityCheck: false }), drafts: new MemoryDraftStore() });
  await rt.ready;
  const mk = async (name: string, sha: string) => {
    const ws = await rt.createWorkspace({ name });
    await rt.openWorkspace(ws);
    const c = rt.createComponent({ type: 'test.source', name: 'Plan' });
    rt.dispatch({ type: 'source.addNote', target: `${ws}/${c}`, payload: { text: `underlay blobs/${sha}` } });
    await rt.idle(); await rt.save(`${name}`);
    return ws;
  };
  const test = await mk('Live test', SHA_A);
  const house = await mk('Private house', SHA_B);
  // the files both workspaces refer to (a synthetic plan PDF each), committed like an upload
  const head = await store.head('main');
  await store.commit('main', head, { [`blobs/${SHA_A}`]: new TextEncoder().encode('%PDF-1.4 test'), [`blobs/${SHA_B}`]: new TextEncoder().encode('%PDF-1.4 house') }, 'files');
  return { rt, test, house };
}

describe('workspace export (#857)', () => {
  it('holds the exported workspace only: no other workspace, no file of another workspace', async () => {
    const { rt, test, house } = await twoWorkspaces();
    await rt.openWorkspace(test);
    const b = parseBundle(await (await rt.exportBundle({ workspace: test })).text());
    expect(bundleWorkspaces(b)).toEqual([test]);
    expect(Object.keys(b.files).every(p => p.startsWith(`workspaces/${test}/`) || p === `versions/${test}.yaml` || p === 'blobs/manifest.yaml')).toBe(true);
    expect(Object.keys(b.blobs)).toEqual([`blobs/${SHA_A}`]);
    expect(JSON.stringify(b)).not.toContain(house);
    expect(JSON.stringify(b)).not.toContain('Private house');
  });

  it('the full backup (Settings) still holds every workspace', async () => {
    const { rt, test, house } = await twoWorkspaces();
    const b = parseBundle(await (await rt.exportBundle()).text());
    expect(bundleWorkspaces(b)).toEqual([house, test].sort());
    expect(Object.keys(b.blobs).sort()).toEqual([`blobs/${SHA_A}`, `blobs/${SHA_B}`]);
  });

  it('importing one workspace of a backup adds only that one', async () => {
    const { rt, test, house } = await twoWorkspaces();
    const backup = new File([await (await rt.exportBundle()).text()], 'backup.myhouse.json');
    const store2 = new MemoryStore();
    const rt2 = createRuntime({ store: store2, blobs: new MemoryBlobStore(), registry: fakeRegistry(), engine: createEngine({ purityCheck: false }), drafts: new MemoryDraftStore() });
    await rt2.ready;
    const r = await rt2.importBundle(backup, { workspaces: [test] });
    expect(r.workspaces).toEqual([test]);
    expect(rt2.getSnapshot().workspaces.map(w => w.id)).toEqual([test]);
    expect(rt2.getSnapshot().current).toBeNull();                         // nothing opened on its own
    const files = await store2.list(await store2.head('main'), '');
    expect(files.some(p => p.includes(house) || p === `blobs/${SHA_B}`)).toBe(false);
  });

  it('workspaceBundle refuses a workspace that is not in the file', () => {
    expect(() => workspaceBundle({ format: 'myhouse.bundle/1', exportedAt: '', files: {}, blobs: {} }, ['nope'])).toThrow(/not in this file/);
  });
});
