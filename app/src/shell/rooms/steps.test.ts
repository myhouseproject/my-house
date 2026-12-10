// Step flow of a room (feature 2) and the 'room' stage set: ticked from the data through the REAL runtime.
import { describe, expect, it } from 'vitest';
import { createEngine } from '../../engine';
import { MemoryDraftStore } from '../../commands/drafts';
import { createBuiltinRegistry } from '../../sdk/catalog';
import { MemoryBlobStore } from '../../store/browser';
import { MemoryStore } from '../../store/versioned';
import { createRuntime } from '../../runtime/runtime';
import { roomKind } from './kinds';
import { planNewRoom } from './plan';
import { defaultSpec, specCommands } from './shapes';
import { planRoomView, roomSteps } from './steps';
import { STAGE_SETS, startingPointAmender, startingPointOf } from '../../flows/stages';

async function setup() {
  const registry = createBuiltinRegistry();
  const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry, engine: createEngine(), drafts: new MemoryDraftStore(), clock: () => new Date(Date.UTC(2026, 1, 1)).toISOString() });
  await rt.ready;
  for (const t of ['myhouse.floorplan', 'myhouse.furnishing']) await registry.get(t)!.loadCommands?.();
  const ws = await rt.createWorkspace({ name: 'T' });
  return { rt, registry, ws };
}

describe('room steps', () => {
  it('Shape → Style → Furnish → View tick from the data; View makes a 3D item in the room folder', async () => {
    const { rt, registry, ws } = await setup();
    const p = planNewRoom(rt.getSnapshot().current!, registry, roomKind('bedroom')!, { room: 'Bedroom', walls: '{room} · walls', label: 'x' });
    rt.transact('room', p.commands as never);
    let s = roomSteps(rt.getSnapshot().current!, p.tool)!;
    expect(s.steps.map(x => `${x.id}:${x.done}`)).toEqual(['shape:false', 'style:false', 'furnish:false', 'view:false']);
    expect(s.current).toBe('style');
    expect(roomSteps(rt.getSnapshot().current!, p.plan)!.current).toBe('shape');
    rt.transact('shape', specCommands(defaultSpec('Bedroom', 'rect', [4000, 3500]), `${ws}/${p.plan}`) as never);
    rt.transact('style', [{ type: 'furnishing.setSettings', target: `${ws}/${p.tool}`, payload: { style: 'boho' } }] as never);
    rt.transact('bed', [{ type: 'furnishing.place', target: `${ws}/${p.tool}`, payload: { product: 'generic:bed-160', room: 'R01', at: [2000, 1500] } }] as never);
    s = roomSteps(rt.getSnapshot().current!, p.tool)!;
    expect(s.steps.filter(x => x.done).map(x => x.id)).toEqual(['shape', 'style', 'furnish']);
    expect(s.next).toBe('view');
    const v = planRoomView(rt.getSnapshot().current!, s, 'Bedroom · 3D')!;
    rt.transact('3d', v.commands as never);
    await rt.idle();
    const snap = rt.getSnapshot();
    expect(snap.current!.components[v.id].component.folder).toBe(snap.current!.components[p.tool].component.folder);
    expect(roomSteps(snap.current!, v.id)!.current).toBe('view');
    expect(roomSteps(snap.current!, p.tool)!.steps.every(x => x.done)).toBe(true);
    expect(snap.problems.filter(q => q.component === v.id && q.severity === 'error')).toEqual([]);
  });
  it('a workspace of rooms uses the room stages, also when the first change recorded a house', async () => {
    const { rt, registry } = await setup();
    const p = planNewRoom(rt.getSnapshot().current!, registry, roomKind('kitchen')!, { room: 'Kitchen', walls: '{room} · walls', label: 'x' });
    const amend = startingPointAmender(rt.getSnapshot().current!, p.commands as never)!;
    expect(JSON.stringify(amend[0].payload)).toContain('"startingPoint":"room"');
    rt.transact('room', p.commands as never);
    const st = rt.getSnapshot().current!;
    expect(startingPointOf(st)).toBe('room');
    expect(STAGE_SETS.room.stages.map(x => x.id)).toEqual(['shape', 'furnish', 'view']);
    expect(startingPointOf({ ...st, workspace: { ...st.workspace, settings: { startingPoint: 'new-house' } } })).toBe('room');
    expect(startingPointOf({ ...st, workspace: { ...st.workspace, settings: { startingPoint: 'renovation' } } })).toBe('renovation');
  });
});
