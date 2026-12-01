// Underlay vector tracing (R2, F): the underlay publishes the PDF's vector line segments in mm
// (`pages[].vectors: { a: [x, y], b: [x, y] }[]`, agent B – additive). PDF plans split one wall face into many short
// strokes, so segments are merged into maximal collinear lines first; the Trace tool then turns the line under the
// cursor into a wall (one face traced with the tool's location line) or – when a parallel partner line at wall
// thickness is found – a wall on the axis between both faces. Pure functions (unit-tested).
import type { Pt } from '../../../sdk/ui';
import { dist, dot, norm, sub } from '../../../sdk/ui';

export interface Seg { a: Pt; b: Pt }

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isPt = (v: unknown): v is Pt => Array.isArray(v) && v.length >= 2 && num(v[0]) && num(v[1]);

/** Segments in mm from an underlay page's `vectors` (`{a,b}` objects in mm; polylines in px are handled by overlays.ts). */
export function mmSegments(vectors: unknown): Seg[] {
  if (!Array.isArray(vectors)) return [];
  const out: Seg[] = [];
  for (const v of vectors) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const { a, b } = v as { a?: unknown; b?: unknown };
      if (isPt(a) && isPt(b) && dist(a, b) > 0.5) out.push({ a: [a[0], a[1]], b: [b[0], b[1]] });
    }
  }
  return out;
}

/**
 * Merge collinear, overlapping or nearly touching segments into maximal lines.
 * angleTol in degrees, offTol = max perpendicular offset (mm), gapTol = max gap along the line (mm).
 */
export function mergeCollinear(segs: Seg[], opts: { angleTol?: number; offTol?: number; gapTol?: number; minLen?: number } = {}): Seg[] {
  const angleTol = ((opts.angleTol ?? 1) * Math.PI) / 180, offTol = opts.offTol ?? 3, gapTol = opts.gapTol ?? 15, minLen = opts.minLen ?? 0;
  // bucket by direction (0..π) and offset to keep it ~O(n log n) for thousands of PDF strokes
  const items = segs.map(s => {
    let d = norm(sub(s.b, s.a));
    if (d[0] < 0 || (Math.abs(d[0]) < 1e-12 && d[1] < 0)) d = [-d[0], -d[1]];
    const ang = Math.atan2(d[1], d[0]);                   // (-π/2, π/2]
    const n: Pt = [-d[1], d[0]];
    return { s, d, ang, off: dot(s.a, n) };
  });
  // bin by angle (bins of angleTol), each bin sorted by offset → candidates via binary search (thousands of strokes)
  const nb = Math.max(1, Math.ceil(Math.PI / angleTol));
  const binOf = (ang: number) => Math.min(nb - 1, Math.floor((ang + Math.PI / 2) / angleTol));
  const bins: number[][] = Array.from({ length: nb }, () => []);
  items.forEach((it, k) => bins[binOf(it.ang)].push(k));
  for (const b of bins) b.sort((x, y) => items[x].off - items[y].off);
  const lower = (b: number[], v: number) => { let lo = 0, hi = b.length; while (lo < hi) { const m = (lo + hi) >> 1; if (items[b[m]].off < v) lo = m + 1; else hi = m; } return lo; };
  const used = new Array(items.length).fill(false);
  const out: Seg[] = [];
  for (let i = 0; i < items.length; i++) {
    if (used[i]) continue;
    const base = items[i];
    const group = [base];
    used[i] = true;
    const bb = binOf(base.ang);
    for (const k of [bb - 1, bb, bb + 1]) {
      const wrap = k < 0 || k >= nb;
      const bin = bins[(k + nb) % nb];
      const target = wrap ? -base.off : base.off;            // across the ±π/2 seam the normal flips
      for (let q = lower(bin, target - offTol); q < bin.length && items[bin[q]].off <= target + offTol; q++) {
        const j = bin[q];
        if (used[j]) continue;
        const it = items[j];
        const dAng = wrap ? Math.abs(Math.abs(it.ang - base.ang) - Math.PI) : Math.abs(it.ang - base.ang);
        if (dAng > angleTol * 1.0001) continue;
        group.push(wrap ? { ...it, d: base.d, off: -it.off } : it); used[j] = true;
      }
    }
    // project onto the base direction, sort intervals, merge with gap tolerance
    // length-weighted mean direction and offset (PDF strokes jitter by fractions of a mm)
    let sx = 0, sy = 0;
    for (const g of group) { const L = dist(g.s.a, g.s.b), sg = dot(g.d, base.d) < 0 ? -1 : 1; sx += g.d[0] * L * sg; sy += g.d[1] * L * sg; }
    const d = norm([sx, sy]);
    const iv = group.map(g => { const t0 = dot(g.s.a, d), t1 = dot(g.s.b, d); return [Math.min(t0, t1), Math.max(t0, t1)] as [number, number]; }).sort((x, y) => x[0] - y[0]);
    const n: Pt = [-d[1], d[0]];
    let wsum = 0, osum = 0;
    for (const g of group) { const L = dist(g.s.a, g.s.b); wsum += L; osum += L * dot([(g.s.a[0] + g.s.b[0]) / 2, (g.s.a[1] + g.s.b[1]) / 2], n); }
    const off = osum / wsum;
    let cur = iv[0];
    const flush = (c: [number, number]) => {
      if (c[1] - c[0] < minLen) return;
      const p = (t: number): Pt => [d[0] * t + n[0] * off, d[1] * t + n[1] * off];
      out.push({ a: p(c[0]), b: p(c[1]) });
    };
    for (let k = 1; k < iv.length; k++) {
      if (iv[k][0] <= cur[1] + gapTol) cur = [cur[0], Math.max(cur[1], iv[k][1])];
      else { flush(cur); cur = iv[k]; }
    }
    flush(cur);
  }
  return out;
}

