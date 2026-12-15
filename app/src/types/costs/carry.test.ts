// #846: a price you typed on a line that is not counted (same product in another unit) never vanishes from the totals.
import { describe, expect, it } from 'vitest';
import { estimate, unitFactor } from './compute';
import { costsPart, fixtureInputs } from './fixtures';

describe('#846 typed price on a repeated product line', () => {
  it('carries to the counted packs line, converted by the pack size (100 zł/m² → 144.00/pack)', () => {
    const e = estimate({ ...costsPart(), prices: { 'tiles#T1.m2': 100 } }, fixtureInputs());
    const packs = e.rows.find(r => r.key === 'tiles#T1.pack')!;
    expect(e.repeats.some(r => r.key === 'tiles#T1.m2')).toBe(true);
    expect(packs.price).toBe(144);
    expect(packs.from).toBe('yours');
    expect(packs.carried).toBe('tiles#T1.m2');
    expect(packs.total).toBe(144 * 9);
  });
  it('without a pack size the counted line warns and points to the line holding the price', () => {
    const inputs = fixtureInputs();
    const lib = inputs.products![0].payload as { products: { pack?: unknown }[] };
    delete lib.products[0].pack;
    const e = estimate({ ...costsPart(), prices: { 'tiles#T1.m2': 100 } }, inputs);
    const packs = e.rows.find(r => r.key === 'tiles#T1.pack')!;
    expect(packs.typedElsewhere).toBe('tiles#T1.m2');
    expect(packs.carried).toBeUndefined();
  });
  it('a price typed on the counted line itself wins, and no note is added', () => {
    const e = estimate({ ...costsPart(), prices: { 'tiles#T1.m2': 100, 'tiles#T1.pack': 130 } }, fixtureInputs());
    const packs = e.rows.find(r => r.key === 'tiles#T1.pack')!;
    expect(packs.price).toBe(130);
    expect(packs.carried ?? packs.typedElsewhere).toBeUndefined();
  });
  it('unit factors: m² ↔ pieces ↔ packs from the pack', () => {
    const p = { urn: 'x', name: 'x', pack: { pcs: 4, m2: 1.44 } };
    expect(unitFactor(p, 'm2', 'pack')).toBeCloseTo(1.44);
    expect(unitFactor(p, 'pcs', 'pack')).toBeCloseTo(4);
    expect(unitFactor(p, 'm2', 'm')).toBeUndefined();
  });
});
