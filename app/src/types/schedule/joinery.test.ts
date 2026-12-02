// ux-v2 S6d: door and window schedule by type (E20-F01-S01, finding M4), room classes and floor finish (E20-F02-S01, m5),
// readable field names (m4).
import { describe, expect, it } from 'vitest';
import { applyCommand, computeOutput } from '../../sdk';
import schedule from './index';
import { fieldLabel } from './labels';
import { areaClass, categoryOf, joineryRows, usableArea } from './joinery';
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
      ['D1', 'Door', 900, 2070, 2, 'D1, D2'], ['G1', 'Garage gate', 2500, 2125, 1, 'D3'], ['W1', 'Window', 1500, 1500, 2, 'O1, O2'], ['W2', 'Window', 900, 1500, 1, 'O3']]);
    expect(rows[0].status).toBe('assumed');
    expect(rows[0].symbol).toBe('door'); expect(rows[1].symbol).toBe('gate'); expect(rows[2].symbol).toBe('window');
    expect(rows[0].hand).toBe('not set'); expect(rows[2].uw).toBe('not set');     // not in the model: said, never guessed
    expect(categoryOf({ kind: 'door', width_mm: 1900 }, ['Garaż'])).toBe('Garage gate');
    expect(categoryOf({ kind: 'door', width_mm: 900 }, ['Garaż'])).toBe('Door');
  });
  it('is a template of the schedule (English title, grouped by category)', async () => {
    const c = (await schedule.fixtures!()).cases[0];
    const parts = applyCommand(schedule, c.component, 'schedule.setTemplate', { template: 'joinery' });
    const t = computeOutput(schedule, { ...c.component, parts }, 'table', c.inputs) as Table;
    expect(t.title).toBe('Door and window schedule');
    expect(t.rows.length).toBeGreaterThan(0);
    expect(t.rows.every(r => /^[DWGP]\d+$/.test(String(r.cells.type)))).toBe(true);
    expect(t.groups?.some(g => g.label === 'Door' || g.label === 'Window')).toBe(true);
    expect(t.totals.count).toBe(t.rows.reduce((a, r) => a + (r.cells.count as number), 0));
  });
});

describe('room schedule: PN-ISO 9836 classes and floor finish', () => {
  it('garage and boiler room are service area, hall and stairs circulation, the rest usable', () => {
    expect(['Living room', 'Kuchnia', 'Łazienka', 'Garaż', 'Kotłownia', 'Boiler room', 'Hol', 'Klatka schodowa'].map(areaClass))
      .toEqual(['Usable', 'Usable', 'Usable', 'Service', 'Service', 'Service', 'Circulation', 'Circulation']);
    expect(usableArea({ name: 'Garage', area_m2: 20, area_h220_m2: 20, area_h140_220_m2: 0 })).toBe(0);
    expect(usableArea({ name: 'Bedroom', area_m2: 20, area_h220_m2: 12, area_h140_220_m2: 6 })).toBe(15);   // headroom rule
  });
  it('the new room schedule is grouped by class with totals per class and shows the floor finish', async () => {
    const c = (await schedule.fixtures!()).cases[0];
    const t = computeOutput(schedule, c.component, 'table', { ...c.inputs, finishes: [{ connectorId: 'f', payload: FINISHES }] } as never) as Table;
    expect(t.title).toBe('Room schedule');
    expect(t.columns.map(x => x.label.en)).toEqual(expect.arrayContaining(['Area class (PN-ISO 9836)', 'Floor finish', 'Usable area']));
    expect(t.groups?.every(g => ['Usable', 'Service', 'Circulation'].includes(g.label))).toBe(true);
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
