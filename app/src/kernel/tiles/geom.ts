// Tile-engine geometry (pure TS, mm, math axes: u right, v up). One robust boolean primitive serves every need of
// the engine: the boundary of a set defined by a membership predicate, rebuilt from candidate edges.
//
//   boundary(result) ⊂ ∂A ∪ ∂B   →   split all candidate edges at their mutual intersections, keep a sub-edge iff the
//   point just left of it is IN the result and the point just right of it is OUT, link the kept edges into rings.
//
// This one rule gives intersection (tile ∩ surface), difference (outline − openings, also when an opening touches or
// crosses the outline, e.g. a door at the floor edge), merging collinear edges (tile edge on a wall edge) and
// splitting a cell that straddles a narrow pier into separate parts – without special cases. Points are pooled with
// a 1e-6 mm snap so rings link by identity; the membership test is probed 1e-4 mm off the edge.
export type P = [number, number];
export type Ring = P[];
/** A polygon with holes: outer counter-clockwise, holes clockwise (math axes). */
export interface Shape { outer: Ring; holes: Ring[] }
export type Box = [number, number, number, number];   // minU, minV, maxU, maxV

const SNAP = 1e-6;       // points closer than this are the same point
const PROBE = 1e-4;      // membership probe distance from an edge
const PARAM_EPS = 1e-9;

// ───────── basics ─────────
export function signedArea(r: readonly P[]): number {
  let a = 0;
  for (let i = 0, n = r.length; i < n; i++) { const p = r[i], q = r[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}
export const ringArea = (r: readonly P[]): number => Math.abs(signedArea(r));
export const shapeArea = (s: Shape): number => ringArea(s.outer) - s.holes.reduce((a, h) => a + ringArea(h), 0);
export const shapesArea = (ss: readonly Shape[]): number => ss.reduce((a, s) => a + shapeArea(s), 0);

export function bboxOf(r: readonly P[]): Box {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const p of r) { if (p[0] < a) a = p[0]; if (p[1] < b) b = p[1]; if (p[0] > c) c = p[0]; if (p[1] > d) d = p[1]; }
  return [a, b, c, d];
}
export const boxesOverlap = (a: Box, b: Box, eps = 0): boolean => a[0] <= b[2] + eps && b[0] <= a[2] + eps && a[1] <= b[3] + eps && b[1] <= a[3] + eps;
export const rect = (u0: number, v0: number, u1: number, v1: number): Ring => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
export const ccw = (r: Ring): Ring => (signedArea(r) < 0 ? [...r].reverse() : r);
export const cw = (r: Ring): Ring => (signedArea(r) > 0 ? [...r].reverse() : r);

/** Remove repeated and collinear vertices (keeps the ring's orientation). */
export function cleanRing(r: readonly P[], eps = 1e-7): Ring {
  let pts = r.filter((p, i) => { const q = r[(i + 1) % r.length]; return Math.abs(p[0] - q[0]) > eps || Math.abs(p[1] - q[1]) > eps; });
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      const l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
      if (Math.abs(cr) / l < eps && (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) >= 0) { pts = pts.filter((_, j) => j !== i); changed = true; break; }
    }
  }
  return pts;
}

