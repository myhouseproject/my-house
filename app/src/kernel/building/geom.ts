// Small exact-where-possible 2D geometry for vertical assembly (pure TS, no dependencies).
// Coordinates in mm; topology decisions on the 0.1 mm grid (system-design §2.2). Axis-aligned (orthogonal)
// polygons are handled exactly; arbitrary angles are supported by the clipping/offset helpers.
import type { Loop, Pt } from '../api';

/** Quantise to the 0.1 mm grid (no -0). */
export const q = (v: number): number => { const r = Math.round(v * 10) / 10; return Object.is(r, -0) ? 0 : r; };
export const qp = (p: Pt): Pt => [q(p[0]), q(p[1])];
/** Round to `d` decimals without float noise. */
export const round = (v: number, d = 3): number => { const f = 10 ** d, r = Math.round(v * f) / f; return Object.is(r, -0) ? 0 : r; };

export function signedArea(p: Loop): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const r = p[(i + 1) % p.length]; a += p[i][0] * r[1] - r[0] * p[i][1]; }
  return a / 2;
}
export const area = (p: Loop): number => Math.abs(signedArea(p));
export const ccw = (p: Loop): Loop => (signedArea(p) < 0 ? [...p].reverse() : p);
export function perimeter(p: Loop): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const r = p[(i + 1) % p.length]; s += Math.hypot(r[0] - p[i][0], r[1] - p[i][1]); }
  return s;
}
export function bbox(pts: Pt[]): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
}
export const rect = (x0: number, y0: number, x1: number, y1: number): Loop => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

/** Even-odd point in polygon (boundary points may go either way). */
export function inside(p: Pt, poly: Loop): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Drop repeated and collinear vertices (on the 0.1 mm grid). */
export function simplify(p: Loop): Loop {
  let pts = p.map(qp).filter((v, i, a) => { const w = a[(i + a.length - 1) % a.length]; return a.length < 2 || v[0] !== w[0] || v[1] !== w[1]; });
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
      if (Math.abs(cross) / len < 0.05 || (a[0] === b[0] && a[1] === b[1])) { pts = pts.filter((_, k) => k !== i); changed = true; break; }
    }
  }
  return pts;
}

export function isConvex(p: Loop): boolean {
  let sign = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], c = p[(i + 2) % p.length];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) < 1e-9) continue;
    const s = Math.sign(cross);
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
}

/** Sutherland–Hodgman: keep the part of `poly` where a·x + b·y <= c. Works for concave subjects (area exact). */
export function clipHalfPlane(poly: Loop, a: number, b: number, c: number): Loop {
  const out: Pt[] = [];
  const f = (p: Pt) => a * p[0] + b * p[1] - c;
  for (let i = 0; i < poly.length; i++) {
    const P = poly[i], Q = poly[(i + 1) % poly.length], fp = f(P), fq = f(Q);
    if (fp <= 1e-9) out.push(P);
    if ((fp < -1e-9 && fq > 1e-9) || (fp > 1e-9 && fq < -1e-9)) {
      const t = fp / (fp - fq);
      out.push([P[0] + t * (Q[0] - P[0]), P[1] + t * (Q[1] - P[1])]);
    }
  }
  return out.length >= 3 && area(out) > 1e-6 ? out : [];
}

/** Intersection of a (possibly concave) subject with a CONVEX clip polygon. */
export function clipConvex(subject: Loop, convex: Loop): Loop {
  const c = ccw(convex);
  let out = subject;
  for (let i = 0; i < c.length && out.length; i++) {
    const p = c[i], r = c[(i + 1) % c.length];
    // inside of a CCW edge is to the left: cross(r-p, x-p) >= 0  ⇔  (p.y-r.y)·x + (r.x-p.x)·y <= ... rearranged:
    const a = r[1] - p[1], b = p[0] - r[0];            // a·x + b·y <= a·p.x + b·p.y keeps the left side
    out = clipHalfPlane(out, a, b, a * p[0] + b * p[1]);
  }
  return out;
}

/** Miter offset of a simple polygon; d > 0 grows a CCW polygon outwards. `d` may be given per edge
 *  (edge i runs from vertex i to i+1 of the simplified CCW polygon). */
export function offset(poly: Loop, d: number | ((edge: [Pt, Pt], i: number) => number)): Loop {
  const p = ccw(simplify(poly));
  if (p.length < 3 || (typeof d === 'number' && Math.abs(d) < 1e-9)) return p;
  const n = p.length, lines: { o: Pt; dir: Pt }[] = [];
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const dir: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], nrm: Pt = [dir[1], -dir[0]];   // outward for CCW
    const di = typeof d === 'number' ? d : d([a, b], i);
    lines.push({ o: [a[0] + nrm[0] * di, a[1] + nrm[1] * di], dir });
  }
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const L1 = lines[(i + n - 1) % n], L2 = lines[i];
    const den = L1.dir[0] * L2.dir[1] - L1.dir[1] * L2.dir[0];
    if (Math.abs(den) < 1e-12) { out.push(L2.o); continue; }
    const t = ((L2.o[0] - L1.o[0]) * L2.dir[1] - (L2.o[1] - L1.o[1]) * L2.dir[0]) / den;
    out.push([L1.o[0] + t * L1.dir[0], L1.o[1] + t * L1.dir[1]]);
  }
  return out.map(qp);
}

