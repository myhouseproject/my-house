import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../sdk';
import { estimate, outputs } from './compute';
import { costsPart, fixtureInputs, semanticFixture } from './fixtures';
import { type CostsPart, PART, emptyPart } from './model';
import { csvReport, drawingBasis, staleLines, toCsv } from './editor';
import plugin from './index';

const r2 = (v: number) => Math.round(v * 100) / 100;
const by = (e: ReturnType<typeof estimate>, k: string) => e.rows.find(r => r.key === k)!;

describe('cost estimate', () => {
  it('prices lines: your price, then catalogue, then the typical price; one unit per product', () => {
    const e = estimate(costsPart(), fixtureInputs());
    expect(by(e, 'kitchen#U1')).toMatchObject({ price: 650, from: 'estimate', total: 1950 });
    expect(by(e, 'kitchen#WT')).toMatchObject({ price: 390, from: 'yours', total: 936 });
    expect(e.rows.some(r => r.key === 'tiles#T1.m2')).toBe(false);   // m² of the same tile are not counted twice
    expect(e.skipped).toBe(1);
    expect(by(e, 'tiles#G1')).toMatchObject({ price: null, from: 'none', total: 0 });
    expect(by(e, 'X1')).toMatchObject({ extra: true, total: 1320 });
    expect(e.net).toBe(r2(1950 + 936 + 1165.14 + 150 + 1320));
    expect(e.gross).toBe(r2(e.net + e.vat));
  });
  it('a left-out line costs nothing and is not "without a price"', () => {
    const e = estimate({ ...costsPart(), excluded: ['tiles#G1', 'kitchen#U1'] }, { ...fixtureInputs(), semantic: [] });
    expect(e.unpriced).toBe(0);
    expect(e.net).toBe(r2(936 + 1165.14 + 150 + 1320));
  });
  it('empty estimate', () => {
    expect(estimate(emptyPart(), {})).toMatchObject({ rows: [], net: 0, gross: 0, unpriced: 0 });
  });
  it('CSV ends with net, VAT and gross', () => {
    const e = estimate(costsPart(), fixtureInputs());
    const csv = toCsv(e.rows, id => id.toUpperCase(), e).split('\n');
    expect(csv[0]).toContain('Unit price (net PLN)');
    expect(csv[1]).toContain('KITCHEN,Base unit 600');
    expect(csv.at(-1)).toBe(`,Total (gross),,,,,,${e.gross.toFixed(2)},,`);
  });
  it('#875: the export message counts the rows the file holds; a left-out line is named, not counted', () => {
    const e = estimate({ ...costsPart(), excluded: ['kitchen#U1'] }, fixtureInputs());
    const dataRows = toCsv(e.rows, id => id, e).split('\n').slice(1).filter(l => !l.startsWith(',')).length;
    expect(dataRows).toBe(e.rows.length - 1);
    expect(csvReport(e.rows, 'cost-estimate.csv')).toBe(`Exported ${dataRows} lines to cost-estimate.csv (1 left out of the estimate, not exported)`);
    const all = estimate(costsPart(), fixtureInputs());
    expect(csvReport(all.rows, 'x.csv')).toBe(`Exported ${all.rows.length} lines to x.csv`);
  });
});

describe('OUT-COST-003 estimate pulls model quantities', () => {
  it('floor m² per room, net wall surfaces, doors and windows come from the building model', () => {
    const e = estimate(costsPart(), fixtureInputs());
    expect(by(e, 'model#floor:R01')).toMatchObject({ item: 'Floor – Living room', unit: 'm2', qty: 24.5, source: 'model', stage: 'interior' });
    expect(by(e, 'model#floor:R02')).toMatchObject({ item: 'Floor – Bathroom', qty: 6.25 });
    expect(by(e, 'model#walls')).toMatchObject({ unit: 'm2', qty: 62.5, stage: 'developer' });
    expect(by(e, 'model#door:raw-closed')).toMatchObject({ item: 'External doors', unit: 'pcs', qty: 1, stage: 'raw-closed' });
    expect(by(e, 'model#door:interior')).toMatchObject({ item: 'Internal doors', qty: 1, stage: 'interior' });
    expect(by(e, 'model#window:raw-closed')).toMatchObject({ item: 'Windows', qty: 2 });
  });
  it('adding a door adds one to the door line', () => {
    const before = estimate(costsPart(), fixtureInputs());
    const after = estimate(costsPart(), { ...fixtureInputs(), semantic: [{ connectorId: 'c-model', payload: semanticFixture(3) }] });
    expect(by(after, 'model#door:interior').qty).toBe(by(before, 'model#door:interior').qty + 1);
  });
  it('a price typed on a model line counts it', () => {
    const e = estimate({ ...costsPart(), prices: { 'model#door:interior': 900 } }, fixtureInputs());
    expect(by(e, 'model#door:interior')).toMatchObject({ price: 900, from: 'yours', total: 900 });
  });
});

