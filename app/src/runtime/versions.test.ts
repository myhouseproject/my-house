// R1 runtime: autosave keeps undo, named versions, history with trailers, past versions, restore, rebase conflicts, refresh all.
import { describe, expect, it } from 'vitest';
import { createRuntime, type RuntimeDeps } from './runtime';
import { fakeRegistry, FakeEngine, FakeEngineEx } from './fakes';
import { MemoryStore } from '../store/versioned';
import { MemoryBlobStore } from '../store/browser';
import { MemoryDraftStore } from '../commands/drafts';
import { parseCommitMessage, renderImpactMarkdown } from './history';

let t = 0;
const deps = (over: Partial<RuntimeDeps> = {}): RuntimeDeps => ({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry: fakeRegistry(), engine: new FakeEngine(), drafts: new MemoryDraftStore(),
  clock: () => new Date(Date.UTC(2026, 1, 1, 0, 0, t++)).toISOString(), ...over });
const val = (rt: ReturnType<typeof createRuntime>, id: string) => (rt.component(id)!.parts['values.yaml'] as { values: Record<string, number> }).values;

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

describe('autosave keeps the undo history (E07-F03-S04)', () => {
  it('undo after a save reverts the saved change and survives a reload as a revert draft', async () => {
    const { d, rt, a } = await seeded();
    await rt.save(undefined, { auto: true });
    expect(rt.getSnapshot().dirty).toBe(false);
    expect(rt.getSnapshot().undo.length).toBe(3);
    rt.dispatch({ type: 'source.setValue', target: `test-house/${a}`, payload: { key: 'x', value: 9 } });
    rt.undo(); rt.undo();                         // past the saved version
    expect(val(rt, a).x).toBeUndefined();
    expect(rt.getSnapshot().dirty).toBe(true);
    await rt.idle();
    const rt2 = createRuntime(d);
    await rt2.ready; await rt2.openWorkspace('test-house');
    expect(val(rt2, a).x).toBeUndefined();         // revert draft replayed
    rt.redo();
    expect(val(rt, a).x).toBe(5);
    await rt.save(undefined, { auto: true });
    expect(rt.getSnapshot().dirty).toBe(false);
  });

  it('a named version is a labelled marker even without edits', async () => {
    const { rt } = await seeded();
    await rt.save();
    const { version } = await rt.nameVersion('Przed wizytą glazurnika');
    const h = await rt.historyOf();
    expect(h[0]).toMatchObject({ id: version });
    expect(h[0].meta.versionName).toBe('Przed wizytą glazurnika');
  });
});

describe('history (E08-F02-S01, E06-F03-S04)', () => {
  it('per-component history with attribution, impact trailer and element diff', async () => {
    const { rt, a, s } = await seeded();
    rt.refresh(s); await rt.idle();
    await rt.save('first');
    rt.dispatch({ type: 'source.setValue', target: `test-house/${a}`, payload: { key: 'y', value: 2 } });
    await rt.idle();
    const { version } = await rt.save();
    const ha = await rt.historyOf({ component: a });
    expect(ha.map(h => h.id)).toContain(version);
    expect(ha[0].meta.author).toBe('owner');
    expect(ha[0].meta.impact?.items.length).toBeGreaterThan(0);
    expect(renderImpactMarkdown(ha[0].meta.impact!)).toMatch(/Wpływ na składniki/);
    const hs = await rt.historyOf({ component: s });
    expect(hs.map(h => h.id)).not.toContain(version);
    expect(await rt.versionDiff(version, a)).toEqual([{ part: 'values.yaml', element: 'y', kind: 'added' }]);
  });
  it('commit trailers round-trip', () => {
    const m = parseCommitMessage('T\n\n- a\n- b\n\nMyhouse-Author: agent:assistant\nMyhouse-On-Behalf: Asystent (dla Radek)\nMyhouse-Impact: {"items":[],"measures":[],"problemsAdded":[],"problemsRemoved":2}');
    expect(m).toMatchObject({ title: 'T', body: ['a', 'b'], author: 'agent:assistant', onBehalf: 'Asystent (dla Radek)', impact: { problemsRemoved: 2 } });
  });
});

describe('past versions (E08-F02-S02)', () => {
  it('loads a past version read-only and restores a component as a new change', async () => {
    const { rt, a } = await seeded();
    const { version: v1 } = await rt.save('v1');
    rt.dispatch({ type: 'source.setValue', target: `test-house/${a}`, payload: { key: 'x', value: 77 } });
    await rt.save('v2');
    const past = await rt.loadAt(v1);
    expect((past.state.components[a].parts['values.yaml'] as { values: { x: number } }).values.x).toBe(5);
    expect(past.result.outputs[a].values).toEqual({ x: 5 });
    expect(val(rt, a).x).toBe(77);                 // the open draft is untouched
    await rt.restoreFrom(v1, a);
    expect(val(rt, a).x).toBe(5);
    expect(rt.getSnapshot().undo.at(-1)!.commands[0].type).toBe('core.replaceDefinition');
    rt.undo();
    expect(val(rt, a).x).toBe(77);
  });
});

