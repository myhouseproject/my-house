// PlacementSet@1.3.0 (Interior 2): additive built-in sections; 1.2 stays registered and every 1.2 payload is valid.
import { describe, expect, it } from 'vitest';
import { CHANGELOG, contracts } from './index';

const base = { placements: [{ urn: 'demo/f#W1', product: 'generic:builtin-wardrobe', room: 'demo/plan#R01', transform: { x_mm: 0, y_mm: 0 }, status: 'project' }] };

describe('PlacementSet 1.3.0 – built-in sections', () => {
  it('is the latest, 1.2 stays registered, the changelog lists it', () => {
    expect(contracts.get('PlacementSet')?.version).toBe('1.3.0');
    expect(contracts.get('PlacementSet', '1.2.0')).toBeTruthy();
    expect(CHANGELOG.PlacementSet.map(e => e.version)).toContain('1.3.0');
  });
  it('a 1.2 payload is valid; sections are checked', () => {
    const v13 = contracts.get('PlacementSet', '1.3.0')!.schema;
    expect(v13.safeParse(base).success).toBe(true);
    const withSec = (w: number) => ({ placements: [{ ...base.placements[0], sections: [{ kind: 'doors', x0_mm: 0, w_mm: w }] }] });
    expect(v13.safeParse(withSec(600)).success).toBe(true);
    expect(v13.safeParse(withSec(-1)).success).toBe(false);
  });
});
