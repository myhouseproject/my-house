// Land decision 3: level areas – shaping the terrain grid and the earthworks.
import { describe, expect, it } from 'vitest';
import type { Terrain } from '../../contracts/site';
import { padDistance, shapeTerrain } from './pads';

// 11 × 11 nodes, 1 m apart, a slope rising 100 mm per metre eastwards (x)
const grid = (): Terrain => ({ origin: [0, 0], colDir: [1, 0], rowDir: [0, 1], step_mm: 1000, cols: 11, rows: 11,
  z_mm: Array.from({ length: 121 }, (_, k) => (k % 11) * 100), min_mm: 0, max_mm: 1000, datum: 'PL-EVRF2007-NH', kind: 'dtm', status: 'measured' });
const sq: [number, number][] = [[4000, 4000], [6000, 4000], [6000, 6000], [4000, 6000]];

describe('level areas', () => {
  it('distance is 0 inside and within the margin', () => {
    expect(padDistance([5000, 5000], { id: 'p', ring: sq, margin_mm: 0, z_mm: 0, slope: 0.5 })).toBe(0);
    expect(padDistance([7000, 5000], { id: 'p', ring: sq, margin_mm: 1000, z_mm: 0, slope: 0.5 })).toBe(0);
    expect(padDistance([8000, 5000], { id: 'p', ring: sq, margin_mm: 1000, z_mm: 0, slope: 0.5 })).toBe(1000);
  });
  it('levels the pad, banks the ground at the slope, leaves the rest, and reports cut and fill', () => {
    const { terrain, earthworks } = shapeTerrain(grid(), [{ id: 'p', ring: sq, margin_mm: 0, z_mm: 500, slope: 0.5 }]);
    const at = (i: number, j: number) => terrain.z_mm[j * 11 + i];
    expect([at(4, 5), at(5, 5), at(6, 5)]).toEqual([500, 500, 500]);   // flat on the pad (the ground there was 400–600)
    expect(at(3, 5)).toBe(300);                                          // 1 m off the pad the 0.2 m step is already met (reach 0.4 m): ground stays
    expect(at(0, 0)).toBe(0);                                            // far away: unchanged
    expect(earthworks.fill_m3).toBeGreaterThan(0);
    expect(earthworks.cut_m3).toBeGreaterThan(0);
  });
  it('a deep pad cuts a bank around it', () => {
    const { terrain } = shapeTerrain(grid(), [{ id: 'p', ring: sq, margin_mm: 0, z_mm: -1000, slope: 0.5 }]);
    expect(terrain.z_mm[5 * 11 + 3]).toBe(-500);                         // 1 m off the pad: −1000 + 0.5·1000, below the ground (300)
    expect(terrain.z_mm[5 * 11 + 0]).toBe(0);                            // 4 m off: −1000 + 2000 = 1000 > ground 0 → ground stays
  });
  it('without pads the terrain is returned as is', () => {
    const t = grid();
    expect(shapeTerrain(t, []).terrain).toBe(t);
  });
});
