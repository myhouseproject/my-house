// A kitchen that reads the whole house through the 3D model is wired to every storey's plan; each plan draws only
// the pieces in its own rooms.
import { describe, expect, it } from 'vitest';
import { furnitureOf } from './furniture';

const fp = [[0, 0], [600, 0], [600, 600], [0, 600]];
const inputs = { placements: [{ payload: { placements: [
  { urn: 'w/kit#u1', label: 'Sink unit', footprint: fp, room: 'w/gf#R01' },
  { urn: 'w/kit#u2', label: 'Base unit', footprint: fp, room: 'w/ff#R101' },
  { urn: 'w/kit#u3', label: 'Loose', footprint: fp },
] } }] } as never;

describe('furniture on the floor plan', () => {
  it('draws only pieces in rooms of this plan (and pieces with no room urn)', () => {
    expect(furnitureOf(inputs, undefined, 'w/gf').map(f => f.urn)).toEqual(['w/kit#u1', 'w/kit#u3']);
    expect(furnitureOf(inputs, undefined, 'w/ff').map(f => f.urn)).toEqual(['w/kit#u2', 'w/kit#u3']);
    expect(furnitureOf(inputs).length).toBe(3);
  });
});
