import { describe, expect, it } from 'vitest';
import { computeOutput } from '../../sdk';
import { drawingPage, pageToSvg, type Drawing } from '../../sdk/drawing';
import room from './index';
import type { RoomSheet } from './model';

describe('room sheet', () => {
  it('selects by id or URN; several rooms and no choice → no room (the editor asks), never the first silently', async () => {
    const [, sel, def] = (await room.fixtures!()).cases;
    const a = computeOutput(room, sel.component, 'room', sel.inputs) as RoomSheet;
    expect(a.room).toMatchObject({ id: 'R02', area_m2: 21.603, grossWall_m2: 49.348 });
    expect(a.room!.netWall_m2).toBeCloseTo(49.348 - 1.845 - 2.76, 3);
    expect(a.walls.map(w => w.length_mm)).toEqual([5700, 3790, 5700, 3790]);
    expect(a.status).toBe('to_verify');
    const byUrn = computeOutput(room, { ...sel.component, parts: { 'room.yaml': { room: 'demo/plan-l0#R02' } } }, 'room', sel.inputs) as RoomSheet;
    expect(byUrn.room!.id).toBe('R02');
    expect((computeOutput(room, def.component, 'room', def.inputs) as RoomSheet).room!.id).toBe('R01');
    expect((computeOutput(room, { ...def.component, parts: { 'room.yaml': { room: null } } }, 'room', def.inputs) as RoomSheet).room).toBeNull();
    const one = { rooms: [{ connectorId: 'c-rooms', payload: { rooms: (def.inputs.rooms[0].payload as { rooms: unknown[] }).rooms.slice(0, 1) } }] };
    expect((computeOutput(room, { ...def.component, parts: { 'room.yaml': { room: null } } }, 'room', one) as RoomSheet).room).not.toBeNull();
  });

  it('lists surfaces with named corners, net areas, finishes, services and metadata (E18-F01-S01)', async () => {
    const [full] = (await room.fixtures!()).cases;
    const a = computeOutput(room, full.component, 'room', full.inputs) as RoomSheet;
    const walls = a.surfaces!.filter(s => s.kind === 'wall');
    expect(walls.map(s => s.label)).toEqual(['S1', 'S2', 'S3', 'S4']);
    expect(walls.map(s => s.corners)).toEqual([['N1', 'N2'], ['N2', 'N3'], ['N3', 'N4'], ['N4', 'N1']]);
    expect(walls[0].finish).toMatch(/tiles tile-60x30, joint 2 mm/);
    expect(a.services!.length).toBe(4);
    expect(a.meta!.function).toBe('sypialnia');
  });

  it('plan view: cm dimensions from finished faces, corners N1…, openings (E18-F01-S04)', async () => {
    const [full] = (await room.fixtures!()).cases;
    const d = computeOutput(room, full.component, 'view', full.inputs) as Drawing;
    const texts = d.items.filter(i => i.kind === 'text').map(i => i.text);
    expect(texts).toEqual(expect.arrayContaining(['N1', 'N2', 'N3', 'N4']));
    const dims = d.items.filter(i => i.kind === 'dimension').map(i => i.text);
    expect(dims).toContain('570');
    expect(dims).toContain('379');
    expect(d.datum).toMatch(/finished faces/);
    const svg = pageToSvg(drawingPage(d, 50));
    expect(svg).toContain('N1');
  });

  it('wall unfolding: cross and strip layouts with tiles, start wall and direction (E18-F01-S03)', async () => {
    const [full, , strip] = (await room.fixtures!()).cases;
    const cross = computeOutput(room, full.component, 'unfolding', full.inputs) as Drawing;
    expect(cross.yUp).toBe(false);
    expect(cross.items.some(i => i.layer === 'tiles')).toBe(true);
    const labels = cross.items.filter(i => i.kind === 'text').map(i => i.text ?? '');
    for (const s of ['S1 (N1–N2)', 'S2 (N2–N3)', 'S3 (N3–N4)', 'S4 (N4–N1)']) expect(labels).toContain(s);
    const st = computeOutput(room, strip.component, 'unfolding', strip.inputs) as Drawing;
    expect(st.yUp).toBe(true);
    // strip from S2 counter-clockwise: S2, S1, S4, S3 left to right
    const order = st.items.filter(i => i.layer === 'title' && /^S\d/.test(i.text ?? '')).sort((p, q) => p.points[0][0] - q.points[0][0]).map(i => i.text!.slice(0, 2));
    expect(order).toEqual(['S2', 'S1', 'S4', 'S3']);
  });
});

describe('room sheets for all rooms (E18-F01-S02)', () => {
  it('plans one changeset with filtered connectors and skips rooms that have a sheet', async () => {
    const { planRoomSheets } = await import('./bulk');
    const [full] = (await room.fixtures!()).cases;
    const project = { workspace: { id: 'demo' } as never, components: { 'room-r02': full.component } };
    const plan = planRoomSheets(project as never, full.component.component, 'pl', [{ urn: 'demo/plan-l0#R01', id: 'R01', name: 'Pokój dzienny' }, { urn: 'demo/plan-l0#R02', id: 'R02', name: 'Sypialnia' }]);
    expect(plan.skipped).toEqual(['R02']);
    expect(plan.create.map(c => c.id)).toEqual(['karta-r01']);
    expect(plan.commands[0]).toMatchObject({ type: 'core.createComponent', target: 'demo/', payload: { id: 'karta-r01', type: 'myhouse.room' } });
    expect(plan.commands[1]).toMatchObject({ type: 'core.connect', target: 'demo/karta-r01', payload: { connector: { filter: { kind: 'elements', urns: ['demo/plan-l0#R01'] } } } });
  });
});

