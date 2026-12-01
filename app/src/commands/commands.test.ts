import { describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import type { Changeset, CommandEnvelope, ProjectState } from '../core/model';
import { applyChangeset, applyCommand, createEnvelopes, replay, undoApplied, redoApplied, type Applied, type BusContext, type CommandInput } from './bus';
import { applyPatches, deepEqual, diff } from './patch';
import { createUlid, isUlid, ulidTime } from './ulid';
import { IdbDraftStore, MemoryDraftStore, replayDraft } from './drafts';
import { fakeRegistry, FakeEngine } from '../runtime/fakes';
import { deserializeState, serializeState } from '../store/layout';

const stamp = { at: '2026-01-01T00:00:00.000Z', by: 'owner' };
function baseState(): ProjectState {
  const comp = (id: string, type: string, parts: Record<string, unknown> = {}) => ({
    component: { schema: 'myhouse.component/1' as const, id, workspace: 'demo', type: { id: type, version: '1.0.0' }, name: id.toUpperCase(),
      parts: Object.keys(parts).map(path => ({ path, schema: path.replace('.yaml', '') + '/1' })), settings: {}, connectors: [], lifecycle: { created: stamp, modified: stamp } },
    parts: parts as never,
  });
  return {
    workspace: { schema: 'myhouse.workspace/1', id: 'demo', name: 'Demo', kind: 'house', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders: [{ id: 'f1', name: 'One' }], settings: {}, roles: [] },
    components: { a: comp('a', 'test.source', { 'values.yaml': { values: { x: 1 } } }), b: comp('b', 'test.source', { 'values.yaml': { values: {} } }), s: comp('s', 'test.sink') },
  };
}
const registry = fakeRegistry();
const engine = new FakeEngine();
const ctx: BusContext = { registry, validateConnect: (st, target, k) => { const r = engine.wouldCycle(st, registry, { component: String(k.source.component), port: k.source.port }, { component: target, port: k.target.port }); return { ok: r.ok, reason: r.ok ? undefined : `cycle ${r.path?.join(' → ')}`, cyclePath: r.path }; } };

let tick = 0;
const env = createEnvelopes({ author: 'owner', clock: () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)).toISOString(), ids: createUlid({ now: () => 1767225600000 + tick, random: () => 0.5 }) });
const cmd = (type: string, target: string, payload: unknown, author?: string): CommandEnvelope => env.envelope({ type, target: target as never, payload: payload as never, ...(author ? { author } : {}) });

describe('ULID', () => {
  it('is valid, time-sortable and monotonic', () => {
    const gen = createUlid({ now: () => 1000 });
    const a = gen(), b = gen();
    expect(isUlid(a) && isUlid(b)).toBe(true);
    expect(a < b).toBe(true);
    expect(ulidTime(a)).toBe(1000);
  });
});

describe('patches', () => {
  it('diff/apply round-trips objects, arrays and removals', () => {
    const a = { x: 1, y: { z: [1, 2, 3], w: 'k' }, gone: true }, b = { x: 2, y: { z: [1, 5, 3], v: null }, list: [1] };
    const f = diff(a, b), inv = diff(b, a);
    expect(applyPatches(a, f)).toEqual(b);
    expect(applyPatches(b, inv)).toEqual(a);
    expect(a).toEqual({ x: 1, y: { z: [1, 2, 3], w: 'k' }, gone: true });
  });
});

