// Small exact-where-possible 2D geometry on millimetre floats and integer (0.1 mm) points.
import type { Loop, Pt } from './api';
import { fromQ, qmm, toQ } from './tolerance';

export type V = [number, number];
export const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1]];
export const mul = (a: V, k: number): V => [a[0] * k, a[1] * k];
export const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1];
export const cross = (a: V, b: V): number => a[0] * b[1] - a[1] * b[0];
export const len = (a: V): number => Math.hypot(a[0], a[1]);
export const unit = (a: V): V => { const l = len(a); return l > 0 ? [a[0] / l, a[1] / l] : [1, 0]; };
export const dist = (a: V, b: V): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const qpt = (p: V): Pt => [qmm(p[0]), qmm(p[1])];
export const toQpt = (p: V): V => [toQ(p[0]), toQ(p[1])];
export const fromQpt = (p: V): Pt => [fromQ(p[0]), fromQ(p[1])];

/** Signed shoelace area (mm²); positive = counter-clockwise in math axes (= clockwise as drawn with y pointing down). */
export function signedArea(p: readonly V[]): number {
  let a = 0;
  for (let i = 0, n = p.length; i < n; i++) { const q = p[(i + 1) % n]; a += p[i][0] * q[1] - q[0] * p[i][1]; }
  return a / 2;
}
export const area = (p: readonly V[]): number => Math.abs(signedArea(p));
export function perimeter(p: readonly V[], closed = true): number {
  let s = 0;
  for (let i = 0, n = p.length; i < (closed ? n : n - 1); i++) s += dist(p[i], p[(i + 1) % n]);
  return s;
}
export function centroid(p: readonly V[]): V {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, n = p.length; i < n; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % n], f = x1 * y2 - x2 * y1; a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f; }
  return a ? [cx / (3 * a), cy / (3 * a)] : (p[0] ?? [0, 0]);
}
/** Even-odd point in polygon (boundary counts as outside or inside arbitrarily – callers avoid boundary points). */
export function pointInPolygon(pt: V, poly: readonly V[]): boolean {
  let inside = false;
  const [x, y] = pt;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** Distance from a point to a segment. */
export function distToSegment(p: V, a: V, b: V): number {
  const d = sub(b, a), l2 = dot(d, d);
  if (l2 === 0) return dist(p, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), d) / l2));
  return dist(p, add(a, mul(d, t)));
}
/** Intersection of two infinite lines (point + direction); null when parallel. */
export function lineIntersect(p: V, d: V, q: V, e: V): V | null {
  const den = cross(d, e);
  if (Math.abs(den) < 1e-12) return null;
  const t = cross(sub(q, p), e) / den;
  return [p[0] + d[0] * t, p[1] + d[1] * t];
}
/** Remove repeated and collinear points of a closed loop (exact on integer inputs). */
export function simplifyLoop<T extends V>(p: readonly T[], eps = 1e-9): T[] {
  let pts = p.filter((x, i) => { const y = p[(i + p.length - 1) % p.length]; return !(x[0] === y[0] && x[1] === y[1]); });
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      const cr = cross(sub(b, a), sub(c, b));
      if (Math.abs(cr) <= eps * Math.max(1, len(sub(b, a)) * len(sub(c, b))) && dot(sub(b, a), sub(c, b)) > 0) { pts = pts.filter((_, k) => k !== i); changed = true; break; }
      if (Math.abs(cr) <= eps && dot(sub(b, a), sub(c, b)) <= 0) { pts = pts.filter((_, k) => k !== i); changed = true; break; }   // spike
    }
  }
  return pts;
}
export const quantLoop = (p: readonly V[]): Loop => p.map(qpt);
export const bbox = (p: readonly V[]): [number, number, number, number] => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of p) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
};
/** Rotate a loop so it starts at index k. */
export const rotate = <T>(p: readonly T[], k: number): T[] => (p.length ? [...p.slice(k % p.length), ...p.slice(0, k % p.length)] : []);
