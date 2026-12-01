// E04-F03-S01 / E05-F01-S02: read-only cross-workspace references (synthetic data).
import { describe, expect, it } from 'vitest';
import { createRuntime, type RuntimeDeps } from './runtime';
import { fakeRegistry } from './fakes';
import { MemoryStore } from '../store/versioned';
import { MemoryBlobStore } from '../store/browser';
import { MemoryDraftStore } from '../commands/drafts';
import { createEngine } from '../engine/engine';

let t = 0;
const deps = (store = new MemoryStore()): RuntimeDeps => ({ store, blobs: new MemoryBlobStore(), registry: fakeRegistry(), engine: createEngine({ purityCheck: false }), drafts: new MemoryDraftStore(),
  clock: () => new Date(Date.UTC(2026, 1, 1, 0, 0, t++)).toISOString() });

describe('cross-workspace references (E04-F03-S01)', () => {
  it('default pinned, update available with affected components, never written back to the source', async () => {
    const store = new MemoryStore();
    const rt = createRuntime(deps(store));
    await rt.ready;
    const lib = await rt.createWorkspace({ name: 'Library', kind: 'library' });
    const tile = rt.createComponent({ type: 'test.source', name: 'Calacatta' });
    rt.dispatch({ type: 'source.setValue', target: `${lib}/${tile}`, payload: { key: 'price', value: 100 } });
    await rt.idle(); await rt.save('lib v1');

    const house = await rt.createWorkspace({ name: 'House' });
    await rt.openWorkspace(house);
    await rt.reloadExternal(lib);
    const sum = rt.createComponent({ type: 'test.sink', name: 'Koszt', connect: [{ target: { component: '', port: 'values' }, source: { component: `${lib}/${tile}`, port: 'values' } }] });
    const down = rt.createComponent({ type: 'test.sink', name: 'Zestawienie', connect: [{ target: { component: '', port: 'values' }, source: { component: sum, port: 'sum' } }] });
    await rt.idle();
    const k = rt.component(sum)!.component.connectors[0];
    expect(k.policy).toBe('pinned');
    expect(k.pin?.outputHash).toMatch(/^sha256:/);
    let snap = rt.getSnapshot();
    expect(snap.outputs[sum].sum).toEqual({ total: 100 });
    expect(rt.externalUpdates()).toEqual([]);
    await rt.save('house v1');

    // the library changes
    await rt.openWorkspace(lib);
    rt.dispatch({ type: 'source.setValue', target: `${lib}/${tile}`, payload: { key: 'price', value: 120 } });
    await rt.idle(); await rt.save('lib v2');
    expect(await rt.externalConsumers(tile)).toEqual([{ workspace: house, component: sum, name: 'Koszt', port: 'values', policy: 'pinned' }]);
    // reverse dependencies are never written into the source workspace
    const head = await store.head('main');
    const libFiles = await store.read(head, (await store.list(head, `workspaces/${lib}`)).filter(p => p.endsWith('.yaml')));
    expect(Object.values(libFiles).join('\n')).not.toMatch(new RegExp(`${house}\/|Koszt`));

    await rt.openWorkspace(house);
    await rt.reloadExternal(lib); await rt.idle();
    const ups = rt.externalUpdates();
    expect(ups).toHaveLength(1);
    expect(ups[0]).toMatchObject({ component: sum, source: `${lib}/${tile}` });
    expect(ups[0].affects.sort()).toEqual([sum, down].sort());
    snap = rt.getSnapshot();
    expect(snap.statuses[sum].freshness).toBe('pinned-behind');
    expect(snap.outputs[sum].sum).toEqual({ total: 100 });        // still the pinned payload
    // impact before applying, then apply the new pin
    const imp = await rt.impact([{ type: 'core.pin', target: `${house}/${sum}`, payload: { connectorId: ups[0].connectorId, outputHash: ups[0].outputHash, label: ups[0].to } }]);
    expect(imp.items.some(i => i.component === sum)).toBe(true);
    rt.dispatch({ type: 'core.pin', target: `${house}/${sum}`, payload: { connectorId: ups[0].connectorId, outputHash: ups[0].outputHash, label: ups[0].to } });
    await rt.idle();
    expect(rt.getSnapshot().outputs[sum].sum).toEqual({ total: 120 });
    expect(rt.externalUpdates()).toEqual([]);
  });

  it('reader needs read permission on the source workspace', async () => {
    const store = new MemoryStore();
    const rt = createRuntime(deps(store));
    await rt.ready;
    const lib = await rt.createWorkspace({ name: 'Private lib', kind: 'library' });
    const tile = rt.createComponent({ type: 'test.source', name: 'X' });
    rt.dispatch({ type: 'core.updateWorkspace', target: `${lib}/`, payload: { patch: { settings: {} } } });
    await rt.idle(); await rt.save('v1');
    // strip the owner role (synthetic): nobody may read
    const head = await store.head('main');
    const wsPath = `workspaces/${lib}/workspace.yaml`;
    const [text] = Object.values(await store.read(head, [wsPath]));
    await store.commit('main', head, { [wsPath]: text.replace(/roles:[\s\S]*?(\n\S|$)/, 'roles:\n  - user: someone-else\n    role: owner\n$1') }, 'restrict');
    const house = await rt.createWorkspace({ name: 'House 2' });
    await rt.openWorkspace(house);
    await rt.reloadExternal(lib);
    const sum = rt.createComponent({ type: 'test.sink', name: 'S', connect: [{ target: { component: '', port: 'values' }, source: { component: `${lib}/${tile}`, port: 'values' }, policy: 'live' }] });
    await rt.idle();
    expect(rt.getSnapshot().problems.find(p => p.component === sum && /read permission/.test(p.message))).toBeTruthy();
  });
});
