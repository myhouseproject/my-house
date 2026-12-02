import { describe, expect, it } from 'vitest';
import { canonicalJson, createEngine, createWorkerExecutor, definitionHash, diffPayload, hashValue, InThreadExecutor, serveComputeWorker, sha256Text, shortHash } from './index';
import type { ComputeExecutor } from './index';
import type { ProjectState } from '../core/model';
import { contracts } from '../contracts';
import {
  allTypes, comp, conn, edit, impureType, passType, plugin, project, readings, registryOf, roomsDef, setConnector, setParts, surveyType, throwType, badType,
} from './testkit';

const reg = allTypes();
const newEngine = () => createEngine({ purityCheck: true });

/** survey → model (policy) → schedule (live, optional element filter). */
function house(policy: 'live' | 'review' | 'pinned' = 'live', filter?: string[]): ProjectState {
  return project(
    comp('survey', 'test.survey', { parts: { readings: readings() } }),
    comp('model', 'test.model', { parts: { rooms: roomsDef }, connectors: [conn('c-m', 'measurements', 'survey', 'measurements', policy)] }),
    comp('schedule', 'test.schedule', { connectors: [conn('c-r', 'rooms', 'model', 'rooms', 'review', filter ? { filter: { kind: 'elements', urns: filter } } : {})] }),
  );
}

/** Accept the current input hash of every review/pinned connector (what runtime.refresh/pin will do). */
async function acceptAll(state: ProjectState): Promise<ProjectState> {
  const e = createEngine({ purityCheck: false });
  let s = state;
  for (const id of Object.keys(s.components)) for (const k of s.components[id].component.connectors) {
    if (k.policy === 'live') continue;
    const h = await e.inputHash(s, reg, id, k.id);
    s = setConnector(s, id, k.id, k.policy === 'review'
      ? { accepted: { outputHash: h, at: '2026-01-02T00:00:00Z', by: 'owner' } }
      : { pin: { outputHash: h, at: '2026-01-02T00:00:00Z' } });
  }
  return s;
}