/** Even-odd point-in-polygon over any set of closed rings (holes included). */
export function inRings(p: P, rings: readonly (readonly P[])[]): boolean {
  let inside = false;
  const x = p[0], y = p[1];
  for (const r of rings) for (let i = 0, n = r.length, j = n - 1; i < n; j = i++) {
    const a = r[i], b = r[j];
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
export const inShape = (p: P, s: Shape): boolean => inRings(p, [s.outer, ...s.holes]);
export const inShapes = (p: P, ss: readonly Shape[]): boolean => ss.some(s => inShape(p, s));

// ───────── point pool ─────────
class Pool {
  private cells = new Map<string, number[]>();
  readonly pts: P[] = [];
  id(p: P): number {
    const cx = Math.floor(p[0] / (SNAP * 10)), cy = Math.floor(p[1] / (SNAP * 10));
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const l = this.cells.get(`${cx + dx},${cy + dy}`);
      if (l) for (const i of l) { const q = this.pts[i]; if (Math.abs(q[0] - p[0]) <= SNAP && Math.abs(q[1] - p[1]) <= SNAP) return i; }
    }
    const i = this.pts.length; this.pts.push([p[0], p[1]]);
    const k = `${cx},${cy}`; const l = this.cells.get(k); if (l) l.push(i); else this.cells.set(k, [i]);
    return i;
  }
}

interface Edge { a: number; b: number; splits: { t: number; p: number }[] }

/** Intersections of two edges: proper crossings, touching and collinear overlaps (adds split points to both). */
function intersect(pool: Pool, e: Edge, f: Edge) {
  const P0 = pool.pts[e.a], P1 = pool.pts[e.b], Q0 = pool.pts[f.a], Q1 = pool.pts[f.b];
  if (Math.max(P0[0], P1[0]) < Math.min(Q0[0], Q1[0]) - SNAP || Math.max(Q0[0], Q1[0]) < Math.min(P0[0], P1[0]) - SNAP ||
      Math.max(P0[1], P1[1]) < Math.min(Q0[1], Q1[1]) - SNAP || Math.max(Q0[1], Q1[1]) < Math.min(P0[1], P1[1]) - SNAP) return;
  const rx = P1[0] - P0[0], ry = P1[1] - P0[1], sx = Q1[0] - Q0[0], sy = Q1[1] - Q0[1];
  const rl = Math.hypot(rx, ry), sl = Math.hypot(sx, sy);
  if (rl < SNAP || sl < SNAP) return;
  const den = rx * sy - ry * sx;
  // endpoint-on-edge (covers T junctions, touching vertices and collinear overlaps)
  const onEdge = (pt: P, A: P, dx: number, dy: number, L: number): number | null => {
    const t = ((pt[0] - A[0]) * dx + (pt[1] - A[1]) * dy) / (L * L);
    if (t <= SNAP / L || t >= 1 - SNAP / L) return null;
    const d = Math.abs((pt[0] - A[0]) * dy - (pt[1] - A[1]) * dx) / L;
    return d <= SNAP ? t : null;
  };
  let t: number | null;
  if ((t = onEdge(Q0, P0, rx, ry, rl)) !== null) e.splits.push({ t, p: f.a });
  if ((t = onEdge(Q1, P0, rx, ry, rl)) !== null) e.splits.push({ t, p: f.b });
  if ((t = onEdge(P0, Q0, sx, sy, sl)) !== null) f.splits.push({ t, p: e.a });
  if ((t = onEdge(P1, Q0, sx, sy, sl)) !== null) f.splits.push({ t, p: e.b });
  if (Math.abs(den) <= 1e-12 * rl * sl) return;                       // parallel: handled by onEdge above
  const qx = Q0[0] - P0[0], qy = Q0[1] - P0[1];
  const tt = (qx * sy - qy * sx) / den, uu = (qx * ry - qy * rx) / den;
  const te = SNAP / rl, ue = SNAP / sl;
  if (tt <= te || tt >= 1 - te || uu <= ue || uu >= 1 - ue) return;   // touching at an endpoint – handled above
  const id = pool.id([P0[0] + tt * rx, P0[1] + tt * ry]);
  e.splits.push({ t: tt, p: id }); f.splits.push({ t: uu, p: id });
}

/**
 * Core boolean: rebuild the boundary of {p : inside(p)} from candidate rings (each ring's edges are candidates).
 * `groups` are sets of rings whose edges are intersected with every OTHER group's edges (edges of one group are
 * assumed not to cross each other, e.g. one valid polygon with holes); pass `selfIntersect` to intersect within groups.
 */
export function rebuild(groups: readonly (readonly (readonly P[])[])[], inside: (p: P) => boolean, opts: { selfIntersect?: boolean } = {}): Shape[] {
  const pool = new Pool();
  const edges: Edge[][] = groups.map(rings => {
    const out: Edge[] = [];
    for (const r of rings) {
      const ids = r.map(p => pool.id(p as P));
      for (let i = 0; i < ids.length; i++) { const a = ids[i], b = ids[(i + 1) % ids.length]; if (a !== b) out.push({ a, b, splits: [] }); }
    }
    return out;
  });
  for (let g = 0; g < edges.length; g++) {
    for (let h = g + (opts.selfIntersect ? 0 : 1); h < edges.length; h++) {
      const A = edges[g], B = edges[h];
      for (let i = 0; i < A.length; i++) for (let j = g === h ? i + 1 : 0; j < B.length; j++) intersect(pool, A[i], B[j]);
    }
  }
  // split, probe, keep
  const kept = new Map<string, [number, number]>();
  for (const list of edges) for (const e of list) {
    const seq = [{ t: 0, p: e.a }, ...e.splits.sort((x, y) => x.t - y.t), { t: 1, p: e.b }];
    for (let i = 0; i + 1 < seq.length; i++) {
      const a = seq[i].p, b = seq[i + 1].p;
      if (a === b) continue;
      const A = pool.pts[a], B = pool.pts[b];
      const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy);
      if (L < SNAP) continue;
      const mx = (A[0] + B[0]) / 2, my = (A[1] + B[1]) / 2, nx = -dy / L * PROBE, ny = dx / L * PROBE;
      const left = inside([mx + nx, my + ny]), right = inside([mx - nx, my - ny]);
      if (left && !right) kept.set(`${a}>${b}`, [a, b]);
      else if (right && !left) kept.set(`${b}>${a}`, [b, a]);       // edge of the result with reversed orientation
    }
  }
  return linkRings(pool, [...kept.values()]);
}

