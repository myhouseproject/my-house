// Light-weight analyses for plugins (no full solve): wall reference frames and exterior walls.
import type { PlanModel, PlanSolution, WallType } from './api';
import { buildArrangement, type ArrPolygon } from './arrangement';
import { Problems } from './problems';
import { fromQ, toQ } from './tolerance';
import { computeJoins, resolveWalls, wallOutlines } from './walls';

/** Authored reference line of every wall (start point, unit direction, length) – no joins, no rooms. */
export function wallFrames(model: Pick<PlanModel, 'walls' | 'types' | 'nodes'>): Map<string, { a: [number, number]; b: [number, number]; d: [number, number]; len: number; ok: boolean }> {
  const types = new Map<string, WallType>((model.types ?? []).map(t => [t.id, t]));
  const ws = resolveWalls(model.walls ?? [], types, model.nodes ?? [], new Map(), new Problems());
  return new Map(ws.order.map(c => [c.w.id, { a: c.a0, b: c.b0, d: c.d, len: c.len, ok: c.ok }]));
}

/** Walls whose outline borders the outside of the building for at least `minExposed_mm`. */
export function exteriorWalls(model: Pick<PlanModel, 'walls' | 'types' | 'nodes'>, minExposed_mm = 300): string[] {
  const types = new Map<string, WallType>((model.types ?? []).map(t => [t.id, t]));
  const probs = new Problems();
  const ws = resolveWalls(model.walls ?? [], types, model.nodes ?? [], new Map(), probs);
  computeJoins(ws, probs);
  const polys: ArrPolygon[] = ws.order.filter(c => c.ok).map(c => ({ id: c.w.id, pts: wallOutlines(c).outline.map(p => [toQ(p[0]), toQ(p[1])] as [number, number]) }));
  const arr = buildArrangement(polys, []);
  const exposed = new Map<string, number>();
  for (const cyc of arr.unbounded) for (const e of cyc.edges) {
    const l = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]) / 10;
    for (const w of e.right) exposed.set(w, (exposed.get(w) ?? 0) + l);
  }
  return [...exposed.entries()].filter(([, l]) => l >= minExposed_mm).map(([w]) => w).sort();
}

/** Outer boundary of the building on one level (B4, plan drawings): the edges of the union of the solved wall (and
 *  frozen) outlines that border the outside, in mm, each with its outward unit normal. Holes (courtyards) are not
 *  included. Deterministic (integer arrangement). */
export function outerEdges(sol: Pick<PlanSolution, 'walls' | 'frozen'>): { a: [number, number]; b: [number, number]; n: [number, number] }[] {
  const polys: ArrPolygon[] = [
    ...sol.walls.filter(w => w.outline.length >= 3).map(w => ({ id: w.id, pts: w.outline.map(p => [toQ(p[0]), toQ(p[1])] as [number, number]) })),
    ...sol.frozen.filter(f => f.footprint.length >= 3).map(f => ({ id: f.id, pts: f.footprint.map(p => [toQ(p[0]), toQ(p[1])] as [number, number]) })),
  ];
  if (!polys.length) return [];
  const arr = buildArrangement(polys, []);
  // the outermost unbounded cycle(s): those bordering solids; the face on the LEFT of each edge is the outside
  const out: { a: [number, number]; b: [number, number]; n: [number, number] }[] = [];
  for (const cyc of arr.unbounded) {
    // consecutive collinear edges (split where two walls meet) are merged into one boundary edge
    const es = cyc.edges.filter(e => e.right.length && (e.a[0] !== e.b[0] || e.a[1] !== e.b[1]));
    const merged: { a: [number, number]; b: [number, number] }[] = [];
    for (const e of es) {
      const last = merged.at(-1);
      const d0 = last ? [last.b[0] - last.a[0], last.b[1] - last.a[1]] : null, d1 = [e.b[0] - e.a[0], e.b[1] - e.a[1]];
      if (last && d0 && last.b[0] === e.a[0] && last.b[1] === e.a[1] && d0[0] * d1[1] - d0[1] * d1[0] === 0 && d0[0] * d1[0] + d0[1] * d1[1] > 0) last.b = [e.b[0], e.b[1]];
      else merged.push({ a: [e.a[0], e.a[1]], b: [e.b[0], e.b[1]] });
    }
    if (merged.length > 1) {
      const f = merged[0], l = merged[merged.length - 1];
      const d0 = [l.b[0] - l.a[0], l.b[1] - l.a[1]], d1 = [f.b[0] - f.a[0], f.b[1] - f.a[1]];
      if (l.b[0] === f.a[0] && l.b[1] === f.a[1] && d0[0] * d1[1] - d0[1] * d1[0] === 0 && d0[0] * d1[0] + d0[1] * d1[1] > 0) { f.a = l.a; merged.pop(); }
    }
    for (const e of merged) {
      const a: [number, number] = [fromQ(e.a[0]), fromQ(e.a[1])], b: [number, number] = [fromQ(e.b[0]), fromQ(e.b[1])];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      out.push({ a, b, n: [-(b[1] - a[1]) / L, (b[0] - a[0]) / L] });
    }
  }
  return out;
}