describe('OUT-COST-004 own lines linked to a quantity', () => {
  const withWalls = (area: number) => ({ ...fixtureInputs(), semantic: [{ connectorId: 'c-model', payload: { ...semanticFixture(), tables: { ...semanticFixture().tables, Surfaces: [{ urn: 'demo/model#S1', room: 'demo/model#R01', kind: 'wall', netArea_m2: area, status: 'project' }] } } }] });
  it('a line "plastering per m²" follows the wall area', () => {
    const part: CostsPart = { ...costsPart(), extra: [{ id: 'X1', item: 'Plastering', unit: 'm2', qty: 1, price: 35, link: 'model#walls' }] };
    expect(by(estimate(part, withWalls(40)), 'X1')).toMatchObject({ qty: 40, total: 1400, link: 'model#walls' });
    expect(by(estimate(part, withWalls(55.5)), 'X1')).toMatchObject({ qty: 55.5, total: 1942.5 });
  });
  it('a line not tied to a quantity warns when the drawing changed since it was typed', () => {
    const basis = drawingBasis(estimate(costsPart(), withWalls(40)).rows);
    const part: CostsPart = { ...costsPart(), extra: [{ id: 'X1', item: 'Painting', unit: 'm2', qty: 40, price: 20, basis }, { id: 'X2', item: 'Plastering', unit: 'm2', qty: 1, price: 35, link: 'model#walls', basis }] };
    const staleAt = (area: number) => [...staleLines(part, drawingBasis(estimate(part, withWalls(area)).rows))];
    expect(staleAt(40)).toEqual([]);
    expect(staleAt(48)).toEqual(['X1']);   // the linked line follows the drawing, so it is never out of date
    expect(by(estimate(part, withWalls(48)), 'X1').qty).toBe(40);
  });
  it('a link to a line that is gone counts nothing and says so', () => {
    const part: CostsPart = { ...costsPart(), extra: [{ id: 'X1', item: 'Plastering', unit: 'm2', qty: 1, price: 35, link: 'model#gone' }] };
    expect(by(estimate(part, fixtureInputs()), 'X1')).toMatchObject({ qty: 0, total: 0, linkGone: true });
  });
  it('putLine links and unlinks a line (undoable command)', () => {
    const lc = (p: CostsPart) => ({ component: { id: 'costs' } as never, parts: { [PART]: p } as never });
    let parts = applyCommand(plugin, lc(costsPart()), 'costs.putLine', { id: 'X1', link: 'model#walls' });
    expect((parts[PART] as CostsPart).extra[0].link).toBe('model#walls');
    parts = applyCommand(plugin, lc(parts[PART] as CostsPart), 'costs.putLine', { id: 'X1', link: null, basis: 'abc' });
    expect((parts[PART] as CostsPart).extra[0]).not.toHaveProperty('link');
    expect((parts[PART] as CostsPart).extra[0].basis).toBe('abc');
  });
});

describe('OUT-COST-005 tiles priced by order quantity', () => {
  it('tile line quantity = order packs, priced per pack from the m² price; adhesive and grout are lines of their own', () => {
    const e = estimate(costsPart(), fixtureInputs());
    expect(by(e, 'tiles#T1.pack')).toMatchObject({ unit: 'pack', qty: 9, price: 129.46, from: 'catalog', product: 'Grey tile 60×60', total: 1165.14 });
    expect(by(e, 'tiles#T1.adhesive')).toMatchObject({ unit: 'kg', qty: 50, price: 3, from: 'estimate', total: 150, product: '' });
    expect(by(e, 'tiles#G1').unit).toBe('kg');
  });
  it('a pack price in the catalogue wins over a converted one', () => {
    const inputs = fixtureInputs();
    (inputs.products![0].payload as { products: { prices: unknown[] }[] }).products[0].prices.push({ amount: 120, unit: 'pack', date: '2026-01-01' });
    expect(by(estimate(costsPart(), inputs), 'tiles#T1.pack')).toMatchObject({ price: 120, total: 1080 });
  });
});

