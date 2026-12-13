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
import { catalogWiring, hasRoomFor, isRoomTool, kindForTool, placementsWiring, sameRoomTool, planIsEmpty, planNewRoom, planUseRoom, roomInputOf, roomSettingsOf, surfacesWiring } from './plan';
import { roomsOf } from '../typeTemplates';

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
    // L: wall B (the step, 1200 long) has its axis 75 mm short of the inside corner – a 1080 door would poke out
    const l = defaultSpec('X', 'L', [3600, 3000]);
    expect(validateSpec({ ...l, door: { wall: 1, width: 1080 } }).door).toBe('room.err.opening');
    expect(validateSpec({ ...l, door: { wall: 1, width: 900 } }).door).toBeUndefined();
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
  it('a second room shares the one Catalog; an item that takes no products gets none', async () => {
    const { rt, registry } = await setup();
    const a = planNewRoom(rt.getSnapshot().current!, registry, roomKind('kitchen')!, NAMES);
    rt.transact(a.label, a.commands as never);
    await rt.idle();
    const b = planNewRoom(rt.getSnapshot().current!, registry, roomKind('kitchen')!, { ...NAMES, room: 'Utility' });
    rt.transact(b.label, b.commands as never);
    await rt.idle();
    const st = rt.getSnapshot().current!;
    expect(Object.values(st.components).filter(c => c.component.type.id === 'myhouse.library').length).toBe(1);
    expect(st.components[b.tool].component.connectors.some(k => k.source.component === 'catalog')).toBe(true);
    expect(catalogWiring(st, registry, b.plan, 'myhouse.floorplan', 'Catalog')).toEqual([]);
  });
  it('a room card creates folder, own floor plan and the tool, connected; nothing drawn yet', async () => {
    const { rt, registry, ws } = await setup();
    const p = planNewRoom(rt.getSnapshot().current!, registry, roomKind('kitchen')!, NAMES);
    rt.transact(p.label, p.commands as never);
    await rt.idle();
    const st = rt.getSnapshot().current!;
    expect(st.components[p.tool].component.type.id).toBe('myhouse.kitchen');
    expect(st.components[p.tool].component.connectors.map(k => `${k.target.port}<-${k.source.component}.${k.source.port}`).sort()).toEqual([`level<-${p.plan}.level`, 'products<-catalog.products', `rooms<-${p.plan}.rooms`]);
    // usability round 2: the room gets the workspace Catalog with the basic products, so tiles and units are there
    expect(st.components.catalog.component.type.id).toBe('myhouse.library');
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
    const lvl = (rt.getSnapshot().current!.components[p.plan].parts['levels.yaml'] as { levels: { ceiling_mm: number; wall_top_mm: number }[] }).levels[0];
    expect([lvl.ceiling_mm, lvl.wall_top_mm]).toEqual([2600, 2850]);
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
    // both plans have an R01 once the hall gets walls: the picker lists rooms per URN, so neither hides the other
    rt.transact('Hall walls', specCommands(defaultSpec('Hall', 'rect', [3000, 1500]), `${ws}/${p.plan}`) as never);
    await rt.idle();
    expect(roomsOf(rt.getSnapshot().current, rt.getSnapshot().outputs as never, registry).map(r => r.name).sort()).toEqual(['Hall', 'Living room']);
    rt.transact('Undo walls', [{ type: 'floorplan.deleteElements', target: `${ws}/${p.plan}`, payload: { ids: ['W1', 'W2', 'W3', 'W4', 'R01', 'D1', 'O1'] } }] as never);
    await rt.idle();
    rt.transact('Use', planUseRoom(rt.getSnapshot().current!, registry, p.tool, { component: 'house', port: 'rooms', urn: room.urn, id: room.id }) as never);
    await rt.idle();
    const st = rt.getSnapshot().current!;
    expect(st.components[p.plan].component.lifecycle.deleted).toBeTruthy();
    expect(st.components[p.tool].component.connectors.filter(k => k.source.component !== 'catalog').every(k => k.source.component === 'house')).toBe(true);
    expect(((rt.getSnapshot().outputs as unknown as Out)[p.tool].room.room as { name: string }).name).toBe('Living room');
    // a second pick (the room already uses another item) replaces the source instead of doing nothing
    rt.transact('Other', [{ type: 'core.createComponent', target: `${ws}/`, payload: { id: 'upper', type: 'myhouse.floorplan', name: 'First floor' } }]);
    rt.transact('Walls', specCommands(defaultSpec('Study', 'rect', [3000, 3000]), `${ws}/upper`) as never);
    await rt.idle();
    const study = (rt.getSnapshot().outputs as unknown as Out).upper.rooms.rooms[0] as { urn: string; id: string };
    rt.transact('Use 2', planUseRoom(rt.getSnapshot().current!, registry, p.tool, { component: 'upper', port: 'rooms', urn: study.urn, id: study.id }) as never);
    await rt.idle();
    expect(rt.getSnapshot().current!.components[p.tool].component.connectors.map(k => k.source.component).filter(c => c !== 'catalog')).toEqual(['upper', 'upper']);
    expect(((rt.getSnapshot().outputs as unknown as Out)[p.tool].room.room as { name: string }).name).toBe('Study');
  });

  it('no duplication: a room card on a house room makes no walls of its own and reads the house room', async () => {
    const { rt, registry, ws } = await setup();
    rt.transact('House', [{ type: 'core.createComponent', target: `${ws}/`, payload: { id: 'house', type: 'myhouse.floorplan', name: 'Ground floor' } }]);
    rt.transact('Walls', specCommands(defaultSpec('Bathroom', 'rect', [2500, 2200]), `${ws}/house`) as never);
    await rt.idle();
    const room = (rt.getSnapshot().outputs as unknown as Out).house.rooms.rooms[0] as { urn: string; id: string; name: string };
    const plansBefore = Object.values(rt.getSnapshot().current!.components).filter(c => c.component.type.id === 'myhouse.floorplan').length;
    for (const k of ['bathroom', 'bedroom'] as const) {
      const p = planNewRoom(rt.getSnapshot().current!, registry, roomKind(k)!, { ...NAMES, room: room.name }, { source: { component: 'house', port: 'rooms', urn: room.urn, id: room.id } });
      rt.transact(p.label, p.commands as never);
      await rt.idle();
      const st = rt.getSnapshot().current!;
      expect(p.plan).toBe('');
      expect(Object.values(st.components).filter(c => c.component.type.id === 'myhouse.floorplan').length).toBe(plansBefore);
      const ks = st.components[p.tool].component.connectors.filter(c => c.source.component !== 'catalog');
      expect(ks.map(c => `${c.target.port}<-${c.source.component}.${c.source.port}`).sort()).toEqual(['level<-house.level', 'rooms<-house.rooms']);
      // the bathroom takes one room: filtered to it
      // the tool takes the chosen room only (not the whole floor)
      expect(ks.find(c => c.target.port === 'rooms')?.filter).toEqual({ kind: 'elements', urns: [room.urn] });
      // the house plan shows the furniture the room adds
      if (k === 'bedroom') expect(st.components.house.component.connectors.some(c => c.source.component === p.tool && c.target.port === 'placements')).toBe(true);
    }
  });

  it('no item without a room: interior and services items have a room input; tiles get a 3D model of the new walls', async () => {
    const { rt, registry } = await setup();
    for (const t of ['myhouse.furnishing', 'myhouse.kitchen', 'myhouse.bathroom', 'myhouse.lighting', 'myhouse.plumbing', 'myhouse.room']) expect(roomInputOf(registry, t)?.contract, t).toMatch(/^RoomSet/);
    expect(roomInputOf(registry, 'myhouse.cladding')?.contract).toMatch(/^SurfaceSet/);
    for (const t of ['myhouse.floorplan', 'myhouse.model', 'myhouse.library', 'myhouse.site']) expect(roomInputOf(registry, t), t).toBeUndefined();
    await registry.get('myhouse.cladding')!.loadCommands?.();
    const p = planNewRoom(rt.getSnapshot().current!, registry, kindForTool('myhouse.cladding'), { ...NAMES, room: 'Room' });
    rt.transact(p.label, p.commands as never);
    await rt.idle();
    const st = rt.getSnapshot().current!;
    const surf = st.components[p.tool].component.connectors.find(k => k.target.port === 'surfaces')!;
    expect(st.components[surf.source.component].component.type.id).toBe('myhouse.model');
    expect(st.components[surf.source.component].component.connectors.map(k => k.source.component)).toEqual([p.plan]);
  });

  it('tiles next to floor plans with no 3D model get one model of all the plans; with no plan at all they wait for walls', async () => {
    const { rt, registry, ws } = await setup();
    expect(hasRoomFor(rt.getSnapshot().current!, registry, 'myhouse.cladding')).toBe(false);
    expect(hasRoomFor(rt.getSnapshot().current!, registry, 'myhouse.furnishing')).toBe(false);
    expect(hasRoomFor(rt.getSnapshot().current!, registry, 'myhouse.floorplan')).toBe(true);
    expect(hasRoomFor(rt.getSnapshot().current!, registry, 'myhouse.lighting')).toBe(true);   // logical item: the electrical scheme needs no walls
    rt.transact('Plans', [
      { type: 'core.createComponent', target: `${ws}/`, payload: { id: 'gf', type: 'myhouse.floorplan', name: 'Ground floor' } },
      { type: 'core.createComponent', target: `${ws}/`, payload: { id: 'ff', type: 'myhouse.floorplan', name: 'First floor' } },
      { type: 'core.createComponent', target: `${ws}/`, payload: { id: 'tiles', type: 'myhouse.cladding', name: 'Tiles' } },
    ]);
    expect(hasRoomFor(rt.getSnapshot().current!, registry, 'myhouse.cladding')).toBe(true);
    const cmds = surfacesWiring(rt.getSnapshot().current!, registry, 'tiles', 'myhouse.cladding', '3D view');
    rt.transact('Wire', cmds as never);
    await rt.idle();
    const st = rt.getSnapshot().current!;
    const model = st.components['3d-view'];
    expect(model.component.type.id).toBe('myhouse.model');
    expect(model.component.connectors.map(k => k.source.component).sort()).toEqual(['ff', 'gf']);
    expect(st.components.tiles.component.connectors.find(k => k.target.port === 'surfaces')?.source.component).toBe('3d-view');
    // once wired, nothing more; furniture (rooms input) is never given a model
    expect(surfacesWiring(st, registry, 'tiles', 'myhouse.cladding', '3D view')).toEqual([]);
    expect(surfacesWiring(st, registry, 'tiles', 'myhouse.furnishing', '3D view')).toEqual([]);
    // a print sheet also reads surfaces, but it does not stand in a room: no model is made for it
    expect(surfacesWiring(st, registry, 'tiles', 'myhouse.sheet', '3D view')).toEqual([]);
  });

  it('a kitchen made from New item in a house shows on every floor plan behind its model; other room tools are not default sources', async () => {
    const { rt, registry, ws } = await setup();
    rt.transact('Plans', [
      { type: 'core.createComponent', target: `${ws}/`, payload: { id: 'gf', type: 'myhouse.floorplan', name: 'Ground floor' } },
      { type: 'core.createComponent', target: `${ws}/`, payload: { id: 'ff', type: 'myhouse.floorplan', name: 'First floor' } },
      { type: 'core.createComponent', target: `${ws}/`, payload: { id: 'tiles', type: 'myhouse.cladding', name: 'Tiles' } },
      { type: 'core.createComponent', target: `${ws}/`, payload: { id: 'kit', type: 'myhouse.kitchen', name: 'Kitchen' } },
    ]);
    rt.transact('Model', surfacesWiring(rt.getSnapshot().current!, registry, 'tiles', 'myhouse.cladding', '3D view') as never);
    rt.connect({ target: { component: 'kit', port: 'rooms' }, source: { component: '3d-view', port: 'rooms' } });
    const cmds = placementsWiring(rt.getSnapshot().current!, registry, 'kit', 'myhouse.kitchen');
    expect(cmds.map(c => c.target).sort()).toEqual([`${ws}/ff`, `${ws}/gf`]);
    rt.transact('On plan', cmds as never);
    const st = rt.getSnapshot().current!;
    for (const p of ['gf', 'ff']) expect(st.components[p].component.connectors.some(k => k.target.port === 'placements' && k.source.component === 'kit')).toBe(true);
    expect(placementsWiring(st, registry, 'kit', 'myhouse.kitchen')).toEqual([]);   // once
    // tiles place nothing, but their floor layout is drawn on every plan behind the model
    const tl = placementsWiring(st, registry, 'tiles', 'myhouse.cladding');
    expect(tl.map(c => `${c.target}:${(c.payload as { connector: { target: { port: string }; source: { port: string } } }).connector.target.port}<-${(c.payload as { connector: { source: { port: string } } }).connector.source.port}`).sort())
      .toEqual([`${ws}/ff:finishes<-layout`, `${ws}/gf:finishes<-layout`]);
    rt.transact('Tiles on plan', tl as never);
    expect(placementsWiring(rt.getSnapshot().current!, registry, 'tiles', 'myhouse.cladding')).toEqual([]);   // once
    expect(isRoomTool(st, registry, 'kit')).toBe(true);
    expect(isRoomTool(st, registry, 'tiles')).toBe(true);
    expect(isRoomTool(st, registry, 'gf')).toBe(false);
    expect(isRoomTool(st, registry, '3d-view')).toBe(false);
  });

  it('another room tool is a default source only when it reads the same one-room source', async () => {
    const { rt, registry, ws } = await setup();
    const p = planNewRoom(rt.getSnapshot().current!, registry, roomKind('kitchen')!, NAMES);
    rt.transact('room', p.commands as never);
    rt.transact('walls', specCommands(defaultSpec('Kitchen', 'rect', [3000, 3000]), `${ws}/${p.plan}`) as never);
    await rt.idle();
    const snap = rt.getSnapshot();
    expect(sameRoomTool(snap.current!, registry, snap.outputs as never, p.tool, p.plan)).toBe(true);
    expect(sameRoomTool(snap.current!, registry, snap.outputs as never, p.tool, 'other')).toBe(false);
    expect(sameRoomTool(snap.current!, registry, { [p.plan]: { rooms: { rooms: [{}, {}] } } }, p.tool, p.plan)).toBe(false);
  });
});
