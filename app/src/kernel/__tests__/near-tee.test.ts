// Usability round 7: a partition typed a few millimetres short of the facing wall (or ending inside it, off the axis)
// did not join, the rooms on both sides merged into one. A free end within TEE_GAP_MM in front of a face, or inside
// the other wall, now tees onto it.
import { describe, expect, it } from 'vitest';
import { twoRoomPlan } from '../fixtures';
import { solvePlan } from '../solve';
import { TEE_GAP_MM } from '../walls';

const P = (value: number) => ({ value, status: 'project' as const });

describe('a partition that stops short of a wall still closes the rooms', () => {
  it.each([[165, 5900], [150 + TEE_GAP_MM, 5850 - 30], [100, 5990]])('ends at y %d and y %d', (y0, y1) => {
    const m = twoRoomPlan();
    m.walls = m.walls.map(w => (w.id === 'P1' ? { ...w, start: { at: P(y0) }, end: { at: P(y1) } } : w));
    const s = solvePlan(m);
    expect(s.rooms.find(r => r.id === 'R01')!.area_m2.v).toBeCloseTo(4.79 * 5.7, 2);
    expect(s.rooms.find(r => r.id === 'R02')!.area_m2.v).toBeCloseTo(3.79 * 5.7, 2);
    expect(s.problems.filter(p => /two-seeds/.test(p.code))).toEqual([]);
  });
  it('a wall ending further away stays free (the rooms merge, as drawn)', () => {
    const m = twoRoomPlan();
    m.walls = m.walls.map(w => (w.id === 'P1' ? { ...w, start: { at: P(150 + TEE_GAP_MM + 40) }, end: { at: P(5850 - 200) } } : w));
    const s = solvePlan(m);
    expect(s.problems.some(p => /two-seeds/.test(p.code))).toBe(true);
  });
});