describe('OUT-COST-006 VAT rate per line', () => {
  it('totals sum lines with different rates', () => {
    const part: CostsPart = { ...costsPart(), vatOf: { 'kitchen#U1': 0.23 }, extra: [{ id: 'X1', item: 'Tiling labour', unit: 'm2', qty: 12, price: 110, vat: 0.08 }] };
    const e = estimate(part, fixtureInputs());
    expect(by(e, 'kitchen#U1')).toMatchObject({ vatRate: 0.23, vat: 448.5 });
    expect(by(e, 'kitchen#WT')).toMatchObject({ vatRate: 0.08, vat: 74.88 });
    const at23 = 1950, at8 = r2(e.net - 1950);
    expect(e.rates).toEqual([{ rate: 0.23, net: at23, vat: 448.5 }, { rate: 0.08, net: at8, vat: r2(e.vat - 448.5) }]);
    expect(e.vat).toBeCloseTo(448.5 + at8 * 0.08, 1);
    expect(e.gross).toBe(r2(e.net + e.vat));
  });
  it('a line VAT rate is set and cleared with setPrice (item lines) and putLine (your lines)', () => {
    const lc = (p: CostsPart) => ({ component: { id: 'costs' } as never, parts: { [PART]: p } as never });
    let p = applyCommand(plugin, lc(costsPart()), 'costs.setPrice', { key: 'kitchen#U1', vat: 0.23 })[PART] as CostsPart;
    p = applyCommand(plugin, lc(p), 'costs.putLine', { id: 'X1', vat: 0.05 })[PART] as CostsPart;
    expect(p.vatOf).toEqual({ 'kitchen#U1': 0.23 });
    expect(p.extra[0].vat).toBe(0.05);
    expect(p.prices).toEqual(costsPart().prices);   // the price is untouched
    p = applyCommand(plugin, lc(p), 'costs.setPrice', { key: 'kitchen#U1', vat: null })[PART] as CostsPart;
    expect(p.vatOf).toEqual({});
  });
});

describe('OUT-COST-007 duplicate-product note names the lines', () => {
  it('each repeated line points at the line that is costed', () => {
    const e = estimate(costsPart(), fixtureInputs());
    expect(e.repeats).toEqual([{ key: 'tiles#T1.m2', item: 'Floor tile', qty: 12.5, unit: 'm2', of: 'tiles#T1.pack' }]);
  });
});

describe('LIB-CAT-010: own products show a name', () => {
  it('a product the catalogue input does not have yet shows a readable name, not its address', () => {
    const inputs = fixtureInputs();
    (inputs.quantities![1].payload as { lines: unknown[] }).lines.push({ id: 'N1', item: 'Wall tile', product: 'renovation/catalog#new-product', unit: 'm2', qty: 3, scope: ['demo/tiles#R01.W'], status: 'derived', derivation: '' });
    const e = estimate(costsPart(), inputs);
    expect(e.rows.find(r => r.key === 'tiles#N1')!.product).toBe('New product');
    expect(e.rows.some(r => r.product === 'Grey tile 60×60')).toBe(true);
  });
});

describe('#873: Budget@1.2 names the lines left out', () => {
  it('lists the left-out quantity lines as <component>#<line id>, and nothing when none is left out', () => {
    const run = (part: CostsPart) => outputs.budget.compute(undefined as never, { [PART]: part } as never, fixtureInputs()) as { excluded?: string[]; lines: { id: string }[] };
    const b = run({ ...costsPart(), excluded: ['kitchen#U1'] });
    expect(b.excluded).toEqual(['kitchen#U1']);
    expect(b.lines.some(l => l.id === 'kitchen#U1')).toBe(false);
    expect(run(costsPart()).excluded).toBeUndefined();
  });
});
