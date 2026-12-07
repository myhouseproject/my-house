// Inference engine (ux.md §6.2, system-design §7.1): endpoint, midpoint, intersection, perpendicular, parallel,
// extension, on-face, axis alignment, grid. Sources are indexed in a uniform grid; each snap has a distinct
// colour, glyph and 11 px label. F3 toggles all snaps, Alt suppresses them (handled by the caller → `suppress`).
import type { GlyphShape } from './display';
import { SNAP_COLORS } from './display';
import type { Pt } from './geom2d';
import { add, dist, dot, intersect, mul, norm, projectOnSegment, sub } from './geom2d';

export type SnapKind = 'endpoint' | 'midpoint' | 'center' | 'intersection' | 'perpendicular' | 'parallel' | 'extension' | 'onFace' | 'nearest' | 'axis' | 'grid' | 'underlay';
export const SNAP_KINDS: SnapKind[] = ['endpoint', 'midpoint', 'center', 'intersection', 'perpendicular', 'parallel', 'extension', 'onFace', 'nearest', 'axis', 'grid', 'underlay'];

export interface SnapPoint { p: Pt; kind: 'endpoint' | 'midpoint' | 'center'; ref?: string }
export interface SnapSeg<R = unknown> { a: Pt; b: Pt; kind: 'face' | 'edge' | 'axis' | 'underlay'; ref?: string; data?: R }
export interface SnapSources<R = unknown> { points: SnapPoint[]; segments: SnapSeg<R>[] }

export interface Guide { a: Pt; b: Pt; color: string; dash?: number[] }
export interface Snap<R = unknown> {
  pt: Pt; kind: SnapKind; color: string; glyph: GlyphShape; label: { pl: string; en: string };
  ref?: string; seg?: SnapSeg<R>; guides: Guide[];
}
export interface InferOptions {
  tol: number;                               // mm (≈ 10–12 px at the current zoom)
  from?: Pt;                                 // previous point of the gesture (axis / perpendicular / parallel)
  enabled?: Partial<Record<SnapKind, boolean>>;
  grid?: number;                             // mm; 0 = off
  ortho?: boolean;                           // Shift: lock to X/Y from `from`
  suppress?: boolean;                        // Alt held or F3 off
}

export const SNAP_META: Record<SnapKind, { color: string; glyph: GlyphShape; label: { pl: string; en: string } }> = {
  endpoint: { color: SNAP_COLORS.endpoint, glyph: 'square', label: { pl: 'punkt końcowy', en: 'endpoint' } },
  midpoint: { color: SNAP_COLORS.midpoint, glyph: 'triangle', label: { pl: 'środek', en: 'midpoint' } },
  center: { color: SNAP_COLORS.center, glyph: 'circle', label: { pl: 'środek ciężkości', en: 'centre' } },
  intersection: { color: SNAP_COLORS.intersection, glyph: 'cross', label: { pl: 'przecięcie', en: 'intersection' } },
  perpendicular: { color: SNAP_COLORS.perpendicular, glyph: 'perp', label: { pl: 'prostopadle', en: 'perpendicular' } },
  parallel: { color: SNAP_COLORS.parallel, glyph: 'parallel', label: { pl: 'równolegle', en: 'parallel' } },
  extension: { color: SNAP_COLORS.extension, glyph: 'plus', label: { pl: 'przedłużenie', en: 'extension' } },
  onFace: { color: SNAP_COLORS.onFace, glyph: 'diamond', label: { pl: 'na licu', en: 'on face' } },
  nearest: { color: SNAP_COLORS.onFace, glyph: 'diamond', label: { pl: 'na krawędzi', en: 'on edge' } },
  axis: { color: SNAP_COLORS.axisX, glyph: 'plus', label: { pl: 'w osi', en: 'on axis' } },
  grid: { color: SNAP_COLORS.grid, glyph: 'dot', label: { pl: 'siatka', en: 'grid' } },
  underlay: { color: SNAP_COLORS.underlay, glyph: 'diamond', label: { pl: 'linia podkładu', en: 'underlay line' } },
};

