// #843: Save must not report a false "changed elsewhere" (synthetic data).
import { describe, expect, it } from 'vitest';
import { createRuntime, upstreamConflict, type RuntimeDeps } from './runtime';
import type { Changeset, ProjectState } from '../core/model';
import { fakeRegistry } from './fakes';
import { MemoryStore } from '../store/versioned';
import { MemoryBlobStore } from '../store/browser';
import { MemoryDraftStore } from '../commands/drafts';
import { createEngine } from '../engine/engine';

let t = 0;
const deps = (store: MemoryStore, drafts = new MemoryDraftStore()): RuntimeDeps => ({ store, blobs: new MemoryBlobStore(), registry: fakeRegistry(), engine: createEngine({ purityCheck: false }), drafts,
  clock: () => new Date(Date.UTC(2026, 1, 1, 0, 0, t++)).toISOString() });
const ELSEWHERE = /changed elsewhere/;

async function setup() {
  const store = new MemoryStore();
  const rt = createRuntime(deps(store));
  await rt.ready;
  const ws = await rt.createWorkspace({ name: 'Live test' });
  await rt.openWorkspace(ws);
  const a = rt.createComponent({ type: 'test.source', name: 'Floor plan' });
  rt.dispatch({ type: 'source.setValue', target: `${ws}/${a}`, payload: { key: 'price', value: 1 } });
  await rt.idle(); await rt.save('first');
  /** another tab writes to the same store (a workspace of its own) – the branch moves, this workspace does not */
  const otherTab = async () => { const rt2 = createRuntime(deps(store)); await rt2.ready; await rt2.createWorkspace({ name: 'Other tab' }); };
  return { store, rt, ws, a, otherTab };
}

describe('save after sidebar actions (#843)', () => {
  it('Duplicate and Rename with unsaved edits, then Save, after the branch moved: saved, no conflict', async () => {
    const { rt, ws, a, otherTab } = await setup();
    rt.dispatch({ type: 'source.setValue', target: `${ws}/${a}`, payload: { key: 'price', value: 2 } });   // unsaved edit
    rt.duplicateComponent(a, false);
    rt.renameComponent(a, 'Ground floor');
    await otherTab();
    await rt.idle();
    await expect(rt.save('second')).resolves.toMatchObject({ version: expect.any(String) });
    expect(rt.getSnapshot().dirty ?? false).toBeFalsy();
    // and again: the saved files are the new base, a later foreign commit still does not clash
    await otherTab();
    rt.dispatch({ type: 'source.setValue', target: `${ws}/${a}`, payload: { key: 'price', value: 3 } });
    await rt.idle();
    await expect(rt.save('third')).resolves.toBeTruthy();
  });

  it('creating another item and saving, after the branch moved: saved', async () => {
    const { rt, otherTab } = await setup();
    rt.createComponent({ type: 'test.sink', name: 'Schedule' });
    await otherTab();
    await rt.idle();
    await expect(rt.save('schedule')).resolves.toBeTruthy();
    rt.createComponent({ type: 'test.sink', name: 'Order list' });
    await otherTab();
    await rt.idle();
    await expect(rt.save('order list')).resolves.toBeTruthy();
  });

  it('a real change to this workspace in another tab still reports the conflict', async () => {
    const { store, rt, ws, a } = await setup();
    const rt2 = createRuntime(deps(store)); await rt2.ready;
    await rt2.openWorkspace(ws);
    rt2.dispatch({ type: 'source.setValue', target: `${ws}/${a}`, payload: { key: 'price', value: 9 } });
    await rt2.idle(); await rt2.save('other tab');
    rt.dispatch({ type: 'source.setValue', target: `${ws}/${a}`, payload: { key: 'price', value: 5 } });
    await rt.idle();
    await expect(rt.save('mine')).rejects.toThrow(ELSEWHERE);
  });

  it('reloading after a successful Save shows no clash', async () => {
    const store = new MemoryStore(), drafts = new MemoryDraftStore();
    const rt = createRuntime(deps(store, drafts)); await rt.ready;
    const ws = await rt.createWorkspace({ name: 'Reload' });
    await rt.openWorkspace(ws);
    const a = rt.createComponent({ type: 'test.source', name: 'Floor plan' });
    rt.dispatch({ type: 'source.setValue', target: `${ws}/${a}`, payload: { key: 'price', value: 1 } });
    await rt.idle(); await rt.save('first');
    const rt2 = createRuntime(deps(store)); await rt2.ready; await rt2.createWorkspace({ name: 'Other tab' });
    rt.duplicateComponent(a, false);
    await rt.idle(); await rt.save('second'); await rt.idle();
    const again = createRuntime(deps(store, drafts)); await again.ready;   // the page is reloaded
    await again.openWorkspace(ws);
    expect(again.conflicts()).toEqual([]);
    expect(again.getSnapshot().error).toBeNull();
    expect(again.getSnapshot().dirty).toBe(false);
  });
});

describe('reopening during a save (#843)', () => {
  it('the workspace opens on the saved version: clean, and the next save works', async () => {
    const { rt, ws, a } = await setup();
    rt.dispatch({ type: 'source.setValue', target: `${ws}/${a}`, payload: { key: 'price', value: 2 } });
    await rt.idle();
    const saved = rt.save('save'), reopened = rt.openWorkspace(ws);   // e.g. "Save" in the Unsaved changes dialog, then Details
    await saved; await reopened; await rt.idle();
    expect(rt.getSnapshot().dirty).toBe(false);
    rt.dispatch({ type: 'source.setValue', target: `${ws}/${a}`, payload: { key: 'price', value: 3 } });
    await rt.idle();
    await expect(rt.save('next')).resolves.toBeTruthy();
  });
});

describe('conflict text (#843)', () => {
  const state = (types: string[]): ProjectState => ({
    workspace: { id: 'w' } as ProjectState['workspace'],
    components: { fp: { component: { id: 'fp' } as never, parts: { 'walls.yaml': { types: types.map(id => ({ id, t: types.length })) } } } },
  });
  const cs = { id: 'c1', label: 'Wall type', at: '', author: 'owner', commands: [{ type: 'floorplan.setWallType', target: 'w/fp', payload: { types: ['W25', 'W25~'] } }] } as unknown as Changeset;
  it('names a mirrored wall type by its code, without the internal "~"', () => {
    const en = upstreamConflict(state(['W25', 'W25~']), state(['W25', 'W25~', 'X']), cs, 'en')!;
    expect(en).toMatch(/^Changed meanwhile in the saved version: fp › W25 – /);
    expect(en).not.toMatch(/~/);
    expect(upstreamConflict(state(['W25', 'W25~']), state(['W25', 'W25~', 'X']), cs)).toMatch(/Zmienione równolegle/);
  });
});