/** Link directed edges into closed rings; at a vertex with several exits take the sharpest left turn. */
function linkRings(pool: Pool, segs: [number, number][]): Shape[] {
  const out = new Map<number, number[]>();
  segs.forEach(([a], i) => { const l = out.get(a); if (l) l.push(i); else out.set(a, [i]); });
  const used = new Uint8Array(segs.length);
  const rings: Ring[] = [];
  for (let s = 0; s < segs.length; s++) {
    if (used[s]) continue;
    const ring: number[] = [];
    let cur = s, ok = false;
    for (let guard = 0; guard <= segs.length; guard++) {
      used[cur] = 1; ring.push(segs[cur][0]);
      const [a, b] = segs[cur];
      if (b === segs[s][0]) { ok = true; break; }
      const exits = (out.get(b) ?? []).filter(i => !used[i]);
      if (!exits.length) break;
      let best = exits[0];
      if (exits.length > 1) {
        const A = pool.pts[a], B = pool.pts[b], din = [B[0] - A[0], B[1] - A[1]];
        let bestTurn = -Infinity;
        for (const i of exits) {
          const C = pool.pts[segs[i][1]], dout = [C[0] - B[0], C[1] - B[1]];
          const turn = Math.atan2(din[0] * dout[1] - din[1] * dout[0], din[0] * dout[0] + din[1] * dout[1]);
          if (turn > bestTurn) { bestTurn = turn; best = i; }
        }
      }
      cur = best;
    }
    if (!ok || ring.length < 3) continue;           // dangling chain: numerical sliver – dropped
    const r = cleanRing(ring.map(i => pool.pts[i]));
    if (r.length >= 3 && Math.abs(signedArea(r)) > 1e-6) rings.push(r);
  }
  return assemble(rings);
}