const make = <R>(kind: SnapKind, pt: Pt, extra: Partial<Snap<R>> = {}): Snap<R> => ({ pt, kind, ...SNAP_META[kind], guides: [], ...extra });

/** Segments considered for intersections per pointer move (nearest first). */
export const MAX_INTERSECT = 32;

export class SnapEngine<R = unknown> {
  private pcells = new Map<string, SnapPoint[]>();
  private scells = new Map<string, SnapSeg<R>[]>();
  private big: SnapSeg<R>[] = [];
  readonly points: SnapPoint[];
  readonly segments: SnapSeg<R>[];

  /** `layers` (additive, acceptance-5 review): pre-built engines queried together with this one – e.g. the underlay
   *  line layer, indexed once per underlay and not again on every solve of the plan. */
  constructor(src: SnapSources<R>, private cell = 1000, private layers: readonly SnapEngine<R>[] = []) {
    this.points = src.points; this.segments = src.segments;
    for (const p of src.points) this.push(this.pcells, this.key(p.p[0], p.p[1]), p);
    for (const s of src.segments) {
      const x0 = Math.floor(Math.min(s.a[0], s.b[0]) / cell), x1 = Math.floor(Math.max(s.a[0], s.b[0]) / cell);
      const y0 = Math.floor(Math.min(s.a[1], s.b[1]) / cell), y1 = Math.floor(Math.max(s.a[1], s.b[1]) / cell);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) <= 400) { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) this.push(this.scells, x + ',' + y, s); continue; }
      // a long (diagonal) segment: the cells along it, not its bounding box; only the extreme ones stay unindexed
      const n = Math.ceil((2 * dist(s.a, s.b)) / cell);
      if (n > 4000) { this.big.push(s); continue; }
      const seen = new Set<string>();
      for (let i = 0; i <= n; i++) {
        const t = i / n, cx = Math.floor((s.a[0] + (s.b[0] - s.a[0]) * t) / cell), cy = Math.floor((s.a[1] + (s.b[1] - s.a[1]) * t) / cell);
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const k = (cx + dx) + ',' + (cy + dy); if (!seen.has(k)) { seen.add(k); this.push(this.scells, k, s); } }
      }
    }
  }
  private key(x: number, y: number) { return Math.floor(x / this.cell) + ',' + Math.floor(y / this.cell); }
  private push<T>(m: Map<string, T[]>, k: string, v: T) { (m.get(k) ?? m.set(k, []).get(k)!).push(v); }
  private around<T>(m: Map<string, T[]>, p: Pt, r: number): T[] {
    const out = new Set<T>(), c = this.cell;
    for (let x = Math.floor((p[0] - r) / c); x <= Math.floor((p[0] + r) / c); x++)
      for (let y = Math.floor((p[1] - r) / c); y <= Math.floor((p[1] + r) / c); y++) for (const v of m.get(x + ',' + y) ?? []) out.add(v);
    return [...out];
  }
  nearPoints(p: Pt, r: number): SnapPoint[] { return [...this.around(this.pcells, p, r).filter(q => dist(q.p, p) <= r), ...this.layers.flatMap(l => l.nearPoints(p, r))]; }
  nearSegments(p: Pt, r: number): SnapSeg<R>[] { return [...[...this.around(this.scells, p, r), ...this.big].filter(s => projectOnSegment(p, s.a, s.b).d <= r), ...this.layers.flatMap(l => l.nearSegments(p, r))]; }

  infer(cursor: Pt, o: InferOptions): Snap<R> | null {
    const on = (k: SnapKind) => !o.suppress && o.enabled?.[k] !== false;
    let c = cursor;
    // Shift: ortho lock from the previous point – the cursor moves on the dominant axis line
    let lockLine: [Pt, Pt] | null = null;
    if (o.ortho && o.from) {
      const d = sub(cursor, o.from);
      lockLine = Math.abs(d[0]) >= Math.abs(d[1]) ? [o.from, add(o.from, [1, 0])] : [o.from, add(o.from, [0, 1])];
      c = projectOnSegment(cursor, lockLine[0], lockLine[1], false).pt;
    }
    if (o.suppress) return lockLine ? make<R>('axis', c, { guides: [{ a: o.from!, b: c, color: lockColor(lockLine), dash: [6, 4] }] }) : null;
    const tol = o.tol;

    // 1. point snaps
    // underlay points (ref 'underlay') follow the "underlay" toggle, not "endpoint"
    const ptOn = (p: SnapPoint) => (p.ref === 'underlay' ? on('underlay') && on(p.kind) : on(p.kind));
    const pts = this.nearPoints(c, tol).filter(ptOn);
    const rank = { endpoint: 0, center: 2, midpoint: 2 } as const;
    pts.sort((a, b) => rank[a.kind] - rank[b.kind] || dist(a.p, c) - dist(b.p, c));
    const segs = this.nearSegments(c, tol * 1.5).filter(s => s.kind !== 'underlay' || on('underlay'));
    // 2. intersections of nearby segments – the nearest MAX_INTERSECT only (a dense underlay stays cheap per move)
    let inter: { p: Pt; s: SnapSeg<R> } | null = null;
    if (on('intersection')) {
      const near = segs.length > MAX_INTERSECT ? segs.map(s => ({ s, d: projectOnSegment(c, s.a, s.b).d })).sort((a, b) => a.d - b.d).slice(0, MAX_INTERSECT).map(x => x.s) : segs;
      for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) {
        const segsI = near[i], segsJ = near[j];
        const x = intersect(segsI.a, segsI.b, segsJ.a, segsJ.b, true);
        if (x && dist(x, c) <= tol && (!inter || dist(x, c) < dist(inter.p, c))) inter = { p: x, s: segsI };
      }
    }
    if (pts[0]?.kind === 'endpoint' && (!lockLine || onLine(pts[0].p, lockLine))) return make<R>('endpoint', pts[0].p, { ref: pts[0].ref });
    if (inter && (!lockLine || onLine(inter.p, lockLine))) return make<R>('intersection', inter.p, { ref: inter.s.ref, seg: inter.s });
    if (pts[0] && (!lockLine || onLine(pts[0].p, lockLine))) return make<R>(pts[0].kind, pts[0].p, { ref: pts[0].ref });

    // 3. perpendicular foot from the previous point
    if (o.from && on('perpendicular') && !lockLine) {
      for (const s of segs) {
        const foot = projectOnSegment(o.from, s.a, s.b, false);
        if (foot.t >= 0 && foot.t <= 1 && dist(foot.pt, c) <= tol && dist(foot.pt, o.from) > tol)
          return make<R>('perpendicular', foot.pt, { ref: s.ref, seg: s, guides: [{ a: o.from, b: foot.pt, color: SNAP_COLORS.perpendicular, dash: [4, 3] }] });
      }
    }

    // 4. axis alignment with the previous point and with nearby endpoints (SketchUp inference)
    const guides: Guide[] = [];
    let x: number | null = null, y: number | null = null;
    const align = (q: Pt, color: string, refs: 'axis' | 'extension') => {
      if (x === null && Math.abs(c[0] - q[0]) <= tol && Math.abs(c[1] - q[1]) > tol && (!lockLine || lockLine[1][1] === lockLine[0][1])) { x = q[0]; guides.push({ a: q, b: [q[0], c[1]], color, dash: [6, 4] }); return refs; }
      if (y === null && Math.abs(c[1] - q[1]) <= tol && Math.abs(c[0] - q[0]) > tol && (!lockLine || lockLine[1][0] === lockLine[0][0])) { y = q[1]; guides.push({ a: q, b: [c[0], q[1]], color, dash: [6, 4] }); return refs; }
      return null;
    };
    let alignKind: SnapKind | null = null;
    if (o.from && on('axis') && !lockLine) alignKind = align(o.from, SNAP_COLORS.axisX, 'axis') ?? alignKind;
    if (on('extension')) {
      const ends = this.nearPoints(c, tol * 40).filter(p => p.kind === 'endpoint' && ptOn(p)).sort((a, b) => dist(a.p, c) - dist(b.p, c)).slice(0, 24);
      for (const e of ends) { if (x !== null && y !== null) break; alignKind = align(e.p, SNAP_COLORS.extension, 'extension') ?? alignKind; }
    }

    // 5. on face / nearest edge (optionally combined with an alignment guide)
    if (on('onFace') || on('nearest') || on('underlay')) {
      const face = segs.filter(s => (s.kind === 'underlay' ? on('underlay') : s.kind === 'face' ? on('onFace') : on('nearest')))
        .map(s => ({ s, f: projectOnSegment(c, s.a, s.b) })).filter(q => q.f.d <= tol).sort((a, b) => a.f.d - b.f.d)[0];
      if (face) {
        let p = face.f.pt;
        const g = guides[0];
        if (g) { const xg = intersect(face.s.a, face.s.b, g.a, g.b, false); if (xg && dist(xg, c) <= tol * 1.5) p = xg; }
        if (lockLine) { const xl = intersect(face.s.a, face.s.b, lockLine[0], lockLine[1], false); if (xl) p = xl; }
        const kind: SnapKind = face.s.kind === 'underlay' ? 'underlay' : face.s.kind === 'face' ? 'onFace' : 'nearest';
        return make<R>(kind, p, { ref: face.s.ref, seg: face.s, guides: g ? [g] : lockLine ? [{ a: o.from!, b: p, color: lockColor(lockLine), dash: [6, 4] }] : [] });
      }
    }

    // 6. extension of a nearby segment beyond its end
    if (on('extension') && !lockLine) {
      for (const s of this.nearSegments(c, tol * 30)) {
        const f = projectOnSegment(c, s.a, s.b, false);
        if ((f.t < 0 || f.t > 1) && f.d <= tol) {
          const end = f.t < 0 ? s.a : s.b;
          return make<R>('extension', f.pt, { ref: s.ref, seg: s, guides: [{ a: end, b: f.pt, color: SNAP_COLORS.extension, dash: [2, 3] }] });
        }
      }
    }

    if (x !== null || y !== null) {
      const p: Pt = [x ?? c[0], y ?? c[1]];
      return make<R>(alignKind ?? 'axis', p, { guides: guides.map(g => ({ ...g, b: [g.a[0] === x ? x : p[0], g.a[1] === y ? y : p[1]] as Pt })), color: guides[0].color });
    }

    // 7. parallel to a nearby segment (direction from the previous point)
    if (o.from && on('parallel') && !lockLine) {
      const dir = norm(sub(c, o.from)), L = dist(c, o.from);
      for (const s of this.segments.length < 4000 ? this.segments : this.nearSegments(c, tol * 200)) {
        const sd = norm(sub(s.b, s.a));
        if (Math.abs(Math.abs(dot(dir, sd)) - 1) < 0.0006 && Math.abs(sd[0]) > 1e-6 && Math.abs(sd[1]) > 1e-6) {   // oblique only; X/Y handled by axis
          const sgn = dot(dir, sd) >= 0 ? 1 : -1, p = add(o.from, mul(sd, sgn * L));
          return make<R>('parallel', p, { ref: s.ref, seg: s, guides: [{ a: o.from, b: p, color: SNAP_COLORS.parallel, dash: [6, 4] }] });
        }
      }
    }

    // 8. ortho line or grid
    if (lockLine) return make<R>('axis', o.grid && on('grid') ? snapOnLine(c, lockLine, o.grid) : c, { guides: [{ a: o.from!, b: c, color: lockColor(lockLine), dash: [6, 4] }], color: lockColor(lockLine) });
    if (o.grid && on('grid')) return make<R>('grid', [Math.round(c[0] / o.grid) * o.grid, Math.round(c[1] / o.grid) * o.grid]);
    return null;
  }
}

const onLine = (p: Pt, l: [Pt, Pt]) => projectOnSegment(p, l[0], l[1], false).d < 0.05;
const lockColor = (l: [Pt, Pt]) => (l[1][1] === l[0][1] ? SNAP_COLORS.axisX : SNAP_COLORS.axisY);
function snapOnLine(c: Pt, l: [Pt, Pt], g: number): Pt {
  const from = l[0], horizontal = l[1][1] === l[0][1];
  return horizontal ? [from[0] + Math.round((c[0] - from[0]) / g) * g, from[1]] : [from[0], from[1] + Math.round((c[1] - from[1]) / g) * g];
}
