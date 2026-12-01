// Hit-testing shared by the 2D editors: openings first (they sit on walls), then walls containing the point
// (with the nearer face), then room wall surfaces (inside a room, within the tolerance of its edge), then walls
// within the tolerance, then rooms.
import type { FaceRef, PlanSolution, Pt } from './api';
import { distToSegment, dot, pointInPolygon, sub, unit, type V } from './geom';

export type Hit = { kind: 'wall' | 'opening' | 'room' | 'surface' | 'dimension'; id: string; face?: FaceRef } | null;

function nearPoly(p: V, poly: readonly V[], tol: number): boolean {
  if (poly.length < 3) return false;
  if (pointInPolygon(p, poly)) return true;
  for (let i = 0; i < poly.length; i++) if (distToSegment(p, poly[i], poly[(i + 1) % poly.length]) <= tol) return true;
  return false;
}

export function hitTest(sol: PlanSolution, at: Pt, tolerance_mm: number): Hit {
  const p = at as V, tol = Math.max(0, tolerance_mm || 0);
  if (!sol || !Number.isFinite(p?.[0]) || !Number.isFinite(p?.[1])) return null;
  for (const o of sol.openings) if (nearPoly(p, o.gap as V[], tol)) return { kind: 'opening', id: o.id };
  const wallHit = (tl: number): Hit => {
    let best: { id: string; d: number; face?: FaceRef } | null = null;
    for (const w of sol.walls) {
      if (!nearPoly(p, w.outline as V[], tl)) continue;
      const d = distToSegment(p, w.a as V, w.b as V);
      const u = unit(sub(w.b as V, w.a as V)), n: V = Math.abs(u[1]) < 1e-12 ? [0, 1] : Math.abs(u[0]) < 1e-12 ? [1, 0] : [-u[1], u[0]];
      const side: -1 | 1 = dot(sub(p, w.a as V), n) >= 0 ? 1 : -1;
      if (!best || d < best.d) best = { id: w.id, d, face: { wall: w.id, side, face: 'finish' } };
    }
    if (best) return { kind: 'wall', id: best.id, ...(best.face ? { face: best.face } : {}) };
    for (const f of sol.frozen) if (nearPoly(p, f.footprint as V[], tl)) return { kind: 'wall', id: f.id };
    return null;
  };
  const inside = wallHit(0);
  if (inside) return inside;
  const room = sol.rooms.find(r => r.polygon.length >= 3 && pointInPolygon(p, r.polygon as V[]));
  if (room && tol > 0) for (const urn of room.surfaces) {
    const s = sol.surfaces.find(x => x.urn === urn);
    if (!s || s.kind !== 'wall') continue;
    const a: V = [s.frame.origin[0], s.frame.origin[1]], b: V = [a[0] + s.frame.u[0] * s.width.v, a[1] + s.frame.u[1] * s.width.v];
    if (distToSegment(p, a, b) <= tol) return { kind: 'surface', id: s.urn, ...(s.face ? { face: s.face } : {}) };
  }
  const near = tol > 0 ? wallHit(tol) : null;
  if (near) return near;
  if (room) return { kind: 'room', id: room.id };
  return null;
}