describe('draft rebase conflicts (E07-F03-S02)', () => {
  it('commands touching elements changed upstream are conflicted; keep mine / take theirs', async () => {
    const { d, rt, a } = await seeded();
    await rt.save();
    rt.dispatch({ type: 'source.setValue', target: `test-house/${a}`, payload: { key: 'x', value: 1 } });   // touches x
    rt.renameComponent(a, 'Mine');
    await rt.idle();
    const other = createRuntime({ ...d, drafts: new MemoryDraftStore() });
    await other.ready; await other.openWorkspace('test-house');
    other.dispatch({ type: 'source.setValue', target: `test-house/${a}`, payload: { key: 'x', value: 2 } });
    await other.save('partner');
    const rt2 = createRuntime(d);
    await rt2.ready; await rt2.openWorkspace('test-house');
    expect(rt2.conflicts().map(c => c.changeset.label)).toEqual(['set x']);
    expect(rt2.conflicts()[0].error).toMatch(/Zmienione równolegle/);
    expect(rt2.component(a)!.component.name).toBe('Mine');   // non-conflicting command replayed
    expect(val(rt2, a).x).toBe(2);
    rt2.resolveConflict(rt2.conflicts()[0].changeset.id, 'mine');
    expect(val(rt2, a).x).toBe(1);
    expect(rt2.conflicts()).toHaveLength(0);
  });
});

describe('#870: keep mine for several changes at once', () => {
  it('kept changes apply oldest first (the later value wins) and changes outside the clash are not lost', async () => {
    const { d, rt, a } = await seeded();
    await rt.save();
    rt.dispatch({ type: 'source.setValue', target: `test-house/${a}`, payload: { key: 'x', value: 1 } });   // conflicts below
    const b = rt.createComponent({ type: 'test.sink', name: 'Bathroom', connect: [{ target: { component: '', port: 'values' }, source: { component: a, port: 'values' }, policy: 'review' }] });
    rt.renameComponent(b, 'Bathroom R01');
    rt.dispatch({ type: 'source.setValue', target: `test-house/${a}`, payload: { key: 'x', value: 7 } });
    await rt.idle();
    const other = createRuntime({ ...d, drafts: new MemoryDraftStore() });
    await other.ready; await other.openWorkspace('test-house');
    other.dispatch({ type: 'source.setValue', target: `test-house/${a}`, payload: { key: 'x', value: 2 } });
    await other.save('partner');
    const rt2 = createRuntime(d);
    await rt2.ready; await rt2.openWorkspace('test-house');
    const ids = rt2.conflicts().map(c => c.changeset.id);
    expect(ids).toHaveLength(2);
    // keep every change, chosen newest first on screen: they apply oldest first, nothing is left to reconcile, nothing is lost
    const failures = rt2.resolveConflicts(Object.fromEntries([...ids].reverse().map(id => [id, 'mine' as const])));
    expect(failures).toEqual([]);
    expect(rt2.conflicts()).toHaveLength(0);
    expect(val(rt2, a).x).toBe(7);
    expect(rt2.component(b)!.component.name).toBe('Bathroom R01');
  });

  it('a kept change whose item is gone stays listed with its reason; take theirs clears it', async () => {
    const { d, rt, a } = await seeded();
    await rt.save();
    rt.dispatch({ type: 'source.setValue', target: `test-house/${a}`, payload: { key: 'x', value: 1 } });
    await rt.idle();
    const other = createRuntime({ ...d, drafts: new MemoryDraftStore() });
    await other.ready; await other.openWorkspace('test-house');
    other.deleteComponent(a);
    await other.save('partner');
    const rt2 = createRuntime(d);
    await rt2.ready; await rt2.openWorkspace('test-house');
    const id = rt2.conflicts()[0].changeset.id;
    const failures = rt2.resolveConflicts({ [id]: 'mine' });
    expect(failures.map(f => f.id)).toEqual([id]);
    expect(rt2.conflicts()).toHaveLength(1);
    expect(rt2.resolveConflicts({ [id]: 'theirs' })).toEqual([]);
    expect(rt2.conflicts()).toHaveLength(0);
  });
});

describe('refresh all (E06-F02-S08)', () => {
  it('plans in topo order with one consolidated impact and applies as one undo step', async () => {
    const engine = new FakeEngineEx();
    const { rt, a, s } = await seeded({ engine });
    const s2 = rt.createComponent({ type: 'test.sink', name: 'Sum2', connect: [{ target: { component: '', port: 'values' }, source: { component: s, port: 'sum' }, policy: 'review' }] });
    await rt.idle();
    expect(rt.staleConnectors().map(k => k.component).sort()).toEqual([s, s2].sort());
    const plan = await rt.planRefreshAll();
    expect(plan.commands.map(c => c.target)).toEqual([`test-house/${s}`, `test-house/${s2}`]);
    expect(plan.failures).toEqual([]);
    const n = rt.getSnapshot().undo.length;
    rt.applyRefreshAll(plan);
    await rt.idle();
    expect(rt.getSnapshot().undo.length).toBe(n + 1);
    expect(rt.staleConnectors()).toEqual([]);
    void a;
  });
});

