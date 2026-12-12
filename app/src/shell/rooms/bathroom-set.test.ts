// Usability round 3: a bathroom on its own floor (no building model) – the bathroom set makes the room's 3D model and
// the Catalog, so the tiles part sees the walls and floor that were drawn (testers got "no surfaces yet").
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
import { planBathroomFitOut } from '../../types/bathroom/template';

describe('bathroom set on a room of its own', () => {
  it('creates a 3D model from the plan and a Catalog, and the tiles part gets the room surfaces', async () => {
    const registry = createBuiltinRegistry();
    const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry, engine: createEngine(), drafts: new MemoryDraftStore(), clock: () => new Date(Date.UTC(2026, 1, 1)).toISOString() });
    await rt.ready;
    await registry.get('myhouse.floorplan')!.loadCommands?.();
    const ws = await rt.createWorkspace({ name: 'T' });
    const p = planNewRoom(rt.getSnapshot().current!, registry, roomKind('bathroom')!, { room: 'Bathroom', walls: '{room} · walls', label: 'x' });
    rt.transact('room', p.commands as never);
    rt.transact('walls', specCommands(defaultSpec('Bathroom', 'rect', [2400, 3000]), `${ws}/${p.plan}`) as never);
    await rt.idle();
    const rooms = (rt.getSnapshot().outputs as Record<string, Record<string, { rooms: { id: string; urn: string }[] }>>)[p.plan].rooms.rooms;
    const room = rooms[0];
    const plan = planBathroomFitOut(rt.getSnapshot().current!, { room: room.id, roomUrn: room.urn, rooms: { component: p.plan, port: 'rooms' }, level: { component: p.plan, port: 'level' }, locale: 'en', bathroom: p.tool }, registry);
    expect(plan.created.model).toBeTruthy();
    rt.transact(plan.label, plan.commands as never);
    await rt.idle();
    const snap = rt.getSnapshot();
    const cl = plan.created.cladding!;
    const types = Object.values(snap.current!.components).filter(c => !c.component.lifecycle.deleted).map(c => c.component.type.id);
    expect(types.filter(t => t === 'myhouse.library').length).toBe(1);
    const surf = (snap.outputs as Record<string, Record<string, { surfaces?: unknown[] }>>)[plan.created.model!].surfaces;
    expect(surf.surfaces!.length).toBeGreaterThanOrEqual(5);   // 4 walls + floor (+ ceiling)
    expect(snap.problems.filter(q => q.component === cl && q.severity === 'error')).toEqual([]);
    expect(snap.current!.components[cl].component.connectors.map(k => k.target.port).sort()).toEqual(expect.arrayContaining(['placements', 'products', 'surfaces']));
    // one undo step, pins included; the fixtures show on the plan
    expect(snap.undo.at(-1)!.commands.filter(c => c.type === 'core.pin').length).toBeGreaterThan(0);
    expect(snap.current!.components[p.plan].component.connectors.some(k => k.target.port === 'placements' && k.source.component === plan.created.furnishing)).toBe(true);
    expect(snap.problems.filter(q => q.component === p.plan && q.severity === 'error')).toEqual([]);
    // one room = one item: every part the set added is a layer of the bathroom
    for (const id of [cl, plan.created.furnishing!, plan.created.model!, p.plan]) expect(snap.current!.components[id].component.settings?.['myhouse.layerOf']).toBe(p.tool);
    expect(snap.current!.components[cl].component.name).toMatch(/· Tiles$/);
    // floor tiles show on the floor plan, inside the room (the floor surface lies in the plan frame)
    const floor = (surf.surfaces as { urn: string; kind: string }[]).find(x => x.kind === 'floor')!;
    const lib = Object.values(snap.current!.components).find(c => c.component.type.id === 'myhouse.library')!.component.id;
    const prods = (snap.outputs as Record<string, Record<string, { products?: { urn: string; category?: string }[] }>>)[lib].products.products!;
    const tile = prods.find(x => /tile/i.test(String(x.category)))!;
    await registry.get('myhouse.cladding')!.loadCommands?.();
    rt.transact('floor tile', [{ type: 'cladding.assignProduct', target: `${ws}/${cl}`, payload: { surface: floor.urn, product: tile.urn } }] as never);
    await rt.idle();
    const dr = (rt.getSnapshot().outputs as Record<string, Record<string, { items?: { cat?: string; points?: [number, number][] }[] }>>)[p.plan].drawing;
    const tiles = (dr.items ?? []).filter(i => i.cat === 'tiles');
    expect(tiles.length).toBeGreaterThan(4);
    const xs = tiles.flatMap(i => i.points ?? []).map(q => q[0]), ys = tiles.flatMap(i => i.points ?? []).map(q => q[1]);
    const poly = (rt.getSnapshot().outputs as Record<string, Record<string, { rooms: { polygon: [number, number][] }[] }>>)[p.plan].rooms.rooms[0].polygon;
    const bx = [Math.min(...poly.map(q => q[0])), Math.max(...poly.map(q => q[0])), Math.min(...poly.map(q => q[1])), Math.max(...poly.map(q => q[1]))];
    expect(xs.length).toBeGreaterThan(10);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(bx[0] - 1); expect(Math.max(...xs)).toBeLessThanOrEqual(bx[1] + 1);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(bx[2] - 1); expect(Math.max(...ys)).toBeLessThanOrEqual(bx[3] + 1);
  });
});
