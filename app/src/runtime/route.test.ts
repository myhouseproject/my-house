import { describe, expect, it } from 'vitest';
import { createRuntime } from './runtime';
import { fakeRegistry, FakeEngine } from './fakes';
import { MemoryStore } from '../store/versioned';
import { MemoryBlobStore } from '../store/browser';
import { MemoryDraftStore } from '../commands/drafts';
import { checkRoute, ownerOfUrn, upstreamOf } from '../commands/route';

let t = 0;
async function setup() {
  const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry: fakeRegistry(), engine: new FakeEngine(), drafts: new MemoryDraftStore(), clock: () => new Date(Date.UTC(2026, 1, 1, 0, 0, t++)).toISOString() });
  await rt.ready;
  await rt.createWorkspace({ name: 'Route house' });
  const a = rt.createComponent({ type: 'test.source', name: 'Plan' });
  const s = rt.createComponent({ type: 'test.sink', name: 'Model', connect: [{ target: { component: '', port: 'values' }, source: { component: a, port: 'values' }, policy: 'live' }] });
  const other = rt.createComponent({ type: 'test.source', name: 'Unrelated' });
  await rt.idle();
  return { rt, a, s, other };
}

describe('routed edits (dispatchTo)', () => {
  it('routes to an upstream source through the same undo stack', async () => {
    const { rt, a, s } = await setup();
    const n = rt.getSnapshot().undo.length;
    rt.dispatchTo(s, `route-house/${a}#x`, 'source.setValue', { key: 'x', value: 7 });
    expect((rt.component(a)!.parts['values.yaml'] as { values: { x: number } }).values.x).toBe(7);
    expect(rt.getSnapshot().undo.length).toBe(n + 1);
    expect(rt.getSnapshot().undo.at(-1)!.commands[0].target).toBe(`route-house/${a}`);
    rt.undo();
    expect((rt.component(a)!.parts['values.yaml'] as { values: Record<string, number> }).values.x).toBeUndefined();
  });
  it('refuses a component that is not upstream, with a clear reason', async () => {
    const { rt, a, s, other } = await setup();
    expect(() => rt.dispatchTo(s, other, 'source.setValue', { key: 'x', value: 1 })).toThrow(/not an upstream source/);
    expect(() => rt.dispatchTo(a, s, 'source.setValue', {})).toThrow(/not an upstream source/);
    expect(() => rt.dispatchTo(s, 'elsewhere/plan', 'source.setValue', {})).toThrow(/workspace elsewhere/);
    expect(() => rt.dispatchTo(s, 'ghost', 'source.setValue', {})).toThrow(/does not exist/);
  });
  it('helpers', async () => {
    const { rt, a, s } = await setup();
    const st = rt.getSnapshot().current!;
    expect([...upstreamOf(st, s)]).toEqual([a]);
    expect(checkRoute(st, s, s)).toEqual({ ok: true, target: s });
    expect(ownerOfUrn('ws/plan-ground#W12')).toBe('plan-ground');
  });
});
