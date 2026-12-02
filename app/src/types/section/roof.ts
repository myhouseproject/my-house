// Roof geometry for sections and elevations (ux-v2 S6d, architect finding D1). Geometry.Building@1.1 publishes the roof
// planes (plan polygon + plane z = a·x + b·y + c) with kind, ridge direction and eave height; this module turns any
// roof record into planes – the published ones, else rebuilt from kind / ridgeAxis / eave_mm, else (a 1.0 producer)
// the old assumption: a gable with the ridge along the longer side of the outline. The roof surface at a plan point is
// the lowest plane containing it (the planes of every kernel roof meet in a lower envelope).
import { clipHalfPlane } from '../../kernel/building/geom';
import { bbox, type P } from '../../sdk/drawing';
import type { BuildingIn } from './model';

export type Roof = BuildingIn['roofs'][number];
export interface Plane { outline: P[]; eq: [number, number, number] }
const z = (pl: Plane, p: P) => pl.eq[0] * p[0] + pl.eq[1] * p[1] + pl.eq[2];

/** The roof's planes (mm, project coordinates). */
export function roofPlanes(r: Roof): Plane[] {
  if (r.planes?.length) return r.planes.map(p => ({ outline: p.outline as P[], eq: p.eq }));
  const [x0, y0, x1, y1] = bbox(r.outline);
  const t = Math.tan((r.pitchDeg * Math.PI) / 180), xm = (x0 + x1) / 2, ym = (y0 + y1) / 2;
  const kind = r.kind ?? 'gable';
  const axis = r.ridgeAxis ?? (x1 - x0 >= y1 - y0 ? 'x' : 'y');
  const R = (a: P, b: P, c: P, d?: P): P[] => (d ? [a, b, c, d] : [a, b, c]);
  if (kind === 'flat') { const h = r.eave_mm ?? r.ridge_mm; return [{ outline: R([x0, y0], [x1, y0], [x1, y1], [x0, y1]), eq: [0, 0, h] }]; }
  if (kind === 'mono') {
    const e = r.eave_mm ?? r.ridge_mm - t * (axis === 'x' ? y1 - y0 : x1 - x0);
    return [{ outline: R([x0, y0], [x1, y0], [x1, y1], [x0, y1]), eq: axis === 'x' ? [0, t, e - t * y0] : [t, 0, e - t * x0] }];
  }
  if (kind === 'hip') {
    const h = Math.min(x1 - x0, y1 - y0) / 2, e = r.eave_mm ?? r.ridge_mm - t * h;
    const N: Plane['eq'] = [0, t, e - t * y0], S: Plane['eq'] = [0, -t, e + t * y1], W: Plane['eq'] = [t, 0, e - t * x0], E: Plane['eq'] = [-t, 0, e + t * x1];
    if (x1 - x0 >= y1 - y0) return [
      { outline: R([x0, y0], [x1, y0], [x1 - h, ym], [x0 + h, ym]), eq: N }, { outline: R([x1, y1], [x0, y1], [x0 + h, ym], [x1 - h, ym]), eq: S },
      { outline: R([x0, y1], [x0, y0], [x0 + h, ym]), eq: W }, { outline: R([x1, y0], [x1, y1], [x1 - h, ym]), eq: E }];
    return [
      { outline: R([x0, y1], [x0, y0], [xm, y0 + h], [xm, y1 - h]), eq: W }, { outline: R([x1, y0], [x1, y1], [xm, y1 - h], [xm, y0 + h]), eq: E },
      { outline: R([x0, y0], [x1, y0], [xm, y0 + h]), eq: N }, { outline: R([x1, y1], [x0, y1], [xm, y1 - h]), eq: S }];
  }
  // gable
  const half = axis === 'x' ? (y1 - y0) / 2 : (x1 - x0) / 2, e = r.eave_mm ?? r.ridge_mm - t * half;
  if (axis === 'x') return [
    { outline: R([x0, y0], [x1, y0], [x1, ym], [x0, ym]), eq: [0, t, e - t * y0] },
    { outline: R([x0, ym], [x1, ym], [x1, y1], [x0, y1]), eq: [0, -t, e + t * y1] }];
  return [
    { outline: R([x0, y0], [xm, y0], [xm, y1], [x0, y1]), eq: [t, 0, e - t * x0] },
    { outline: R([xm, y0], [x1, y0], [x1, y1], [xm, y1]), eq: [-t, 0, e + t * x1] }];
}

