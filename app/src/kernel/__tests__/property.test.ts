// Property tests (E11-F01-S02): random orthogonal plans – rooms closed, areas add up, determinism,
// idempotent quantisation, near-coincident inputs decided on integers.
import { describe, expect, it } from 'vitest';
import { area } from '../geom';
import { solvePlan } from '../solve';
import { qmm, toQ } from '../tolerance';
import { gridPlan, rng } from './gen';

describe('random grid plans', () => {
  for (let seed = 1; seed <= 40; seed++) {
    it(`seed ${seed}: every room closed, exact areas, walls + rooms = footprint`, () => {
      const { model, cells } = gridPlan(seed);
      const s = solvePlan(model);
      expect(s.problems.filter(p => p.severity !== 'info')).toEqual([]);
      for (const c of cells) {
        const r = s.rooms.find(x => x.id === c.id)!;
        expect(r.polygon.length, c.id).toBeGreaterThanOrEqual(4);
        expect(r.area_m2.v).toBe(Math.round(((c.x1 - c.x0) * (c.y1 - c.y0)) / 1e3) / 1e3);
      }
      const N = s.walls.find(w => w.id === 'N')!, S = s.walls.find(w => w.id === 'S')!;
      const total = (N.b[0] - N.a[0]) * (S.a[1] - N.a[1] + 300);
      const rooms = s.rooms.reduce((t, r) => t + area(r.polygon), 0);
      const walls = s.walls.reduce((t, w) => t + area(w.outline), 0);
      expect(Math.abs(rooms + walls - total)).toBeLessThan(1);
      // deterministic
      expect(JSON.stringify(solvePlan(model))).toBe(JSON.stringify(s));
    });
  }
  it('room order and wall order in the input do not change the result', () => {
    const { model } = gridPlan(7);
    const a = solvePlan(model);
    const b = solvePlan({ ...model, walls: [...model.walls].reverse(), rooms: [...model.rooms].reverse() });
    expect(b.rooms.map(r => [r.id, r.area_m2.v, r.polygon])).toEqual(a.rooms.map(r => [r.id, r.area_m2.v, r.polygon]));
  });
});

describe('quantisation', () => {
  it('is idempotent and integer-exact', () => {
    const r = rng(99);
    for (let i = 0; i < 2000; i++) {
      const v = (r() - 0.5) * 1e6;
      expect(qmm(qmm(v))).toBe(qmm(v));
      expect(toQ(qmm(v))).toBe(toQ(v));
      expect(Number.isInteger(toQ(v))).toBe(true);
    }
    expect(toQ(-0.04)).toBe(0); expect(Object.is(qmm(-0.01), 0)).toBe(true);
  });
  it('near-coincident walls (≤ 0.5 mm off) still close rooms without slivers becoming rooms', () => {
    const r = rng(5);
    for (let k = 0; k < 20; k++) {
      const { model } = gridPlan(100 + k, 2, 2);
      // jitter attach-free 'at' ends of N/S by up to ±0.4 mm
      model.walls = model.walls.map(w => ('at' in w.start ? { ...w, start: { at: { ...w.start.at, value: qmm(w.start.at.value + (r() - 0.5) * 0.8) } } } : w));
      const s = solvePlan(model);
      expect(s.problems.filter(p => p.code === 'room-no-face' || p.code === 'face-no-seed')).toEqual([]);
    }
  });
});
