// Planar arrangement on integer coordinates (0.1 mm units) with a half-edge structure (E11-F03-S01).
// Input: closed polygons (wall outlines, frozen footprints – their interior is solid) and open segments
// (room separators). Output: faces with outer/hole cycles, a solid flag and, for every boundary edge, the
// polygons on its far side (which wall a room boundary belongs to).
import type { V } from './geom';
import { pointInPolygon, signedArea } from './geom';
import { COINCIDE_Q } from './tolerance';

export interface ArrPolygon { id: string; pts: V[] }            // integer coordinates, any orientation
export interface ArrSegment { id: string; a: V; b: V }
export interface ArrEdge { a: V; b: V; left: string[]; right: string[]; sep: string[] }   // `right`: solids on the right of a→b (face is on the left)
export interface ArrCycle { pts: V[]; edges: ArrEdge[]; area2: number }
export interface ArrFace { outer: ArrCycle; holes: ArrCycle[]; solid: boolean; area2: number }
export interface Arrangement { faces: ArrFace[]; unbounded: ArrCycle[] }

interface Seg { a: V; b: V; leftPoly?: string; sep?: string }
interface HalfEdge { from: number; to: number; twin: number; next: number; left: string[]; sep: string[]; cycle: number; angle: number }

const KX = 33554432;                                     // 2^25 units: integer coordinates within ±3.3 km, keys < 2^52
const key = (p: V) => (p[0] + KX) * 2 * KX + (p[1] + KX);

