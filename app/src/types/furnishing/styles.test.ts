// Interior styles (feature 3) as read by Furniture and Kitchen.
import { describe, expect, it } from 'vitest';
import { applyCommand, computeAll } from '../../sdk';
import furnishing from './index';
import { analyze } from './compute';
import { furnishRoom } from './furnish';
import { fixtureInputs } from './fixture-house';
import { PART, type FurnishingPart, emptyPart } from './model';
import { priceTotal } from './price';
import { STYLES, styleById, styleColour } from '../../kernel/interiors/styles';

const inputs = fixtureInputs();
const lc = (p: FurnishingPart) => ({ component: { id: 'furniture', workspace: 'demo', settings: {} } as never, parts: { [PART]: p } as never });

describe('styles', () => {
  it('six styles with unique ids, full palettes and a price level', () => {
    expect(new Set(STYLES.map(s => s.id)).size).toBe(6);
    for (const s of STYLES) { expect(Object.values(s.palette).every(c => /^#[0-9A-F]{6}$/i.test(c))).toBe(true); expect(s.priceFactor).toBeGreaterThan(0); }
    expect(styleById('nope')).toBeUndefined();
  });
  it('setSettings stores and clears the style', () => {
    let parts = applyCommand(furnishing, lc(emptyPart()), 'furnishing.setSettings', { style: 'japandi' });
    expect((parts[PART] as FurnishingPart).settings.style).toBe('japandi');
    parts = applyCommand(furnishing, { ...lc(emptyPart()), parts }, 'furnishing.setSettings', { style: null });
    expect((parts[PART] as FurnishingPart).settings.style).toBeUndefined();
  });
  it('3D colours follow the style; no style keeps the defaults', () => {
    const part: FurnishingPart = { ...emptyPart(), items: [{ id: 'B', product: 'generic:bed-160', room: 'R02', host: { wall: 'S4', u: 1500, from: 'start', gap: 0 }, rot: 0, status: 'project' }] };
    const colour = (p: FurnishingPart) => ((computeAll(furnishing, lc(p) as never, inputs).scene as { materials: { id: string; color: string }[] }).materials.find(m => m.id === 'furn-bed')!.color);
    const plain = colour(part);
    expect(colour({ ...part, settings: { ...part.settings, style: 'boho' } })).toBe(styleColour(styleById('boho'), 'bed'));
    expect(plain).not.toBe(styleById('boho')!.palette.fabric);
  });
  it('Furnish this room gives built-ins the style materials', () => {
    const a = analyze(emptyPart(), inputs);
    const room = a.ctx.rooms.find(r => r.id === 'R02')!;
    let n = 0;
    const res = furnishRoom(a, room, 'office', () => `F${++n}`, 200, styleById('modern'));
    const bc = res.places.find(p => p.product === 'generic:builtin-bookcase');
    if (bc) expect(bc.builtin).toMatchObject({ fronts: 'Graphite matt', carcass: 'Walnut' });
  });
  it('price level scales generic prices', () => {
    const a = analyze({ ...emptyPart(), items: [{ id: 'B', product: 'generic:bed-160', room: 'R02', host: { wall: 'S4', u: 1500, from: 'start', gap: 0 }, rot: 0, status: 'project' }] }, inputs);
    expect(priceTotal(a, undefined, styleById('classic')!.priceFactor).total).toBe(Math.round(priceTotal(a).total * 1.4));
  });
});
