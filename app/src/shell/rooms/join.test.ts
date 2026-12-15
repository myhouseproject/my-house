// "Join the house" (owner rule 2026-12-12: nothing is duplicated): a room drawn on its own floor moves onto the house
// room; its items keep their data, point at the house room, and the own walls go – through the REAL runtime.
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
import { fitRoom, planJoinHouse, rewritePart } from './join';

type Out = Record<string, Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
async function setup() {
  const registry = createBuiltinRegistry();
  const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry, engine: createEngine(), drafts: new MemoryDraftStore(), clock: () => new Date(Date.UTC(2026, 1, 1)).toISOString() });
  await rt.ready;
  for (const t of ['myhouse.floorplan', 'myhouse.furnishing']) await registry.get(t)!.loadCommands?.();
  const ws = await rt.createWorkspace({ name: 'T' });
  return { rt, registry, ws };
}

describe('fitRoom', () => {
  it('lays an outline onto the same outline turned and moved', () => {
    const a: [number, number][] = [[0, 0], [4000, 0], [4000, 3000], [0, 3000]];
    const b: [number, number][] = [[5000, 1000], [8000, 1000], [8000, 5000], [5000, 5000]];
    const f = fitRoom(a, b);
    expect(f.turn === 90 || f.turn === 270).toBe(true);
    expect(f.sizeDiff).toBe(0);
    expect(fitRoom(a, a)).toEqual({ turn: 0, move: [0, 0], sizeDiff: 0 });
  });
});

describe('rewritePart', () => {
  const walls = new Map([['S1', { label: 'S3', host: 'Z09', du: 100, len: 2000, hostLen: 2200 }], ['#op:D1', { label: 'D4', du: 0, len: 0, hostLen: 0 }]]);
  const ctx = { ownRoom: 'R01', houseRoom: 'R07', ownPrefix: 'w/own#', housePrefix: 'w/house#', walls, fit: { turn: 0 as const, move: [1000, 500] as [number, number], sizeDiff: 0 } };
  it('moves room things, keeps pattern tiles, maps walls, openings and kitchen runs', () => {
    const misses = new Set<string>();
    const out = rewritePart({
      items: [{ id: 'A', room: 'R01', at: [10, 20], rot: 5 }, { id: 'B', room: 'R01', host: { wall: 'S1', u: 300, from: 'end', gap: 0, onWall: 'W3' }, rot: 0 }],
      patterns: [{ unit: { tiles: [{ at: [0, 300], rot: 90 }] } }],
      runs: [{ id: 'K', room: 'R01', wall: 'S1', start: 50, base: [], upper: [] }],
      surface: 'w/own#R01.D1.reveal.left',
    }, { ...ctx, misses }) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(out.items[0]).toMatchObject({ room: 'R07', at: [1010, 520], rot: 5 });
    // 300 from the end of a 2000 wall = 1700 from its start, +100 on the house wall, = 400 from the end of 2200
    expect(out.items[1].host).toEqual({ wall: 'S3', u: 400, from: 'end', gap: 0, onWall: 'Z09' });
    expect(out.patterns[0].unit.tiles[0]).toEqual({ at: [0, 300], rot: 90 });
    expect(out.runs[0]).toMatchObject({ wall: 'S3', start: 150 });
    expect(out.surface).toBe('w/house#R07.D4.reveal.left');
    expect(misses.size).toBe(0);
    rewritePart({ items: [{ id: 'C', room: 'R01', host: { wall: 'S9', u: 0, from: 'start', gap: 0 } }], s: 'w/own#R01.O7.reveal.head' }, { ...ctx, misses });
    expect([...misses].sort()).toEqual(['O7', 'S9']);
  });
});

