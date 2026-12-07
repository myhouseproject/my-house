// Per-part undo / redo (partUndo.ts) through the runtime: interleaved edits, multi-part changesets, conflicts,
// redo, grouped nudges and the draft / autosave round-trip. Synthetic data only.
import { describe, expect, it } from 'vitest';
import { createRuntime, type RuntimeDeps } from './runtime';
import { fakeRegistry, FakeEngine } from './fakes';
import { MemoryStore } from '../store/versioned';
import { MemoryBlobStore } from '../store/browser';
import { MemoryDraftStore } from '../commands/drafts';

let t = 0;
function deps(over: Partial<RuntimeDeps> = {}): RuntimeDeps {
  return { store: new MemoryStore(), blobs: new MemoryBlobStore(), registry: fakeRegistry(), engine: new FakeEngine(), drafts: new MemoryDraftStore(),
    clock: () => new Date(Date.UTC(2026, 1, 1, 0, 0, t++)).toISOString(), ...over };
}
async function two(over: Partial<RuntimeDeps> = {}) {
  const d = deps(over), rt = createRuntime(d);
  await rt.ready;
  await rt.createWorkspace({ name: 'Test house' });
  const a = rt.createComponent({ type: 'test.source', name: 'Plan' });
  const b = rt.createComponent({ type: 'test.source', name: 'Roof' });
  const set = (id: string, value: number, key = 'x', opts?: { group?: string }) => rt.dispatch({ type: 'source.setValue', target: `test-house/${id}`, payload: { key, value } }, opts);
  const val = (id: string, key = 'x') => (rt.component(id)?.parts['values.yaml'] as { values: Record<string, number> } | undefined)?.values[key];
  return { d, rt, a, b, set, val };
}

