import { describe, expect, it } from 'vitest';
import { estimate } from './compute';
import { costsPart, fixtureInputs } from './fixtures';
import { emptyPart } from './model';
import { toCsv } from './editor';

describe('cost estimate', () => {
  it('prices lines: your price, then catalogue, then the typical price; one unit per product', () => {
    const e = estimate(costsPart(), fixtureInputs());
    const by = (k: string) => e.rows.find(r => r.key === k)!;
    expect(by('kitchen#U1')).toMatchObject({ price: 650, from: 'estimate', total: 1950 });
    expect(by('kitchen#WT')).toMatchObject({ price: 390, from: 'yours', total: 936 });
    expect(by('tiles#T1.m2')).toMatchObject({ price: 89.9, from: 'catalog', product: 'Grey tile 60×60', total: 1123.75 });
    expect(e.rows.some(r => r.key === 'tiles#T1.pack')).toBe(false);   // boxes of the same tile are not counted twice
    expect(e.skipped).toBe(1);
    expect(by('tiles#G1')).toMatchObject({ price: null, from: 'none', total: 0 });
    expect(e.unpriced).toBe(1);
    expect(by('X1')).toMatchObject({ extra: true, total: 1320 });
    expect(e.net).toBe(1950 + 936 + 1123.75 + 1320);
    expect(e.vat).toBe(Math.round(e.net * 0.08 * 100) / 100);
    expect(e.gross).toBe(Math.round((e.net + e.vat) * 100) / 100);
  });
  it('a left-out line costs nothing and is not "without a price"', () => {
    const e = estimate({ ...costsPart(), excluded: ['tiles#G1', 'kitchen#U1'] }, fixtureInputs());
    expect(e.unpriced).toBe(0);
    expect(e.net).toBe(936 + 1123.75 + 1320);
  });
  it('empty estimate', () => {
    expect(estimate(emptyPart(), {})).toMatchObject({ rows: [], net: 0, gross: 0, unpriced: 0 });
  });
  it('CSV ends with net, VAT and gross', () => {
    const e = estimate(costsPart(), fixtureInputs());
    const csv = toCsv(e.rows, id => id.toUpperCase(), e, 0.08).split('\n');
    expect(csv[0]).toContain('Unit price (net PLN)');
    expect(csv[1]).toContain('KITCHEN,Base unit 600');
    expect(csv.at(-1)).toBe(`,Total (gross),,,,,,${e.gross.toFixed(2)},`);
  });
});

describe('LIB-CAT-010: own products show a name', () => {
  it('a product the catalogue input does not have yet shows a readable name, not its address', () => {
    const inputs = fixtureInputs();
    (inputs.quantities![1].payload as { lines: { product?: string }[] }).lines[2].product = 'renovation/catalog#new-product';
    const e = estimate(costsPart(), inputs);
    expect(e.rows.find(r => r.key === 'tiles#G1')!.product).toBe('New product');
    expect(e.rows.find(r => r.key === 'tiles#T1.m2')!.product).toBe('Grey tile 60×60');
  });
});