describe('core commands', () => {
  it('create → connect → refresh → pin → delete → restore → purge', () => {
    let st = baseState();
    st = applyCommand(st, cmd('core.createComponent', 'demo/', { id: 'c', type: 'test.source', name: 'C', folder: 'f1' }), ctx);
    expect(st.components.c.parts).toEqual({ 'values.yaml': { values: {} } });
    expect(st.components.c.component.parts).toEqual([{ path: 'values.yaml', schema: 'values/1' }]);
    st = applyCommand(st, cmd('core.connect', 'demo/s', { connector: { id: 'c-a', target: { port: 'values' }, source: { component: 'a', port: 'values' }, policy: 'review' } }), ctx);
    st = applyCommand(st, cmd('core.refresh', 'demo/s', { accepted: { 'c-a': 'sha256:abc' } }), ctx);
    expect(st.components.s.component.connectors[0].accepted).toMatchObject({ outputHash: 'sha256:abc', by: 'owner' });
    st = applyCommand(st, cmd('core.pin', 'demo/s', { connectorId: 'c-a', outputHash: 'sha256:abc', label: 'rev A' }), ctx);
    expect(st.components.s.component.connectors[0]).toMatchObject({ policy: 'pinned', pin: { outputHash: 'sha256:abc', label: 'rev A' } });
    st = applyCommand(st, cmd('core.updateConnector', 'demo/s', { connectorId: 'c-a', patch: { policy: 'live' } }), ctx);
    expect(st.components.s.component.connectors[0].pin).toBeUndefined();
    expect(() => applyCommand(st, cmd('core.purgeComponent', 'demo/a', {}), ctx)).toThrow(/recycle bin/);
    st = applyCommand(st, cmd('core.deleteComponent', 'demo/a', {}), ctx);
    expect(() => applyCommand(st, cmd('source.setValue', 'demo/a', { key: 'x', value: 2 }), ctx)).toThrow(/recycle/);
    st = applyCommand(st, cmd('core.restoreComponent', 'demo/a', {}), ctx);
    expect(st.components.a.component.lifecycle.deleted).toBeUndefined();
    st = applyCommand(st, cmd('core.deleteComponent', 'demo/a', {}), ctx);
    st = applyCommand(st, cmd('core.purgeComponent', 'demo/a', {}), ctx);
    expect(st.components.a).toBeUndefined();
  });
  it('validates connectors: ports, cardinality, cycles, self', () => {
    let st = baseState();
    const conn = (target: string, id: string, source: string, port = 'values', sourcePort = 'values') =>
      cmd('core.connect', `demo/${target}`, { connector: { id, target: { port }, source: { component: source, port: sourcePort }, policy: 'live' } });
    expect(() => applyCommand(st, conn('s', 'k', 'a', 'nope'), ctx)).toThrow(/no input port/);
    expect(() => applyCommand(st, conn('s', 'k', 'a', 'values', 'nope'), ctx)).toThrow(/no output port/);
    expect(() => applyCommand(st, conn('s', 'k', 'zzz'), ctx)).toThrow(/does not exist/);
    st = applyCommand(st, conn('s', 'k1', 'a', 'one'), ctx);
    expect(() => applyCommand(st, conn('s', 'k2', 'b', 'one'), ctx)).toThrow(/accepts one/);
    // sink → sink cycle through a second sink
    st = applyCommand(st, cmd('core.createComponent', 'demo/', { id: 't', type: 'test.sink', name: 'T' }), ctx);
    st = applyCommand(st, conn('t', 'k3', 's', 'values', 'sum'), ctx);
    expect(() => applyCommand(st, conn('s', 'k4', 't', 'values', 'sum'), ctx)).toThrow(/cycle/);
    expect(() => applyCommand(st, conn('s', 'k5', 's', 'values', 'sum'), ctx)).toThrow(/own output/);
  });
  it('changeId rewrites every connector in the same command', () => {
    let st = baseState();
    st = applyCommand(st, cmd('core.connect', 'demo/s', { connector: { id: 'k', target: { port: 'values' }, source: { component: 'a', port: 'values' }, policy: 'live' } }), ctx);
    st = applyCommand(st, cmd('core.changeId', 'demo/a', { newId: 'aa' }), ctx);
    expect(st.components.aa.component.id).toBe('aa');
    expect(st.components.s.component.connectors[0].source.component).toBe('aa');
  });
  it('enforces rights, scope and unknown commands', () => {
    const st = baseState();
    expect(() => applyCommand(st, cmd('core.renameComponent', 'demo/a', { name: 'x' }), { ...ctx, role: 'viewer' })).toThrow(/needs role editor/);
    expect(() => applyCommand(st, cmd('core.renameComponent', 'other/a', { name: 'x' }), ctx)).toThrow(/open workspace/);
    expect(() => applyCommand(st, cmd('source.nope', 'demo/a', {}), ctx)).toThrow(/Unknown command/);
    expect(() => applyCommand(st, cmd('core.nope', 'demo/', {}), ctx)).toThrow(/Unknown/);
    expect(() => applyCommand(st, cmd('source.addNote', 'demo/a', { text: 'x' }, 'agent:assistant'), ctx)).toThrow(/AI assistant/);
    expect(() => applyCommand(st, cmd('core.purgeComponent', 'demo/a', {}, 'agent:assistant'), ctx)).toThrow(/AI/);
    const measured = { ...cmd('source.setValue', 'demo/a', { key: 'x', value: 3 }, 'agent:assistant'), claim: { status: 'measured' as const } };
    expect(() => applyCommand(st, measured, ctx)).toThrow(/cannot record measured/);
    const derived = { ...cmd('source.setValue', 'demo/a', { key: 'x', value: 3 }), claim: { status: 'derived' as const } };
    expect(() => applyCommand(st, derived, ctx)).toThrow(/not allowed/);
    expect(applyCommand(st, cmd('source.setValue', 'demo/a', { key: 'x', value: 3 }, 'agent:assistant'), ctx).components.a.parts['values.yaml']).toEqual({ values: { x: 3 } });
    expect(() => applyCommand(st, cmd('source.setValue', 'demo/a', { key: '', value: 3 }), ctx)).toThrow(/key/);
  });
  it('plugin commands add new part refs and update modified', () => {
    const st = applyCommand(baseState(), cmd('source.addNote', 'demo/a', { text: 'hi' }), ctx);
    expect(st.components.a.component.parts.map(p => p.path)).toEqual(['values.yaml', 'notes.yaml']);
    expect(st.components.a.component.lifecycle.modified.at).not.toBe(stamp.at);
  });
  it('a changeset is atomic and one undo step', () => {
    const st = baseState();
    const cs = env.changeset('two', [
      { type: 'core.renameComponent', target: 'demo/a', payload: { name: 'Renamed' } },
      { type: 'source.setValue', target: 'demo/b', payload: { key: 'q', value: 9 } },
    ] as CommandInput[]);
    const { state, applied } = applyChangeset(st, cs, ctx);
    expect(state.components.a.component.name).toBe('Renamed');
    expect(undoApplied(state, applied)).toEqual(st);
    expect(redoApplied(undoApplied(state, applied), applied)).toEqual(state);
    const bad = env.changeset('bad', [{ type: 'core.renameComponent', target: 'demo/a', payload: { name: 'X' } }, { type: 'core.renameComponent', target: 'demo/zzz', payload: { name: 'Y' } }] as CommandInput[]);
    expect(() => applyChangeset(st, bad, ctx)).toThrow(/zzz/);
    expect(st.components.a.component.name).toBe('A');
  });
});