const segDist = (p: Pt, s: Seg): number => {
  const d = sub(s.b, s.a), L2 = dot(d, d);
  const t = L2 ? Math.max(0, Math.min(1, dot(sub(p, s.a), d) / L2)) : 0;
  return dist(p, [s.a[0] + d[0] * t, s.a[1] + d[1] * t]);
};

/** The merged line nearest to p within tol (mm), or null. */
export function lineAt(lines: Seg[], p: Pt, tol: number): Seg | null {
  let best: Seg | null = null, bd = tol;
  for (const s of lines) { const d = segDist(p, s); if (d <= bd) { bd = d; best = s; } }
  return best;
}

/**
 * A parallel line at wall thickness (minT..maxT mm) overlapping `line` by at least half of the shorter one:
 * the other face of the same wall. Returns the axis segment (overlap part) and the measured thickness.
 */
export function wallFromPair(lines: Seg[], line: Seg, minT = 60, maxT = 600): { axis: Seg; thickness: number; partner: Seg } | null {
  const d = norm(sub(line.b, line.a)), n: Pt = [-d[1], d[0]];
  const t0 = Math.min(dot(line.a, d), dot(line.b, d)), t1 = Math.max(dot(line.a, d), dot(line.b, d));
  const o0 = dot(line.a, n);
  let best: { axis: Seg; thickness: number; partner: Seg } | null = null;
  for (const s of lines) {
    if (s === line) continue;
    const e = norm(sub(s.b, s.a));
    if (Math.abs(Math.abs(dot(e, d)) - 1) > 1e-3) continue;
    const off = dot(s.a, n) - o0, th = Math.abs(off);
    if (th < minT || th > maxT) continue;
    const u0 = Math.min(dot(s.a, d), dot(s.b, d)), u1 = Math.max(dot(s.a, d), dot(s.b, d));
    const lo = Math.max(t0, u0), hi = Math.min(t1, u1);
    if (hi - lo < 0.5 * Math.min(t1 - t0, u1 - u0)) continue;
    if (best && best.thickness <= th) continue;
    const mid = o0 + off / 2;
    const p = (t: number): Pt => [d[0] * t + n[0] * mid, d[1] * t + n[1] * mid];
    best = { axis: { a: p(lo), b: p(hi) }, thickness: Math.round(th), partner: s };
  }
  return best;
}
