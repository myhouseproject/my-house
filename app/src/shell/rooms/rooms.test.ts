// A room on its own floor (owner request 2026-12-10): room cards create the room's own floor plan and tool; shapes and
// typed sizes become walls, one room, a door and a window through the REAL runtime; the YAML view round-trips; a room
// of another item can take over.
import { describe, expect, it } from 'vitest';
import { load as yamlLoad, dump as yamlDump } from 'js-yaml';
import { createEngine } from '../../engine';
import { MemoryDraftStore } from '../../commands/drafts';
import { createBuiltinRegistry } from '../../sdk/catalog';
import { MemoryBlobStore } from '../../store/browser';
import { MemoryStore } from '../../store/versioned';
import { createRuntime } from '../../runtime/runtime';
import { ROOM_KINDS, roomKind } from './kinds';
import { SHAPES, area_m2, defaultSpec, docToSpec, specCommands, specToDoc, validateSpec, wallsOf, axisOutline, outline } from './shapes';
import { planIsEmpty, planNewRoom, planUseRoom, roomSettingsOf } from './plan';

const NAMES = { room: 'Kitchen', walls: '{room} · walls', label: 'New room “{room}”' };
async function setup() {
  const registry = createBuiltinRegistry();
  const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry, engine: createEngine(), drafts: new MemoryDraftStore(), clock: () => new Date(Date.UTC(2026, 1, 1)).toISOString() });
  await rt.ready;
  await registry.get('myhouse.floorplan')!.loadCommands?.();
  const ws = await rt.createWorkspace({ name: 'T' });
  return { rt, registry, ws };
}
type Out = Record<string, Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe('shapes', () => {
  it('every shape of every room kind is valid at its starting size, with walls lettered A…', () => {
    for (const k of ROOM_KINDS) for (const sh of SHAPES) {
      const s = defaultSpec('X', sh, k.size);
      expect(validateSpec(s), `${k.id} ${sh}`).toEqual({});
      expect(wallsOf(s)[0].letter).toBe('A');
    }
  });
  it('wall axes sit half a wall outside the finished faces', () => {
    expect(axisOutline(outline(defaultSpec('X', 'rect', [4000, 3000])), 150)).toEqual([[-75, -75], [4075, -75], [4075, 3075], [-75, 3075]]);
  });
  it('flags sizes that cannot be built', () => {
    expect(validateSpec({ ...defaultSpec('X', 'L', [3000, 3000]), cutW: 2900 }).cutW).toBe('room.err.cut');
    expect(validateSpec({ ...defaultSpec('X', 'rect', [3000, 3000]), width: 100 }).width).toBe('room.err.size');
    expect(validateSpec({ ...defaultSpec('X', 'rect', [3000, 3000]), door: { wall: 0, width: 2990 } }).door).toBe('room.err.opening');
  });
  it('the YAML view round-trips and reads walls by letter', () => {
    const s = defaultSpec('Bedroom', 'L', [4000, 3500]);
    expect(docToSpec(yamlLoad(yamlDump(specToDoc(s))), s)).toEqual(s);
    const t = docToSpec({ width_cm: 420, door: { wall: 'b', width_cm: 80 }, window: 'none' }, s);
    expect([t.width, t.door, t.window]).toEqual([4200, { wall: 1, width: 800 }, null]);
    expect(() => docToSpec({ shape: 'circle' }, s)).toThrow('room.err.yaml');
  });
});

