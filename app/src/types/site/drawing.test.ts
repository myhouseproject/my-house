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
});
