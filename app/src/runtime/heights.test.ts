// Owner feedback R2 – heights propagate: ONE floor plan command (room clear height 2880 over a level default of 2600)
// changes the plan outputs, the building model (room surfaces, 3D scene finishes, building geometry), the finishes
// quantities (paint on the room's walls and ceiling), the room sheet (KPI, unfolding) and sections/elevations –
// through the REAL runtime, engine and built-in types. Undo restores all of them in one step.
import { describe, expect, it } from 'vitest';
import type { Json } from '../core/model';
import { createEngine } from '../engine';
import { MemoryDraftStore } from '../commands/drafts';
import { createBuiltinRegistry } from '../sdk/catalog';
import { MemoryBlobStore } from '../store/browser';
import { MemoryStore } from '../store/versioned';
import { createRuntime } from './runtime';
import { demoParts } from '../types/floorplan/fixtures';
import type { PlanSolution } from '../kernel/api';
import type { Param } from '../sdk';
import { heightWhy } from '../types/floorplan/heights';
import { heightReadings, roomHeights } from '../types/floorplan/roomHeights';
import { acceptCommand } from '../types/floorplan/editor/RoomHeight';

async function setup() {
  let t = 0;
  const registry = createBuiltinRegistry();
  const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry, engine: createEngine(), drafts: new MemoryDraftStore(),
    clock: () => new Date(Date.UTC(2026, 1, 1, 10, 0, t++)).toISOString() });
  await rt.ready;
  const ws = await rt.createWorkspace({ name: 'Dom testowy' });
  rt.transact('Rzut', [{ type: 'core.createComponent', target: `${ws}/`, payload: { id: 'plan', type: 'myhouse.floorplan', name: 'Rzut parteru', settings: { level: 'L0' }, parts: demoParts() as unknown as Json } }]);
  const model = rt.createComponent({ type: 'myhouse.model', name: 'Model' });
  rt.connect({ target: { component: model, port: 'levels' }, source: { component: 'plan', port: 'level' }, policy: 'live' });
  const fin = rt.createComponent({ type: 'myhouse.cladding', name: 'Wykończenia R01' });
  rt.connect({ target: { component: fin, port: 'surfaces' }, source: { component: model, port: 'surfaces' }, policy: 'live' });
  rt.connect({ target: { component: model, port: 'finishes' }, source: { component: fin, port: 'layout' }, policy: 'live' });
  const room = rt.createComponent({ type: 'myhouse.room', name: 'Karta R01', settings: { room: 'R01' } });
  rt.connect({ target: { component: room, port: 'rooms' }, source: { component: model, port: 'rooms' }, policy: 'live' });
  rt.connect({ target: { component: room, port: 'surfaces' }, source: { component: model, port: 'surfaces' }, policy: 'live' });
  rt.connect({ target: { component: room, port: 'finishes' }, source: { component: fin, port: 'layout' }, policy: 'live' });
  const section = rt.createComponent({ type: 'myhouse.section', name: 'Przekrój A-A' });
  rt.connect({ target: { component: section, port: 'building' }, source: { component: model, port: 'building' }, policy: 'live' });
  await rt.idle();
  return { rt, ws, model, fin, room, section };
}

type Out = Record<string, Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function withFinishes() {
  const x = await setup();
  const { rt, ws, fin, section } = x;
  rt.transact('Przygotowanie', [
    { type: 'section.setCut', target: `${ws}/${section}`, payload: { a: [-1000, 3000], b: [10000, 3000] } },
    { type: 'cladding.addProduct', target: `${ws}/${fin}`, payload: { id: 'paint-white', name: 'Farba biała', kind: 'paint', coverage: 10, pack: { l: 5 } } },
    { type: 'cladding.assignProduct', target: `${ws}/${fin}`, payload: { surface: `${ws}/plan#R01.S1`, product: 'paint-white', productKind: 'paint' } },
    { type: 'cladding.assignProduct', target: `${ws}/${fin}`, payload: { surface: `${ws}/plan#R01.C`, product: 'paint-white', productKind: 'paint' } },
  ]);
  await rt.idle();
  return x;
}
const outs = (rt: Awaited<ReturnType<typeof setup>>['rt']) => rt.getSnapshot().outputs as unknown as Out;
const planRoom = (o: Out, id: string) => (o.plan.rooms.rooms as { id: string; clearHeight_mm: number; why?: Record<string, { derivation: string; source?: string }> }[]).find(r => r.id === id)!;
const surf = (o: Out, model: string, urn: string) => (o[model].surfaces.surfaces as { urn: string; polygon2d: number[][]; frame3d: { origin: number[] } }[]).find(s => s.urn === urn)!;
const paintM2 = (o: Out, fin: string) => (o[fin].quantities.lines as { id: string; qty: number }[]).find(l => l.id === 'A:paint:paint-white:m2')!.qty;
const maxV = (pts: number[][]) => Math.max(...pts.map(p => p[1]));

