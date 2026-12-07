// Distances from the building to the plot boundaries (WT 2026 § 11–12) – pure, small, loaded with the type definition
// (the engine check needs it at boot); the editor-only placement helpers stay in ./placement.ts (lazy).
//
// Per wall, per boundary (code review of S4b):
//   · every outside wall of the plan (SitePlacement 1.1 `facades`: footprint + openings flag) is measured against every
//     side of the own plot – segment to polygon, both ways (wall corners to the side AND the side's ends to the wall,
//     so a reflex plot corner counts), 0 when they cross;
//   · a wall with windows or doors FACING the side (wall within 45° of parallel to it) needs 4 m, any other wall 3 m;
//     without window data a facing wall is assumed to have them (4 m);
//   · the WT minimum applies only to sides marked "neighbouring building plot" (the default); a "road" side has none –
//     the building line comes from the local plan as a setback line;
//   · exceptions for walls without windows / doors (WT 2002 § 12 ust. 2–4, carried into WT 2026 – paragraph numbers to
//     verify): the local plan allows 1.5 m or on the boundary (an 'allowance' line on the side), or the plot is at most
//     16 m wide along its road side (single-family housing). Confirmed by data → the wall may stand at ≥ 1.5 m or on
//     the boundary; possible but not confirmed → the remark is "To consider", never "To fix". The reported relaxation
//     for plots where no 16 × 16 m square fits (not verified) concerns blank walls too → "To consider" for them only;
//     a windowed wall below 4 m stays "To fix";
//   · a wall at ≈ 0 m (≤ 50 mm) is ON the boundary, never outside the plot;
//   · per side the worst violation is reported (largest shortfall), and the nearest pair of points for the drawing.
import { distToSegment, pointInPolygon, polygonArea, transform, type XY } from '../../contracts/geo';
import type { SitePart } from './model';
import { toPcs } from './compute';

export const WT_WITH_OPENINGS_MM = 4000;
export const WT_BLANK_WALL_MM = 3000;
export const EXCEPTION_MM = 1500;
export const ON_BOUNDARY_MM = 50;
export const NARROW_PLOT_MM = 16000;

/** An outside wall: footprint in PCS mm; openings true / false, or null when the plan gives no window data. */
export interface Wall { footprint: XY[]; openings: boolean | null; urn?: string }

export type EdgeRule = 'setback' | 'openings' | 'blank' | 'assumed' | 'none';
export interface EdgeCheck {
  parcel: string; edge: number;
  /** 'neighbour' = a neighbouring building plot (WT minimum), 'road' = no WT minimum. */
  role: 'neighbour' | 'road';
  /** Nearest building point to this side (mm) and the pair of points (building, side) for the drawing. */
  distance_mm: number; near: [XY, XY];
  /** The reported wall (the worst violation, else the nearest wall): its distance, minimum and what sets it. */
  wall_mm: number; required_mm: number; rule: EdgeRule; openings: boolean | null;
  setback_mm: number;
  /** required − distance of the reported wall (> 0 = too close). */
  shortfall_mm: number;
  warn: boolean;
  /** Why the remark is only "To consider" (an exception may apply but the data do not confirm it); null = To fix. */
  consider: string | null;
  /** A confirmed exception lets a wall without openings stand at ≥ 1.5 m or on the boundary here. */
  exception: 'allowance' | 'narrow' | null;
  onBoundary: boolean;
}
export interface PlacementCheck {
  outside: boolean; parcel: string | null; edges: EdgeCheck[]; warnings: string[];
  /** Plot width along its road side (mm) when a road side is marked; null otherwise. */
  frontWidth_mm: number | null;
  /** No 16 × 16 m square fits on the plot (inscribed circle under 8 m). */
  noSquare16: boolean;
}

/** Metres with two decimals (English: decimal point). */
export const fmtM = (mm: number) => (mm / 1000).toFixed(2);
/** A measured distance next to a minimum: rounded DOWN to the cm, everywhere it is shown (Properties pane, Check,
 *  status) – 4.004 m reads 4.00, 3.996 m reads 3.99 (acceptance-5 minor 3, review). */
