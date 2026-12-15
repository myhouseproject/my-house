// #901: deleting a room that items use asks to undo, naming those items; the orphaned item says so in plain words.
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

describe('#901 deleting a room that items use', () => {
  it('names the orphaned items in the change impact and gives them a plain-language warning', async () => {
    let t = 0;
    const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry: createBuiltinRegistry(), engine: createEngine(), drafts: new MemoryDraftStore(),
      clock: () => new Date(Date.UTC(2026, 1, 1, 10, 0, t++)).toISOString() });
    await rt.ready;
    const ws = await rt.createWorkspace({ name: 'Synthetic house' });
    rt.transact('Plan', [{ type: 'core.createComponent', target: `${ws}/`, payload: { id: 'plan', type: 'myhouse.floorplan', name: 'Floor plan', settings: { level: 'L0' }, parts: demoParts() as unknown as Json } }]);
    const model = rt.createComponent({ type: 'myhouse.model', name: 'Model' });
    rt.connect({ target: { component: model, port: 'levels' }, source: { component: 'plan', port: 'level' }, policy: 'live' });
    await rt.idle();
    const rooms = ((rt.getSnapshot().outputs as unknown as Out)[model].rooms.rooms ?? []) as { urn: string; id?: string }[];
    const room = rooms[0];
    expect(room).toBeTruthy();
    const kit = rt.createComponent({ type: 'myhouse.kitchen', name: 'Kitchen' });
    rt.connect({ target: { component: kit, port: 'rooms' }, source: { component: model, port: 'rooms' }, policy: 'live', filter: { kind: 'elements', urns: [room.urn] } } as never);
    await rt.idle();
    const problems = () => (rt.getSnapshot().problems ?? []).filter(p => p.component === kit && p.id.includes(':filter-empty:'));
    expect(problems()).toHaveLength(0);
    const roomId = room.urn.split('#')[1].split('.')[0];
    rt.transact('Delete room', [{ type: 'floorplan.deleteElements', target: `${ws}/plan`, payload: { ids: [roomId] } as Json }]);
    await rt.idle();
    const li = await rt.lastImpact!();
    expect(li?.orphaned).toEqual([kit]);
    expect(problems()[0]?.message).toMatch(/^The element this item uses \(such as its room\) is no longer in Model/);
    expect(problems()[0]?.message).not.toMatch(/connector|filter/);
  });
});
