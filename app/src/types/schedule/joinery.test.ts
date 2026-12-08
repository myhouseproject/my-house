// ux-v2 S6d: door and window schedule by type (E20-F01-S01, finding M4), room classes and floor finish (E20-F02-S01, m5),
// readable field names (m4).
import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput } from '../../sdk';
import schedule from './index';
import { fieldLabel } from './labels';
import { AREA_CLASS_NAME, areaClass, categoryOf, joineryRows, usableArea } from './joinery';
import { FINISHES } from './fixtures';
import type { Table } from './model';

describe('door and window schedule by type', () => {
  const tables = {
    Levels: [{ id: 'L0', name: 'Ground floor' }],
    Rooms: [{ urn: 'w/p#R1', id: 'R1', name: 'Living room' }, { urn: 'w/p#R2', id: 'R2', name: 'Garage' }, { urn: 'w/p#R3', id: 'R3', name: 'Hall' }],
    Openings: [
      { urn: 'w/p#D1', id: 'D1', kind: 'door', level: 'L0', width_mm: 900, height_mm: 2070, sill_mm: 0, rooms: ['w/p#R1', 'w/p#R3'], status: 'project' },
      { urn: 'w/p#D2', id: 'D2', kind: 'door', level: 'L0', width_mm: 900, height_mm: 2070, sill_mm: 0, rooms: ['w/p#R3'], status: 'assumed' },
      { urn: 'w/p#D3', id: 'D3', kind: 'door', level: 'L0', width_mm: 2500, height_mm: 2125, sill_mm: 0, rooms: ['w/p#R2'], status: 'project' },
      { urn: 'w/p#O1', id: 'O1', kind: 'window', level: 'L0', width_mm: 1500, height_mm: 1500, sill_mm: 850, rooms: ['w/p#R1'], status: 'project' },
      { urn: 'w/p#O2', id: 'O2', kind: 'window', level: 'L0', width_mm: 1500, height_mm: 1500, sill_mm: 850, rooms: ['w/p#R1'], status: 'project' },
      { urn: 'w/p#O3', id: 'O3', kind: 'window', level: 'L0', width_mm: 900, height_mm: 1500, sill_mm: 850, rooms: ['w/p#R3'], status: 'project' },
    ],
  };
  it('groups openings into types with marks, symbol, size, count; the garage gate is not a door', () => {
    const rows = joineryRows(tables);
    expect(rows.map(r => [r.type, r.category, r.width_mm, r.height_mm, r.count, r.marks])).toEqual([
      ['ET1', 'Entrance door', 900, 2070, 1, 'D2'], ['DT1', 'Interior door', 900, 2070, 1, 'D1'], ['GT1', 'Garage gate', 2500, 2125, 1, 'D3'], ['WT1', 'Window', 1500, 1500, 2, 'O1, O2'], ['WT2', 'Window', 900, 1500, 1, 'O3']]);
    // acceptance-5 minor 4: type marks never collide with the plan's opening marks; clear width beside the opening width
    const ids = new Set(tables.Openings.map(o => o.id));
    expect(rows.every(r => !ids.has(String(r.type)))).toBe(true);
    expect(rows[1].clear_width_mm).toBe(900 - 100);
    expect(rows[3].clear_width_mm).toBeNull();
    expect(rows[0].status).toBe('assumed');
    expect(rows[0].symbol).toBe('door'); expect(rows[2].symbol).toBe('gate'); expect(rows[3].symbol).toBe('window');
    expect(rows[0].hand).toBe('not set'); expect(rows[3].uw).toBe('not set');     // not in the model: said, never guessed
    expect(categoryOf({ kind: 'door', width_mm: 2200 }, ['Garaż'])).toBe('Garage gate');
    expect(categoryOf({ kind: 'door', width_mm: 1900 }, ['Garaż'])).toBe('Entrance door');           // below the vehicle door width
    expect(categoryOf({ kind: 'door', width_mm: 900 }, ['Garaż', 'Hall'])).toBe('Interior door');
    expect(categoryOf({ kind: 'door', width_mm: 2600 }, ['Living room'])).toBe('Entrance door');      // terrace door: never a gate
  });
  it('is a template of the schedule (English title, grouped by category)', async () => {
    const c = (await schedule.fixtures!()).cases[0];
    const parts = applyCommand(schedule, c.component, 'schedule.setTemplate', { template: 'joinery' });
    const t = computeOutput(schedule, { ...c.component, parts }, 'table', c.inputs) as Table;
    expect(t.title).toBe('Door and window schedule');
    expect(t.rows.length).toBeGreaterThan(0);
    expect(t.rows.every(r => /^[DEWGP]T\d+$/.test(String(r.cells.type)))).toBe(true);
    expect(t.groups?.some(g => g.label === 'Interior door' || g.label === 'Entrance door' || g.label === 'Window')).toBe(true);
    expect(t.totals.count).toBe(t.rows.reduce((a, r) => a + (r.cells.count as number), 0));
  });
});

