// Usability round 4: L-kitchens – a unit hidden behind the other leg is flagged, overlapping legs are an error.
import { describe, expect, it } from 'vitest';
import { analyze } from './compute';
import { kitchenPart } from './fixtures';
import { fixtureInputs } from './fixture-house';

const withLeg = (start: number, width = 600, id = 'C2') => {
  const p = kitchenPart();
  p.runs.push({ id, room: 'R02', wall: 'S3', start, base: [{ id: 'D9', type: 'base', width }], upper: [] } as never);
  return analyze(p, fixtureInputs()).findings;
};
describe('kitchen corners', () => {
  it('a leg tight against the run flags the unit in the blind corner', () => {
    expect(withLeg(600).filter(f => f.code === 'corner-blocked').map(f => f.item)).toEqual(['D5']);
  });
  it('legs that overlap are an error – once, whatever the unit width or run order', () => {
    for (const w of [400, 500, 600]) for (const id of ['C2', 'A0']) expect(withLeg(0, w, id).filter(f => f.code === 'units-overlap').length, `${w} ${id}`).toBe(1);
  });
  it('a single run has no corner remarks', () => {
    expect(analyze(kitchenPart(), fixtureInputs()).findings.some(f => f.code === 'corner-blocked' || f.code === 'units-overlap')).toBe(false);
  });
});

describe('kitchen order list prices (usability round 4)', () => {
  it('quantity lines carry the kitchen rate, so the Shopping list is priced', async () => {
    const { computeOutput } = await import('../../sdk');
    const plugin = (await import('./index')).default;
    const fx = await plugin.fixtures!();
    const q = computeOutput(plugin, fx.cases[0].component, 'quantities', fx.cases[0].inputs) as { lines: { id: string; unitPrice?: { amount: number } }[] };
    expect(q.lines.find(l => l.id === 'kit.worktop')?.unitPrice?.amount).toBeGreaterThan(0);
    expect(q.lines.filter(l => l.id !== 'kit.plinth').every(l => (l.unitPrice?.amount ?? 0) > 0)).toBe(true);
  });
});