function inside(p: P, poly: P[], tol = 0.5): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], q = poly[j];
    // on an edge counts as inside (planes share their edges)
    const ex = q[0] - a[0], ey = q[1] - a[1], len = Math.hypot(ex, ey) || 1;
    const along = ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / len;
    if (along >= -tol && along <= len + tol && Math.abs(((p[0] - a[0]) * ey - (p[1] - a[1]) * ex) / len) <= tol) return true;
    if ((a[1] > p[1]) !== (q[1] > p[1]) && p[0] < ((q[0] - a[0]) * (p[1] - a[1])) / (q[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

/** Roof surface height at a plan point (the lowest plane containing it), or null outside the roof. */
export function roofZ(planes: Plane[], p: P): number | null {
  let best: number | null = null;
  for (const pl of planes) if (inside(p, pl.outline)) { const v = z(pl, p); if (best === null || v < best) best = v; }
  return best;
}

/** Plane outlines in 3D (mm). */
export const planes3d = (planes: Plane[]): [number, number, number][][] => planes.map(pl => pl.outline.map(p => [p[0], p[1], z(pl, p)] as [number, number, number]));

/** Ridge (highest point) and eaves (lowest point) of the roof planes, mm above ±0. */
export function ridgeEave(planes: Plane[]): { ridge: number; eave: number } {
  const zs = planes.flatMap(pl => pl.outline.map(p => z(pl, p)));
  return zs.length ? { ridge: Math.max(...zs), eave: Math.min(...zs) } : { ridge: 0, eave: 0 };
}

/** The part of each plane on the far side of the cut (depth > 0, up to `maxDepth`): what a section sees beyond. */
export function planesBeyond(planes: Plane[], a: P, look: P, maxDepth: number): Plane[] {
  // depth(p) = look · (p − a) ≥ 0  ⇔  −look·p ≤ −look·a
  const k = look[0] * a[0] + look[1] * a[1];
  return planes.map(pl => {
    let o = clipHalfPlane(pl.outline, -look[0], -look[1], -k) as P[];
    if (Number.isFinite(maxDepth) && o.length) o = clipHalfPlane(o, look[0], look[1], k + maxDepth) as P[];
    return { outline: o, eq: pl.eq };
  }).filter(pl => pl.outline.length >= 3);
}

/** Parameters t ∈ (0, 1) where the segment a→b crosses a plane edge – the kinks of the roof profile along a cut. */
export function profileBreaks(planes: Plane[], a: P, b: P): number[] {
  const d: P = [b[0] - a[0], b[1] - a[1]], ts: number[] = [];
  for (const pl of planes) for (let i = 0; i < pl.outline.length; i++) {
    const p = pl.outline[i], q = pl.outline[(i + 1) % pl.outline.length], e: P = [q[0] - p[0], q[1] - p[1]];
    const den = d[0] * e[1] - d[1] * e[0];
    if (Math.abs(den) < 1e-9) continue;
    const w: P = [p[0] - a[0], p[1] - a[1]];
    const t = (w[0] * e[1] - w[1] * e[0]) / den, u = (w[0] * d[1] - w[1] * d[0]) / den;
    if (u >= -1e-9 && u <= 1 + 1e-9 && t > 0 && t < 1) ts.push(t);
  }
  return ts;
}

/** The default section line (ux-v2 S6d): across the ridge through the middle of the building – the cross section that
 *  shows the roof profile with the ridge and both eaves – from 1 m outside one outer face to 1 m outside the opposite
 *  one. Without a roof: across the shorter side, through the middle. Null without walls. */
export function defaultCut(B: BuildingIn | undefined): { a: [number, number]; b: [number, number] } | null {
  const pts = (B?.levels ?? []).flatMap(L => L.walls.filter(w => w.kind !== 'partition').flatMap(w => w.footprint));
  const roofPts = (B?.roofs ?? []).flatMap(r => r.outline);
  if (!pts.length && !roofPts.length) return null;
  const [x0, y0, x1, y1] = bbox(pts.length ? pts : roofPts);
  const r = B?.roofs?.[0];
  let across: 'x' | 'y';                     // direction of the cut line
  if (r) {
    const [rx0, ry0, rx1, ry1] = bbox(r.outline);
    const ridge = r.kind === 'hip' || r.kind === 'flat' ? (rx1 - rx0 >= ry1 - ry0 ? 'x' : 'y') : (r.ridgeAxis ?? (rx1 - rx0 >= ry1 - ry0 ? 'x' : 'y'));
    across = ridge === 'x' ? 'y' : 'x';
  } else across = x1 - x0 >= y1 - y0 ? 'y' : 'x';
  const m = 1000, xm = Math.round((x0 + x1) / 2), ym = Math.round((y0 + y1) / 2);
  const ext = r ? bbox([...r.outline, [x0, y0], [x1, y1]]) : [x0, y0, x1, y1];
  return across === 'y'
    ? { a: [xm, Math.round(ext[1] - m)], b: [xm, Math.round(ext[3] + m)] }
    : { a: [Math.round(ext[0] - m), ym], b: [Math.round(ext[2] + m), ym] };
}