export const fmtDist = (mm: number) => (Math.floor(mm / 10 + 1e-6) / 100).toFixed(2);

// ---------- geometry ----------
const sub = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]];
const cross = (a: XY, b: XY) => a[0] * b[1] - a[1] * b[0];
function closestOnSeg(p: XY, a: XY, b: XY): XY {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return [a[0] + t * dx, a[1] + t * dy];
}
function segIntersection(a: XY, b: XY, c: XY, d: XY): XY | null {
  const r = sub(b, a), s = sub(d, c), den = cross(r, s);
  if (Math.abs(den) < 1e-12) return null;
  const t = cross(sub(c, a), s) / den, u = cross(sub(c, a), r) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + t * r[0], a[1] + t * r[1]] : null;
}
/** Distance between segment a–b and a polygon outline, both ways, with the closest pair [polygon point, segment point]. */
export function segPolyDistance(a: XY, b: XY, poly: XY[]): { d: number; p: XY; q: XY } {
  let best = { d: Infinity, p: poly[0], q: a };
  const take = (p: XY, q: XY) => { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d < best.d) best = { d, p, q }; };
  for (let i = 0; i < poly.length; i++) {
    const u = poly[i], v = poly[(i + 1) % poly.length];
    const x = segIntersection(a, b, u, v);
    if (x) return { d: 0, p: x, q: x };
    take(u, closestOnSeg(u, a, b));
    take(closestOnSeg(a, u, v), a);
    take(closestOnSeg(b, u, v), b);
  }
  return best;
}
/** Unit direction of a wall: its longest footprint side. */
function wallDir(poly: XY[]): XY {
  let best: XY = [1, 0], L = 0;
  for (let i = 0; i < poly.length; i++) { const d = sub(poly[(i + 1) % poly.length], poly[i]), l = Math.hypot(d[0], d[1]); if (l > L) { L = l; best = [d[0] / l, d[1] / l]; } }
  return best;
}
/** Inscribed-circle radius of a ring (sampled; mm). */
export function inradius(ring: XY[]): number {
  const xs = ring.map(q => q[0]), ys = ring.map(q => q[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const step = Math.max(250, Math.sqrt(((x1 - x0) * (y1 - y0)) / 3000));
  let r = 0;
  for (let x = x0 + step / 2; x < x1; x += step) for (let y = y0 + step / 2; y < y1; y += step) {
    const p: XY = [x, y];
    if (!pointInPolygon(p, ring)) continue;
    let m = Infinity;
    for (let i = 0; i < ring.length; i++) m = Math.min(m, distToSegment(p, ring[i], ring[(i + 1) % ring.length]));
    r = Math.max(r, m);
  }
  return r;
}

// ---------- citations ----------
/** Citation of the rule behind a side's minimum (WT 2026 with the former WT 2002 paragraph; "verify" where unverified). */
export function edgeBasis(e: Pick<EdgeCheck, 'rule' | 'exception'>): { kind: 'regulation'; label: string } {
  if (e.rule === 'setback') return { kind: 'regulation', label: 'Setback line drawn for this plot (local plan or decision)' };
  if (e.rule === 'blank') return { kind: 'regulation', label: 'WT 2026 §11 ust. 1 (formerly WT 2002 §12 ust. 1 pkt 2); exceptions WT 2002 §12 ust. 2–4 – verify in WT 2026' };
  return { kind: 'regulation', label: 'WT 2026 §11 ust. 2 pkt 1 (formerly WT 2002 §12 ust. 1 pkt 1)' };
}
/** One sentence explaining the minimum of a side. */
export function edgeWhy(e: Pick<EdgeCheck, 'rule' | 'role'>): string {
  return e.rule === 'setback' ? (e.role === 'road' ? 'the building line set for the road side' : 'the setback line drawn for this plot')
    : e.rule === 'blank' ? 'a wall without windows or doors facing the boundary must be at least 3 m from it'
    : e.rule === 'openings' ? 'a wall with windows or doors facing the boundary must be at least 4 m from it'
    : e.rule === 'assumed' ? 'the plan has no window data, so the wall facing the boundary is assumed to have windows (4 m)'
    : 'no minimum distance applies here';
}

// ---------- the check ----------
const roleOf = (roles: readonly ('neighbour' | 'road' | null)[] | undefined, i: number) => (roles?.[i] === 'road' ? 'road' as const : 'neighbour' as const);

/**
 * Footprint (PCS mm) and its outside walls against the own plot(s). Without walls the footprint outline is measured as
 * one wall with unknown openings.
 */
export function placementCheck(p: SitePart, footprintPcs: XY[] | null | undefined, wallsIn?: Wall[] | null): PlacementCheck {
  const none: PlacementCheck = { outside: false, parcel: null, edges: [], warnings: [], frontWidth_mm: null, noSquare16: false };
  if (!p.geo || !footprintPcs || footprintPcs.length < 3) return none;
  const own = p.parcels.filter(x => x.role === 'own').map(x => ({ x, ring: x.outline.map(q => toPcs(p.geo!, x.crs, q)) as XY[] }));
  if (!own.length) return none;
  const nearRing = (q: XY, ring: XY[]) => ring.some((a, i) => distToSegment(q, a, ring[(i + 1) % ring.length]) <= ON_BOUNDARY_MM);
  const inside = (ring: XY[]) => footprintPcs.every(q => pointInPolygon(q, ring) || nearRing(q, ring))
    && !ring.some(q => pointInPolygon(q, footprintPcs) && !nearRing(q, footprintPcs));
  const host = own.find(o => inside(o.ring)) ?? own.find(o => footprintPcs.some(q => pointInPolygon(q, o.ring))) ?? own[0];
  const outside = !inside(host.ring);
  const ring = host.ring, n = ring.length;
  const walls: Wall[] = wallsIn?.length ? wallsIn.filter(w => w.footprint.length >= 2) : [{ footprint: footprintPcs, openings: null }];
  const roads = ring.map((a, i) => (roleOf(host.x.edgeRoles, i) === 'road' ? Math.hypot(...sub(ring[(i + 1) % n], a)) : 0)).filter(l => l > 0);
  const frontWidth_mm = roads.length ? Math.max(...roads) : null;
  const narrowConfirmed = frontWidth_mm !== null && frontWidth_mm <= NARROW_PLOT_MM + 0.5;
  const narrowPossible = !roads.length && ring.some((a, i) => Math.hypot(...sub(ring[(i + 1) % n], a)) <= NARROW_PLOT_MM + 0.5);
  const localPlanUnknown = !p.zoning.length;
  const noSquare16 = Math.abs(polygonArea(ring)) < 256e6 || inradius(ring) < 8000;
  const lines = p.setbacks.filter(s => s.parcel === host.x.id);
  const warnings: string[] = [];
  if (outside) warnings.push('Part of the building is outside the plot boundary.');

  const edges: EdgeCheck[] = ring.map((a, i) => {
    const b = ring[(i + 1) % n], role = roleOf(host.x.edgeRoles, i);
    const on = (s: { edges?: number[] }) => !s.edges || s.edges.includes(i);
    const sb = Math.max(0, ...lines.filter(s => s.kind !== 'allowance' && on(s)).map(s => s.distance_mm));
    const allowance = role === 'neighbour' && lines.some(s => s.kind === 'allowance' && on(s));
    const exception: EdgeCheck['exception'] = role !== 'neighbour' ? null : allowance ? 'allowance' : narrowConfirmed ? 'narrow' : null;
    const edir: XY = (() => { const d = sub(b, a), l = Math.hypot(d[0], d[1]) || 1; return [d[0] / l, d[1] / l]; })();
    const per = walls.map(w => {
      const m = segPolyDistance(a, b, w.footprint);
      const wd = wallDir(w.footprint), facing = wallsIn?.length ? Math.abs(wd[0] * edir[0] + wd[1] * edir[1]) >= Math.SQRT1_2 : true;
      const kind: EdgeRule = role === 'road' ? 'none' : !facing || w.openings === false ? 'blank' : w.openings ? 'openings' : 'assumed';
      const wt = kind === 'blank' ? WT_BLANK_WALL_MM : kind === 'none' ? 0 : WT_WITH_OPENINGS_MM;
      const onB = m.d <= ON_BOUNDARY_MM;
      const excepted = kind === 'blank' && (m.d >= EXCEPTION_MM - 0.5 || onB);
      const wtEff = excepted && exception ? 0 : wt;
      const required = Math.max(wtEff, sb);
      const rule: EdgeRule = sb > 0 && sb >= wtEff ? 'setback' : kind;
      const shortfall = required - m.d;
      // an exception could excuse this wall but the data do not confirm it (local plan unknown, plot may be ≤ 16 m wide)
      const maybe = shortfall > 0.5 && rule === 'blank' && excepted && !exception && (localPlanUnknown || narrowPossible || noSquare16);
      return { m, wall: w, kind, rule, required, shortfall, maybe, onB };
    });
    const nearest = per.reduce((x, y) => (y.m.d < x.m.d ? y : x));
    const bad = per.filter(w => w.shortfall > 0.5);
    const hard = bad.filter(w => !w.maybe);
    // the reported wall: the worst violation, else the GOVERNING wall – the least margin to its own minimum – so the
    // label states the rule actually applied (a windowed wall facing the side → "min. 4.0 m, wall with windows"),
    // not the nearest wall's (acceptance-5 minor 2)
    const governing = per.reduce((x, y) => (y.shortfall > x.shortfall + 0.5 || (Math.abs(y.shortfall - x.shortfall) <= 0.5 && y.m.d < x.m.d) ? y : x), nearest);
    const rep = bad.length ? (hard.length ? hard : bad).reduce((x, y) => (y.shortfall > x.shortfall ? y : x)) : governing;
    const warn = outside || bad.length > 0;
    let consider: string | null = null;
    if (bad.length && !hard.length) consider = narrowPossible
      ? 'A wall without windows may stand 1.5 m from the boundary or on it if the plot is at most 16 m wide (mark the road side to confirm) or the local plan allows it.'
      : localPlanUnknown
        ? 'A wall without windows may stand 1.5 m from the boundary or on it if the local plan allows it – add the allowance from the local plan to confirm.'
        : 'No 16 × 16 m square fits on this plot – the new regulations reportedly allow a wall without windows at 1.5 m or on the boundary then (not verified – check WT 2026).';
    return {
      parcel: host.x.id, edge: i, role, distance_mm: Math.round(nearest.m.d), near: [nearest.m.p, nearest.m.q],
      wall_mm: Math.round(rep.m.d), required_mm: rep.required, rule: rep.rule, openings: rep.kind === 'blank' ? false : rep.wall.openings,
      setback_mm: sb, shortfall_mm: Math.max(0, Math.round(rep.shortfall)), warn, consider: warn && !outside ? consider : null, exception, onBoundary: rep.onB,
    };
  });
  for (const e of edges) if (!outside && e.warn) warnings.push(`Boundary ${e.edge + 1}: ${fmtDist(e.wall_mm)} m from the building – at least ${fmtM(e.required_mm)} m required (${edgeBasis(e).label}).`);
  return { outside, parcel: host.x.id, edges, warnings, frontWidth_mm, noSquare16 };
}

/** The parcel ring of `parcel` in the placement's grid CRS (metres) – for moves expressed as grid E / N. */
export const gridRing = (p: SitePart, parcel: string): XY[] | null => {
  const x = p.parcels.find(q => q.id === parcel);
  return x && p.geo ? x.outline.map(q => (x.crs === p.geo!.crs ? q : transform(x.crs, p.geo!.crs, q))) as XY[] : null;
};