export function buildArrangement(polys: ArrPolygon[], segs: ArrSegment[]): Arrangement {
  // 1. raw segments: polygons oriented CCW so the interior lies on the left of each edge
  const raw: Seg[] = [];
  for (const p of polys) {
    const pts = p.pts.filter((x, i) => { const y = p.pts[(i + p.pts.length - 1) % p.pts.length]; return x[0] !== y[0] || x[1] !== y[1]; });
    if (pts.length < 3 || signedArea(pts) === 0) continue;
    const ring = signedArea(pts) > 0 ? pts : [...pts].reverse();
    for (let i = 0; i < ring.length; i++) raw.push({ a: ring[i], b: ring[(i + 1) % ring.length], leftPoly: p.id });
  }
  for (const s of segs) if (s.a[0] !== s.b[0] || s.a[1] !== s.b[1]) raw.push({ a: s.a, b: s.b, sep: s.id });

  // 2. split at intersections (bbox prefilter, sorted sweep on x)
  const n = raw.length;
  const splits: V[][] = raw.map(s => [s.a, s.b]);
  const bx = raw.map(s => [Math.min(s.a[0], s.b[0]), Math.min(s.a[1], s.b[1]), Math.max(s.a[0], s.b[0]), Math.max(s.a[1], s.b[1])]);
  const idx = raw.map((_, i) => i).sort((i, j) => bx[i][0] - bx[j][0]);
  for (let ii = 0; ii < n; ii++) {
    const i = idx[ii];
    for (let jj = ii + 1; jj < n; jj++) {
      const j = idx[jj];
      if (bx[j][0] > bx[i][2] + COINCIDE_Q) break;
      if (bx[j][1] > bx[i][3] + COINCIDE_Q || bx[j][3] < bx[i][1] - COINCIDE_Q) continue;
      intersect(raw[i], raw[j], splits[i], splits[j]);
    }
  }
  // 3. elementary edges, merged when undirected-equal
  // vertices closer than the coincidence tolerance are one vertex (snap to the first one seen)
  const vid = new Map<number, number>(), verts: V[] = [], grid = new Map<number, number[]>();
  const G = COINCIDE_Q + 1;
  const vertex = (p: V) => {
    const k = key(p);
    let id = vid.get(k);
    if (id !== undefined) return id;
    const gx = Math.floor(p[0] / G), gy = Math.floor(p[1] / G);
    let best = -1, bd = Infinity;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const c of grid.get((gx + i) * 16777216 + gy + j) ?? []) {
      const d = Math.hypot(verts[c][0] - p[0], verts[c][1] - p[1]);
      if (d <= COINCIDE_Q && (d < bd || (d === bd && c < best))) { bd = d; best = c; }
    }
    if (best >= 0) { vid.set(k, best); return best; }
    id = verts.length; verts.push(p); vid.set(k, id);
    const gk = gx * 16777216 + gy; const cellList = grid.get(gk); if (cellList) cellList.push(id); else grid.set(gk, [id]);
    return id;
  };
  const edges = new Map<number, { u: number; v: number; leftUV: Set<string>; leftVU: Set<string>; sep: Set<string> }>();
  raw.forEach((s, i) => {
    const d: V = [s.b[0] - s.a[0], s.b[1] - s.a[1]];
    const t = (p: V) => (p[0] - s.a[0]) * d[0] + (p[1] - s.a[1]) * d[1];
    const pts = [...splits[i]].sort((p, q) => t(p) - t(q));
    for (let k = 0; k + 1 < pts.length; k++) {
      const p = pts[k], q = pts[k + 1];
      if (p[0] === q[0] && p[1] === q[1]) continue;
      const u = vertex(p), v = vertex(q);
      if (u === v) continue;
      const ek = u < v ? u * 4194304 + v : v * 4194304 + u;
      let e = edges.get(ek);
      if (!e) { e = { u: Math.min(u, v), v: Math.max(u, v), leftUV: new Set(), leftVU: new Set(), sep: new Set() }; edges.set(ek, e); }
      if (s.leftPoly) (u === e.u ? e.leftUV : e.leftVU).add(s.leftPoly);
      if (s.sep) e.sep.add(s.sep);
    }
  });
  // 4. prune dangling edges (degree-1 vertices, e.g. separator ends inside a room)
  const deg = new Map<number, number>();
  for (const e of edges.values()) { deg.set(e.u, (deg.get(e.u) ?? 0) + 1); deg.set(e.v, (deg.get(e.v) ?? 0) + 1); }
  let pruned = true;
  while (pruned) {
    pruned = false;
    for (const [k, e] of edges) if ((deg.get(e.u) ?? 0) <= 1 || (deg.get(e.v) ?? 0) <= 1) {
      edges.delete(k); deg.set(e.u, (deg.get(e.u) ?? 1) - 1); deg.set(e.v, (deg.get(e.v) ?? 1) - 1); pruned = true;
    }
  }
  // 5. half-edges, sorted around vertices
  const hes: HalfEdge[] = [];
  const out = new Map<number, number[]>();
  for (const e of [...edges.values()].sort((x, y) => x.u - y.u || x.v - y.v)) {
    const h1 = hes.length, h2 = h1 + 1;
    const ang = (f: number, t: number) => Math.atan2(verts[t][1] - verts[f][1], verts[t][0] - verts[f][0]);
    hes.push({ from: e.u, to: e.v, twin: h2, next: -1, left: [...e.leftUV].sort(), sep: [...e.sep].sort(), cycle: -1, angle: ang(e.u, e.v) });
    hes.push({ from: e.v, to: e.u, twin: h1, next: -1, left: [...e.leftVU].sort(), sep: [...e.sep].sort(), cycle: -1, angle: ang(e.v, e.u) });
    for (const h of [h1, h2]) { const f = hes[h].from; if (!out.has(f)) out.set(f, []); out.get(f)!.push(h); }
  }
  for (const list of out.values()) list.sort((x, y) => hes[x].angle - hes[y].angle);
  const pos = new Map<number, number>();
  for (const list of out.values()) list.forEach((h, i) => pos.set(h, i));
  for (let h = 0; h < hes.length; h++) {
    const t = hes[h].twin, list = out.get(hes[h].to)!;
    const i = pos.get(t)!;
    hes[h].next = list[(i - 1 + list.length) % list.length];
  }
  // 6. cycles
  const cycles: { hs: number[]; area2: number }[] = [];
  for (let h = 0; h < hes.length; h++) {
    if (hes[h].cycle >= 0) continue;
    const hs: number[] = [];
    let c = h, guard = 0;
    while (hes[c].cycle < 0 && guard++ <= hes.length) { hes[c].cycle = cycles.length; hs.push(c); c = hes[c].next; }
    let a2 = 0;
    for (const x of hs) { const p = verts[hes[x].from], q = verts[hes[x].to]; a2 += p[0] * q[1] - q[0] * p[1]; }
    cycles.push({ hs, area2: a2 });
  }
  const toCycle = (c: { hs: number[]; area2: number }): ArrCycle => ({
    pts: c.hs.map(h => verts[hes[h].from]),
    edges: c.hs.map(h => ({ a: verts[hes[h].from], b: verts[hes[h].to], left: hes[h].left, right: hes[hes[h].twin].left, sep: hes[h].sep })),
    area2: c.area2,
  });
  // 7. faces: positive cycles are outer boundaries; negative cycles are holes of the smallest containing face
  const outers = cycles.map((c, i) => ({ c, i })).filter(x => x.c.area2 > 0).map(x => ({ ...x, cyc: toCycle(x.c) }));
  const faces: ArrFace[] = outers.map(o => ({ outer: o.cyc, holes: [], solid: false, area2: o.c.area2 }));
  const unbounded: ArrCycle[] = [];
  const outerBox = outers.map(o => box(o.cyc.pts));
  for (const c of cycles) {
    if (c.area2 >= 0) continue;
    const cyc = toCycle(c);
    // test point: midpoint of the first edge, nudged a quarter unit to its left (into the containing face)
    const e = cyc.edges[0], dx = e.b[0] - e.a[0], dy = e.b[1] - e.a[1], l = Math.hypot(dx, dy) || 1;
    const tp: V = [(e.a[0] + e.b[0]) / 2 - (dy / l) * 0.25, (e.a[1] + e.b[1]) / 2 + (dx / l) * 0.25];
    let best = -1;
    for (let k = 0; k < outers.length; k++) {
      const bb = outerBox[k];
      if (tp[0] < bb[0] || tp[0] > bb[2] || tp[1] < bb[1] || tp[1] > bb[3]) continue;
      if (outers[k].c.area2 <= -c.area2) continue;
      if (pointInPolygon(tp, outers[k].cyc.pts) && (best < 0 || outers[k].c.area2 < outers[best].c.area2)) best = k;
    }
    if (best >= 0) faces[best].holes.push(cyc); else unbounded.push(cyc);
  }
  // 8. solid faces: any boundary half-edge with a polygon interior on its left (the face side)
  for (let k = 0; k < faces.length; k++) {
    const f = faces[k];
    const leftOf = (cyc: ArrCycle) => cyc.edges.some(e => e.left.length > 0);
    f.solid = leftOf(f.outer) || f.holes.some(leftOf);
    f.area2 = f.outer.area2 + f.holes.reduce((s, h) => s + h.area2, 0);
  }
  return { faces, unbounded };
}