/**
 * Filled union of polygons on a compressed grid of their vertex coordinates: every cell covered by some polygon
 * counts, plus every enclosed cell not reachable from outside (rooms between walls). Returns the outer boundary
 * loops (CCW, simplified), largest first. Exact for axis-aligned polygons; other edges are approximated by the
 * cells whose centre lies inside (callers report this as a Problem).
 */
export function filledOutline(polys: Loop[]): { loops: Loop[]; orthogonal: boolean } {
  const valid = polys.filter(p => p.length >= 3 && area(p) > 1e-6);
  if (!valid.length) return { loops: [], orthogonal: true };
  const orthogonal = valid.every(p => p.every((a, i) => { const b = p[(i + 1) % p.length]; return Math.abs(a[0] - b[0]) < 0.05 || Math.abs(a[1] - b[1]) < 0.05; }));
  const xs = [...new Set(valid.flatMap(p => p.map(v => q(v[0]))))].sort((a, b) => a - b);
  const ys = [...new Set(valid.flatMap(p => p.map(v => q(v[1]))))].sort((a, b) => a - b);
  // padded grid: one empty ring of cells around everything
  const X = [xs[0] - 1, ...xs, xs[xs.length - 1] + 1], Y = [ys[0] - 1, ...ys, ys[ys.length - 1] + 1];
  const nx = X.length - 1, ny = Y.length - 1, cell = new Uint8Array(nx * ny);
  const xi = new Map(X.map((v, i) => [v, i])), yi = new Map(Y.map((v, i) => [v, i]));
  for (const p of valid) {
    const [bx0, by0, bx1, by1] = bbox(p.map(qp));
    const i0 = xi.get(bx0)!, i1 = xi.get(bx1)!, j0 = yi.get(by0)!, j1 = yi.get(by1)!;
    for (let i = i0; i < i1; i++) for (let j = j0; j < j1; j++) {
      if (cell[j * nx + i]) continue;
      if (inside([(X[i] + X[i + 1]) / 2, (Y[j] + Y[j + 1]) / 2], p)) cell[j * nx + i] = 1;
    }
  }
  // flood the outside (value 2) from the padding ring
  const stack: number[] = [0];
  cell[0] = 2;
  while (stack.length) {
    const k = stack.pop()!, i = k % nx, j = (k - i) / nx;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= nx || b >= ny) continue;
      const m = b * nx + a;
      if (cell[m] === 0) { cell[m] = 2; stack.push(m); }
    }
  }
  const filled = (i: number, j: number) => i >= 0 && j >= 0 && i < nx && j < ny && cell[j * nx + i] !== 2;
  // directed boundary edges with the filled side on the left (→ CCW outer loops)
  const next = new Map<string, Pt[]>();
  const key = (p: Pt) => `${p[0]},${p[1]}`;
  const add = (a: Pt, b: Pt) => { const k = key(a); (next.get(k) ?? next.set(k, []).get(k)!).push(b); };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (!filled(i, j)) continue;
    const x0 = X[i], x1 = X[i + 1], y0 = Y[j], y1 = Y[j + 1];
    if (!filled(i, j - 1)) add([x0, y0], [x1, y0]);
    if (!filled(i + 1, j)) add([x1, y0], [x1, y1]);
    if (!filled(i, j + 1)) add([x1, y1], [x0, y1]);
    if (!filled(i - 1, j)) add([x0, y1], [x0, y0]);
  }
  const loops: Loop[] = [];
  while (next.size) {
    const startKey = next.keys().next().value as string;
    const start = startKey.split(',').map(Number) as Pt;
    const loop: Pt[] = [start];
    let cur = start, prev: Pt | null = null;
    for (let guard = 0; guard < 1e6; guard++) {
      const k = key(cur), cands = next.get(k);
      if (!cands?.length) break;
      // at a pinch vertex take the left-most turn (keeps loops simple)
      let pick = 0;
      if (cands.length > 1 && prev) {
        const din: Pt = [cur[0] - prev[0], cur[1] - prev[1]];
        let best = -Infinity;
        cands.forEach((c, n) => { const d: Pt = [c[0] - cur[0], c[1] - cur[1]]; const s = Math.atan2(din[0] * d[1] - din[1] * d[0], din[0] * d[0] + din[1] * d[1]); if (s > best) { best = s; pick = n; } });
      }
      const nx2 = cands.splice(pick, 1)[0];
      if (!cands.length) next.delete(k);
      prev = cur; cur = nx2;
      if (cur[0] === start[0] && cur[1] === start[1]) break;
      loop.push(cur);
    }
    const s = simplify(loop);
    if (s.length >= 3 && signedArea(s) > 0) loops.push(s);
  }
  loops.sort((a, b) => area(b) - area(a));
  return { loops, orthogonal };
}

/** Union outline of axis-aligned rectangles (stair flights + landings). */
export const rectsOutline = (rects: Loop[]): Loop => filledOutline(rects).loops[0] ?? [];

/** Area of the part of `hole` inside `outer` (holes are clipped to the slab). */
export function areaInside(hole: Loop, outer: Loop): number {
  return isConvex(hole) ? area(clipConvex(outer, hole)) : isConvex(outer) ? area(clipConvex(hole, outer)) : area(hole);
}
