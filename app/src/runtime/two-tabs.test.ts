// #910 (#939): two tabs share one browser storage. Each tab keeps its own draft, so another tab's edit or save never
// drops this tab's unsaved change; a reload shows the conflict to resolve (synthetic data).
import { describe, expect, it } from 'vitest';
import { createRuntime, type RuntimeDeps } from './runtime';
import { fakeRegistry } from './fakes';
import { MemoryStore } from '../store/versioned';
import { MemoryBlobStore } from '../store/browser';
import { MemoryDraftStore, TabDraftStore } from '../commands/drafts';
import { createEngine } from '../engine/engine';

const shared = () => ({ store: new MemoryStore(), idb: new MemoryDraftStore(), open: new Set<string>() });
type Shared = ReturnType<typeof shared>;
const tab = (s: Shared, id: string) => { s.open.add(id); return new TabDraftStore(s.idb, id, async t => s.open.has(t)); };
const deps = (s: Shared, id: string): RuntimeDeps => ({ store: s.store, blobs: new MemoryBlobStore(), registry: fakeRegistry(), engine: createEngine({ purityCheck: false }), drafts: tab(s, id) });

async function open(s: Shared, id: string, ws: string) { const rt = createRuntime(deps(s, id)); await rt.ready; await rt.openWorkspace(ws); await rt.idle(); return rt; }

describe('two tabs on one workspace (#910, #939)', () => {
  it('a second tab does not see, overwrite or clear the first tab\'s unsaved change; the reload shows the conflict', async () => {
    const s = shared();
    const t1 = createRuntime(deps(s, 'tab1')); await t1.ready;
    const ws = await t1.createWorkspace({ name: 'Two tabs' });
    await t1.openWorkspace(ws);
    const a = t1.createComponent({ type: 'test.source', name: 'Plan' });
    await t1.idle(); await t1.save('created');
    t1.dispatch({ type: 'source.setValue', target: `${ws}/${a}`, payload: { key: 'x', value: 2 } }); await t1.idle();   // tab 1: unsaved
    expect(t1.getSnapshot().dirty).toBe(true);

    const t2 = await open(s, 'tab2', ws);
    expect(t2.getSnapshot().dirty).toBe(false);                     // tab 1's change is not tab 2's
    t2.dispatch({ type: 'source.setValue', target: `${ws}/${a}`, payload: { key: 'x', value: 1 } }); await t2.idle();
    await t2.save('theirs'); await t2.idle();

    // tab 1 reloads (same tab id): its change is still there, waiting to be reconciled – never "Saved"
    const again = await open(s, 'tab1', ws);
    expect(again.getSnapshot().dirty).toBe(true);
    expect(again.conflicts().length).toBe(1);
  });

  it('a draft of a closed tab (or one written before tabs) is taken over by the next tab; an open tab\'s is not', async () => {
    const s = shared();
    const t1 = createRuntime(deps(s, 'tab1')); await t1.ready;
    const ws = await t1.createWorkspace({ name: 'Crash' });
    await t1.openWorkspace(ws);
    const a = t1.createComponent({ type: 'test.source', name: 'Plan' });
    await t1.idle(); await t1.save('created');
    t1.dispatch({ type: 'source.setValue', target: `${ws}/${a}`, payload: { key: 'x', value: 5 } }); await t1.idle();
    expect((await open(s, 'tab2', ws)).getSnapshot().dirty).toBe(false);   // tab 1 is open: its draft stays its own
    s.open.delete('tab1');                                                // tab 1 closed without saving
    const t3 = await open(s, 'tab3', ws);
    expect(t3.getSnapshot().dirty).toBe(true);
    expect((await s.idb.list()).map(d => d.branch)).toEqual(['main#tab3']);
    // a draft stored before drafts were per tab
    const legacy = (await s.idb.list())[0];
    await s.idb.clear(ws, 'main#tab3'); await s.idb.save({ ...legacy, branch: 'main' });
    expect((await open(s, 'tab4', ws)).getSnapshot().dirty).toBe(true);
  });
});

describe('"Don\'t save" while another tab saved (#925)', () => {
  it('putting the tab back to its saved version is not a failed save: it follows the newer version, clean', async () => {
    const s = shared();
    const t1 = createRuntime(deps(s, 'tab1')); await t1.ready;
    const ws = await t1.createWorkspace({ name: 'Discard' });
    await t1.openWorkspace(ws);
    const a = t1.createComponent({ type: 'test.source', name: 'Plan' });
    await t1.idle(); await t1.save('created');
    t1.dispatch({ type: 'source.setValue', target: `${ws}/${a}`, payload: { key: 'x', value: 2 } }); await t1.idle();
    const t2 = await open(s, 'tab2', ws);
    t2.dispatch({ type: 'source.setValue', target: `${ws}/${a}`, payload: { key: 'x', value: 1 } }); await t2.idle();
    await t2.save('theirs'); await t2.idle();
    // tab 1: Don't save (the session is undone), then the clean-up save the shell runs
    t1.undo(); await t1.idle();
    await expect(t1.save(undefined, { auto: true })).resolves.toBeTruthy();
    await t1.idle();
    expect(t1.getSnapshot().dirty).toBe(false);
    expect(JSON.stringify(t1.component(a)?.parts)).toBe(JSON.stringify(t2.component(a)?.parts));   // tab 2's version
    // a real unsaved change on top of a newer version still refuses (never overwrites the other tab)
    t1.dispatch({ type: 'source.setValue', target: `${ws}/${a}`, payload: { key: 'x', value: 3 } }); await t1.idle();
    const t3 = await open(s, 'tab3', ws);
    t3.dispatch({ type: 'source.setValue', target: `${ws}/${a}`, payload: { key: 'x', value: 4 } }); await t3.idle(); await t3.save('third');
    await expect(t1.save('mine')).rejects.toThrow(/changed elsewhere/);
  });
});