describe('a room on its own floor (real runtime)', () => {
  it('a room card creates folder, own floor plan and the tool, connected; nothing drawn yet', async () => {
    const { rt, registry, ws } = await setup();
    const p = planNewRoom(rt.getSnapshot().current!, registry, roomKind('kitchen')!, NAMES);
    rt.transact(p.label, p.commands as never);
    await rt.idle();
    const st = rt.getSnapshot().current!;
    expect(st.components[p.tool].component.type.id).toBe('myhouse.kitchen');
    expect(st.components[p.tool].component.connectors.map(k => `${k.target.port}<-${k.source.component}.${k.source.port}`).sort()).toEqual([`level<-${p.plan}.level`, `rooms<-${p.plan}.rooms`]);
    expect(st.components[p.plan].component.name).toBe('Kitchen · walls');
    expect(st.workspace.folders.map(f => f.name)).toEqual(['Kitchen']);
    expect(roomSettingsOf(st.components[p.tool].component.settings)).toEqual({ kind: 'kitchen', plan: p.plan });
    expect(planIsEmpty(st, p.plan)).toBe(true);
    // a second kitchen gets its own name
    expect(planNewRoom(st, registry, roomKind('kitchen')!, NAMES).name).toBe('Kitchen 2');
    void ws;
  });

  for (const sh of SHAPES) it(`shape ${sh}: the room's area is the spec's area, with one door and one window`, async () => {
    const { rt, registry, ws } = await setup();
    const p = planNewRoom(rt.getSnapshot().current!, registry, roomKind('bedroom')!, { ...NAMES, room: 'Bedroom' });
    rt.transact(p.label, p.commands as never);
    const s = defaultSpec('Bedroom', sh, [4200, 3600]);
    rt.transact('Shape', specCommands(s, `${ws}/${p.plan}`) as never);
    await rt.idle();
    const o = rt.getSnapshot().outputs as unknown as Out;
    const rooms = o[p.plan].rooms.rooms as { name: string; area_m2: number; clearHeight_mm: number; openings: { type: string }[] }[];
    expect(rooms.length).toBe(1);
    expect(rooms[0].name).toBe('Bedroom');
    expect(rooms[0].area_m2).toBeCloseTo(area_m2(s), 2);
    expect(rooms[0].clearHeight_mm).toBe(2600);
    expect(rooms[0].openings.map(x => x.type).sort()).toEqual(['door', 'window']);
    expect(planIsEmpty(rt.getSnapshot().current!, p.plan)).toBe(false);
  });

  it('kitchen, bathroom and room sheet see the room drawn on their own floor', async () => {
    const { rt, registry, ws } = await setup();
    const made: Record<string, string> = {};
    for (const k of ['kitchen', 'bathroom', 'hall'] as const) {
      const p = planNewRoom(rt.getSnapshot().current!, registry, roomKind(k)!, { ...NAMES, room: k });
      rt.transact(p.label, p.commands as never);
      rt.transact('Shape', specCommands(defaultSpec(k, 'rect', roomKind(k)!.size), `${ws}/${p.plan}`) as never);
      made[k] = p.tool;
    }
    await rt.idle();
    const o = rt.getSnapshot().outputs as unknown as Out;
    expect(o[made.hall].room.room?.name).toBe('hall');
    expect(JSON.stringify(o[made.bathroom].summary.title)).toContain('bathroom');
    expect(o[made.kitchen].checks).toBeTruthy();
    expect(Object.keys(o[made.bathroom]).length).toBeGreaterThan(0);
  });

  it('“use a room you already have” rewires the tool and bins the empty own floor plan', async () => {
    const { rt, registry, ws } = await setup();
    // a house floor plan with a living room
    rt.transact('House', [{ type: 'core.createComponent', target: `${ws}/`, payload: { id: 'house', type: 'myhouse.floorplan', name: 'Ground floor' } }]);
    rt.transact('Walls', specCommands(defaultSpec('Living room', 'rect', [5000, 4000]), `${ws}/house`) as never);
    const p = planNewRoom(rt.getSnapshot().current!, registry, roomKind('hall')!, { ...NAMES, room: 'Hall' });
    rt.transact(p.label, p.commands as never);
    await rt.idle();
    const room = (rt.getSnapshot().outputs as unknown as Out).house.rooms.rooms[0] as { urn: string; id: string };
    rt.transact('Use', planUseRoom(rt.getSnapshot().current!, registry, p.tool, { component: 'house', port: 'rooms', urn: room.urn, id: room.id }) as never);
    await rt.idle();
    const st = rt.getSnapshot().current!;
    expect(st.components[p.plan].component.lifecycle.deleted).toBeTruthy();
    expect(st.components[p.tool].component.connectors.every(k => k.source.component === 'house')).toBe(true);
    expect(((rt.getSnapshot().outputs as unknown as Out)[p.tool].room.room as { name: string }).name).toBe('Living room');
  });
});