/** Outer rings (positive area) with the holes (negative area) they contain. */
export function assemble(rings: readonly Ring[]): Shape[] {
  const outers = rings.filter(r => signedArea(r) > 0).map(r => ({ outer: r, holes: [] as Ring[], area: signedArea(r) }));
  outers.sort((a, b) => a.area - b.area);                          // smallest first → innermost container wins
  for (const h of rings.filter(r => signedArea(r) < 0)) {
    const probe = interiorPoint(h);
    const host = outers.find(o => inRings(probe, [o.outer]));
    if (host) host.holes.push(h);
  }
  outers.sort((a, b) => b.area - a.area || a.outer[0][0] - b.outer[0][0] || a.outer[0][1] - b.outer[0][1]);
  return outers.map(o => ({ outer: o.outer, holes: o.holes }));
}

/** A point strictly inside a ring's region near its first edge (for containment tests of holes). */
function interiorPoint(r: Ring): P {
  // midpoint of the longest edge, nudged to the ring's interior side
  let bi = 0, bl = -1;
  for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > bl) { bl = l; bi = i; } }
  const a = r[bi], b = r[(bi + 1) % r.length], s = Math.sign(signedArea(r)) || 1;
  const dx = (b[0] - a[0]) / bl, dy = (b[1] - a[1]) / bl;
  return [(a[0] + b[0]) / 2 - dy * PROBE * 10 * s, (a[1] + b[1]) / 2 + dx * PROBE * 10 * s];
}

// ───────── operations ─────────
/** outline − holes (holes may touch or cross the outline or each other). */
export function difference(outline: readonly P[], holes: readonly (readonly P[])[]): Shape[] {
  const inO = (p: P) => inRings(p, [outline]);
  const inH = (p: P) => holes.some(h => inRings(p, [h]));
  return rebuild([[outline], ...holes.map(h => [h])], p => inO(p) && !inH(p), { selfIntersect: false });
}

/** Normalise any set of shapes into disjoint polygons with holes (merges, drops degenerate parts). */
export function normalize(shapes: readonly Shape[]): Shape[] {
  return rebuild(shapes.map(s => [s.outer, ...s.holes]), p => inShapes(p, shapes), { selfIntersect: false });
}

/** Region (normalised shapes) ∩ polygon (any simple ring). */
export function intersectRing(region: readonly Shape[], ring: readonly P[]): Shape[] {
  const rr = region.flatMap(s => [s.outer, ...s.holes]);
  return rebuild([rr, [ring]], p => inRings(p, rr) && inRings(p, [ring]));
}

/** Union of shapes (used by importers merging legacy sub-surfaces). */
export function union(shapes: readonly Shape[]): Shape[] {
  return rebuild(shapes.map(s => [s.outer, ...s.holes]), p => inShapes(p, shapes), { selfIntersect: false });
}

// ───────── spatial index of region edges (fast path for tile clipping) ─────────
export class EdgeIndex {
  private grid = new Map<string, number[]>();
  readonly rings: Ring[];
  private edges: [P, P][] = [];
  constructor(region: readonly Shape[], private cell = 400) {
    this.rings = region.flatMap(s => [s.outer, ...s.holes]);
    for (const r of this.rings) for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length], id = this.edges.length;
      this.edges.push([a, b]);
      const x0 = Math.floor(Math.min(a[0], b[0]) / cell), x1 = Math.floor(Math.max(a[0], b[0]) / cell);
      const y0 = Math.floor(Math.min(a[1], b[1]) / cell), y1 = Math.floor(Math.max(a[1], b[1]) / cell);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = `${x},${y}`; const l = this.grid.get(k); if (l) l.push(id); else this.grid.set(k, [id]); }
    }
  }
  /** True when some region edge passes through the (closed, slightly grown) box. */
  touches(b: Box): boolean {
    const e = 1e-3, c = this.cell;
    for (let x = Math.floor((b[0] - e) / c); x <= Math.floor((b[2] + e) / c); x++) for (let y = Math.floor((b[1] - e) / c); y <= Math.floor((b[3] + e) / c); y++) {
      for (const id of this.grid.get(`${x},${y}`) ?? []) {
        const [p, q] = this.edges[id];
        if (Math.max(p[0], q[0]) < b[0] - e || Math.min(p[0], q[0]) > b[2] + e || Math.max(p[1], q[1]) < b[1] - e || Math.min(p[1], q[1]) > b[3] + e) continue;
        if (segBoxHit(p, q, [b[0] - e, b[1] - e, b[2] + e, b[3] + e])) return true;
      }
    }
    return false;
  }
  inside(p: P): boolean { return inRings(p, this.rings); }
}