function box(p: V[]): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of p) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
}

/** Endpoint of one segment within the coincidence tolerance of the other's interior: split there (snap). */
function snapEnd(p: V, s: Seg, sp: V[]): void {
  const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], l2 = dx * dx + dy * dy;
  if (!l2) return;
  const k = ((p[0] - s.a[0]) * dx + (p[1] - s.a[1]) * dy) / l2;
  if (k <= 0 || k >= 1) return;
  const cr = Math.abs((p[0] - s.a[0]) * dy - (p[1] - s.a[1]) * dx) / Math.sqrt(l2);
  if (cr > 0 && cr <= COINCIDE_Q) sp.push(p);
}

function intersect(s: Seg, t: Seg, sp: V[], tp: V[]): void {
  snapEnd(t.a, s, sp); snapEnd(t.b, s, sp); snapEnd(s.a, t, tp); snapEnd(s.b, t, tp);
  const r: V = [s.b[0] - s.a[0], s.b[1] - s.a[1]], q: V = [t.b[0] - t.a[0], t.b[1] - t.a[1]];
  const den = r[0] * q[1] - r[1] * q[0];
  const w: V = [t.a[0] - s.a[0], t.a[1] - s.a[1]];
  if (den === 0) {
    if (w[0] * r[1] - w[1] * r[0] !== 0) return;     // parallel, not collinear
    const rr = r[0] * r[0] + r[1] * r[1], qq = q[0] * q[0] + q[1] * q[1];
    const onS = (p: V) => { const k = (p[0] - s.a[0]) * r[0] + (p[1] - s.a[1]) * r[1]; return k >= 0 && k <= rr; };
    const onT = (p: V) => { const k = (p[0] - t.a[0]) * q[0] + (p[1] - t.a[1]) * q[1]; return k >= 0 && k <= qq; };
    if (onS(t.a)) sp.push(t.a); if (onS(t.b)) sp.push(t.b);
    if (onT(s.a)) tp.push(s.a); if (onT(s.b)) tp.push(s.b);
    return;
  }
  const tn = w[0] * q[1] - w[1] * q[0], un = w[0] * r[1] - w[1] * r[0];
  // 0 ≤ tn/den ≤ 1 and 0 ≤ un/den ≤ 1, in exact integer arithmetic
  if (den > 0 ? (tn < 0 || tn > den || un < 0 || un > den) : (tn > 0 || tn < den || un > 0 || un < den)) return;
  const p: V = [Math.round(s.a[0] + (r[0] * tn) / den), Math.round(s.a[1] + (r[1] * tn) / den)];
  const fix = (x: V): V => [x[0] === 0 ? 0 : x[0], x[1] === 0 ? 0 : x[1]];
  sp.push(fix(p)); tp.push(fix(p));
}
