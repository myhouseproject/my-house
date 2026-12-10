// Live price total (feature 6).
import { describe, expect, it } from 'vitest';
import { analyze } from './compute';
import { fixtureInputs } from './fixture-house';
import { type FurnishingPart, type Item, BUILTIN, emptyPart } from './model';
import { money, priceChip, priceTotal } from './price';

const inputs = fixtureInputs();
const it_ = (id: string, product: string, patch: Partial<Item> = {}): Item => ({ id, product, room: 'R02', host: { wall: 'S4', u: 1500, from: 'start', gap: 0 }, rot: 0, status: 'project', ...patch });
const partWith = (...items: Item[]): FurnishingPart => ({ ...emptyPart(), items });
const price = (k: string) => BUILTIN.find(c => c.key === `generic:${k}`)!.price!;

describe('price total', () => {
  it('sums catalogue prices of placed items and groups them by category', () => {
    const t = priceTotal(analyze(partWith(it_('A', 'generic:bed-160'), it_('B', 'generic:bedside', { host: { wall: 'S2', u: 600, from: 'start', gap: 0 } })), inputs));
    expect(t.total).toBe(price('bed-160') + price('bedside'));
    expect(t.byCategory.map(c => c.category).sort()).toEqual(['bed', 'storage']);
  });
  it('a stretchable item is priced by its width', () => {
    const t = priceTotal(analyze(partWith(it_('W', 'generic:builtin-wardrobe', { size: { w: 3600, d: 600, h: 2600 } })), inputs));
    expect(t.total).toBe(Math.round(price('builtin-wardrobe') * 3600 / 2400));
  });
  it('items without a price are listed, not guessed; a project price fills them in', () => {
    const part: FurnishingPart = { ...partWith(it_('X', 'custom:chair')), products: [{ key: 'custom:chair', name: { pl: 'Krzesło', en: 'Chair' }, category: 'seating', size: { w: 450, d: 500, h: 900 }, mount: 'floor', z: 0, clearance: { front: 0, side: 0 }, services: [], symbol: 'box' }] };
    const t = priceTotal(analyze(part, inputs));
    expect(t.unpriced.map(l => l.id)).toEqual(['X']);
    expect(priceChip(t)).toBe('Total 0 zł · 1 item · 1 without price');
    const priced = priceTotal(analyze({ ...part, products: [{ ...part.products[0], price: 350 }] }, inputs));
    expect(priced.total).toBe(350);
  });
  it('a room filter and the style factor (generic prices only)', () => {
    const a = analyze(partWith(it_('A', 'generic:bed-160')), inputs);
    expect(priceTotal(a, 'R99').lines).toEqual([]);
    expect(priceTotal(a, undefined, 1.5).total).toBe(Math.round(price('bed-160') * 1.5));
  });
  it('money uses Polish grouping', () => { expect(money(12480)).toBe('12 480 zł'); });
});
