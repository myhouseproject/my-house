// A door standing in a gap between two wall segments, positioned from a room corner ("DR12 750 mm from R07.N1"):
// the gap must stay closed while the corner is derived, otherwise the rooms on both sides merge and the corner – and
// with it the door – lands somewhere else (found in the R1 R07 replay; fix: seed along + second pass in solve.ts).
import { describe, expect, it } from 'vitest';
import type { KOpening, PlanModel } from '../api';
import { twoRoomPlan } from '../fixtures';
import { solvePlan } from '../solve';

const P = (value: number) => ({ value, status: 'project' as const });

/** twoRoomPlan with P1 split around the door: P1 (N face → y 2000) and P1b (y 2900 → S face); D1 fills the gap. */
function gapPlan(): PlanModel {
  const m = twoRoomPlan();
  const p1 = m.walls.find(w => w.id === 'P1')!;
  m.walls = m.walls.filter(w => w.id !== 'P1');
  m.walls.push({ ...p1, id: 'P1', end: { at: P(2000) } }, { ...p1, id: 'P1b', start: { at: P(2900) } });
  m.openings = m.openings.map(o => (o.id === 'D1' ? { ...o, from: { along: P(1850) } } : o));   // P1 starts at the N face (y 150)
  return m;
}

describe('corner-positioned door in a wall gap', () => {
  it('keeps the rooms apart and puts the door back where the corner says', () => {
    const base = solvePlan(gapPlan());
    const r01 = base.rooms.find(r => r.id === 'R01')!, r02 = base.rooms.find(r => r.id === 'R02')!;
    expect(r01.area_m2.v).toBeCloseTo(4.79 * 5.7, 2);
    // the corner of R01 at the door end of the P1 side and the clear distance from it to the door
    const d1 = base.openings.find(o => o.id === 'D1')!;
    expect(d1.along.v).toBe(1850);
    const c = r01.corners.find(k => Math.abs(k.at[0] - 4940) < 1 && Math.abs(k.at[1] - 150) < 1)!;
    const offset = 2000 - 150;                                   // door starts at y 2000, corner at y 150
    for (const seed of [1850, undefined]) {
      const m = gapPlan();
      m.openings = m.openings.map((o): KOpening => (o.id === 'D1' ? { ...o, from: { corner: `R01.${c.name}`, offset: P(offset), ...(seed !== undefined ? { seedAlong: seed } : {}) } } : o));
      const s = solvePlan(m);
      expect(s.rooms.find(r => r.id === 'R01')!.area_m2.v, `seed ${seed}`).toBeCloseTo(r01.area_m2.v, 3);
      expect(s.rooms.find(r => r.id === 'R02')!.area_m2.v).toBeCloseTo(r02.area_m2.v, 3);
      expect(s.openings.find(o => o.id === 'D1')!.along.v).toBe(1850);
      expect(s.problems.filter(p => /two-seeds|corner/.test(p.code))).toEqual([]);
    }
  });
  it('a corner that moves the door inside the gap re-derives the rooms with the gap at the new place', () => {
    const base = solvePlan(gapPlan());
    const c = base.rooms.find(r => r.id === 'R01')!.corners.find(k => Math.abs(k.at[0] - 4940) < 1 && Math.abs(k.at[1] - 150) < 1)!;
    const m = gapPlan();
    m.walls = m.walls.map(w => (w.id === 'P1b' ? { ...w, start: { at: P(3000) } } : w));   // wider gap 2000…3000
    m.openings = m.openings.map((o): KOpening => (o.id === 'D1' ? { ...o, width: P(1000), from: { corner: `R01.${c.name}`, offset: P(1850), seedAlong: 1700 } } : o));
    const s = solvePlan(m);
    expect(s.openings.find(o => o.id === 'D1')!.along.v).toBe(1850);
    expect(s.rooms.find(r => r.id === 'R01')!.area_m2.v).toBeCloseTo(4.79 * 5.7, 2);
  });
});
