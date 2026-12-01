// Small 2D vector helpers shared by the display list, snapping, picking and the plan tools (mm, y down).
export type Pt = [number, number];
export type Box = [number, number, number, number];          // minx, miny, maxx, maxy

export const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
export const mul = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k];
export const dot = (a: Pt, b: Pt): number => a[0] * b[0] + a[1] * b[1];
export const cross = (a: Pt, b: Pt): number => a[0] * b[1] - a[1] * b[0];
export const len = (a: Pt): number => Math.hypot(a[0], a[1]);
export const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
export const norm = (a: Pt): Pt => { const l = len(a); return l ? [a[0] / l, a[1] / l] : [0, 0]; };
export const perp = (a: Pt): Pt => [-a[1], a[0]];
export const r1 = (v: number): number => (Math.round(v * 10) / 10) + 0;
export const rpt = (p: Pt): Pt => [r1(p[0]), r1(p[1])];

/** Parameter t ∈ [0,1] of the projection of p on segment ab (clamped) and the projected point. */
export function projectOnSegment(p: Pt, a: Pt, b: Pt, clamp = true): { t: number; pt: Pt; d: number } {
  const ab = sub(b, a), l2 = dot(ab, ab);
  let t = l2 ? dot(sub(p, a), ab) / l2 : 0;
  if (clamp) t = Math.max(0, Math.min(1, t));
  const pt = add(a, mul(ab, t));
  return { t, pt, d: dist(p, pt) };
}

export const distToSegment = (p: Pt, a: Pt, b: Pt): number => projectOnSegment(p, a, b).d;

/** Intersection of lines (a1,a2) and (b1,b2); `segments` restricts both to their extents. */
export function intersect(a1: Pt, a2: Pt, b1: Pt, b2: Pt, segments = true): Pt | null {
  const r = sub(a2, a1), s = sub(b2, b1), den = cross(r, s);
  if (Math.abs(den) < 1e-9) return null;
  const qp = sub(b1, a1), t = cross(qp, s) / den, u = cross(qp, r) / den;
  if (segments && (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9)) return null;
  return add(a1, mul(r, t));
}

export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function polygonArea(p: Pt[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; }
  return a / 2;
}

export function centroid(p: Pt[]): Pt {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length], f = x1 * y2 - x2 * y1; a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f; }
  if (!a) { const n = p.length || 1; return [p.reduce((s, q) => s + q[0], 0) / n, p.reduce((s, q) => s + q[1], 0) / n]; }
  return [cx / (3 * a), cy / (3 * a)];
}

export function bboxOf(pts: Pt[]): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
}
export const boxUnion = (a: Box, b: Box): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
export const boxInside = (inner: Box, outer: Box): boolean => inner[0] >= outer[0] && inner[1] >= outer[1] && inner[2] <= outer[2] && inner[3] <= outer[3];
export const boxOverlap = (a: Box, b: Box): boolean => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
export const boxGrow = (b: Box, d: number): Box => [b[0] - d, b[1] - d, b[2] + d, b[3] + d];
export const boxValid = (b: Box): boolean => Number.isFinite(b[0]) && b[2] >= b[0] && b[3] >= b[1];

/** Does the segment ab touch the box? */
export function segmentHitsBox(a: Pt, b: Pt, box: Box): boolean {
  const inBox = (p: Pt) => p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3];
  if (inBox(a) || inBox(b)) return true;
  const c: Pt[] = [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]];
  for (let i = 0; i < 4; i++) if (intersect(a, b, c[i], c[(i + 1) % 4])) return true;
  return false;
}

/** Does a polyline / polygon touch the box (crossing selection)? */
export function shapeHitsBox(pts: Pt[], closed: boolean, box: Box): boolean {
  const n = pts.length;
  if (!n) return false;
  if (n === 1) return segmentHitsBox(pts[0], pts[0], box);
  for (let i = 0; i < (closed ? n : n - 1); i++) if (segmentHitsBox(pts[i], pts[(i + 1) % n], box)) return true;
  return closed && pointInPolygon([box[0], box[1]], pts);
}

/** Angle of a vector in degrees as seen on screen (0° = east, 90° = north, y axis pointing down). */
export const screenAngle = (v: Pt): number => { const a = (Math.atan2(-v[1], v[0]) * 180) / Math.PI; return a < 0 ? a + 360 : a; };
/** Unit vector for a screen angle in degrees (inverse of screenAngle). */
export const fromScreenAngle = (deg: number): Pt => { const r = (deg * Math.PI) / 180; return [Math.cos(r), -Math.sin(r)]; };

export function rotate(p: Pt, about: Pt, deg: number): Pt {
  const v = sub(p, about), r = (-deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);   // screen-CCW
  return add(about, [v[0] * c - v[1] * s, v[0] * s + v[1] * c]);
}

export function mirror(p: Pt, a: Pt, b: Pt): Pt {
  const { pt } = projectOnSegment(p, a, b, false);
  return sub(mul(pt, 2), p);
}