describe('join the house (real runtime)', () => {
  it('moves the furniture onto the house room, rewires the item and bins the own walls', async () => {
    const { rt, registry, ws } = await setup();
    // the house: a bedroom drawn the other way round (3000 × 4000)
    rt.transact('House', [{ type: 'core.createComponent', target: `${ws}/`, payload: { id: 'house', type: 'myhouse.floorplan', name: 'Ground floor' } }]);
    rt.transact('Walls', specCommands(defaultSpec('Bedroom', 'rect', [3000, 4000]), `${ws}/house`) as never);
    // the same bedroom started on its own (4000 × 3000), with a bed in the middle and a wardrobe on wall S1
    const p = planNewRoom(rt.getSnapshot().current!, registry, roomKind('bedroom')!, { room: 'Bedroom', walls: '{room} · walls', label: 'x' });
    rt.transact(p.label, p.commands as never);
    rt.transact('Own walls', specCommands(defaultSpec('Bedroom', 'rect', [4000, 3000]), `${ws}/${p.plan}`) as never);
    await rt.idle();
    let o = rt.getSnapshot().outputs as unknown as Out;
    const ownRoom = o[p.plan].rooms.rooms[0] as { id: string };
    rt.transact('Bed', [{ type: 'furnishing.place', target: `${ws}/${p.tool}`, payload: { id: 'BED', product: 'generic:bed-90', room: ownRoom.id, at: [2000, 1500], rot: 0 } }] as never);
    rt.transact('Wardrobe', [{ type: 'furnishing.place', target: `${ws}/${p.tool}`, payload: { id: 'WR', product: 'generic:bed-90', room: ownRoom.id, host: { wall: 'S2', u: 600, from: 'start', gap: 0 } } }] as never);
    await rt.idle();
    o = rt.getSnapshot().outputs as unknown as Out;
    const wr0 = (o[p.tool].placements.placements as { id: string; transform: { x_mm: number; y_mm: number } }[]).find(x => x.id === 'WR')!;
    const before = [wr0.transform.x_mm, wr0.transform.y_mm];
    const houseRoom = o.house.rooms.rooms[0] as { urn: string; id: string };
    const join = planJoinHouse(rt.getSnapshot().current!, o as never, registry, p.tool, { component: 'house', port: 'rooms', urn: houseRoom.urn, id: houseRoom.id });
    expect(join.fit.sizeDiff).toBe(0);
    rt.transact('Join', join.commands as never);
    await rt.idle();
    const st = rt.getSnapshot().current!;
    expect(st.components[p.plan].component.lifecycle.deleted).toBeTruthy();
    const ks = st.components[p.tool].component.connectors.filter(k => k.source.component !== 'catalog');
    expect(ks.every(k => k.source.component === 'house')).toBe(true);
    expect(ks.find(k => k.target.port === 'rooms')?.filter).toEqual({ kind: 'elements', urns: [houseRoom.urn] });
    const bed = (st.components[p.tool].parts['furnishing.yaml'] as { items: { id: string; at: number[]; room: string; rot: number }[] }).items.find(i => i.id === 'BED')!;
    expect(bed.room).toBe(houseRoom.id);
    // the middle of the 4000 × 3000 room is the middle of the 3000 × 4000 house room, turned a quarter
    expect(bed.at).toEqual([1500, 2000]);
    expect([90, 270]).toContain(bed.rot);
    // the furniture shows on the house plan; one undo brings everything back
    expect(st.components.house.component.connectors.some(k => k.source.component === p.tool && k.target.port === 'placements')).toBe(true);
    const out = rt.getSnapshot().outputs as unknown as Out;
    const pls = out[p.tool].placements.placements as { id: string; room: string; transform: { x_mm: number; y_mm: number } }[];
    expect(pls.every(x => x.room === houseRoom.urn)).toBe(true);
    // the wardrobe on a wall stays at the same place on that wall: its position turns and moves with the room
    const wr = pls.find(x => x.id === 'WR')!, at = [wr.transform.x_mm, wr.transform.y_mm];
    const turned = join.fit.turn === 90 ? [-before[1], before[0]] : [before[1], -before[0]];
    expect(at[0]).toBeCloseTo(turned[0] + join.fit.move[0], 0);
    expect(at[1]).toBeCloseTo(turned[1] + join.fit.move[1], 0);
    rt.undo();
    await rt.idle();
    expect(rt.getSnapshot().current!.components[p.plan].component.lifecycle.deleted).toBeFalsy();
  });

  it('refuses a room of a different size', async () => {
    const { rt, registry, ws } = await setup();
    rt.transact('House', [{ type: 'core.createComponent', target: `${ws}/`, payload: { id: 'house', type: 'myhouse.floorplan', name: 'Ground floor' } }]);
    rt.transact('Walls', specCommands(defaultSpec('Hall', 'rect', [6000, 2000]), `${ws}/house`) as never);
    const p = planNewRoom(rt.getSnapshot().current!, registry, roomKind('bedroom')!, { room: 'Bedroom', walls: '{room} · walls', label: 'x' });
    rt.transact(p.label, p.commands as never);
    rt.transact('Own walls', specCommands(defaultSpec('Bedroom', 'rect', [4000, 3000]), `${ws}/${p.plan}`) as never);
    await rt.idle();
    const o = rt.getSnapshot().outputs as unknown as Out;
    const r = o.house.rooms.rooms[0] as { urn: string; id: string };
    expect(() => planJoinHouse(rt.getSnapshot().current!, o as never, registry, p.tool, { component: 'house', port: 'rooms', urn: r.urn, id: r.id })).toThrow('room.join.errSize');
  });

  it('#881: the room\'s door and window the house room lacks move onto the house walls', async () => {
    const { rt, registry, ws } = await setup();
    const spec = defaultSpec('Bathroom', 'rect', [2500, 2200]);
    rt.transact('House', [{ type: 'core.createComponent', target: `${ws}/`, payload: { id: 'house', type: 'myhouse.floorplan', name: 'Floor plan' } }]);
    rt.transact('Walls', specCommands({ ...spec, door: null, window: null }, `${ws}/house`) as never);
    const p = planNewRoom(rt.getSnapshot().current!, registry, roomKind('bathroom')!, { room: 'Bathroom', walls: '{room} · walls', label: 'x' });
    rt.transact(p.label, p.commands as never);
    rt.transact('Own walls', specCommands({ ...spec, door: { wall: 2, width: 900 }, window: { wall: 0, width: 1000, sill: 900 } }, `${ws}/${p.plan}`) as never);
    await rt.idle();
    const o = rt.getSnapshot().outputs as unknown as Out;
    const own = (o[p.plan].level as { solution: { openings: { kind: string; width: { v: number } }[] } }).solution.openings;
    expect(own.map(x => x.kind).sort()).toEqual(['door', 'window']);
    const r = o.house.rooms.rooms[0] as { urn: string; id: string };
    const join = planJoinHouse(rt.getSnapshot().current!, o as never, registry, p.tool, { component: 'house', port: 'rooms', urn: r.urn, id: r.id });
    expect(join.openingsLost).toEqual([]);
    expect(join.openingsAdded).toHaveLength(2);
    rt.transact('Join', join.commands as never);
    await rt.idle();
    const after = ((rt.getSnapshot().outputs as unknown as Out).house.level as { solution: { openings: { kind: string; width: { v: number }; sill: { v: number }; rooms: string[] }[] } }).solution.openings;
    expect(after.map(x => `${x.kind} ${x.width.v}`).sort()).toEqual(['door 900', 'window 1000']);
    expect(after.every(x => x.rooms.includes(r.id) || x.rooms.includes(r.urn))).toBe(true);
    expect(after.find(x => x.kind === 'window')!.sill.v).toBe(900);
  });

  it('a rectangle fits two ways: the doors decide which', async () => {
    const { rt, registry, ws } = await setup();
    const spec = defaultSpec('Bath', 'rect', [2600, 4200]);
    rt.transact('House', [{ type: 'core.createComponent', target: `${ws}/`, payload: { id: 'house', type: 'myhouse.floorplan', name: 'Ground floor' } }]);
    rt.transact('Walls', specCommands({ ...spec, door: { wall: 2, width: 900 }, window: null }, `${ws}/house`) as never);
    const p = planNewRoom(rt.getSnapshot().current!, registry, roomKind('bathroom')!, { room: 'Bath', walls: '{room} · walls', label: 'x' });
    rt.transact(p.label, p.commands as never);
    rt.transact('Own walls', specCommands({ ...spec, door: { wall: 0, width: 900 }, window: null }, `${ws}/${p.plan}`) as never);
    await rt.idle();
    const o = rt.getSnapshot().outputs as unknown as Out;
    const r = o.house.rooms.rooms[0] as { urn: string; id: string };
    expect(planJoinHouse(rt.getSnapshot().current!, o as never, registry, p.tool, { component: 'house', port: 'rooms', urn: r.urn, id: r.id }).fit.turn).toBe(180);
  });
});
