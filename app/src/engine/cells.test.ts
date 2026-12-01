import { describe, expect, it } from 'vitest';
import { CellCycleError, createCellDb } from './cells';

// Synthetic "reference house": an N×N grid of rooms; each room is bounded by its own 4 wall segments (inputs).
function house(n = 10) {
  const db = createCellDb();
  const writes: Record<string, unknown> = {};
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    writes[`h:${r}:${c}`] = { at: r * 3000 };          // horizontal segment above room (r,c)
    writes[`v:${r}:${c}`] = { at: c * 4000 };          // vertical segment left of room (r,c)
  }
  for (let r = 0; r < n; r++) { writes[`h:${n}:${r}`] = { at: n * 3000 }; writes[`v:${r}:${n}`] = { at: n * 4000 }; }
  db.batch(writes);
  const poly = db.fn('poly', (cx, id: string) => {
    const [r, c] = id.split(':').map(Number);
    const y0 = cx.read<{ at: number }>(`h:${r}:${c}`).at, y1 = cx.read<{ at: number }>(`h:${r + 1}:${c}`, { at: (r + 1) * 3000 }).at;
    const x0 = cx.read<{ at: number }>(`v:${r}:${c}`).at, x1 = cx.read<{ at: number }>(`v:${r}:${c + 1}`, { at: (c + 1) * 4000 }).at;
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  });
  const area = db.fn('area', (cx, id: string) => { const p = cx.get(poly, id); return Math.round((p[1][0] - p[0][0]) * (p[2][1] - p[1][1]) / 1e4) / 100; });
  const row = db.fn('row', (cx, id: string) => ({ id, area_m2: cx.get(area, id) }));
  const ids = Array.from({ length: n * n }, (_, i) => `${Math.floor(i / n)}:${i % n}`);
  const total = db.fn('total', cx => ids.reduce((s, id) => s + cx.get(row, id).area_m2, 0));
  return { db, poly, area, row, total, ids };
}

describe('cell engine (E06-F02-S09)', () => {
  it('memoises, records reads, recomputes only what a wall move affects (< 10 % of cells)', () => {
    const { db, area, total, ids, row } = house(10);
    expect(db.get(total, undefined)).toBeCloseTo(100 * 12, 6);
    const cells = db.stats().memos;
    expect(cells).toBe(301);
    db.resetStats();
    db.set('v:5:5', { at: 5 * 4000 + 200 });            // move the wall between rooms 5:4 and 5:5
    expect(db.get(total, undefined)).toBeCloseTo(1200, 6);   // one room grows, the other shrinks
    const s = db.stats();
    expect(s.computed / cells).toBeLessThan(0.1);
    expect(s.computed).toBeLessThanOrEqual(7);            // 2 polys + 2 areas + 2 rows + total
    expect(db.get(area, '5:5')).toBe(11.4);
    // element-level lineage is a by-product
    expect(db.lineage(row, '5:5')).toEqual(['h:5:5', 'h:6:5', 'v:5:5', 'v:5:6']);
    expect(db.dependants('v:5:5')).toEqual(['area(5:4)', 'area(5:5)', 'poly(5:4)', 'poly(5:5)', 'row(5:4)', 'row(5:5)', 'total(undefined)']);
    void ids;
  });
  it('early cutoff: an equal recomputed value keeps dependants green', () => {
    const db = createCellDb();
    db.set('x', 3);
    const parity = db.fn('parity', cx => cx.read<number>('x') % 2);
    let runs = 0;
    const label = db.fn('label', cx => { runs++; return cx.get(parity, null) ? 'odd' : 'even'; });
    expect(db.get(label, null)).toBe('odd');
    db.set('x', 5);
    expect(db.get(label, null)).toBe('odd');
    expect(runs).toBe(1);
  });
  it('unchanged writes do not bump the revision; cycles are reported', () => {
    const db = createCellDb();
    db.set('a', { v: 1 });
    const r = db.revision;
    db.set('a', { v: 1 });
    expect(db.revision).toBe(r);
    const f: { g?: ReturnType<typeof db.fn<null, number>> } = {};
    f.g = db.fn('g', cx => cx.get(f.g!, null) + 1);
    expect(() => db.get(f.g!, null)).toThrow(CellCycleError);
  });
});