describe('drafts', () => {
  it('persist in IndexedDB and replay; rebase marks conflicts', async () => {
    const store = new IdbDraftStore({ dbName: 'drafts-test' });
    const cs1 = env.changeset('rename', [{ type: 'core.renameComponent', target: 'demo/a', payload: { name: 'N' } }] as CommandInput[]);
    const cs2 = env.changeset('value', [{ type: 'source.setValue', target: 'demo/b', payload: { key: 'k', value: 1 } }] as CommandInput[]);
    await store.save({ workspace: 'demo', branch: 'main', baseVersion: 'v1', changesets: [cs1, cs2], updatedAt: 'x' });
    const d = (await store.load('demo', 'main'))!;
    const r = replayDraft(baseState(), 'v1', d, ctx);
    expect(r.rebased).toBe(false);
    expect(r.state.components.a.component.name).toBe('N');
    // head moved and component b was removed upstream → cs2 conflicted, cs1 still applies
    const moved = baseState();
    delete (moved.components as Record<string, unknown>).b;
    const r2 = replayDraft(moved, 'v2', d, ctx);
    expect(r2.rebased).toBe(true);
    expect(r2.applied).toHaveLength(1);
    expect(r2.conflicted.map(c => c.changeset.label)).toEqual(['value']);
    await store.clear('demo', 'main');
    expect(await store.load('demo', 'main')).toBeUndefined();
    const mem = new MemoryDraftStore();
    await mem.save(d);
    expect(await mem.load('demo', 'main')).toEqual(d);
  });
});

// ---------- property tests ----------