describe('canonical JSON and SHA-256', () => {
  it('is independent of key order and drops undefined members', async () => {
    const a = { b: 1, a: { y: [1, 2, { q: 1, p: 2 }], x: 'é' }, u: undefined };
    const b = { a: { x: 'é', y: [1, 2, { p: 2, q: 1 }] }, b: 1 };
    expect(canonicalJson(a)).toBe('{"a":{"x":"é","y":[1,2,{"p":2,"q":1}]},"b":1}');
    expect(await hashValue(a)).toBe(await hashValue(b));
    expect(canonicalJson(-0)).toBe('0');
    expect(() => canonicalJson({ x: NaN })).toThrow();
  });
  it('uses WebCrypto SHA-256 with a sha256: prefix (known vector)', async () => {
    expect(await sha256Text('abc')).toBe('sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(shortHash(await sha256Text('abc'))).toBe('ba7816bf8f01cfea');
  });
  it('definitionHash ignores state, lifecycle.modified, connector accepted and pin.at', async () => {
    const lc = comp('model', 'test.model', { parts: { rooms: roomsDef }, connectors: [conn('c', 'measurements', 'survey', 'measurements', 'pinned', { pin: { outputHash: 'sha256:aa', at: 't1' } })] });
    const h0 = await definitionHash(lc.component, lc.parts);
    const noisy = {
      ...lc.component,
      state: { definitionHash: 'sha256:x', outputs: {} },
      lifecycle: { ...lc.component.lifecycle, modified: { at: '2030-01-01T00:00:00Z', by: 'someone' } },
      connectors: [{ ...lc.component.connectors[0], pin: { outputHash: 'sha256:aa', at: 't2' }, accepted: { outputHash: 'sha256:bb', at: 't', by: 'owner' } }],
    };
    expect(await definitionHash(noisy, { rooms: JSON.parse(JSON.stringify(roomsDef)) })).toBe(h0);
    expect(await definitionHash({ ...lc.component, settings: { k: 1 } }, lc.parts)).not.toBe(h0);
    expect(await definitionHash(lc.component, { rooms: [] })).not.toBe(h0);
    expect(await definitionHash({ ...lc.component, connectors: [{ ...lc.component.connectors[0], pin: { outputHash: 'sha256:cc', at: 't1' } }] }, lc.parts)).not.toBe(h0);
  });
  it('same state gives the same hashes on every evaluation and engine instance', async () => {
    const r1 = await newEngine().evaluate(house(), reg);
    const r2 = await createEngine({ memo: false }).evaluate(house(), reg);
    expect(r2.hashes).toEqual(r1.hashes);
    expect(r1.hashes.model.outputs.rooms).toMatch(/^sha256:[0-9a-f]{64}$/);
  });
});

describe('port graph', () => {
  it('topological order, reverse index and port-level precision', () => {
    const e = newEngine(), g = e.graph(house(), reg);
    expect(g.topo.indexOf('survey.measurements')).toBeLessThan(g.topo.indexOf('model.rooms'));
    expect(g.topo.indexOf('model.rooms')).toBeLessThan(g.topo.indexOf('schedule.table'));
    expect(g.reverse.get('survey.measurements')).toEqual(['model.rooms']);   // levels does not depend on the input
    expect(g.nodes.get('model.levels')!.deps).toEqual([]);
  });
  it('refuses a cycle and returns the closing path', () => {
    const s = project(
      comp('a', 'test.pass'), comp('b', 'test.pass', { connectors: [conn('c1', 'in', 'a', 'out')] }),
      comp('c', 'test.pass', { connectors: [conn('c2', 'in', 'b', 'out')] }),
    );
    const e = newEngine();
    expect(e.wouldCycle(s, reg, { component: 'c', port: 'out' }, { component: 'a', port: 'in' })).toEqual({ ok: false, path: ['c.out', 'a.out', 'b.out', 'c.out'] });
    expect(e.wouldCycle(s, reg, { component: 'a', port: 'out' }, { component: 'a', port: 'in' })).toEqual({ ok: false, path: ['a.out', 'a.out'] });
    // 'meta' does not depend on the input → no cycle at port level
    expect(e.wouldCycle(s, reg, { component: 'c', port: 'meta' }, { component: 'a', port: 'in' }).ok).toBe(true);
    expect(e.wouldCycle(s, reg, { component: 'a', port: 'out' }, { component: 'c', port: 'in' }).ok).toBe(true);
  });
  it('an existing cycle becomes an error, never a crash', async () => {
    const s = project(comp('a', 'test.pass', { connectors: [conn('c1', 'in', 'b', 'out')] }), comp('b', 'test.pass', { connectors: [conn('c2', 'in', 'a', 'out')] }));
    const r = await newEngine().evaluate(s, reg);
    expect(r.statuses.a.freshness).toBe('error');
    expect(r.problems.some(p => p.id === 'a:cycle:out')).toBe(true);
    expect(r.outputs.a.meta).toBeDefined();
  });
});

describe('freshness', () => {
  it('live: recomputes automatically and stays fresh', async () => {
    const e = newEngine();
    const s0 = await acceptAll(house('live'));
    const r0 = await e.evaluate(s0, reg);
    expect(r0.statuses.model.freshness).toBe('fresh');
    const r1 = await e.evaluate(setParts(s0, 'survey', { readings: readings(3000) }), reg);
    expect(r1.statuses.model.freshness).toBe('fresh');
    expect((r1.outputs.model.rooms as { rooms: { area_m2: number }[] }).rooms[0].area_m2).toBeCloseTo(7.2);
    expect(r1.hashes.model.outputs.rooms).not.toBe(r0.hashes.model.outputs.rooms);
    expect(r1.hashes.model.outputs.levels).toBe(r0.hashes.model.outputs.levels);
  });
  it('review: stale after an upstream change, fresh again after accepting', async () => {
    const e = newEngine();
    const s0 = await acceptAll(house('review'));
    expect((await e.evaluate(s0, reg)).statuses.model.freshness).toBe('fresh');
    const s1 = setParts(s0, 'survey', { readings: readings(3000) });
    const r1 = await e.evaluate(s1, reg);
    expect(r1.statuses.model.freshness).toBe('stale');
    expect(r1.statuses.model.ports.find(p => p.port === 'levels')!.freshness).toBe('fresh');
    // shadow compute: the consequence is visible before accepting
    expect((r1.outputs.model.rooms as { rooms: { area_m2: number }[] }).rooms[0].area_m2).toBeCloseTo(7.2);
    expect((await e.evaluate(await acceptAll(s1), reg)).statuses.model.freshness).toBe('fresh');
  });
  it('review: never accepted → fresh (nothing to review yet; uses the current output)', async () => {
    expect((await newEngine().evaluate(house('review'), reg)).statuses.model.freshness).toBe('fresh');
  });
  it('review: accepted, then the source moves → stale', async () => {
    const e = newEngine();
    const s0 = await acceptAll(house('review'));
    expect((await e.evaluate(s0, reg)).statuses.model.freshness).toBe('fresh');
    expect((await e.evaluate(setParts(s0, 'survey', { readings: readings(3000) }), reg)).statuses.model.freshness).toBe('stale');
  });
  it('pinned: pinned-behind when the source moves; computes with the pinned payload', async () => {
    const e = newEngine();
    const s0 = await acceptAll(house('pinned'));
    const r0 = await e.evaluate(s0, reg);
    expect(r0.statuses.model.freshness).toBe('fresh');
    const r1 = await e.evaluate(setParts(s0, 'survey', { readings: readings(3000) }), reg);
    expect(r1.statuses.model.freshness).toBe('pinned-behind');
    expect(r1.outputs.model.rooms).toEqual(r0.outputs.model.rooms);
    expect(r1.hashes.model.outputs.rooms).toBe(r0.hashes.model.outputs.rooms);
  });
  it('to_verify readings mark the producer to_verify', async () => {
    const s = setParts(await acceptAll(house()), 'survey', { readings: readings(2650, 2400, 4000, 3000, 'to_verify') });
    expect((await newEngine().evaluate(s, reg)).statuses.survey.freshness).toBe('to_verify');
  });
  it('planned components are planned and feed incomplete consumers', async () => {
    const s = edit(await acceptAll(house()), 'survey', c => ({ ...c, component: { ...c.component, lifecycle: { ...c.component.lifecycle, planned: true } } }));
    const r = await newEngine().evaluate(s, reg);
    expect(r.statuses.survey.freshness).toBe('planned');
    expect(r.statuses.model.freshness).toBe('incomplete');
  });
});

describe('incomplete vs blocked', () => {
  it('required input not connected → incomplete (cheap ports still compute)', async () => {
    const s = project(comp('model', 'test.model', { parts: { rooms: roomsDef } }));
    const r = await newEngine().evaluate(s, reg);
    expect(r.statuses.model.freshness).toBe('incomplete');
    expect(r.outputs.model.levels).toBeDefined();
    expect(r.outputs.model.rooms).toBeUndefined();
    expect(r.problems.find(p => p.id === 'model:missing-input:measurements')?.severity).toBe('info');
  });
  it('broken connectors → blocked: missing, deleted, wrong port, contract mismatch, cross-workspace', async () => {
    const e = newEngine();
    const cases: [ProjectState, RegExp][] = [
      [setConnector(house(), 'model', 'c-m', { source: { component: 'ghost', port: 'measurements' } }), /does not exist/],
      [edit(house(), 'survey', c => ({ ...c, component: { ...c.component, lifecycle: { ...c.component.lifecycle, deleted: { at: 't', by: 'owner' } } } })), /deleted/],
      [setConnector(house(), 'model', 'c-m', { source: { component: 'survey', port: 'nope' } }), /no output port/],
      [setConnector(house(), 'schedule', 'c-r', { source: { component: 'model', port: 'levels' } }), /needs RoomSet@\^1/],
      [setConnector(house(), 'model', 'c-m', { source: { component: 'library/survey', port: 'measurements' } }), /cross-workspace/],
    ];
    for (const [s, msg] of cases) {
      const r = await e.evaluate(s, reg);
      expect(r.statuses.model.freshness === 'blocked' || r.statuses.schedule.freshness === 'blocked').toBe(true);
      expect(r.problems.some(p => msg.test(p.message)), String(msg)).toBe(true);
    }
  });
  it('compute that throws → error; downstream → blocked', async () => {
    const s = project(comp('t', 'test.throw'), comp('p', 'test.pass', { connectors: [conn('c', 'in', 't', 'out')] }));
    const r = await newEngine().evaluate(s, registryOf(throwType, passType));
    expect(r.statuses.t.freshness).toBe('error');
    expect(r.statuses.t.ports[0].error).toBe('boom');
    expect(r.statuses.p.freshness).toBe('blocked');
  });
});

describe('output contract validation', () => {
  it('a payload violating its contract sets the port to error with plugin and port named', async () => {
    const s = project(comp('bad', 'test.bad'), comp('schedule', 'test.schedule', { connectors: [conn('c', 'rooms', 'bad', 'rooms')] }));
    const r = await newEngine().evaluate(s, registryOf(badType, scheduleTypeOnly()));
    expect(r.statuses.bad.freshness).toBe('error');
    const p = r.problems.find(x => x.id === 'bad:contract:rooms')!;
    expect(p.message).toMatch(/test\.bad › rooms: output violates RoomSet@1\.0\.0/);
    expect(r.outputs.bad.rooms).toBeUndefined();
    expect(r.statuses.schedule.freshness).toBe('blocked');
  });
});
function scheduleTypeOnly() { return allTypes().get('test.schedule')!; }

describe('purity guard', () => {
  it('flags non-deterministic compute as a problem', async () => {
    const r = await createEngine({ purityCheck: true }).evaluate(project(comp('x', 'test.impure')), registryOf(impureType));
    expect(r.problems.find(p => p.id === 'x:impure:out')?.message).toMatch(/not deterministic/);
    const ok = await createEngine({ purityCheck: true }).evaluate(house(), reg);
    expect(ok.problems.filter(p => p.id.includes('impure'))).toEqual([]);
  });
});

describe('projected hash for element filters', () => {
  it('changing a record outside the filter does not stale the consumer; changing a filtered one does', async () => {
    const e = newEngine();
    const s0 = await acceptAll(house('live', ['demo-house/model#R1']));
    const r0 = await e.evaluate(s0, reg);
    expect(r0.statuses.schedule.freshness).toBe('fresh');
    expect((r0.outputs.schedule.table as { rows: unknown[] }).rows).toHaveLength(1);
    // R2 changes (w2): model output hash moves, but the R1 projection does not
    const r1 = await e.evaluate(setParts(s0, 'survey', { readings: readings(2650, 2400, 5000) }), reg);
    expect(r1.hashes.model.outputs.rooms).not.toBe(r0.hashes.model.outputs.rooms);
    expect(r1.statuses.schedule.freshness).toBe('fresh');
    expect(r1.hashes.schedule.outputs.table).toBe(r0.hashes.schedule.outputs.table);
    // R1 changes (w1) → stale
    const r2 = await e.evaluate(setParts(s0, 'survey', { readings: readings(3000) }), reg);
    expect(r2.statuses.schedule.freshness).toBe('stale');
  });
  it('an unfiltered review consumer goes stale on any upstream change', async () => {
    const e = newEngine();
    const s0 = await acceptAll(house('live'));
    const r1 = await e.evaluate(setParts(s0, 'survey', { readings: readings(2650, 2400, 5000) }), reg);
    expect(r1.statuses.schedule.freshness).toBe('stale');
  });
  it('a filter matching nothing is a warning', async () => {
    const r = await newEngine().evaluate(await acceptAll(house('live', ['demo-house/model#R9'])), reg);
    expect(r.problems.find(p => p.id === 'schedule:filter-empty:c-r')?.severity).toBe('warning');
  });
});

describe('quickStatus (no compute)', () => {
  it('fresh after saving state; stale after a definition or upstream change', async () => {
    const e = newEngine();
    let s = await acceptAll(house('review'));
    const r = await e.evaluate(s, reg);
    for (const id of Object.keys(s.components)) s = edit(s, id, c => ({ ...c, component: { ...c.component, state: e.stateFor(r, id, 't')! } }));
    const q0 = await e.quickStatus(s, reg);
    expect(Object.fromEntries(Object.entries(q0).map(([k, v]) => [k, v.freshness]))).toEqual({ model: 'fresh', schedule: 'fresh', survey: 'fresh' });
    const changed = setParts(s, 'survey', { readings: readings(3000) });
    const q1 = await e.quickStatus(changed, reg);
    expect(q1.survey.freshness).toBe('stale');                // own definition changed since last compute
    expect(q1.model.freshness).toBe('fresh');                 // upstream stored hash has not moved yet
    // after a fresh evaluate + save, the review consumer shows stale without compute
    const r2 = await e.evaluate(changed, reg);
    let saved = changed;
    for (const id of Object.keys(saved.components)) saved = edit(saved, id, c => ({ ...c, component: { ...c.component, state: e.stateFor(r2, id, 't')! } }));
    const q2 = await e.quickStatus(saved, reg);
    expect(q2.model.freshness).toBe('stale');
    expect(q2.survey.freshness).toBe('fresh');
  });
  it('planned types (placeholder, no compute) report planned ports, not error (R0-IR-06)', async () => {
    const placeholder = { ...plugin('test.placeholder', { inputs: [{ name: 'in', contract: 'Table@^1', cardinality: '1', required: true }], outputs: [] }), outputs: {} };
    placeholder.manifest = { ...placeholder.manifest, maturity: 'planned', ports: { ...placeholder.manifest.ports, outputs: [{ name: 'out', contract: 'Table@1.0.0', cost: 'cheap', label: { pl: 'x', en: 'x' } }] } };
    const r2 = registryOf(passType, placeholder);
    const s = project(comp('src', 'test.pass'), comp('ph', 'test.placeholder'), comp('consumer', 'test.pass', { connectors: [conn('c', 'in', 'ph', 'out')] }));
    const r = await newEngine().evaluate(s, r2);
    expect(r.statuses.ph.freshness).toBe('planned');
    expect(r.statuses.ph.ports).toEqual([{ port: 'out', freshness: 'planned' }]);
    expect(r.problems.filter(p => p.component === 'ph')).toEqual([]);           // no 'no compute' error, no missing-input info
    expect(r.statuses.consumer.ports[0], JSON.stringify(r.statuses.consumer)).toMatchObject({ freshness: 'fresh' });  // optional input from a planned source → computes without it
    const q = await newEngine().quickStatus(s, r2);
    expect(q.ph).toMatchObject({ freshness: 'planned', ports: [{ port: 'out', freshness: 'planned' }] });
    // a non-planned type with a missing compute is still an error
    const broken = { ...placeholder, manifest: { ...placeholder.manifest, maturity: 'basic' as const } };
    const rb = await newEngine().evaluate(s, registryOf(passType, broken));
    expect(rb.statuses.ph.freshness).toBe('error');
  });
  it('reports planned, incomplete and blocked structurally', async () => {
    const s = project(comp('model', 'test.model', { parts: { rooms: roomsDef } }), comp('p', 'test.pass', { planned: true }),
      comp('schedule', 'test.schedule', { connectors: [conn('c', 'rooms', 'ghost', 'rooms')] }));
    const q = await newEngine().quickStatus(s, reg);
    expect(q.model.freshness).toBe('incomplete');
    expect(q.p.freshness).toBe('planned');
    expect(q.schedule.freshness).toBe('blocked');
  });
});

describe('impact dry-run', () => {
  it('diffs outputs record-by-record and classifies by policy', async () => {
    const e = newEngine();
    const before = await acceptAll(house('live'));
    const after = setParts(before, 'survey', { readings: readings(3000) });
    const rep = await e.impact(before, after, reg);
    const model = rep.items.find(i => i.component === 'model' && i.port === 'rooms')!;
    expect(model).toMatchObject({ change: 'recomputed', policy: 'live', recordsChanged: 1 });
    expect(model.summary).toMatch(/R1: area_m2 6\.36 → 7\.2/);
    expect(rep.items.find(i => i.component === 'schedule')).toMatchObject({ change: 'needs-update', policy: 'review', recordsChanged: 1 });
    expect(rep.items.find(i => i.component === 'survey')).toMatchObject({ change: 'recomputed', summary: 'w1: value_mm 2650 → 3000' });
    expect(rep.items.some(i => i.port === 'levels')).toBe(false);
  });
  it('reports pinned-behind, blocked and problems added/removed', async () => {
    const e = newEngine();
    const before = await acceptAll(house('pinned'));
    const rep = await e.impact(before, setParts(before, 'survey', { readings: readings(3000, 2500, 4100) }), reg);
    expect(rep.items.find(i => i.component === 'model')).toMatchObject({ change: 'pinned-behind', policy: 'pinned' });
    const broken = setConnector(before, 'model', 'c-m', { source: { component: 'ghost', port: 'measurements' } });
    const rep2 = await e.impact(before, broken, reg);
    expect(rep2.items.find(i => i.component === 'model' && i.port === 'rooms')?.change).toBe('blocked');
    expect(rep2.problemsAdded.map(p => p.id)).toContain('model:broken:c-m');
    const rep3 = await e.impact(broken, before, reg);
    expect(rep3.problemsRemoved.map(p => p.id)).toContain('model:broken:c-m');
  });
  it('is deterministic when the before-state source computes slower than the after-state (pinned payload comes from before)', async () => {
    const before = await acceptAll(house('pinned'));
    const slowParts = canonicalJson(before.components.survey.parts as never);
    const inner = new InThreadExecutor();
    const slowBefore: ComputeExecutor = {
      kind: 'in-thread',
      async run(task, plugin, signal) {
        if (task.typeId === 'test.survey' && canonicalJson(task.parts as never) === slowParts) await new Promise(r => setTimeout(r, 20));
        return inner.run(task, plugin, signal);
      },
    };
    const e = createEngine({ executor: slowBefore });
    const rep = await e.impact(before, setParts(before, 'survey', { readings: readings(3000, 2500, 4100) }), reg);
    expect(rep.items.find(i => i.component === 'model')).toMatchObject({ change: 'pinned-behind', policy: 'pinned' });
    expect(rep.items.some(i => i.component === 'model' && i.change === 'recomputed')).toBe(false);
    expect(rep.problemsAdded.map(p => p.id)).not.toContain('model:pin-unavailable:c-m');
  });
  it('a pin whose payload is not cached is still pinned-behind (and says so), never silently fresh', async () => {
    const s0 = await acceptAll(house('pinned'));
    const r = await newEngine().evaluate(setParts(s0, 'survey', { readings: readings(3000) }), reg);
    expect(r.statuses.model.freshness).toBe('pinned-behind');
    expect(r.problems.map(p => p.id)).toContain('model:pin-unavailable:c-m');
  });
  it('summarises multi-record changes', () => {
    const d = diffPayload(contracts.get('RoomSet'), { rooms: [{ urn: 'a', x: 1 }, { urn: 'b', x: 1 }] }, { rooms: [{ urn: 'a', x: 2 }, { urn: 'c', x: 1 }, { urn: 'd', x: 1 }] });
    expect(d).toMatchObject({ added: ['c', 'd'], removed: ['b'], changed: ['a'], total: 4, summary: '4 records changed (2 added, 1 removed)' });
  });
});

describe('scheduling', () => {
  it('a newer evaluate cancels the superseded one; cancelled runs never resolve with results', async () => {
    const e = newEngine();
    const p1 = e.evaluate(house(), reg);
    const p2 = e.evaluate(house(), reg);
    await expect(p1).rejects.toMatchObject({ name: 'AbortError' });
    expect((await p2).statuses.survey.freshness).toBe('fresh');
  });
  it('an external AbortSignal cancels the evaluation', async () => {
    const ctl = new AbortController();
    const p = newEngine().evaluate(house(), reg, { signal: ctl.signal });
    ctl.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('the worker adapter protocol gives the same results as in-thread compute (MessageChannel)', async () => {
    const ch = new MessageChannel();
    serveComputeWorker(ch.port2 as never, reg);
    const exec = createWorkerExecutor(ch.port1 as never);
    try {
      const viaWorker = await createEngine({ executor: exec, memo: false }).evaluate(house(), reg);
      const inThread = await createEngine({ memo: false }).evaluate(house(), reg);
      expect(viaWorker.outputs).toEqual(inThread.outputs);
      expect(viaWorker.hashes).toEqual(inThread.hashes);
    } finally { exec.dispose?.(); ch.port1.close(); ch.port2.close(); }
  });
});

describe('surveys from the fixture house', () => {
  it('the survey type emits valid Measurements for the demo house', async () => {
    const { measurements } = await import('../contracts/fixtures/demo-house');
    const s = project(comp('spec-r03', 'test.survey', { parts: { readings: measurements.readings as never } }));
    const r = await newEngine().evaluate(s, registryOf(surveyType));
    expect(r.statuses['spec-r03'].freshness).toBe('to_verify');
    expect(r.problems.filter(p => p.severity === 'error')).toEqual([]);
  });
});
