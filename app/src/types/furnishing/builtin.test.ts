// Built-in joinery (Interior 1): sections, Fit to wall, to the ceiling, plan dividers, 3D boxes and quantities.
import { describe, expect, it } from 'vitest';
import { applyCommand, computeAll } from '../../sdk';
import plugin from './index';
import { analyze, builtinNodes, builtinSections, freeSpan, sectionWidths } from './compute';
import { fixtureInputs } from './fixture-house';
import { PART, type FurnishingPart, type Item, emptyPart } from './model';
import { builtinPart } from './fixtures';

const inputs = fixtureInputs();
const wardrobe = (patch: Partial<Item> = {}): Item => ({ id: 'W1', product: 'generic:builtin-wardrobe', room: 'R02', host: { wall: 'S4', u: 1500, from: 'start', gap: 0 }, rot: 0, status: 'project', ...patch });
const lc = (p: FurnishingPart) => ({ component: { id: 'furniture', workspace: 'demo', settings: {} } as never, parts: { [PART]: p } as never });
const partWith = (...items: Item[]): FurnishingPart => ({ ...emptyPart(), items });

describe('sections', () => {
  it('free widths share what the fixed ones leave', () => {
    expect(sectionWidths({ sections: [{ kind: 'doors' }, { kind: 'niche', w: 1200 }, { kind: 'doors' }] }, 3000)).toEqual([900, 1200, 900]);
  });
  it('fixed widths that do not fit are scaled down to the total', () => {
    const w = sectionWidths({ sections: [{ kind: 'doors', w: 2000 }, { kind: 'doors', w: 2000 }] }, 2400);
    expect(w).toEqual([1200, 1200]);
  });
  it('a section without a width never collapses to nothing', () => {
    const w = sectionWidths({ sections: [{ kind: 'doors', w: 2400 }, { kind: 'doors' }, { kind: 'niche' }] }, 2400);
    expect(w[1]).toBe(50); expect(w[2]).toBe(50); expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(2400);
  });
  it('a mirrored built-in shows its sections in reverse order', () => {
    const a = analyze(partWith(wardrobe({ mirror: true, builtin: { sections: [{ kind: 'shelves' }, { kind: 'drawers', w: 1000 }] } })), inputs);
    expect(builtinSections(a.resolved[0]).map(s => `${s.kind}:${s.index}:${s.x0}`)).toEqual(['drawers:1:0', 'shelves:0:1000']);
  });
  it('the catalogue default layout is used until the item has its own', () => {
    const a = analyze(partWith(wardrobe()), inputs);
    expect(builtinSections(a.resolved[0]).map(s => s.kind)).toEqual(['doors', 'doors', 'doors', 'doors']);
    expect(builtinSections(a.resolved[0]).map(s => s.w)).toEqual([600, 600, 600, 600]);
  });
});

describe('Fit to wall', () => {
  it('fills the free run of an empty wall corner to corner', () => {
    const a = analyze(partWith(wardrobe()), inputs);
    expect(freeSpan(a, a.resolved[0])).toEqual({ u0: 0, u1: 3190 });
  });
  it('stops at a door and at another item on the same wall', () => {
    const a = analyze(partWith(wardrobe({ host: { wall: 'S1', u: 2000, from: 'start', gap: 0 } })), inputs);
    expect(freeSpan(a, a.resolved[0])).toEqual({ u0: 1200, u1: 2700 });          // door D1 at 400–1200 on S1
    const b = analyze(partWith(wardrobe(), { id: 'T', product: 'generic:tall-unit', room: 'R02', host: { wall: 'S4', u: 500, from: 'start', gap: 0 }, rot: 0, status: 'project' }), inputs);
    expect(freeSpan(b, b.resolved[0])!.u0).toBe(1000);
  });
  it('a window counts only when the built-in reaches its height', () => {
    const tall = analyze(partWith(wardrobe({ host: { wall: 'S3', u: 2500, from: 'start', gap: 0 } })), inputs);
    expect(freeSpan(tall, tall.resolved[0])!.u0).toBe(2100);
    const low = analyze(partWith(wardrobe({ host: { wall: 'S3', u: 2500, from: 'start', gap: 0 }, size: { w: 1000, d: 400, h: 800 } })), inputs);
    expect(freeSpan(low, low.resolved[0])!.u0).toBe(0);
  });
  it('a turned item cannot be fitted (its width does not run along the wall)', () => {
    const a = analyze(partWith(wardrobe({ rot: 90 })), inputs);
    expect(freeSpan(a, a.resolved[0])).toBeUndefined();
  });
  it('changing the product drops the old built-in layout', () => {
    const parts = applyCommand(plugin, lc(partWith(wardrobe({ builtin: { sections: [{ kind: 'shelves' }], fronts: 'Biały' } }))), 'furnishing.setProduct', { id: 'W1', product: 'generic:bedside' });
    expect((parts[PART] as unknown as FurnishingPart).items[0].builtin).toBeUndefined();
  });
  it('furnishing.fit stores axis and width in one step', () => {
    const parts = applyCommand(plugin, lc(partWith(wardrobe({ host: { wall: 'S4', u: 900, from: 'end', gap: 0 } }))), 'furnishing.fit', { id: 'W1', u: 1595, w: 3190, d: 600, h: 2600 });
    const it = (parts[PART] as unknown as FurnishingPart).items[0];
    expect(it.host).toMatchObject({ from: 'end', u: 1595 });              // keeps the corner it is measured from
    expect(it.size).toEqual({ w: 3190, d: 600, h: 2600 });
  });
});

