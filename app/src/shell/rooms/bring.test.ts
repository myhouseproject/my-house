// A room started in a workspace of its own joins the house in ANOTHER workspace: its items are copied into the house
// workspace (ids and URNs rewritten, Catalog merged), then "Join the house" puts them on the house room and bins the
// room's own walls – through the REAL runtime, two workspaces.
import { describe, expect, it } from 'vitest';
import { createEngine } from '../../engine';
import { MemoryDraftStore } from '../../commands/drafts';
import { createBuiltinRegistry } from '../../sdk/catalog';
import { MemoryBlobStore } from '../../store/browser';
import { MemoryStore } from '../../store/versioned';
import { createRuntime } from '../../runtime/runtime';
import { roomKind } from './kinds';
import { defaultSpec, specCommands } from './shapes';
import { planNewRoom } from './plan';
import { planJoinHouse } from './join';
import { planBringRoom, roomItems } from './bring';

type Out = Record<string, Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe('bring a room from another workspace into the house', () => {
  it('copies the room items, merges the Catalog, then joins: one set of walls, furniture on the house plan', async () => {
    const registry = createBuiltinRegistry();
    const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry, engine: createEngine(), drafts: new MemoryDraftStore(), clock: () => new Date(Date.UTC(2026, 1, 1)).toISOString() });
    await rt.ready;
    for (const t of registry.list()) await t.loadCommands?.();
    // the bedroom on its own, with a bed
    const room = await rt.createWorkspace({ name: 'Bedroom' });
    const p = planNewRoom(rt.getSnapshot().current!, registry, roomKind('bedroom')!, { room: 'Bedroom', walls: '{room} · walls', label: 'x', catalog: 'Catalog' });
    rt.transact(p.label, p.commands as never);
    rt.transact('Own walls', specCommands(defaultSpec('Bedroom', 'rect', [4000, 3000]), `${room}/${p.plan}`) as never);
    await rt.idle();
    const ownRoom = (rt.getSnapshot().outputs as unknown as Out)[p.plan].rooms.rooms[0] as { id: string };
    rt.transact('Bed', [{ type: 'furnishing.place', target: `${room}/${p.tool}`, payload: { id: 'BED', product: 'generic:bed-90', room: ownRoom.id, at: [2000, 1500], rot: 0 } }] as never);
    await rt.idle();
    await rt.save('room');
    // the house in another workspace, with its own Catalog
    const house = await rt.createWorkspace({ name: 'House' });
    rt.transact('House', [{ type: 'core.createComponent', target: `${house}/`, payload: { id: 'house', type: 'myhouse.floorplan', name: 'Ground floor' } },
      { type: 'core.createComponent', target: `${house}/`, payload: { id: 'catalog', type: 'myhouse.library', name: 'Catalog' } }] as never);
    rt.transact('Walls', specCommands(defaultSpec('Bedroom', 'rect', [4000, 3000]), `${house}/house`) as never);
    await rt.idle();
    const src = await rt.readWorkspace(room);
    expect(roomItems(src.state, p.tool)).toEqual(expect.arrayContaining([p.tool, p.plan]));
    // the house Catalog keeps its own entries: only what it lacks comes from the room
    const libPart = (st: { components: Record<string, { parts: Record<string, unknown> }> }, id: string) => Object.values(st.components[id].parts)[0] as { products: { id: string; name?: string }[] };
    const srcLib = Object.values(src.state.components).find(c => c.component.type.id === 'myhouse.library')!;
    const shared = libPart(src.state as never, srcLib.component.id).products[0];
    rt.transact('House product', [{ type: 'library.import', target: `${house}/catalog`, payload: { library: { products: [{ ...shared, name: 'House own name' }] }, mode: 'merge' } }] as never);
    await rt.idle();
    const bring = planBringRoom(src.state, rt.getSnapshot().current!, p.tool);
    const imported = (bring.commands.find(c => c.type === 'library.import')?.payload as { library: { products: { id: string }[] } }).library.products;
    expect(imported.some(x => x.id === shared.id)).toBe(false);
    expect(bring.commands.filter(c => c.type === 'core.createComponent' && (c.payload as { type: string }).type === 'myhouse.library')).toEqual([]);   // one Catalog
    rt.transact('Bring', bring.commands as never);
    await rt.idle();
    let o = rt.getSnapshot().outputs as unknown as Out;
    // the copy works on its own before the join: its own walls, the bed, the Catalog of the house
    expect((o[bring.tool].placements.placements as { id: string }[]).map(x => x.id)).toEqual(['BED']);
    const st0 = rt.getSnapshot().current!;
    expect(JSON.stringify(st0.components[bring.tool])).not.toContain(`${room}/`);
    const houseRoom = o.house.rooms.rooms[0] as { urn: string; id: string };
    const join = planJoinHouse(st0, o as never, registry, bring.tool, { component: 'house', port: 'rooms', urn: houseRoom.urn, id: houseRoom.id });
    rt.transact('Join', join.commands as never);
    await rt.idle();
    const st = rt.getSnapshot().current!;
    const plans = Object.values(st.components).filter(c => !c.component.lifecycle.deleted && c.component.type.id === 'myhouse.floorplan').map(c => c.component.id);
    expect(plans).toEqual(['house']);
    o = rt.getSnapshot().outputs as unknown as Out;
    expect((o[bring.tool].placements.placements as { id: string; room: string }[])[0].room).toBe(houseRoom.urn);
    expect(st.components.house.component.connectors.some(k => k.source.component === bring.tool && k.target.port === 'placements')).toBe(true);
  });
});
