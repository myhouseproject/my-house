// One interior object, three looks: space block → generic shape → real product (fill), size-checked and swappable.
import { describe, expect, it } from 'vitest';
import { analyze, lookNodes, outputs } from './compute';
import { applyCommand } from '../../sdk';
import plugin from './index';
import { wallElevation } from './elevation';
import { fixtureInputs } from './fixture-house';
import { type FurnishingPart, type Item, PART, SAMPLES, emptyPart, typeFor } from './model';
import { priceTotal } from './price';
import { productBox, shapeOf, shapeOptions, shapeParts } from './shapes';

const inputs = fixtureInputs();
const it_ = (id: string, product: string, patch: Partial<Item> = {}): Item => ({ id, product, room: 'R02', host: { wall: 'S4', u: 1500, from: 'start', gap: 0 }, rot: 0, status: 'project', ...patch });
const partWith = (...items: Item[]): FurnishingPart => ({ ...emptyPart(), items });
const sample = (k: string) => SAMPLES.find(s => s.key === `sample:${k}`)!;
const ctx = { workspace: 'demo', componentId: 'f' } as never;

describe('space block → real product', () => {
  it('a product that fits gives no remark; a larger one says by how much and offers to grow the space', () => {
    const ok = analyze(partWith(it_('S', 'generic:sofa', { fill: 'sample:sofa-lund-3' })), inputs);
    expect(ok.resolved[0].fill?.key).toBe('sample:sofa-lund-3');
    expect(ok.findings.filter(f => f.code === 'product-fit')).toEqual([]);
    const big = analyze(partWith(it_('S', 'generic:sofa', { fill: 'sample:sofa-mora-3' })), inputs);
    const f = big.findings.find(x => x.code === 'product-fit')!;
    expect(f.message.en).toContain('180 mm wider');
    expect(f.message.en).toContain('60 mm deeper');
    expect(f.fix).toMatchObject({ type: 'furnishing.setSize', payload: { id: 'S', size: { w: 2380, d: 960, h: 860 } } });
  });
  it('the block stays the fact: footprint, clashes and 2D size come from the space, not the product', () => {
    const a = analyze(partWith(it_('S', 'generic:sofa', { fill: 'sample:sofa-mora-3' })), inputs);
    expect(a.resolved[0].cat.size).toEqual({ w: 2200, d: 900, h: 850 });
  });
  it('price, quantities and placements follow the product; an empty space its type', () => {
    const part = partWith(it_('S', 'generic:sofa', { fill: 'sample:sofa-lund-3' }), it_('T', 'generic:table', { host: undefined, at: [2000, 2000] }));
    const t = priceTotal(analyze(part, inputs));
    expect(t.lines.find(l => l.id === 'S')).toMatchObject({ product: 'sample:sofa-lund-3', price: 3900 });
    const parts = { [PART]: part } as never;
    const q = outputs.quantities.compute(ctx, parts, inputs) as { lines: { product?: string; item: string }[] };
    expect(q.lines.some(l => l.product === 'sample:sofa-lund-3')).toBe(true);
    const p = outputs.placements.compute(ctx, parts, inputs) as { placements: { id: string; product: string; type?: string; fill_mm?: unknown }[] };
    expect(p.placements.find(x => x.id === 'S')).toMatchObject({ product: 'sample:sofa-lund-3', type: 'generic:sofa', fill_mm: { w: 2140, d: 880, h: 820 } });
    expect(p.placements.find(x => x.id === 'T')).not.toHaveProperty('type');
  });
  it('a missing product is an info remark, not an error', () => {
    const a = analyze(partWith(it_('S', 'generic:sofa', { fill: 'lib:gone' })), inputs);
    expect(a.findings.find(f => f.code === 'product-missing')?.severity).toBe('info');
  });
  it('commands: fill / swap / empty, and shape options', () => {
    const lc = (p: FurnishingPart) => ({ component: { id: 'furniture', workspace: 'demo', settings: {} } as never, parts: { [PART]: p } as never });
    const items = (parts: unknown) => ((parts as Record<string, FurnishingPart>)[PART]).items;
    const base = partWith(it_('S', 'generic:sofa'));
    const filled = applyCommand(plugin, lc(base), 'furnishing.setFill', { id: 'S', product: 'sample:sofa-tova-2' });
    expect(items(filled)[0].fill).toBe('sample:sofa-tova-2');
    const emptied = applyCommand(plugin, lc((filled as Record<string, FurnishingPart>)[PART]), 'furnishing.setFill', { id: 'S', product: null });
    expect(items(emptied)[0]).not.toHaveProperty('fill');
    const shaped = applyCommand(plugin, lc(base), 'furnishing.setShape', { id: 'S', shape: { seats: 2 } });
    expect(items(shaped)[0].shape).toEqual({ seats: 2 });
    expect(items(applyCommand(plugin, lc((shaped as Record<string, FurnishingPart>)[PART]), 'furnishing.setShape', { id: 'S', shape: null }))[0]).not.toHaveProperty('shape');
  });
  it('a real product is placed as a space of its type', () => {
    expect(typeFor(sample('sofa-lund-3'))).toBe('generic:sofa');
    expect(typeFor(sample('base-ola-60'))).toBe('generic:base-600');
    expect(typeFor({ ...sample('sofa-lund-3'), symbol: 'tv', category: 'other' })).toBe('generic:block');
    // a wall-hung cabinet is not given a floor type
    expect(typeFor({ ...sample('base-ola-60'), mount: 'wall' })).toBe('generic:wall-600');
  });
});

