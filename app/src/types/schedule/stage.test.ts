import { describe, expect, it } from 'vitest';
import { sliceTable, stagesOf } from './stage';
import type { Table } from './model';

const table: Table = {
  title: 'Layers', columns: [{ id: 'name', label: { pl: 'n', en: 'n' }, type: 'string' }, { id: 'area', label: { pl: 'a', en: 'a' }, type: 'number' }],
  rows: [{ id: 'a#W1.L1', cells: { name: 'EPS', area: 10 } }, { id: 'a#W1.L2', cells: { name: 'Block', area: 12 } }, { id: 'a#R01', cells: { name: 'Room', area: 5 } }],
  totals: { area: 27 }, groups: [{ key: 'L0', label: 'Ground', depth: 0, rows: ['a#W1.L1', 'a#W1.L2'], totals: { area: 22 } }],
};
const stages = stagesOf({ tables: { WallLayers: [{ urn: 'a#W1.L1', stage: 'developer' }, { urn: 'a#W1.L2', stage: 'raw-open' }], Rooms: [{ urn: 'a#R01' }] } });

describe('schedule stage slicer', () => {
  it('keeps the rows of the stage (rows of no stage always), sums totals and groups again', () => {
    const t = sliceTable(table, { stage: 'raw-closed', mode: 'upTo' }, 'layers', stages);
    expect(t.rows.map(r => r.id)).toEqual(['a#W1.L2', 'a#R01']);
    expect(t.totals).toEqual({ area: 17 });
    expect(t.groups).toEqual([{ key: 'L0', label: 'Ground', depth: 0, rows: ['a#W1.L2'], totals: { area: 12 } }]);
  });
  it('no filter = the stored table; finish rows count as interior', () => {
    expect(sliceTable(table, null, 'layers', stages)).toBe(table);
    expect(sliceTable(table, { stage: 'developer', mode: 'only' }, 'tiles', new Map()).rows).toEqual([]);
  });
});