describe('interaction preview, shadow, last impact (E06-F02-S05/S06, E06-F03-S02)', () => {
  it('coalesces evaluations during a drag and runs the full evaluation on pointer-up', async () => {
    const engine = new FakeEngine();
    const { rt, a, s } = await seeded({ engine });
    rt.updateConnector(s, rt.component(s)!.component.connectors[0].id, { policy: 'live' });
    await rt.idle();
    const n0 = engine.evaluations;
    rt.beginInteraction(a);
    for (let i = 0; i < 20; i++) rt.dispatch({ type: 'source.setValue', target: `test-house/${a}`, payload: { key: 'x', value: i } }, { group: 'drag' });
    await new Promise(r => setTimeout(r, 40));
    await rt.idle();
    expect(engine.evaluations - n0).toBeLessThanOrEqual(3);       // ≤ one per frame, not one per pointer move
    expect(rt.getSnapshot().outputs[s].sum).toEqual({ total: 19 });
    rt.endInteraction();
    await rt.idle();
    expect(rt.getSnapshot().outputs[s].sum).toEqual({ total: 19 });
    expect(rt.getSnapshot().undo.at(-1)!.commands).toHaveLength(20);   // one undo step
  });
  it('shadow shows the consequence of accepting without persisting it', async () => {
    const engine = new FakeEngineEx();
    const { rt, s } = await seeded({ engine });
    const before = rt.getSnapshot().current;
    const sh = await rt.shadow(s);
    expect(sh.component).toBe(s);   // the fake engine does not gate review outputs; real-engine coverage in shell smoke
    expect(rt.getSnapshot().current).toBe(before);
  });
  it('last impact lists affected dependents', async () => {
    const { rt, a } = await seeded();
    const li = await rt.lastImpact();
    expect(li!.changeset.commands[0].target).toBe(`test-house/${a}`);
    expect(li!.pinnedDependents).toEqual([]);
  });
});

describe('shadow with the real engine', () => {
  it('reports what accepting the review update changes (record diff)', async () => {
    const { createEngine } = await import('../engine/engine');
    const { surveyType, modelType, registryOf, readings, roomsDef } = await import('../engine/testkit');
    const rt = createRuntime(deps({ engine: createEngine(), registry: registryOf(surveyType, modelType) }));
    await rt.ready;
    await rt.createWorkspace({ name: 'Shadow' });
    rt.transact('seed', [
      { type: 'core.createComponent', target: 'shadow/', payload: { id: 'svy', type: 'test.survey', name: 'Survey', parts: { readings: readings() } } },
      { type: 'core.createComponent', target: 'shadow/', payload: { id: 'mdl', type: 'test.model', name: 'Model', parts: { rooms: roomsDef } } },
      { type: 'core.connect', target: 'shadow/mdl', payload: { connector: { id: 'c-m', target: { port: 'measurements' }, source: { component: 'svy', port: 'measurements' }, policy: 'review' } } },
    ]);
    await rt.idle();
    rt.refresh('mdl'); await rt.idle();
    expect(rt.getSnapshot().statuses.mdl.freshness).toBe('fresh');
    rt.dispatch({ type: 'core.replaceDefinition', target: 'shadow/svy', payload: { parts: { readings: readings(2800) } } });
    await rt.idle();
    expect(rt.getSnapshot().statuses.mdl.freshness).toBe('stale');
    const sh = await rt.shadow('mdl');
    expect(sh.text).toBe('R1: area_m2 6.36 → 6.72, perimeter_mm 10100 → 10400');
    expect(rt.getSnapshot().statuses.mdl.freshness).toBe('stale');   // not persisted
  });
});

describe('workspace ZIP export (E02-F04-S02)', () => {
  it('re-imports into an empty store with identical definition hashes and no engine cache', async () => {
    const { definitionHash } = await import('../engine/engine');
    const { readZip, entryText } = await import('../store/zip');
    const { rt, a, s } = await seeded();
    const file = new File([new Uint8Array([9, 8, 7])], 'szkic.png', { type: 'image/png' });
    const st = await rt.stageFile(a, file);
    rt.dispatch({ type: 'core.updateSettings', target: `test-house/${a}`, payload: { settings: { photo: st.path } } });
    await rt.save();
    const zip = await rt.exportWorkspaceZip();
    const entries = readZip(new Uint8Array(await zip.arrayBuffer()));
    expect(entries.map(e => e.path)).toContain(st.path);
    expect(entries.filter(e => e.path.endsWith('component.yaml')).every(e => !/^state:/m.test(entryText(e)))).toBe(true);
    const fresh = createRuntime(deps());
    await fresh.ready;
    expect(await fresh.importWorkspaceZip(zip)).toBe('test-house');
    await fresh.openWorkspace('test-house');
    for (const id of [a, s]) {
      const x = rt.component(id)!, y = fresh.component(id)!;
      expect(await definitionHash(y.component, y.parts)).toBe(await definitionHash(x.component, x.parts));
    }
    await expect(fresh.importWorkspaceZip(zip)).rejects.toThrow(/już istnieje/);
  });
});
