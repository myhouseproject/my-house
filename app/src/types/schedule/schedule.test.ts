import { describe, expect, it } from 'vitest';
import { computeOutput } from '../../sdk';
import schedule from './index';
import { toCsv } from './compute';
import type { Table } from './model';

describe('schedule', () => {
  it('semantic model and room set give the same areas; sorting by area', async () => {
    const cases = (await schedule.fixtures!()).cases;
    const a = computeOutput(schedule, cases[0].component, 'table', cases[0].inputs) as Table;
    const b = computeOutput(schedule, cases[1].component, 'table', cases[1].inputs) as Table;
    expect(a.rows.map(r => r.cells.area_m2)).toEqual(b.rows.map(r => r.cells.area_m2));
    expect(a.rows.map(r => r.id)).toEqual(b.rows.map(r => r.id));
    expect(Object.keys(a.totals).every(k => a.columns.some(c => c.id === k))).toBe(true);
    expect(a.totals.area_m2).toBeCloseTo(27.303 + 21.603, 3);
    const byArea = computeOutput(schedule, { ...cases[0].component, parts: { 'schedule.yaml': { sort: 'area', title: 'x' } } }, 'table', cases[0].inputs) as Table;
    expect(byArea.rows.map(r => r.cells.room)).toEqual(['R01', 'R02']);
  });
  it('exports CSV for Polish spreadsheets', async () => {
    const c = (await schedule.fixtures!()).cases[0];
    const csv = toCsv(computeOutput(schedule, c.component, 'table', c.inputs) as Table, 'pl').split('\n');
    expect(csv[0]).toBe('Pomieszczenie;Nazwa;Pole [m²];Obwód [m];Wysokość [mm];Ściany netto [m²];Otwory');
    expect(csv[1]).toBe('R01;Pokój dzienny;27,30;20,98;2600;51,26;2');
  });
});
