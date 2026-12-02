// ux-v2 S6a (review): furniture nudges limit only the delta (legacy items are never pulled across), count the
// rotated extent, and never jump a free item back inside on a small nudge.
import { describe, expect, it } from 'vitest';
import { analyze } from './compute';
import { fixtureInputs } from './fixture-house';
import { type FurnishingPart, emptyPart } from './model';
import { nudgeStep } from './snap';

const part = (items: FurnishingPart['items']): FurnishingPart => ({ ...emptyPart(), items });
const one = (it: FurnishingPart['items'][number]) => analyze(part([it]), fixtureInputs()).resolved[0];
describe('furniture nudges', () => {
  const legacy = one({ id: 'L1', product: 'generic:base-600', room: 'R01', host: { wall: 'S2', u: 100, from: 'start', gap: 0 }, rot: 0, size: { w: 800, d: 600, h: 870 }, status: 'project' });
  const dir = legacy.wall!.dir;
  it('legacy u 100 / 800 wide: towards the corner nothing happens, away from it moves by the delta only', () => {
    expect(nudgeStep(legacy, [-dir[0] * 10, -dir[1] * 10]).ok).toBe(false);
    expect(nudgeStep(legacy, [dir[0] * 10, dir[1] * 10])).toEqual({ ok: true, type: 'furnishing.setOffset', payload: { id: 'L1', u: 110 } });
  });
  it('a turned item uses its extent along the wall (600 deep → 300 from the corner)', () => {
    const turned = one({ id: 'T1', product: 'generic:base-600', room: 'R01', host: { wall: 'S2', u: 310, from: 'start', gap: 0 }, rot: 90, size: { w: 800, d: 600, h: 870 }, status: 'project' });
    const r = nudgeStep(turned, [-dir[0] * 50, -dir[1] * 50]);
    expect(r).toEqual({ ok: true, type: 'furnishing.setOffset', payload: { id: 'T1', u: 300 } });
  });
  it('a free item already reaching into a wall is not pushed inside by a 10 mm nudge; deeper is refused', () => {
    const free = one({ id: 'T2', product: 'generic:table', room: 'R01', at: [500, 1400], rot: 0, status: 'project' });
    expect(nudgeStep(free, [10, 0])).toEqual({ ok: true, type: 'furnishing.move', payload: { id: 'T2', at: [510, 1400], rot: 0 } });
    expect(nudgeStep(free, [-10, 0]).ok).toBe(false);
  });
});
