// Finish geometry generators (R2 finishes extension, pure): boards / laminate / LVT laid in staggered rows, slats
// (lamele) as strips with gaps, both clipped to a band region (outline minus openings) in the surface frame (mm);
// ceiling-system drops with an LED cove; skirting / cornice profiles along the surface edges.
import type { P2 } from './model';

type Rect = [number, number, number, number];
const box = (o: P2[]): Rect => { const xs = o.map(p => p[0]), ys = o.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
const area = (p: P2[]) => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const loop = (r: Rect): P2[] => [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
const isRect = (o: P2[]) => o.length === 4 && o.every((a, i) => { const b = o[(i + 1) % 4]; return Math.abs(a[0] - b[0]) < 0.01 || Math.abs(a[1] - b[1]) < 0.01; });
const r1 = (v: number) => Math.round(v * 10) / 10;

/** Sutherland–Hodgman: subject polygon ∩ axis-aligned rectangle. */
export function clipToRect(poly: P2[], r: Rect): P2[] {
  let out = poly;
  const planes: [0 | 1, number, 1 | -1][] = [[0, r[0], 1], [0, r[2], -1], [1, r[1], 1], [1, r[3], -1]];
  for (const [ax, lim, dir] of planes) {
    const inside = (p: P2) => (p[ax] - lim) * dir >= -1e-9;
    const next: P2[] = [];
    out.forEach((a, i) => {
      const b = out[(i + 1) % out.length], ia = inside(a), ib = inside(b);
      if (ia) next.push(a);
      if (ia !== ib) { const t = (lim - a[ax]) / (b[ax] - a[ax]); next.push(ax === 0 ? [lim, a[1] + (b[1] - a[1]) * t] : [a[0] + (b[0] - a[0]) * t, lim]); }
    });
    out = next;
    if (out.length < 3) return [];
  }
  return Math.abs(area(out)) > 1 ? out : [];
}
const minusRect = (a: Rect, h: Rect): Rect[] => {
  if (h[2] <= a[0] || h[0] >= a[2] || h[3] <= a[1] || h[1] >= a[3]) return [a];
  const out: Rect[] = [];
  if (h[1] > a[1]) out.push([a[0], a[1], a[2], h[1]]);
  if (h[3] < a[3]) out.push([a[0], h[3], a[2], a[3]]);
  const y0 = Math.max(a[1], h[1]), y1 = Math.min(a[3], h[3]);
  if (h[0] > a[0]) out.push([a[0], y0, h[0], y1]);
  if (h[2] < a[2]) out.push([h[2], y0, a[2], y1]);
  return out.filter(r => r[2] - r[0] > 1 && r[3] - r[1] > 1);
};
const inside = (p: P2, poly: P2[]) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };

export interface GenPiece { id: string; outline: P2[]; seed: number; rotationDeg: number }

/** Strips (slats: endless length) or boards (length L, rows staggered) along `dir` ('u' = along the surface width,
 *  'v' = up / along y), pitch = width + gap, from `origin`; clipped to the region outline minus the holes. */
export function stripPieces(region: { outline: P2[]; holes: P2[][] }, o: { dir: 'u' | 'v'; width: number; gap: number; length?: number; stagger?: number | 'random'; origin?: P2; seed?: number }): GenPiece[] {
  const [x0, y0, x1, y1] = box(region.outline);
  const along = o.dir === 'u' ? 0 : 1, across = 1 - along;
  const lo = [x0, y0], hi = [x1, y1];
  const org = o.origin ?? [x0, y0];
  const pitch = o.width + o.gap, L = o.length && o.length > 0 ? o.length : (hi[along] - lo[along]) + 10;
  const holes = region.holes.map(box);
  const out: GenPiece[] = [];
  const startRow = Math.floor((lo[across] - org[across]) / pitch);
  for (let row = startRow; org[across] + row * pitch < hi[across]; row++) {
    const a0 = org[across] + row * pitch, a1 = a0 + o.width;
    const rnd = (k: number) => { let t = Math.imul((o.seed ?? 1) + row * 7919 + k * 104729, 2654435761) >>> 0; t ^= t >>> 15; return (t % 10007) / 10007; };
    const shift = !o.length ? 0 : o.stagger === 'random' ? rnd(0) * L : (((row * (o.stagger ?? 1 / 3)) % 1) + 1) % 1 * L;
    for (let col = 0, b0 = org[along] - shift - Math.ceil((org[along] - shift - lo[along]) / (L + o.gap)) * (L + o.gap); b0 < hi[along]; b0 += L + o.gap, col++) {
      const b1 = b0 + L;
      const rect: Rect = along === 0 ? [b0, a0, b1, a1] : [a0, b0, a1, b1];
      const clipped = clipToRect(region.outline, rect);
      if (!clipped.length) continue;
      let parts: P2[][] = [clipped];
      if (holes.length) {
        parts = parts.flatMap(pc => {
          if (isRect(pc)) { let rs: Rect[] = [box(pc)]; for (const h of holes) rs = rs.flatMap(r => minusRect(r, h)); return rs.map(loop); }
          const c = box(pc), mid: P2 = [(c[0] + c[2]) / 2, (c[1] + c[3]) / 2];
          return region.holes.some(h => inside(mid, h)) ? [] : [pc];
        });
      }
      parts.forEach((pc, k) => out.push({ id: `g${row}_${col}${parts.length > 1 ? `_${k}` : ''}`, outline: pc.map(p => [r1(p[0]), r1(p[1])] as P2), seed: Math.abs((o.seed ?? 1) * 31 + row * 977 + col * 131 + k) % 100000, rotationDeg: 0 }));
    }
  }
  return out;
}

/** Bottom (skirting) or top (cornice) edge runs of a wall surface, split where an opening reaches the edge. */
export function edgeRuns(outline: P2[], holes: P2[][], edge: 'bottom' | 'top'): [number, number][] {
  const [x0, y0, x1, y1] = box(outline);
  const y = edge === 'bottom' ? y0 : y1;
  const cuts = holes.map(box).filter(h => (edge === 'bottom' ? h[1] <= y + 5 : h[3] >= y - 5)).map(h => [h[0], h[2]] as [number, number]).sort((a, b) => a[0] - b[0]);
  const runs: [number, number][] = [];
  let cur = x0;
  for (const [a, b] of cuts) { if (a > cur + 10) runs.push([cur, a]); cur = Math.max(cur, b); }
  if (x1 > cur + 10) runs.push([cur, x1]);
  return runs;
}

/** Trim profiles (depth × height, mm) drawn as an extrusion section: flat, ogee-like, cove. Local (d, h). */
export function trimProfile(kind: 'skirting' | 'cornice', profile: string | undefined, h: number, d: number): P2[] {
  if (kind === 'cornice') {
    // cove: quarter round between wall (d = 0) and ceiling (h = top), seen in a wall frame (v up)
    const pts: P2[] = [[0, 0], [d * 0.15, 0]];
    const n = 8;
    for (let i = 0; i <= n; i++) { const a = (Math.PI / 2) * (i / n); pts.push([d * 0.15 + (d * 0.85) * (1 - Math.cos(a)), h * 0.15 + (h * 0.85) * Math.sin(a)]); }
    pts.push([d, h], [0, h]);
    return pts.map(([a, b]) => [r1(a), r1(b)] as P2);
  }
  if (profile === 'ogee' || profile === 'classic') {
    const t = Math.min(d, 12);
    return ([[0, 0], [d, 0], [d, h * 0.55], [t + (d - t) * 0.5, h * 0.7], [t, h * 0.85], [t, h], [0, h]] as P2[]).map(([a, b]) => [r1(a), r1(b)] as P2);
  }
  return ([[0, 0], [d, 0], [d, h - 2], [d - 2, h], [0, h]] as P2[]).map(([a, b]) => [r1(a), r1(b)] as P2);
}
