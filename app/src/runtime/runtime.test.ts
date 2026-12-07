import { describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { createRuntime, type RuntimeDeps } from './runtime';
import { createBrowserRuntime } from './index';
import { fakeRegistry, FakeEngine, FakeEngineEx } from './fakes';
import { MemoryStore } from '../store/versioned';
import { MemoryBlobStore } from '../store/browser';
import { MemoryDraftStore } from '../commands/drafts';
import { exportBundle, stringifyBundle } from '../store/bundle';
import { migrateLegacy } from '../migrate/legacy';
import { SYNTHETIC_FILES, syntheticManifest, syntheticProjectFiles } from '../migrate/fixture';
import { BLOB_MANIFEST } from '../store/layout';

let t = 0;
function deps(over: Partial<RuntimeDeps> = {}): RuntimeDeps {
  return { store: new MemoryStore(), blobs: new MemoryBlobStore(), registry: fakeRegistry(), engine: new FakeEngine(), drafts: new MemoryDraftStore(),
    clock: () => new Date(Date.UTC(2026, 1, 1, 0, 0, t++)).toISOString(), ...over };
}

async function seeded(over: Partial<RuntimeDeps> = {}) {
  const d = deps(over), rt = createRuntime(d);
  await rt.ready;
  await rt.createWorkspace({ name: 'Test house' });
  const a = rt.createComponent({ type: 'test.source', name: 'Survey A' });
  const s = rt.createComponent({ type: 'test.sink', name: 'Sum', connect: [{ target: { component: '', port: 'values' }, source: { component: a, port: 'values' }, policy: 'review' }] });
  rt.dispatch({ type: 'source.setValue', target: `test-house/${a}`, payload: { key: 'x', value: 5 } });
  await rt.idle();
  return { d, rt, a, s };
}

describe('runtime', () => {
  it('first run: empty store → no workspaces, bundle import opens the door', async () => {
    const rt = createRuntime(deps());
    await rt.ready;
    expect(rt.getSnapshot()).toMatchObject({ workspaces: [], current: null, loading: false });
    const sha = (p: string) => createHash('sha256').update(SYNTHETIC_FILES[p]).digest('hex');
    const m = await migrateLegacy({ projectFiles: syntheticProjectFiles(), manifestYaml: syntheticManifest(sha), readFile: p => SYNTHETIC_FILES[p], at: '2026-03-01T00:00:00Z' });
    const src = new MemoryStore();
    const c = await src.commit('main', 'empty', { ...m.files, ...Object.fromEntries(Object.entries(m.binaries).map(([p, b]) => [p, b.bytes])) }, 'seed');
    const file = new File([stringifyBundle(await exportBundle(src, c))], 'sample.myhouse.json');
    expect(await rt.importBundle(file)).toEqual({ workspaces: ['sample'] });
    expect(rt.getSnapshot().workspaces).toEqual([{ id: 'sample', name: 'Sample cottage', kind: 'house', components: 10, attention: 0 }]);
    await rt.openWorkspace('sample');
    expect(Object.keys(rt.getSnapshot().current!.components)).toHaveLength(10);
    // unknown (not installed) types are read-only
    expect(() => rt.dispatch({ type: 'survey.addReading', target: 'sample/spec-room', payload: {} })).toThrow(/not installed/);
    expect(rt.find('living')[0]).toMatchObject({ kind: 'element', id: 'R1', urn: 'sample/plan-ground#R1' });
  });

  it('commands, statuses, refresh, undo/redo, groups', async () => {
    const { rt, a, s } = await seeded();
    let snap = rt.getSnapshot();
    expect(snap.current!.workspace.id).toBe('test-house');
    expect(snap.undo.map(c => c.label)).toHaveLength(3);
    expect(snap.dirty).toBe(true);
    expect(snap.statuses[s].freshness).toBe('stale');
    expect(snap.outputs[s].sum).toEqual({ total: 5 });
    rt.refresh(s);
    await rt.idle();
    snap = rt.getSnapshot();
    expect(snap.statuses[s].freshness).toBe('fresh');
    expect(rt.component(s)!.component.connectors[0].accepted?.by).toBe('owner');
    rt.undo();
    await rt.idle();
    expect(rt.getSnapshot().statuses[s].freshness).toBe('stale');
    rt.redo();
    // continuous edit = one undo step
    const n = rt.getSnapshot().undo.length;
    for (const v of [1, 2, 3]) rt.dispatch({ type: 'source.setValue', target: `test-house/${a}`, payload: { key: 'x', value: v } }, { group: 'drag-1' });
    expect(rt.getSnapshot().undo.length).toBe(n + 1);
    rt.undo();
    expect((rt.component(a)!.parts['values.yaml'] as { values: { x: number } }).values.x).toBe(5);
    expect(rt.canConnect({ target: { component: a, port: 'values' }, source: { component: s, port: 'sum' } }).ok).toBe(false);
    expect(() => rt.connect({ target: { component: s, port: 'nope' }, source: { component: a, port: 'values' } })).toThrow(/input port/);
  });

  it('save writes one version, history lists it, a new runtime loads the same state', async () => {
    const { d, rt, s } = await seeded();
    rt.refresh(s); await rt.idle();
    const { version } = await rt.save('First save');
    expect(rt.getSnapshot().dirty).toBe(false);
    expect((await rt.history()).map(h => h.message.split('\n')[0])).toEqual(['First save', 'Create workspace Test house']);
    expect(rt.component(s)!.component.state?.outputs.sum.hash).toMatch(/^sha256:/);
    expect((await rt.save()).version).toBe(version);   // nothing changed → no new version
    const rt2 = createRuntime({ ...d, drafts: new MemoryDraftStore() });
    await rt2.ready;
    await rt2.openWorkspace('test-house');
    expect(rt2.getSnapshot().current).toEqual(rt.getSnapshot().current);
  });

  it('drafts survive a reload and are rebased when the version moved', async () => {
    const { d, rt, a } = await seeded();
    await rt.save();
    rt.renameComponent(a, 'Renamed');
    rt.dispatch({ type: 'source.setValue', target: `test-house/${a}`, payload: { key: 'y', value: 1 } });
    await rt.idle();
    const rt2 = createRuntime(d);
    await rt2.ready;
    await rt2.openWorkspace('test-house');
    expect(rt2.getSnapshot().dirty).toBe(true);
    expect(rt2.component(a)!.component.name).toBe('Renamed');
    // someone else purges `a` in the saved version → the draft's commands conflict
    const other = createRuntime({ ...d, drafts: new MemoryDraftStore() });
    await other.ready; await other.openWorkspace('test-house');
    other.deleteComponent(a); other.purgeComponent(a);
    await other.save('purge');
    const rt3 = createRuntime(d);
    await rt3.ready; await rt3.openWorkspace('test-house');
    expect(rt3.conflicts()).toHaveLength(2);
    expect(rt3.getSnapshot().error).toMatch(/no longer apply/);
    await expect(rt2.save()).rejects.toThrow(/changed elsewhere/);
  });

  it('saving after another workspace was created is not a conflict', async () => {
    const { d, rt, a } = await seeded();
    const other = createRuntime({ ...d, drafts: new MemoryDraftStore() });
    await other.ready;
    await other.createWorkspace({ name: 'Library', kind: 'library' });
    rt.renameComponent(a, 'X');
    await rt.save();
    expect((await rt.listWorkspaces()).map(w => w.id)).toEqual(['library', 'test-house']);
  });

  it('stageFile + save commits the blob and the blob manifest; export/import moves everything', async () => {
    const { d, rt, a } = await seeded();
    const file = new File([new Uint8Array([1, 2, 3, 4])], 'photo.jpg', { type: 'image/jpeg' });
    const staged = await rt.stageFile(a, file);
    expect(staged.path).toBe(`blobs/${staged.sha256}`);
    rt.dispatch({ type: 'core.updateSettings', target: `test-house/${a}`, payload: { settings: { photo: staged.path } } });
    await rt.save();
    const head = await d.store.head('main');
    expect((await d.store.read(head, [BLOB_MANIFEST]))[BLOB_MANIFEST]).toContain('photo.jpg');
    expect(d.blobs.pending()).toEqual([]);
    const bundle = await rt.exportBundle();
    const fresh = createRuntime(deps());
    await fresh.ready;
    await fresh.importBundle(new File([await bundle.text()], 'x.myhouse.json'));
    await fresh.openWorkspace('test-house');
    expect(fresh.component(a)!.component.settings.photo).toBe(staged.path);
    await rt.deleteWorkspace('test-house');
    expect(rt.getSnapshot()).toMatchObject({ current: null, workspaces: [] });
  });

  it('records engine input hashes (approved extras) on refresh and pin, and uses stateFor at save', async () => {
    const engine = new FakeEngineEx();
    const { rt, s } = await seeded({ engine });
    rt.refresh(s); await rt.idle();
    const k = rt.component(s)!.component.connectors[0];
    expect(k.accepted?.outputHash).toMatch(/^in:sha256:/);
    expect(rt.getSnapshot().statuses[s].freshness).toBe('fresh');
    rt.pin(s, k.id, 'rev A');
    await rt.idle();
    expect(rt.component(s)!.component.connectors[0]).toMatchObject({ policy: 'pinned', pin: { label: 'rev A' } });
    expect(rt.component(s)!.component.connectors[0].pin!.outputHash).toMatch(/^in:/);
    await rt.save();
    expect(rt.component(s)!.component.state?.outputs.sum.computedWith).toMatch(/^cw:/);
  });

  it('impact runs the engine on a fork without changing the draft', async () => {
    const { rt, a } = await seeded();
    const before = rt.getSnapshot().current;
    const rep = await rt.impact([{ type: 'source.setValue', target: `test-house/${a}`, payload: { key: 'x', value: 50 } }]);
    expect(rep.items.map(i => i.component)).toContain(a);
    expect(rt.getSnapshot().current).toBe(before);
  });

  it('browser runtime persists in IndexedDB', async () => {
    const rt = await createBrowserRuntime({ registry: fakeRegistry(), engine: new FakeEngine(), dbName: 'rt-browser' });
    await rt.createWorkspace({ name: 'Browser house' });
    rt.createComponent({ type: 'test.source', name: 'S' });
    await rt.idle();
    const again = await createBrowserRuntime({ registry: fakeRegistry(), engine: new FakeEngine(), dbName: 'rt-browser' });
    await again.openWorkspace('browser-house');
    expect(again.getSnapshot().dirty).toBe(true);    // draft replayed from IndexedDB
    await again.save();
    expect((await again.history()).length).toBe(2);
  });
});

describe('connect to a pinned input from a source created a moment ago (UX walkthrough)', () => {
  it('connects as review and pins once the source output exists – never silently refused', async () => {
    const d = deps(), rt = createRuntime(d);
    await rt.ready;
    await rt.createWorkspace({ name: 'Pin house' });
    const s = rt.createComponent({ type: 'test.sink', name: 'Sum' });
    const a = rt.createComponent({ type: 'test.source', name: 'Fresh source' });
    const req = { target: { component: s, port: 'values' }, source: { component: a, port: 'values' }, policy: 'pinned' as const };
    expect(rt.canConnect(req).ok).toBe(true);
    const id = rt.connect(req);
    await rt.idle();
    const k = rt.getSnapshot().current!.components[s].component.connectors.find(x => x.id === id)!;
    expect(k).toBeTruthy();
    expect(k.policy).toBe('pinned');
    expect(k.pin?.outputHash).toBeTruthy();
  });
});

describe('connectPinned – connect and pin as one undo step (ux-v2 S6e)', () => {
  it('pins in the same changeset; one Undo removes the connection', async () => {
    const d = deps(), rt = createRuntime(d);
    await rt.ready;
    await rt.createWorkspace({ name: 'Pin house 3' });
    const s = rt.createComponent({ type: 'test.sink', name: 'Sum' });
    const a = rt.createComponent({ type: 'test.source', name: 'Src' });
    await rt.idle();
    const steps = rt.getSnapshot().undo.length;
    const req = { target: { component: s, port: 'values' }, source: { component: a, port: 'values' }, policy: 'pinned' as const };
    const id = await rt.connectPinned!(req);
    await rt.idle();
    const k = rt.getSnapshot().current!.components[s].component.connectors.find(x => x.id === id)!;
    expect(k.policy).toBe('pinned');
    expect(k.pin?.outputHash).toBeTruthy();
    expect(rt.getSnapshot().undo.length).toBe(steps + 1);
    rt.undo();
    expect(rt.getSnapshot().current!.components[s].component.connectors).toHaveLength(0);
  });
  it('a live input connects in one plain step', async () => {
    const d = deps(), rt = createRuntime(d);
    await rt.ready;
    await rt.createWorkspace({ name: 'Pin house 4' });
    const s = rt.createComponent({ type: 'test.sink', name: 'Sum' });
    const a = rt.createComponent({ type: 'test.source', name: 'Src' });
    const id = await rt.connectPinned!({ target: { component: s, port: 'values' }, source: { component: a, port: 'values' }, policy: 'live' });
    await rt.idle();
    expect(rt.getSnapshot().current!.components[s].component.connectors.find(x => x.id === id)!.pin).toBeUndefined();
    rt.undo();
    expect(rt.getSnapshot().current!.components[s].component.connectors).toHaveLength(0);
  });
});

describe('pin-pending connectors (one rule for every creation path)', () => {
  it('a transaction may create a same-workspace connector "pinned" without a pin; the runtime pins it after commit', async () => {
    const d = deps(), rt = createRuntime(d);
    await rt.ready;
    await rt.createWorkspace({ name: 'Pin house 2' });
    const a = rt.createComponent({ type: 'test.source', name: 'Src' });
    const s = rt.createComponent({ type: 'test.sink', name: 'Sum' });
    const ws = rt.getSnapshot().current!.workspace.id;
    rt.transact('template', [{ type: 'core.connect', target: `${ws}/${s}`, payload: { connector: { id: 'c-values', target: { port: 'values' }, source: { component: a, port: 'values' }, policy: 'pinned' } } }]);
    await rt.idle();
    const k = rt.getSnapshot().current!.components[s].component.connectors.find(x => x.id === 'c-values')!;
    expect(k.policy).toBe('pinned');
    expect(k.pin?.outputHash).toBeTruthy();
  });
  it('a cross-workspace reference still needs its pin', async () => {
    const { checkConnect } = await import('../commands/core');
    const { rt, a, s } = await seeded();
    const st = rt.getSnapshot().current!;
    const r = checkConnect(st, s, { id: 'x', target: { port: 'values' }, source: { component: `other/${a}`, port: 'values' }, policy: 'pinned' }, { registry: fakeRegistry() } as never);
    expect(r.ok).toBe(false);
  });
});