describe('per-part undo', () => {
  it('A, B, A: the part undoes its own latest change even when another part changed since; redo restores it', async () => {
    const { rt, a, b, set, val } = await two();
    set(a, 1); set(b, 10); set(a, 2); set(b, 20);
    expect(rt.canUndo({ part: a })).toMatchObject({ ok: true });
    expect(rt.undoStep({ part: a }).ok).toBe(true);
    expect(val(a)).toBe(1); expect(val(b)).toBe(20);
    expect(rt.undoStep({ part: a }).ok).toBe(true);
    expect(val(a)).toBeUndefined(); expect(val(b)).toBe(20);
    // the real order stays: the remaining undo list is B's changes after the two creations
    expect(rt.getSnapshot().undo.map(c => c.label)).toHaveLength(4);
    expect(rt.redoStep({ part: a }).ok).toBe(true); expect(val(a)).toBe(1);
    expect(rt.redoStep({ part: a }).ok).toBe(true); expect(val(a)).toBe(2);
    expect(rt.canRedo({ part: a })).toMatchObject({ ok: false, code: 'empty' });
    expect(val(b)).toBe(20);
    // project-wide undo still takes the newest change (now the redone A edit)
    rt.undo(); expect(val(a)).toBe(1); expect(val(b)).toBe(20);
  });

  it('a new own edit clears only that part\'s redo', async () => {
    const { rt, a, b, set, val } = await two();
    set(a, 1); set(b, 10);
    rt.undoStep({ part: a }); rt.undoStep({ part: b });
    expect(rt.getSnapshot().redo).toHaveLength(2);
    set(b, 11);
    expect(rt.canRedo({ part: b }).ok).toBe(false);
    expect(rt.canRedo({ part: a }).ok).toBe(true);
    rt.redoStep({ part: a }); expect(val(a)).toBe(1); expect(val(b)).toBe(11);
  });

  it('multi-part changesets are a unit and are blocked while a part they touched has later changes', async () => {
    const { rt, a, b, set, val } = await two();
    set(a, 1);
    const both = rt.transact('Both', [
      { type: 'source.setValue', target: `test-house/${a}`, payload: { key: 'x', value: 2 } },
      { type: 'source.setValue', target: `test-house/${b}`, payload: { key: 'x', value: 2 } },
    ]);
    set(b, 3);
    // A's latest own change is the shared one; B changed after it → blocked, with what to undo first
    const c = rt.canUndo({ part: a });
    expect(c).toMatchObject({ ok: false, code: 'blocked', changeset: { id: both }, blockedBy: { part: b } });
    expect(c.blockedBy!.changeset.label).toMatch(/x|3|Plan|Roof|setValue/i);
    expect(rt.undoStep({ part: a }).ok).toBe(false);
    expect(val(a)).toBe(2);                                  // refused: nothing changed
    rt.undoStep({ part: b }); expect(val(b)).toBe(2);
    expect(rt.undoStep({ part: a }).ok).toBe(true);           // now undone everywhere it touched
    expect(val(a)).toBe(1); expect(val(b)).toBeUndefined();
    // redo of the unit from B: symmetric
    expect(rt.canRedo({ part: b })).toMatchObject({ ok: true, changeset: { id: both } });
    rt.redoStep({ part: b }); expect(val(a)).toBe(2); expect(val(b)).toBe(2);
  });

  it('redo is blocked while a more recently undone change shares a part', async () => {
    const { rt, a, b, set } = await two();
    set(b, 1);
    rt.transact('Both', [
      { type: 'source.setValue', target: `test-house/${a}`, payload: { key: 'x', value: 2 } },
      { type: 'source.setValue', target: `test-house/${b}`, payload: { key: 'x', value: 2 } },
    ]);
    rt.undoStep({ part: a });      // the shared one
    rt.undoStep({ part: b });      // B's earlier own change
    const r = rt.canRedo({ part: a });
    expect(r).toMatchObject({ ok: false, code: 'blocked', blockedBy: { part: b } });
  });

  it('refuses when a later change depends on the result (validation by replay), and leaves the state untouched', async () => {
    const { rt, b } = await two();
    const sink = rt.createComponent({ type: 'test.sink', name: 'Sum' });
    const src = rt.createComponent({ type: 'test.source', name: 'Survey' });
    const created = rt.getSnapshot().undo.at(-1)!.id;
    rt.connect({ target: { component: sink, port: 'values' }, source: { component: src, port: 'values' }, policy: 'review' });   // changes Sum only
    rt.dispatch({ type: 'source.setValue', target: `test-house/${b}`, payload: { key: 'x', value: 1 } });
    // the part rule allows it (the connection changed Sum, not Survey), the replay does not: the connection needs Survey
    expect(rt.canUndo({ changeset: created }).ok).toBe(true);
    const before = rt.getSnapshot().current;
    const r = rt.undoStep({ changeset: created });
    expect(r).toMatchObject({ ok: false, code: 'invalid', blockedBy: { part: sink } });
    expect(rt.getSnapshot().current).toBe(before);
    expect(rt.component(src)).toBeTruthy();
  });

  it('grouped nudges stay one step per part, also with other parts edited in between', async () => {
    const { rt, a, b, set, val } = await two();
    set(a, 0);
    for (const v of [1, 2, 3]) set(a, v, 'x', { group: 'nudge' });
    set(b, 9);
    rt.undoStep({ part: a });
    expect(val(a)).toBe(0); expect(val(b)).toBe(9);
    rt.redoStep({ part: a }); expect(val(a)).toBe(3);
  });

  it('routed edits (meta.origin) are the editor part\'s own and survive the draft', async () => {
    const { rt, d, a, b, set, val } = await two();
    const bath = rt.createComponent({ type: 'test.source', name: 'Bathroom' });
    rt.withOrigin(bath, () => set(a, 7));
    set(b, 1);
    expect(rt.canUndo({ part: bath })).toMatchObject({ ok: true });
    const id = rt.canUndo({ part: bath }).changeset!.id;
    expect(rt.ownsChangeset(id, bath)).toBe(true);
    expect(rt.changesetParts(id)).toEqual([a]);
    await rt.idle();
    const rt2 = createRuntime({ ...d, engine: new FakeEngine() });
    await rt2.ready; await rt2.openWorkspace('test-house');
    expect(rt2.canUndo({ part: bath }).changeset?.id).toBe(id);
    rt2.undoStep({ part: bath });
    expect((rt2.component(a)!.parts['values.yaml'] as { values: Record<string, number> }).values.x).toBeUndefined();
    expect(val(a)).toBe(7);
  });

  it('persistence: out-of-order undo of unsaved and of saved (autosaved) changes replays the same state on reopen', async () => {
    const { rt, d, a, b, set } = await two();
    set(a, 1); set(b, 10);
    await rt.save(undefined, { auto: true });
    set(a, 2); set(b, 20); set(b, 30);
    rt.undoStep({ part: a });          // unsaved A change, B changes after it
    rt.undoStep({ part: a });          // saved A change (x=1): undo past a saved version, out of order
    await rt.idle();
    const want = rt.getSnapshot().current!;
    const parts = (s: typeof want) => Object.fromEntries(Object.entries(s.components).map(([k, c]) => [k, c.parts]));
    const rt2 = createRuntime({ ...d, engine: new FakeEngine() });
    await rt2.ready; await rt2.openWorkspace('test-house');
    expect(rt2.getSnapshot().error).toBeNull();
    expect(parts(rt2.getSnapshot().current!)).toEqual(parts(want));
    // and after an autosave the saved version is exactly that state
    await rt.save(undefined, { auto: true });
    const rt3 = createRuntime({ ...d, engine: new FakeEngine(), drafts: new MemoryDraftStore() });
    await rt3.ready; await rt3.openWorkspace('test-house');
    expect(parts(rt3.getSnapshot().current!)).toEqual(parts(want));
  });

  it('save race: an out-of-order undo + a new edit while a commit is in flight are kept in the draft (no data loss)', async () => {
    const { rt, d, a, b, set } = await two();
    set(a, 1); set(b, 10);
    let release!: () => void, entered!: () => void;
    const gate = new Promise<void>(r => { release = r; }), inCommit = new Promise<void>(r => { entered = r; });
    const store = d.store as MemoryStore, commit = store.commit.bind(store);
    store.commit = (async (...args: Parameters<MemoryStore['commit']>) => { entered(); await gate; return commit(...args); }) as MemoryStore['commit'];
    const saving = rt.save(undefined, { auto: true });
    await inCommit;
    expect(rt.undoStep({ part: a }).ok).toBe(true);    // removes a committed entry from the middle
    set(b, 11);                                          // same undo length as at the snapshot
    release(); await saving; await rt.idle();
    store.commit = commit;
    const rt2 = createRuntime({ ...d, engine: new FakeEngine() });
    await rt2.ready; await rt2.openWorkspace('test-house');
    const v = (id: string) => (rt2.component(id)?.parts['values.yaml'] as { values: Record<string, number> }).values.x;
    expect(v(a)).toBeUndefined();
    expect(v(b)).toBe(11);
    // and the next autosave writes exactly that state
    await rt.save(undefined, { auto: true });
    const rt3 = createRuntime({ ...d, engine: new FakeEngine(), drafts: new MemoryDraftStore() });
    await rt3.ready; await rt3.openWorkspace('test-house');
    expect((rt3.component(a)?.parts['values.yaml'] as { values: Record<string, number> }).values.x).toBeUndefined();
    expect((rt3.component(b)?.parts['values.yaml'] as { values: Record<string, number> }).values.x).toBe(11);
  });

  it('project-wide undo/redo keep the old behaviour (newest first)', async () => {
    const { rt, a, b, set, val } = await two();
    set(a, 1); set(b, 2);
    rt.undo(); expect(val(b)).toBeUndefined(); expect(val(a)).toBe(1);
    rt.undo(); expect(val(a)).toBeUndefined();
    rt.redo(); rt.redo(); expect(val(a)).toBe(1); expect(val(b)).toBe(2);
    // undo of one changeset by id (History, "Undo this change everywhere") follows the same rules
    const first = rt.getSnapshot().undo.find(c => c.commands.some(x => x.target.endsWith(`/${a}`) && x.type === 'source.setValue'))!;
    expect(rt.undoStep({ changeset: first.id }).ok).toBe(true);
    expect(val(a)).toBeUndefined(); expect(val(b)).toBe(2);
  });
});
