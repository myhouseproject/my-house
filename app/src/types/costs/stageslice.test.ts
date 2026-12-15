// #849: the stage slicer filters the estimate's rows and totals; every row has a stage (own, else its item's).
import { describe, expect, it } from 'vitest';
import { estimate } from './compute';
import { costsPart, fixtureInputs } from './fixtures';
import { rowStage, sliceByStage, type ItemOf } from './stageSlice';

const items: Record<string, string> = { kitchen: 'myhouse.kitchen', tiles: 'myhouse.cladding', model: 'myhouse.model' };
const itemOf: ItemOf = id => (items[id] ? { type: items[id] } : undefined);
const part = () => ({ ...costsPart(), extra: [
  { id: 'X1', item: 'Window fitting labour', unit: 'pcs', qty: 3, price: 150, stage: 'raw-closed' },
  { id: 'X2', item: 'Transport', unit: 'lump', qty: 1, price: 400 },
] });

describe('#849 stage slicer on the cost estimate', () => {
  const e = estimate(part() as never, fixtureInputs());
  it('Only Raw closed keeps the raw-closed rows and sums only those', () => {
    const v = sliceByStage(e, { stage: 'raw-closed', mode: 'only' }, itemOf);
    expect(v.rows.map(r => r.item).sort()).toEqual(['External doors', 'Window fitting labour', 'Windows']);
    expect(v.net).toBeCloseTo(v.rows.reduce((a, r) => a + r.total, 0), 2);
    expect(v.net).toBeLessThan(e.net);
    expect(v.hidden).toBe(e.rows.length - 3);
  });
  it('a line in no stage is hidden by a filter and shown without one', () => {
    const x2 = e.rows.find(r => r.key === 'X2')!;
    expect(rowStage(x2, itemOf)).toBeNull();
    expect(sliceByStage(e, { stage: 'interior', mode: 'upTo' }, itemOf).rows.some(r => r.key === 'X2')).toBe(false);
    expect(sliceByStage(e, null, itemOf).rows).toHaveLength(e.rows.length);
  });
  it('item lines take the stage of their item; up to a stage sums the earlier ones too', () => {
    const kit = e.rows.find(r => r.source === 'kitchen')!;
    expect(rowStage(kit, itemOf)).toBe('interior');
    const upToDev = sliceByStage(e, { stage: 'developer', mode: 'upTo' }, itemOf);
    expect(upToDev.rows.some(r => r.item.startsWith('Wall surfaces'))).toBe(true);
    expect(upToDev.rows.some(r => r.source === 'kitchen')).toBe(false);
  });
});