/** Liang–Barsky: does the segment meet the box? */
function segBoxHit(p: P, q: P, b: Box): boolean {
  let t0 = 0, t1 = 1;
  const dx = q[0] - p[0], dy = q[1] - p[1];
  const clip = (pp: number, qq: number) => {
    if (Math.abs(pp) < PARAM_EPS) return qq >= 0;
    const r = qq / pp;
    if (pp < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
    return true;
  };
  return clip(-dx, p[0] - b[0]) && clip(dx, b[2] - p[0]) && clip(-dy, p[1] - b[1]) && clip(dy, b[3] - p[1]);
}

// ───────── transforms ─────────
export interface Affine { a: number; b: number; c: number; d: number; e: number; f: number }   // x' = a x + c y + e; y' = b x + d y + f
export const apply = (m: Affine, p: P): P => [m.a * p[0] + m.c * p[1] + m.e, m.b * p[0] + m.d * p[1] + m.f];
export function invert(m: Affine): Affine {
  const det = m.a * m.d - m.b * m.c;
  const a = m.d / det, b = -m.b / det, c = -m.c / det, d = m.a / det;
  return { a, b, c, d, e: -(a * m.e + c * m.f), f: -(b * m.e + d * m.f) };
}
export const rotationAbout = (deg: number, o: P): Affine => {
  const r = (deg * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r);
  // exact for multiples of 90°
  const C = Math.abs(cs) < 1e-15 ? 0 : Math.abs(Math.abs(cs) - 1) < 1e-15 ? Math.sign(cs) : cs;
  const S = Math.abs(sn) < 1e-15 ? 0 : Math.abs(Math.abs(sn) - 1) < 1e-15 ? Math.sign(sn) : sn;
  return { a: C, b: S, c: -S, d: C, e: o[0] - C * o[0] + S * o[1], f: o[1] - S * o[0] - C * o[1] };
};

/** Single ring for contracts that carry no holes: holes are joined to the outer ring through zero-width bridges
 *  (a weakly simple "keyhole" polygon; its shoelace area equals the shape's area). */
export function keyhole(s: Shape): Ring {
  let ring = [...s.outer];
  const holes = [...s.holes].map(h => ({ h, mx: Math.max(...h.map(p => p[0])) })).sort((a, b) => b.mx - a.mx);
  for (const { h } of holes) {
    let mi = 0;
    for (let i = 1; i < h.length; i++) if (h[i][0] > h[mi][0] || (h[i][0] === h[mi][0] && h[i][1] < h[mi][1])) mi = i;
    const M = h[mi];
    // nearest crossing of the ray M → +u with the current ring
    let best = -1, bx = Infinity;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      if ((a[1] > M[1]) === (b[1] > M[1]) && !(a[1] === M[1] && b[1] === M[1])) continue;
      if (a[1] === b[1]) continue;
      const x = a[0] + ((M[1] - a[1]) * (b[0] - a[0])) / (b[1] - a[1]);
      if (x >= M[0] - 1e-9 && x < bx) { bx = x; best = i; }
    }
    if (best < 0) continue;
    const I: P = [bx, M[1]];
    const hs = [...h.slice(mi), ...h.slice(0, mi), M];
    ring = [...ring.slice(0, best + 1), I, ...hs, I, ...ring.slice(best + 1)];
  }
  return ring;
}