function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function randomCommand(st: ProjectState, r: () => number, n: number): CommandInput {
  const pick = <T,>(xs: T[]): T => xs[Math.floor(r() * xs.length)];
  const ids = Object.keys(st.components), id = ids.length ? pick(ids) : 'a';
  const any = ids.length ? pick(ids) : 'b';
  const c = st.components[id]?.component;
  const k = c?.connectors.length ? pick(c.connectors).id : 'none';
  const folder = st.workspace.folders.length ? pick(st.workspace.folders).id : 'f1';
  const t = (target: string) => `demo/${target}` as const;
  const choices: (() => CommandInput)[] = [
    () => ({ type: 'core.createComponent', target: 'demo/', payload: { id: `n${n}`, type: pick(['test.source', 'test.sink']), name: `New ${n}`, ...(r() < 0.3 ? { folder } : {}) } }),
    () => ({ type: 'core.renameComponent', target: t(id), payload: { name: `Name ${n}`, ...(r() < 0.3 ? { description: r() < 0.5 ? null : `d${n}` } : {}) } }),
    () => ({ type: 'core.moveComponent', target: t(id), payload: { folder: r() < 0.5 ? null : folder } }),
    () => ({ type: 'core.createFolder', target: 'demo/', payload: { id: `f${n}`, name: `Folder ${n}`, ...(r() < 0.3 ? { parent: folder } : {}) } }),
    () => ({ type: 'core.deleteFolder', target: 'demo/', payload: { id: folder } }),
    () => ({ type: 'core.renameFolder', target: 'demo/', payload: { id: folder, name: `F ${n}` } }),
    () => ({ type: 'core.deleteComponent', target: t(id), payload: {} }),
    () => ({ type: 'core.restoreComponent', target: t(id), payload: {} }),
    () => ({ type: 'core.purgeComponent', target: t(id), payload: {} }),
    () => ({ type: 'core.duplicateComponent', target: t(id), payload: { newId: `d${n}`, withInputs: r() < 0.5 } }),
    () => ({ type: 'core.changeId', target: t(id), payload: { newId: `r${n}` } }),
    () => ({ type: 'core.connect', target: t(id), payload: { connector: { id: `k${n}`, target: { port: pick(['values', 'one']) }, source: { component: any, port: pick(['values', 'sum']) }, policy: pick(['live', 'review']) } } }),
    () => ({ type: 'core.updateConnector', target: t(id), payload: { connectorId: k, patch: { policy: pick(['live', 'review']), ...(r() < 0.3 ? { options: { o: n } } : {}), ...(r() < 0.2 ? { options: null } : {}) } } }),
    () => ({ type: 'core.disconnect', target: t(id), payload: { connectorId: k } }),
    () => ({ type: 'core.refresh', target: t(id), payload: { accepted: { [k]: `sha256:${n}` } } }),
    () => ({ type: 'core.pin', target: t(id), payload: { connectorId: k, outputHash: `sha256:p${n}`, ...(r() < 0.5 ? { label: `L${n}` } : {}) } }),
    () => ({ type: 'core.updateSettings', target: t(id), payload: { settings: { s: n, flag: r() < 0.5, gone: null } } }),
    () => ({ type: 'core.setTags', target: t(id), payload: { tags: r() < 0.3 ? [] : [`t${n % 3}`, 'x'] } }),
    () => ({ type: 'core.updateWorkspace', target: 'demo/', payload: { patch: { name: `WS ${n}`, stage: pick(['concept', 'permit', 'construction', 'as_built']) } } }),
    () => ({ type: 'source.setValue', target: t(id), payload: { key: pick(['x', 'y', 'z']), value: r() < 0.2 ? null : Math.round(r() * 10000) / 10 } }),
    () => ({ type: 'source.addNote', target: t(id), payload: { text: `note ${n}` } }),
  ];
  return pick(choices)();
}

describe('property: apply/revert identity, replay determinism, 300-step fuzz over core commands', () => {
  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}`, () => {
      const r = rng(seed), base = baseState();
      let st = base, ok = 0;
      const undo: Applied[] = [], redo: Applied[] = [];
      for (let step = 0; step < 300; step++) {
        const roll = r();
        if (roll < 0.08 && undo.length) { const a = undo.pop()!; st = undoApplied(st, a); redo.push(a); continue; }
        if (roll < 0.12 && redo.length) { const a = redo.pop()!; st = redoApplied(st, a); undo.push(a); continue; }
        const size = r() < 0.7 ? 1 : 2 + Math.floor(r() * 2), inputs: CommandInput[] = [];
        for (let i = 0; i < size; i++) inputs.push(randomCommand(st, r, step * 10 + i));
        const cs: Changeset = env.changeset(`step ${step}`, inputs);
        let res;
        try { res = applyChangeset(st, cs, ctx); } catch { continue; }
        ok++;
        expect(deepEqual(applyPatches(st, res.applied.forward), res.state)).toBe(true);
        expect(deepEqual(applyPatches(res.state, res.applied.inverse), st)).toBe(true);
        st = res.state; undo.push(res.applied); redo.length = 0;
        // every intermediate state stays round-trippable through the canonical files
        if (step % 25 === 0) expect(serializeState(deserializeState('demo', serializeState(st)))).toEqual(serializeState(st));
      }
      expect(ok).toBeGreaterThan(90);
      // replay determinism: the undo stack replayed on the base gives the same state (twice)
      const once = replay(base, undo.map(a => a.changeset), ctx).state, twice = replay(base, undo.map(a => a.changeset), ctx).state;
      expect(deepEqual(once, st)).toBe(true);
      expect(serializeState(twice)).toEqual(serializeState(st));
      // valid, round-trippable document; undoing everything returns to the base
      expect(serializeState(deserializeState('demo', serializeState(st)))).toEqual(serializeState(st));
      for (const a of [...undo].reverse()) st = undoApplied(st, a);
      expect(st).toEqual(base);
    });
  }
});
