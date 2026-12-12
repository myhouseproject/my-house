// Rebuild bug 3: the site plan reaches sheets – plot, house footprint, distances to the boundaries, north arrow.
import { describe, expect, it } from 'vitest';
import { computeOutput } from '../../sdk';
import { contracts } from '../../contracts';
import site from './index';
import { PLAN, SAMPLE, siteComponent } from './fixtures';
import type { Drawing } from '../../sdk/drawing';

describe('site plan drawing (rebuild bug 3)', () => {
  const d = computeOutput(site, siteComponent(site, 'site', SAMPLE), 'drawing', { plan: [{ connectorId: 'c-plan', payload: PLAN }] }) as Drawing;
  it('validates as Drawing2D and is titled for the sheet at 1:500', () => {
    expect(contracts.get('Drawing2D')!.schema.safeParse(d).success).toBe(true);
    expect(d.title).toBe('Site plan');
    expect(d.scale).toBe(500);
  });
  it('draws the plot, the hatched house and one distance per boundary of its plot, matching the live distances', () => {
    expect(d.items.some(i => i.layer === 'plots' && i.kind === 'polygon' && i.pen === 'cut')).toBe(true);
    expect(d.items.some(i => i.layer === 'building' && i.hatch === 'masonry')).toBe(true);
    const dims = d.items.filter(i => i.kind === 'dimension').map(i => i.text).sort();
    expect(dims).toEqual(['10.00', '18.00', '21.00', '5.00'].sort());
    expect(d.items.some(i => i.kind === 'text' && i.text === 'N')).toBe(true);
  });
  it('is drawn north-up whatever the bearing of the house (round 8: north pointed left on the sheet)', () => {
    const turned = { ...SAMPLE, geo: { ...SAMPLE.geo!, rotationDeg: 174 } };
    const t = computeOutput(site, siteComponent(site, 'site', turned), 'drawing', { plan: [{ connectorId: 'c-plan', payload: PLAN }] }) as Drawing;
    const n = t.items.find(i => i.kind === 'text' && i.text === 'N')!, c = t.items.find(i => i.layer === 'symbols' && i.kind === 'circle')!;
    expect(n.points![0][0]).toBeCloseTo(c.points![0][0], 3);
    expect(n.points![0][1]).toBeLessThan(c.points![0][1]);
    // the same distances to the boundaries as before turning
    expect(t.items.filter(i => i.kind === 'dimension').length).toBe(d.items.filter(i => i.kind === 'dimension').length);
  });
});