describe('room schedule: PN-ISO 9836 classes and floor finish', () => {
  it('PN-ISO 9836 classes: main / auxiliary usable, service, circulation; a main use wins over other words', () => {
    const cases: [string, string][] = [
      ['Living room', 'Usable – main'], ['Kuchnia', 'Usable – main'], ['Łazienka', 'Usable – main'], ['WC', 'Usable – main'],
      ['Pokój nad garażem', 'Usable – main'], ['Sypialnia przy holu', 'Usable – main'],
      ['Garaż', 'Usable – auxiliary'], ['Schowek pod schodami', 'Usable – auxiliary'], ['Pralnia', 'Usable – auxiliary'], ['Garderoba', 'Usable – auxiliary'], ['Spiżarnia', 'Usable – auxiliary'],
      ['Kotłownia', 'Service'], ['Boiler room', 'Service'], ['Pomieszczenie techniczne', 'Service'],
      ['Hol', 'Usable – auxiliary'], ['Korytarz', 'Usable – auxiliary'], ['Klatka schodowa', 'Circulation'], ['Wiatrołap', 'Usable – auxiliary'], ['Schody', 'Circulation'],
    ];
    for (const [n, c] of cases) expect([n, AREA_CLASS_NAME[areaClass(n)]]).toEqual([n, c]);
    expect(usableArea({ name: 'Garage', area_m2: 20, area_h220_m2: 20, area_h140_220_m2: 0 })).toBe(20);   // auxiliary counts
    expect(usableArea({ name: 'Kotłownia', area_m2: 6, area_h220_m2: 6, area_h140_220_m2: 0 })).toBe(0);
    expect(usableArea({ name: 'Hol', area_m2: 8, area_h220_m2: 8, area_h140_220_m2: 0 })).toBe(8);
    expect(usableArea({ name: 'Schody', area_m2: 4, area_h220_m2: 4, area_h140_220_m2: 0 })).toBe(0);
    expect(usableArea({ name: 'Bedroom', area_m2: 20, area_h220_m2: 12, area_h140_220_m2: 6 })).toBe(15);   // headroom rule
  });
  it('the levels schedule and the room schedule give the same usable area', async () => {
    const c = (await schedule.fixtures!()).cases[0];
    const sem = (c.inputs.semantic as { payload: { tables: Record<string, Record<string, unknown>[]> } }[])[0].payload;
    // rename two rooms so the classes differ, then compare the totals of both templates
    const rooms = sem.tables.Rooms.map((r, i) => (i === 0 ? { ...r, name: 'Kotłownia' } : i === 1 ? { ...r, name: 'Hol' } : r));
    const inputs = { ...c.inputs, semantic: [{ connectorId: 'x', payload: { ...sem, tables: { ...sem.tables, Rooms: rooms } } }] } as never;
    const roomsT = computeOutput(schedule, c.component, 'table', inputs) as Table;
    const levels = computeOutput(schedule, { ...c.component, parts: applyCommand(schedule, c.component, 'schedule.setTemplate', { template: 'levels' }) }, 'table', inputs) as Table;
    expect(levels.totals.usable_m2).toBeCloseTo(roomsT.totals.usable_m2 as number, 3);
    expect(roomsT.rows.filter(r => r.cells.class === 'Service' || r.cells.class === 'Circulation').every(r => r.cells.usable_m2 === 0)).toBe(true);
    expect(roomsT.totals.usable_m2).toBeLessThan(roomsT.totals.area_m2 as number);
  });
  it('the new room schedule is grouped by class with totals per class and shows the floor finish', async () => {
    const c = (await schedule.fixtures!()).cases[0];
    const t = computeOutput(schedule, c.component, 'table', { ...c.inputs, finishes: [{ connectorId: 'f', payload: FINISHES }] } as never) as Table;
    expect(t.title).toBe('Room schedule');
    expect(t.columns.map(x => x.label.en)).toEqual(expect.arrayContaining(['Area class (PN-ISO 9836 – verify)', 'Floor finish', 'Usable area (PN-ISO 9836 – verify)']));
    expect(t.groups?.every(g => ['Usable – main', 'Usable – auxiliary', 'Service', 'Circulation'].includes(g.label))).toBe(true);
    const r2 = t.rows.find(r => r.id.endsWith('#R02'));
    expect(r2?.cells.floorFinish).toBe('tiles – tile-120x120');
    expect(t.rows.find(r => r.id.endsWith('#R01'))?.cells.floorFinish).toBe('not set');
  });
});

describe('readable field names (m4)', () => {
  it('never shows raw ids', () => {
    expect(fieldLabel('area_h220_m2')).toBe('Area with headroom ≥ 2.20 m [m²]');
    expect(fieldLabel('clearHeight_mm')).toBe('Clear height [mm]');
    expect(fieldLabel('someNew_field_m')).toBe('Some new field [m]');
  });
});
