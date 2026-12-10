// Auto-fit for every wall item (feature 8): stretchable range, Fit to wall within it, kept fitted + remark, magnets.
import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../sdk';
import plugin from './index';
import { analyze, fitTo, stretch } from './compute';
import { fixtureInputs } from './fixture-house';
import { BUILTIN, PART, type FurnishingPart, type Item, emptyPart } from './model';
import { snapPlacement } from './snap';

const inputs = fixtureInputs();
const lc = (p: FurnishingPart) => ({ component: { id: 'furniture', workspace: 'demo', settings: {} } as never, parts: { [PART]: p } as never });
const partWith = (...items: Item[]): FurnishingPart => ({ ...emptyPart(), items });
const panel = (patch: Partial<Item> = {}): Item => ({ id: 'P1', product: 'generic:panel', room: 'R02', host: { wall: 'S4', u: 1000, from: 'start', gap: 0 }, rot: 0, status: 'project', ...patch });
const cat = (k: string) => BUILTIN.find(c => c.key === `generic:${k}`)!;

describe('stretchable items', () => {
  it('built-ins, panels, shelves and tall units stretch; a bed does not', () => {
    expect(stretch(cat('panel'))).toEqual({ min: 300, max: 12000, step: 10 });
    expect(stretch(cat('builtin-wardrobe'))!.min).toBe(200);
    expect(stretch(cat('shelf'))).toBeTruthy();
    expect(stretch(cat('bed-160'))).toBeUndefined();
  });
  it('a fixed-width item gives a reason instead of a fit', () => {
    const a = analyze(partWith(panel({ product: 'generic:bed-160' })), inputs);
    expect(fitTo(a, a.resolved[0])).toEqual({ reason: 'This item has a fixed width.' });
  });
  it('a panel fills the free run of an empty wall, rounded down to its step', () => {
    const a = analyze(partWith(panel()), inputs);
    expect(fitTo(a, a.resolved[0])).toEqual({ u: 1595, w: 3190 });
  });
  it('the width is capped at the maximum and the item stays as near its place as the run allows', () => {
    const a = analyze(partWith(panel({ product: 'generic:shelf', host: { wall: 'S4', u: 300, from: 'start', gap: 0 } })), inputs);
    const f = fitTo(a, a.resolved[0]) as { u: number; w: number };
    expect(f.w).toBe(3190);                                   // 6 m max > 3.19 m run
    const capped: FurnishingPart = { ...partWith(panel({ product: 'custom:p', host: { wall: 'S4', u: 300, from: 'start', gap: 0 } })), products: [{ ...cat('panel'), key: 'custom:p', fit: { min: 300, max: 1000, step: 10 } }] };
    const ca = analyze(capped, inputs);
    const g = fitTo(ca, ca.resolved[0]) as { u: number; w: number };
    expect(g).toEqual({ u: 500, w: 1000 });                   // pushed inside the run from the corner, not centred
  });
  it('a free run shorter than the minimum is refused with the numbers', () => {
    const p: FurnishingPart = { ...partWith(panel({ product: 'custom:big' })), products: [{ ...cat('panel'), key: 'custom:big', fit: { min: 4000, max: 9000 } }] };
    const a = analyze(p, inputs);
    expect((fitTo(a, a.resolved[0]) as { reason: string }).reason).toMatch(/3190 mm.*4000 mm/);
  });
});

describe('kept fitted to the wall', () => {
  it('Fit to wall marks the item; typing a width or moving it to another wall ends that', () => {
    let parts = applyCommand(plugin, lc(partWith(panel())), 'furnishing.fit', { id: 'P1', u: 1595, w: 3190, d: 25, h: 2400 });
    expect((parts[PART] as FurnishingPart).items[0].fit).toBe('wall');
    const typed = applyCommand(plugin, { ...lc(partWith()), parts }, 'furnishing.setSize', { id: 'P1', size: { w: 1000, d: 25, h: 2400 } });
    expect((typed[PART] as FurnishingPart).items[0].fit).toBeUndefined();
    parts = applyCommand(plugin, { ...lc(partWith()), parts }, 'furnishing.move', { id: 'P1', host: { wall: 'S1', u: 2000, from: 'start', gap: 0 } });
    expect((parts[PART] as FurnishingPart).items[0].fit).toBeUndefined();
  });
  it('keep: false fits once without marking', () => {
    const parts = applyCommand(plugin, lc(partWith(panel())), 'furnishing.fit', { id: 'P1', u: 1595, w: 3190, d: 25, h: 2400, keep: false });
    expect((parts[PART] as FurnishingPart).items[0].fit).toBeUndefined();
  });
  it('a kept item that no longer fills its run gets a remark with "Fit again"; a filling one gets none', () => {
    const ok = analyze(partWith(panel({ fit: 'wall', size: { w: 3190, d: 25, h: 2400 }, host: { wall: 'S4', u: 1595, from: 'start', gap: 0 } })), inputs);
    expect(ok.findings.filter(f => f.code === 'fit-wall')).toEqual([]);
    const off = analyze(partWith(panel({ fit: 'wall', size: { w: 2000, d: 25, h: 2400 } })), inputs);
    const f = off.findings.find(x => x.code === 'fit-wall')!;
    expect(f.fix).toMatchObject({ label: 'Fit again', type: 'furnishing.fit', payload: { id: 'P1', u: 1595, w: 3190 } });
  });
  it('place can store a fitted item in one command', () => {
    const parts = applyCommand(plugin, lc(partWith()), 'furnishing.place', { id: 'P1', product: 'generic:panel', room: 'R02', host: { wall: 'S4', u: 1595, from: 'start', gap: 0 }, size: { w: 3190, d: 25, h: 2400 }, fit: 'wall' });
    expect((parts[PART] as FurnishingPart).items[0]).toMatchObject({ fit: 'wall', size: { w: 3190 } });
  });
});

describe('magnetic points', () => {
  it('an item dropped near the middle of a wall snaps to its centre', () => {
    const a = analyze(partWith(), inputs);
    const room = a.ctx.rooms.find(r => r.id === 'R02')!;
    const wall = room.walls.find(w => w.id === 'S4')!;
    const mid: [number, number] = [(wall.a[0] + wall.b[0]) / 2 + wall.n[0] * 300 + wall.dir[0] * 60, (wall.a[1] + wall.b[1]) / 2 + wall.n[1] * 300 + wall.dir[1] * 60];
    const s = snapPlacement(a.ctx, cat('picture'), mid, { resolved: a.resolved })!;
    expect(s.snapped).toBe('centre');
    expect(s.host!.u).toBeCloseTo(wall.length / 2, 0);
  });
});

describe('review fixes', () => {
  it('never returns a width below the minimum or zero (large step)', () => {
    const p: FurnishingPart = { ...partWith(panel({ product: 'custom:s' })), products: [{ ...cat('panel'), key: 'custom:s', fit: { min: 300, max: 9000, step: 5000 } }] };
    const a = analyze(p, inputs);
    expect('reason' in fitTo(a, a.resolved[0])).toBe(true);
  });
  it('moving to the same wall id in another room ends "fitted"', () => {
    const parts = applyCommand(plugin, lc(partWith(panel({ fit: 'wall' }))), 'furnishing.move', { id: 'P1', room: 'R01', host: { wall: 'S4', u: 500, from: 'start', gap: 0 } });
    expect((parts[PART] as FurnishingPart).items[0].fit).toBeUndefined();
  });
});
