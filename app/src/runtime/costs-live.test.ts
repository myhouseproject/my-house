// #874: the cost estimate refreshes when items change, without a reload (real runtime, engine and built-in types).
import { describe, expect, it } from 'vitest';
import type { Json } from '../core/model';
import { createEngine } from '../engine';
import { MemoryDraftStore } from '../commands/drafts';
import { createBuiltinRegistry } from '../sdk/catalog';
import { MemoryBlobStore } from '../store/browser';
import { MemoryStore } from '../store/versioned';
import { createRuntime } from './runtime';
import { demoParts } from '../types/floorplan/fixtures';

type Out = Record<string, Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe('#874 estimate stays live', () => {
  it('kitchen units and tiles added after the estimate reach it without a reload', async () => {
    let t = 0;
    const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry: createBuiltinRegistry(), engine: createEngine(), drafts: new MemoryDraftStore(),
      clock: () => new Date(Date.UTC(2026, 1, 1, 10, 0, t++)).toISOString() });
    await rt.ready;
    const ws = await rt.createWorkspace({ name: 'Synthetic house' });
    rt.transact('Plan', [{ type: 'core.createComponent', target: `${ws}/`, payload: { id: 'plan', type: 'myhouse.floorplan', name: 'Plan', settings: { level: 'L0' }, parts: demoParts() as unknown as Json } }]);
    const model = rt.createComponent({ type: 'myhouse.model', name: 'Model' });
    rt.connect({ target: { component: model, port: 'levels' }, source: { component: 'plan', port: 'level' }, policy: 'live' });
    const kit = rt.createComponent({ type: 'myhouse.kitchen', name: 'Kitchen' });
    rt.connect({ target: { component: kit, port: 'rooms' }, source: { component: model, port: 'rooms' }, policy: 'live' });
    const fin = rt.createComponent({ type: 'myhouse.cladding', name: 'Finishes' });
    rt.connect({ target: { component: fin, port: 'surfaces' }, source: { component: model, port: 'surfaces' }, policy: 'live' });
    await rt.idle();
    const costs = rt.createComponent({ type: 'myhouse.costs', name: 'Estimate' });
    for (const src of ['plan', kit, fin]) {
      const req = { target: { component: costs, port: 'quantities' }, source: { component: src, port: 'quantities' } };
      if (rt.canConnect(req).ok) rt.connect(req);
    }
    await rt.idle();
    const lines = () => ((rt.getSnapshot().outputs as unknown as Out)[costs]?.budget?.lines ?? []) as { id: string }[];
    const before = lines().length;
    rt.transact('Units', [
      { type: 'kitchen.addRun', target: `${ws}/${kit}`, payload: { id: 'C1', room: 'R01', wall: 'S1', start: 0 } as Json },
      { type: 'kitchen.insertUnit', target: `${ws}/${kit}`, payload: { run: 'C1', type: 'base', width: 600, id: 'D1' } as Json },
      { type: 'cladding.addProduct', target: `${ws}/${fin}`, payload: { id: 'tile', name: 'Tile', kind: 'tile', length_mm: 600, width_mm: 600, pack: { pcs: 4 } } as Json },
      { type: 'cladding.assignProduct', target: `${ws}/${fin}`, payload: { surface: `${ws}/plan#R01.F`, product: 'tile', productKind: 'tile' } as Json },
    ]);
    await rt.idle();
    expect(lines().length).toBeGreaterThan(before);
    expect(lines().some(l => l.id.endsWith('#kit.base-600'))).toBe(true);
    expect(lines().some(l => /:tile:/.test(l.id))).toBe(true);
    // the Finishes lines come in by the Finishes connector (the editor groups them under Finishes, not the floor plan)
    const { estimate } = await import('../types/costs/compute');
    const st = rt.getSnapshot().current!.components[costs];
    const finConnector = st.component.connectors.find(k => k.source.component === fin)!.id;
    const ins = { quantities: st.component.connectors.filter(k => k.target.port === 'quantities').map(k => ({ connectorId: k.id, payload: (rt.getSnapshot().outputs as unknown as Out)[k.source.component].quantities })) };
    const { CostsPart } = await import('../types/costs/model');
    const rows = estimate(CostsPart.parse({}), ins as never).rows;
    expect(rows.filter(r => /:tile:/.test(r.key)).every(r => r.via === finConnector)).toBe(true);
  });
});