describe('outputs', () => {
  it('up to the ceiling follows the room clear height, with no ceiling clash', () => {
    const a = analyze(partWith(wardrobe({ builtin: { sections: [{ kind: 'doors' }], toCeiling: true } })), inputs);
    expect(a.resolved[0].z1).toBe(2850);
    expect(a.findings.filter(f => f.code === 'D-CEILING')).toEqual([]);
  });
  it('3D: a plinth and one box per section; an open niche keeps only its back', () => {
    const a = analyze(partWith(wardrobe({ builtin: { sections: [{ kind: 'doors' }, { kind: 'niche' }, { kind: 'shelves' }], plinth: 80 } })), inputs);
    const n = builtinNodes(a.resolved[0]);
    expect(n.map(x => `${x.id}:${x.material}`)).toEqual(['plinth:furn-fronts', 's1:furn-fronts', 's2:furn-carcass', 's3:furn-carcass']);
    expect(n[1].z0).toBe(80);
  });
  it('quantities: one line per built-in and the front area per material', () => {
    const outs = computeAll(plugin, lc(builtinPart()), inputs) as Record<string, unknown>;
    const lines = (outs.quantities as { lines: { id: string; item: string; unit: string; qty: number; derivation: string }[] }).lines;
    const w = lines.find(l => l.id === 'furn.builtin.W1')!;
    expect(w.item).toBe('Szafa 3190 × 600 × 2850 mm');            // label, and the height up to the ceiling
    expect(w.derivation).toContain('4 sections');
    const fr = lines.find(l => l.id.startsWith('furn.fronts.'))!;
    expect(fr.unit).toBe('m2');
    expect(fr.qty).toBeCloseTo((3.19 * (2.85 - 0.08)), 2);
    expect(lines.some(l => l.id === 'furn.generic-builtin-wardrobe')).toBe(false);
  });
  it('front areas of the same material spelt differently share one line', () => {
    const p = partWith(wardrobe({ builtin: { sections: [{ kind: 'doors' }], fronts: 'Biały mat' } }), wardrobe({ id: 'W2', host: { wall: 'S2', u: 1500, from: 'start', gap: 0 }, builtin: { sections: [{ kind: 'doors' }], fronts: 'biały-mat' } }));
    const lines = (computeAll(plugin, lc(p), inputs) as { quantities: { lines: { id: string; qty: number }[] } }).quantities.lines.filter(l => l.id.startsWith('furn.fronts.'));
    expect(lines.map(l => l.id)).toEqual(['furn.fronts.bialy-mat']);
    expect(lines[0].qty).toBeCloseTo(2 * 2.4 * 2.6, 2);
  });
  it('the plan draws a divider between sections', () => {
    const outs = computeAll(plugin, lc(builtinPart()), inputs) as Record<string, unknown>;
    const items = (outs.view as { items: { id: string }[] }).items;
    expect(items.filter(i => i.id.startsWith('div-W1-')).length).toBe(3);
  });
});