describe('room clear height propagates through the real runtime (owner feedback R2)', () => {
  it('ONE floorplan.setRoom 2880 changes plan, model surfaces + 3D, finishes quantities, room sheet and sections; undo restores all', async () => {
    const { rt, ws, model, fin, room, section } = await withFinishes();
    const a = outs(rt);
    expect(planRoom(a, 'R01').clearHeight_mm).toBe(2600);
    expect(maxV(surf(a, model, `${ws}/plan#R01.S1`).polygon2d)).toBe(2600);
    const undo0 = rt.getSnapshot().undo.length;

    rt.dispatch({ type: 'floorplan.setRoom', target: `${ws}/plan`, payload: { room: 'R01', clearHeight: 2880 } });
    await rt.idle();
    const b = outs(rt);
    expect(rt.getSnapshot().undo.length).toBe(undo0 + 1);                              // one user action = one change
    // plan (Geometry.Level + RoomSet) with the "why"
    expect(planRoom(b, 'R01').clearHeight_mm).toBe(2880);
    expect(planRoom(b, 'R02').clearHeight_mm).toBe(2600);                              // other rooms keep the level default
    expect(planRoom(b, 'R01').why!.clearHeight_mm.derivation).toMatch(/2880.*nadpisuje domyślną kondygnacji 2600/);
    // building model: room wall surfaces are 2880 high, the ceiling surface sits at 2880, building geometry carries it
    expect(maxV(surf(b, model, `${ws}/plan#R01.S1`).polygon2d)).toBe(2880);
    expect(surf(b, model, `${ws}/plan#R01.C`).frame3d.origin[2]).toBe(2880);
    expect(maxV(surf(b, model, `${ws}/plan#R02.S1`).polygon2d)).toBe(2600);
    expect((b[model].rooms.rooms as { id: string; clearHeight_mm: number }[]).find(r => r.id === 'R01')!.clearHeight_mm).toBe(2880);
    expect(JSON.stringify(b[model].building)).toContain('"clearHeight_mm":2880');
    // 3D scene: the painted wall of R01 now reaches 2.88 m
    expect(JSON.stringify(b[model].scene)).toMatch(/\[5\.7,2\.88\],\[0,2\.88\]/);
    // finishes quantities: S1 5,70 m × +0,28 m more paint
    expect(paintM2(b, fin) - paintM2(a, fin)).toBeCloseTo(5.7 * 0.28, 1);
    // room sheet: KPI, wall areas, unfolding, ceiling plan, finishes schedule
    expect(b[room].room.room.clearHeight_mm).toBe(2880);
    expect(b[room].room.room.grossWall_m2).toBeGreaterThan(a[room].room.room.grossWall_m2);
    for (const k of ['unfolding', 'ceiling', 'finishes']) expect(JSON.stringify(b[room][k]), k).not.toBe(JSON.stringify(a[room][k]));
    // sections / elevations are recomputed from the new building geometry (and flag the new claim)
    for (const k of ['view', 'elevations']) expect(JSON.stringify(b[section][k]), k).not.toBe(JSON.stringify(a[section][k]));

    rt.undo();
    await rt.idle();
    const c = outs(rt);
    expect(planRoom(c, 'R01').clearHeight_mm).toBe(2600);
    expect(maxV(surf(c, model, `${ws}/plan#R01.S1`).polygon2d)).toBe(2600);
    expect(paintM2(c, fin)).toBeCloseTo(paintM2(a, fin), 3);
    expect(c[room].room.room.clearHeight_mm).toBe(2600);
  });

  it('level default vs room override: setLevel changes inheriting rooms only; setRoomHeights over many rooms and reset are one change each', async () => {
    const { rt, ws, model } = await setup();
    rt.dispatch({ type: 'floorplan.setRoom', target: `${ws}/plan`, payload: { room: 'R01', clearHeight: 2880 } });
    // the demo plan (document/2 migrated) stores 2600 on every room – R02 goes back to inheriting the level default
    rt.dispatch({ type: 'floorplan.setRoomHeights', target: `${ws}/plan`, payload: { rooms: ['R02'], reset: true } });
    rt.dispatch({ type: 'floorplan.setLevel', target: `${ws}/plan`, payload: { ceiling: 2700 } });
    await rt.idle();
    let o = outs(rt);
    expect([planRoom(o, 'R01').clearHeight_mm, planRoom(o, 'R02').clearHeight_mm]).toEqual([2880, 2700]);
    expect(planRoom(o, 'R02').why!.clearHeight_mm.derivation).toMatch(/domyślna .*2700/);
    expect(maxV(surf(o, model, `${ws}/plan#R02.S1`).polygon2d)).toBe(2700);
    const u = rt.getSnapshot().undo.length;
    rt.dispatch({ type: 'floorplan.setRoomHeights', target: `${ws}/plan`, payload: { rooms: ['R01', 'R02'], clearHeight: 2550 } });
    await rt.idle();
    o = outs(rt);
    expect(rt.getSnapshot().undo.length).toBe(u + 1);
    expect([planRoom(o, 'R01').clearHeight_mm, planRoom(o, 'R02').clearHeight_mm]).toEqual([2550, 2550]);
    rt.dispatch({ type: 'floorplan.setRoomHeights', target: `${ws}/plan`, payload: { rooms: ['R01', 'R02'], reset: true } });
    await rt.idle();
    o = outs(rt);
    expect([planRoom(o, 'R01').clearHeight_mm, planRoom(o, 'R02').clearHeight_mm]).toEqual([2700, 2700]);
    expect(rt.getSnapshot().undo.length).toBe(u + 2);
  });

  it('a survey height reading shows Δ; "Przyjmij pomiar" writes a bound measured claim that follows the reading', async () => {
    const { rt, ws } = await setup();
    const survey = rt.createComponent({ type: 'myhouse.survey', name: 'Pomiary wysokości' });
    const connectorId = rt.connect({ target: { component: 'plan', port: 'measurements' }, source: { component: survey, port: 'measurements' }, policy: 'live' });
    rt.dispatch({ type: 'survey.captureBatch', target: `${ws}/${survey}`, payload: { readings: [{ label: 'R01 wysokość w świetle', value_mm: 2880, status: 'measured', method: 'laser', room: 'R01', target: { element: 'R01', quantity: 'height' } }] } });
    await rt.idle();
    const snap = () => rt.getSnapshot();
    const inputs = () => ({ measurements: [{ connectorId, payload: snap().outputs[survey].measurements }] });
    const sol = () => (snap().outputs.plan.level as { solution: PlanSolution }).solution;
    const readings = heightReadings(inputs());
    expect(readings).toHaveLength(1);
    const [h1] = roomHeights(sol(), readings);
    expect(h1).toMatchObject({ room: 'R01', value: 2600, delta: 280, override: true });
    const acc = acceptCommand(h1)!;
    expect(acc.claim).toMatchObject({ status: 'measured', intent: 'correction', sourceId: `bind:${readings[0].component}:measurements/${readings[0].key}` });
    rt.dispatch({ type: acc.cmd.type, target: `${ws}/plan`, payload: acc.cmd.payload as Json, claim: acc.claim });
    await rt.idle();
    expect(planRoom(outs(rt), 'R01').clearHeight_mm).toBe(2880);
    const [h2] = roomHeights(sol(), heightReadings(inputs()), id => {
      const rooms = (snap().current!.components.plan.parts['rooms.yaml'] as unknown as { rooms: { id: string; clear_height?: Param }[] }).rooms;
      return rooms.find(r => r.id === id)?.clear_height;
    });
    expect(h2.delta).toBeUndefined();
    expect(h2.bound).toBe(true);
    expect(planRoom(outs(rt), 'R01').why!.clearHeight_mm.source).toBe(acc.claim.sourceId);
    // the bound claim re-reads the survey: the contractor corrects the reading → the plan follows without a plan edit
    rt.dispatch({ type: 'survey.updateReading', target: `${ws}/${survey}`, payload: { key: readings[0].key, value_mm: 2890, status: 'measured' } });
    await rt.idle();
    expect(planRoom(outs(rt), 'R01').clearHeight_mm).toBe(2890);
  });

  it('why text: level default / override / measurement', () => {
    expect(heightWhy(undefined, 2600, 2600).derivation).toMatch(/domyślna .*2600/);
    expect(heightWhy({ value: 2880, status: 'measured', claims: [{ value: 2700, status: 'project' }, { value: 2880, status: 'measured', source_id: 'bind:s:measurements/m1' }] }, 2600, 2880))
      .toEqual({ derivation: expect.stringMatching(/2880 mm \(zmierzona, z pomiaru s:measurements\/m1\).*2600.*2700 \(project\)/), source: 'bind:s:measurements/m1' });
  });
});