describe('generic shapes', () => {
  it('sofa seats and cabinet fronts, defaults from the width', () => {
    const sofa = { symbol: 'sofa' as const, category: 'seating' as const, size: { w: 2200, d: 900, h: 850 }, mount: 'floor' as const };
    expect(shapeOf(sofa).seats).toBe(3);
    expect(shapeParts(sofa, { seats: 2 }).filter(p => p.id.startsWith('seat')).length).toBe(2);
    const cab = { symbol: 'cabinet' as const, category: 'kitchen' as const, size: { w: 600, d: 600, h: 870 }, mount: 'floor' as const };
    expect(shapeParts(cab).filter(p => p.kind === 'front').length).toBe(1);
    expect(shapeParts(cab, { drawers: 3 }).filter(p => p.id.startsWith('drawer')).length).toBe(3);
    expect(shapeOptions({ ...cab, builtin: undefined })).toEqual({ fronts: true, seats: false });
    // every part stays inside the block
    for (const p of [...shapeParts(sofa), ...shapeParts(cab)]) { expect(p.x0).toBeGreaterThanOrEqual(0); expect(p.x1).toBeLessThanOrEqual(cab.size.w > p.x1 ? cab.size.w : sofa.size.w); expect(p.z1).toBeLessThanOrEqual(870); }
  });
  it('a storage box takes doors when chosen; low shelves get no fronts', () => {
    const bedside = { symbol: 'box' as const, category: 'storage' as const, size: { w: 450, d: 400, h: 500 }, mount: 'floor' as const };
    expect(shapeOf(bedside).drawers).toBe(2);
    expect(shapeOf(bedside, { doors: 1 })).toMatchObject({ doors: 1, drawers: 0 });
    expect(shapeOptions({ ...bedside, size: { w: 1200, d: 250, h: 40 }, builtin: undefined }).fronts).toBe(false);
  });
  it('productBox measures by how much a product overflows its space', () => {
    expect(productBox({ w: 2200, d: 900, h: 850 }, { w: 2140, d: 880, h: 820 }).fits).toBe(true);
    expect(productBox({ w: 2200, d: 900, h: 850 }, { w: 2380, d: 960, h: 860 }).over).toEqual({ w: 180, d: 60, h: 10 });
  });
  it('3D nodes per look: one block box, several shape boxes, the product boxes', () => {
    const a = analyze(partWith(it_('S', 'generic:sofa', { fill: 'sample:sofa-lund-3' })), inputs);
    const r = a.resolved[0];
    expect(lookNodes(r, 'block')).toHaveLength(1);
    expect(lookNodes(r, 'shape').length).toBeGreaterThan(4);
    expect(lookNodes(r, 'product').every(n => n.id.startsWith('product-'))).toBe(true);
  });
  it('the wall elevation shows the item on its wall in every look', () => {
    const a = analyze(partWith(it_('S', 'generic:sofa', { fill: 'sample:sofa-mora-3' })), inputs);
    const r = a.resolved[0];
    expect(r.placed).toBe(true);
    const block = wallElevation(a, r.room!, r.wall!, 'block');
    expect(block.rects).toHaveLength(1);
    expect(block.rects[0].u1 - block.rects[0].u0).toBeCloseTo(2200, 0);
    expect(wallElevation(a, r.room!, r.wall!, 'shape').rects.length).toBeGreaterThan(4);
    const prod = wallElevation(a, r.room!, r.wall!, 'product').rects;
    expect(prod.some(x => x.kind === 'space')).toBe(true);
    expect(prod.filter(x => x.kind === 'product').every(x => x.bad)).toBe(true);
  });
});
