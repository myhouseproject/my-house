// Characterization (Building audit, #570): the Catalog offers these Polish wall build-ups. Pins what the code does today.
import { describe, expect, it } from 'vitest';
import { catalogItems } from './CatalogPane';
import { WALL_TYPES } from './presets';

describe('Polish wall types in the Catalog (#570)', () => {
  it('offers exterior, load-bearing interior and partition build-ups', () => {
    const ids = catalogItems('walls', '', WALL_TYPES, 'pl').map(i => i.id);
    for (const t of ['ZW-SIL24-EPS20', 'ZW-CER25-EPS15', 'ZW-GAZ24-EPS12', 'ZW-CER44', 'WN-SIL18', 'WN-CER25', 'DZ-12', 'DZ-10'])
      expect(ids.some(i => i.endsWith(t)), t).toBe(true);
  });
});