describe('room sheet – photos (B-06) and interiors service points', () => {
  it('lists photos linked to the room or its surfaces and draws u_mm service points on the unfolding', async () => {
    const [full] = (await room.fixtures!()).cases;
    const a = computeOutput(room, full.component, 'room', full.inputs) as RoomSheet;
    expect(a.photos!.map(p => p.urn)).toEqual(['demo/photos#p1']);
    const pts = { points: [{ urn: 'demo/pl#K1', kind: 'waste', room: 'demo/plan-l0#R02', surface: 'R02.S2', position: [0, 0], height_mm: 500, u_mm: 1234, label: 'odpływ', status: 'to_verify' }] };
    const u = computeOutput(room, { ...full.component, parts: { 'room.yaml': { room: 'R02', unfolding: { layout: 'strip', start: 0, direction: 'cw' } } } }, 'unfolding', { ...full.inputs, services: [{ connectorId: 'c-services', payload: pts }] }) as Drawing;
    expect(u.items.some(i => i.layer === 'services' && i.kind === 'text' && (i.text ?? '').includes('odpływ, h=50'))).toBe(true);
  });
});

describe('room finishes – all kinds (addendum)', () => {
  it('finishes schedule: floor / walls / ceiling with product, colour, build-up, quantities', async () => {
    const [full] = (await room.fixtures!()).cases;
    const t = computeOutput(room, full.component, 'finishes', full.inputs) as { rows: { cells: Record<string, string | number> }[] };
    const kinds = t.rows.map(r => `${r.cells.group}:${r.cells.kind}`);
    expect(kinds).toEqual(expect.arrayContaining(['Floor:boards', 'Walls:tiles', 'Walls:wallpaper', 'Walls:paint', 'Walls:skirting [m]', 'Ceiling:paint', 'Ceiling:suspended ceiling', 'Ceiling:cove']));
    const wp = t.rows.find(r => r.cells.kind === 'wallpaper')!;
    expect(wp.cells.colour).toBe('len 02');
    expect(wp.cells.area).toBeGreaterThan(3);
    expect(t.rows.find(r => r.cells.kind === 'boards')!.cells.buildUp).toMatch(/deska 14 mm/);
  });
  it('floor finishes plan with laying direction and door transitions; reflected ceiling plan with zones, cove and lights', async () => {
    const [full] = (await room.fixtures!()).cases;
    const fl = computeOutput(room, full.component, 'floor', full.inputs) as Drawing;
    expect(fl.items.some(i => i.hatch === 'f-boards')).toBe(true);
    expect(fl.items.some(i => i.layer === 'direction')).toBe(true);
    expect(fl.items.some(i => i.layer === 'transitions')).toBe(true);
    expect(fl.items.some(i => i.layer === 'legend')).toBe(true);
    const rc = computeOutput(room, full.component, 'ceiling', full.inputs) as Drawing;
    expect(rc.items.some(i => i.hatch === 'f-ceiling')).toBe(true);
    expect(rc.items.some(i => i.hatch === 'f-cove')).toBe(true);
    expect(rc.items.filter(i => i.layer === 'lights' && i.kind === 'circle').length).toBe(2);
    expect(rc.items.some(i => i.kind === 'text' && /h=245/.test(i.text ?? ''))).toBe(true);
    const un = computeOutput(room, { ...full.component, parts: { 'room.yaml': { room: 'R02', unfolding: { layout: 'strip', start: 0, direction: 'cw' } } } }, 'unfolding', full.inputs) as Drawing;
    expect(un.items.some(i => i.hatch === 'f-wallpaper')).toBe(true);
    expect(un.items.some(i => i.hatch === 'f-paint')).toBe(true);
  });

  it('titles carry the room number and name, "R07 Bathroom" (OUT-SHEET-015)', async () => {
    const [full] = (await room.fixtures!()).cases;
    const rooms = (full.inputs.rooms[0].payload as { rooms: Record<string, unknown>[] }).rooms;
    const target = (full.component.parts['room.yaml'] as { room?: string } | undefined)?.room;
    const renumbered = rooms.map(r => (r.id === target || String(r.urn).endsWith(`#${target}`) || rooms.length === 1 ? { ...r, number: 7, name: 'Bathroom' } : r));
    const inputs = { ...full.inputs, rooms: [{ ...full.inputs.rooms[0], payload: { rooms: renumbered } }] };
    for (const port of ['view', 'unfolding', 'floor', 'ceiling']) expect((computeOutput(room, full.component, port, inputs) as Drawing).title, port).toMatch(/^R07 Bathroom – /);
  });
});
