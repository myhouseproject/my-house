// Light-weight analyses for plugins (no full solve): wall reference frames and exterior walls.
import type { PlanModel, WallType } from './api';
import { buildArrangement, type ArrPolygon } from './arrangement';
import { Problems } from './problems';
import { toQ } from './tolerance';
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
