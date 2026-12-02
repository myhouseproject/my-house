// ux-v2 S6a / architect m2 / E10-F03-S01: fixtures never reach through a wall face; protruding items get a
// "To consider" remark with a one-click "Move inside".
import { describe, expect, it } from 'vitest';
import { analyze, checks, checksTable } from './compute';
import { fixtureInputs } from './fixture-house';
import { BUILTIN, type FurnishingPart, emptyPart } from './model';
import { snapPlacement } from './snap';
import { polygonInside, rectPoly } from './kit';

const part = (items: FurnishingPart['items']): FurnishingPart => ({ ...emptyPart(), items });
describe('fixtures stay inside the room', () => {
  const a = analyze(part([]), fixtureInputs());
  const bath = BUILTIN.find(c => c.key === 'generic:bath')!, table = BUILTIN.find(c => c.key === 'generic:table')!;
  const r01 = a.ctx.rooms.find(r => r.id === 'R01')!;
  it('back-to-wall: the whole width stays on the wall (no corner into the side wall)', () => {
    const s = snapPlacement(a.ctx, bath, [300, 2600], {})!;
    expect(s.host!.u).toBeGreaterThanOrEqual(bath.size.w / 2);
  });
  it('free placement close to a wall is pushed back inside the room outline', () => {
    const s = snapPlacement(a.ctx, table, [700, 1400], { free: true })!;
    expect(polygonInside(rectPoly(s.at!, table.size.w, table.size.d, 0), r01.polygon, 2)).toBe(true);
  });
  it('an item already reaching into a wall: To consider, English, with "Move inside"', () => {
    const b = analyze(part([{ id: 'T1', product: 'generic:table', room: 'R01', at: [500, 1400], rot: 0, status: 'project' }]), fixtureInputs());
    const f = b.findings.find(x => x.code === 'outside')!;
    expect(f.message.en).toMatch(/reaches \d+ mm into a wall/);
    expect(f.fix?.label).toBe('Move inside');
    const probs = checks[0].run({ workspace: 'demo', componentId: 'furniture' } as never, {}, { checks: checksTable(b.findings) } as never);
    const p = probs.find(x => x.id.startsWith('outside/'))!;
    expect(p.basis?.kind).toBe('practice');
    expect(p.fix?.label).toBe('Move inside');
    expect(p.fix?.command.type).toBe('furnishing.move');
  });
});
