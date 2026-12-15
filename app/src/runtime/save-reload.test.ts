// #910 / #911 / #912: a reload after a failed or half-finished save keeps every change, applied once (synthetic data).
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createRuntime, type RuntimeDeps } from './runtime';
import { fakeRegistry } from './fakes';
import { MemoryStore } from '../store/versioned';
import { BrowserStore, MemoryBlobStore } from '../store/browser';
import { IdbDraftStore, MemoryDraftStore } from '../commands/drafts';
import { openDb, withDb, StorageUnavailableError } from '../store/idb';
import { createEngine } from '../engine/engine';

const deps = (store: MemoryStore | BrowserStore, drafts: MemoryDraftStore | IdbDraftStore): RuntimeDeps => ({ store, blobs: new MemoryBlobStore(), registry: fakeRegistry(), engine: createEngine({ purityCheck: false }), drafts });
const notes = (rt: ReturnType<typeof createRuntime>, id: string) => (rt.component(id)?.parts['notes.yaml'] as { notes?: string[] } | undefined)?.notes ?? [];

async function start(store = new MemoryStore(), drafts = new MemoryDraftStore()) {
  const rt = createRuntime(deps(store, drafts)); await rt.ready;
  const ws = await rt.createWorkspace({ name: 'Reload' });
  await rt.openWorkspace(ws);
  const a = rt.createComponent({ type: 'test.source', name: 'Plan' });
  await rt.idle(); await rt.save('created');
  const note = async (text: string) => { rt.dispatch({ type: 'source.addNote', target: `${ws}/${a}`, payload: { text } }); await rt.idle(); };
  const reload = async () => { const again = createRuntime(deps(store, drafts)); await again.ready; await again.openWorkspace(ws); await again.idle(); return again; };
  return { store, drafts, rt, ws, a, note, reload };
}

describe('reload after a failed save (#910)', () => {
  it('a save that fails keeps every change: the reload shows them, unsaved, never "Saved"', async () => {
    const { store, rt, a, note, reload } = await start();
    await note('window W1'); await note('window W2');
    const commit = store.commit.bind(store);
    store.commit = async () => { throw new Error('disk full'); };
    await expect(rt.save('fails')).rejects.toThrow('disk full');
    store.commit = commit;
    const again = await reload();
    expect(notes(again, a)).toEqual(['window W1', 'window W2']);
    expect(again.getSnapshot().dirty).toBe(true);
    await again.save('now'); await again.idle();
    expect(again.getSnapshot().dirty).toBe(false);
    expect(notes(await reload(), a)).toEqual(['window W1', 'window W2']);
  });

  it('changes waiting to be reconciled survive a Save and keep the item unsaved', async () => {
    const { store, drafts, rt, ws, a, reload } = await start();
    rt.dispatch({ type: 'source.setValue', target: `${ws}/${a}`, payload: { key: 'x', value: 2 } }); await rt.idle();   // mine, unsaved
    // another tab changes the same item and saves
    const other = createRuntime(deps(store, new MemoryDraftStore())); await other.ready; await other.openWorkspace(ws);
    other.dispatch({ type: 'source.setValue', target: `${ws}/${a}`, payload: { key: 'x', value: 1 } }); await other.idle(); await other.save('theirs');
    // this tab reloads: its change touches the changed item → waits to be reconciled
    const again = await reload();
    const waiting = again.conflicts().length;
    expect(waiting).toBe(1);
    expect(again.getSnapshot().dirty).toBe(true);
    await again.save('other edit');
    expect(again.conflicts().length).toBe(waiting);
    expect(again.getSnapshot().dirty).toBe(true);
    expect((await drafts.load(ws, 'main'))?.conflicted?.length).toBe(waiting);
  });
});

describe('rebase applies each change once (#912)', () => {
  it('a draft that still lists saved changes (the tab closed right after the commit) does not apply them twice', async () => {
    const { drafts, rt, ws, a, note, reload } = await start();
    await note('move W3 +1000');
    const stale = (await drafts.load(ws, 'main'))!;          // the draft as it was before the save
    await rt.save('move'); await rt.idle();
    await note('door D1');                                    // a later, unsaved change
    const later = (await drafts.load(ws, 'main'))!;
    // the draft was never updated after the save: old base, the saved change and the unsaved one
    await drafts.save({ ...stale, changesets: [...stale.changesets, ...later.changesets] });
    const again = await reload();
    expect(notes(again, a)).toEqual(['move W3 +1000', 'door D1']);
    expect(again.conflicts()).toEqual([]);
    expect(again.getSnapshot().dirty).toBe(true);
  });

  it('a draft that is entirely saved is dropped: clean, nothing applied again', async () => {
    const { drafts, rt, ws, a, note, reload } = await start();
    await note('move W3 +1000');
    const stale = (await drafts.load(ws, 'main'))!;
    await rt.save('move'); await rt.idle();
    await drafts.save(stale);
    const again = await reload();
    expect(notes(again, a)).toEqual(['move W3 +1000']);
    expect(again.getSnapshot().dirty).toBe(false);
  });
});

describe('a closed IndexedDB connection (#911)', () => {
  it('the store and the drafts reopen it and the next save succeeds', async () => {
    const dbName = `t911-${Math.random()}`;
    const store = new BrowserStore({ dbName }), drafts = new IdbDraftStore({ dbName });
    const { rt, a, note, reload } = await start(store as never, drafts as never);
    (await openDb(dbName)).close();                           // the browser closes the connection behind the app's back
    await note('after close');
    await expect(rt.save('saved')).resolves.toBeTruthy();
    expect(notes(await reload(), a)).toEqual(['after close']);
  });

  it('when reopening does not help, the error is plain language', async () => {
    const closing = Object.assign(new Error("Failed to execute 'transaction' on 'IDBDatabase': The database connection is closing."), { name: 'InvalidStateError' });
    const fakeDb = {} as IDBDatabase;
    const e = await withDb(async () => fakeDb, async () => { throw closing; }).catch(x => x);
    expect(e).toBeInstanceOf(StorageUnavailableError);
    expect((e as Error).message).toMatch(/^The browser storage on this device was not available/);
    expect((e as Error).message).not.toMatch(/IDBDatabase/);
  });
});
