// Plan image / scan into a room (feature 4).
import { describe, expect, it } from 'vitest';
import { specFromPolygon, specFromRoomPlan, specFromTrace } from './fromsource';
import { area_m2, validateSpec, wallsOf } from './shapes';

const T = (cx: number, cz: number, ux: number, uz: number, y = 1.25) => [ux, 0, uz, 0, 0, 1, 0, 0, -uz, 0, ux, 0, cx, y, cz, 1];
const wall = (cx: number, cz: number, ux: number, uz: number, w: number) => ({ dimensions: [w, 2.5, 0], transform: T(cx, cz, ux, uz) });

describe('room from a polygon / trace', () => {
  it('any start and direction becomes a clockwise custom room starting top-left', () => {
    const ccw: [number, number][] = [[0, 0], [0, 3000], [4000, 3000], [4000, 0]];
    const s = specFromPolygon('X', ccw);
    expect(s.shape).toBe('custom');
    expect(wallsOf(s).map(w => w.length)).toEqual([4000, 3000, 4000, 3000]);
    expect(area_m2(s)).toBeCloseTo(12, 3);
    expect(validateSpec(s)).toEqual({});
  });
  it('a trace is scaled by two points of a known length', () => {
    const s = specFromTrace('X', [[10, 10], [410, 10], [410, 310], [10, 310]], { a: [10, 10], b: [410, 10], mm: 4000 });
    expect(wallsOf(s).map(w => w.length)).toEqual([4000, 3000, 4000, 3000]);
    expect(() => specFromTrace('X', [[0, 0], [1, 1]], { a: [0, 0], b: [10, 0], mm: 1000 })).toThrow('room.err.corners');
    expect(() => specFromTrace('X', [[0, 0], [1, 1], [2, 0]], { a: [0, 0], b: [0, 0], mm: 1000 })).toThrow('room.err.scale');
  });
});

describe('room from an Apple RoomPlan scan', () => {
  const scan = {
    walls: [wall(2, 0, 1, 0, 4), wall(4, 1.5, 0, 1, 3), wall(2, 3, -1, 0, 4.02), wall(0, 1.5, 0, -1, 2.98)],
    doors: [{ dimensions: [0.9, 2.05, 0], transform: T(2, 3, 1, 0, 1.025) }],
    windows: [{ dimensions: [1.2, 1.4, 0], transform: T(4, 1.5, 0, 1, 1.6) }, { dimensions: [0.6, 0.6, 0], transform: T(0, 1.5, 0, 1, 1.6) }],
  };
  it('walls chain into a closed room; the widest door and window are kept with the sill', () => {
    const r = specFromRoomPlan('Scan', scan);
    expect(r.walls).toBe(4);
    expect(wallsOf(r.spec).map(w => Math.round(w.length / 100) * 100)).toEqual([4000, 3000, 4000, 3000]);
    expect(r.spec.ceiling).toBe(2500);
    expect(r.spec.door).toMatchObject({ width: 900 });
    expect(r.spec.window).toMatchObject({ width: 1200, sill: 900 });
    // door on the wall at z = 3 (bottom, wall C), window on the wall at x = 4 (right, wall B)
    expect(r.spec.door!.wall).toBe(2);
    expect(r.spec.window!.wall).toBe(1);
    expect(r.skipped.windows).toBe(1);
    expect(validateSpec(r.spec)).toEqual({});
  });
  it('refuses something that is not a scan, or walls that do not meet', () => {
    expect(() => specFromRoomPlan('X', { walls: [] })).toThrow('room.err.scan');
    expect(() => specFromRoomPlan('X', { walls: [wall(2, 0, 1, 0, 4), wall(9, 1.5, 0, 1, 3), wall(2, 3, -1, 0, 4)] })).toThrow('room.err.scanGap');
  });
  it('a door near the end of a long wall goes on that wall, not on a short neighbour', () => {
    // L room: top 6 m (wall A), right 1 m, step in 3 m, down 3 m, bottom 3 m, left 4 m; door 0.5 m from the top-right corner
    const L = { walls: [wall(3, 0, 1, 0, 6), wall(6, 0.5, 0, 1, 1), wall(4.5, 1, 1, 0, 3), wall(3, 2.5, 0, 1, 3), wall(1.5, 4, 1, 0, 3), wall(0, 2, 0, 1, 4)],
      doors: [{ dimensions: [0.9, 2.05, 0], transform: T(5.5, 0, 1, 0, 1.025) }] };
    const r = specFromRoomPlan('L', L);
    expect(r.spec.door?.wall).toBe(0);
  });
});
