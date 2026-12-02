// Building placement helpers for the site editor – pure, tested in placement.test.ts.
//   footprintCentre    area centroid of the footprint (PCS mm) – the pivot for every rotation
//   rotateKeepingCentre / withRotation   change the x-axis bearing so the footprint centre stays put on the map
//   placeCentred       placement whose footprint centre lands on a clicked grid point
//   rotationForNorth   bearing that makes true north on the plan equal the floor plan's north arrow (the default)
//   planNorthOf        the project north published by the connected floor plan(s) (Geometry.Level@1.4 northDeg)
//   defaultRotation    bearing that lays the building's long axis along the own parcel's long axis (not the default
//                      any more – one project north: the building arrives as the plan's north arrow says)
//   placementCheck     outside-the-parcel test + distances to each boundary vs WT 2026 § 11 (4 m / 3 m) and setbacks
// Plan axes: x has grid bearing `rotationDeg` (clockwise from grid north), y has bearing `rotationDeg + 90`.
import { convergenceDeg, distToSegment, pointInPolygon, polygonArea, projectToGrid, toLonLat, type GridCrs, type XY } from '../../contracts/geo';
import { frameOf, toPcs } from './compute';
import type { GeoPart, SitePart } from './model';

const norm360 = (d: number) => ((d % 360) + 360) % 360;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** The project north of the connected floor plans: `northDeg` (deg clockwise from plan up) of the lowest storey that
 *  publishes it; 0 when a plan is connected but publishes none (pre-1.4); null without any plan. */
export function planNorthOf(levels: readonly { level: { elevation_mm?: number }; northDeg?: number }[]): number | null {
  if (!levels.length) return null;
  const lv = [...levels].sort((a, b) => (a.level.elevation_mm ?? 0) - (b.level.elevation_mm ?? 0)).find(l => typeof l.northDeg === 'number' && Number.isFinite(l.northDeg));
  return lv ? norm360(lv.northDeg!) : 0;
}

/** Bearing of plan x (clockwise from grid north) for which TRUE north on the plan points `northDeg` clockwise from plan
 *  up – the inverse of contracts/geo trueNorthOnPlanDeg at grid point `at` (meridian convergence included). With the
 *  plan's north arrow pointing up (0°) the building arrives unrotated: plan up = north. */
export function rotationForNorth(crs: GridCrs, at: XY, northDeg: number): number {
  const gamma = convergenceDeg(crs, toLonLat(crs, at));
  return r3(norm360(90 - gamma - northDeg));
}
/** Smallest signed difference a − b in degrees (−180, 180]. */
export const angleDiff = (a: number, b: number) => { const d = norm360(a - b); return d > 180 ? d - 360 : d; };

/** Area centroid of a polygon (falls back to the vertex mean for degenerate rings). */
export function footprintCentre(poly: XY[]): XY {
  const a = polygonArea(poly);
  if (Math.abs(a) < 1e-6) return [poly.reduce((s, q) => s + q[0], 0) / poly.length, poly.reduce((s, q) => s + q[1], 0) / poly.length];
  let cx = 0, cy = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const f = poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
    cx += (poly[j][0] + poly[i][0]) * f; cy += (poly[j][1] + poly[i][1]) * f;
  }
  return [cx / (6 * a), cy / (6 * a)];
}

/** New placement with x-axis bearing `rotationDeg`, keeping the grid position of the PCS point `pivotPcs`. */
export function withRotation(g: GeoPart, rotationDeg: number, pivotPcs: XY): GeoPart {
  const c = projectToGrid(frameOf(g), pivotPcs);
  const rot = norm360(rotationDeg);
  const off = projectToGrid({ crs: g.crs, origin: { e: 0, n: 0, h: 0 }, rotationDeg: rot }, pivotPcs);
  return { ...g, origin: { ...g.origin, e: r3(c[0] - off[0]), n: r3(c[1] - off[1]) }, rotationDeg: r3(rot) };
}
/** Rotate by `deg` clockwise about the PCS point `pivotPcs` (the footprint centre). */
export const rotateKeepingCentre = (g: GeoPart, deg: number, pivotPcs: XY): GeoPart => withRotation(g, g.rotationDeg + deg, pivotPcs);

/** Placement (crs, rotation) whose PCS point `centrePcs` lands on grid point `at`. */
export function placeCentred(crs: GridCrs, at: XY, rotationDeg: number, centrePcs: XY, h: number): Pick<GeoPart, 'crs' | 'origin' | 'rotationDeg'> {
  const off = projectToGrid({ crs, origin: { e: 0, n: 0, h: 0 }, rotationDeg }, centrePcs);
  return { crs, origin: { e: r3(at[0] - off[0]), n: r3(at[1] - off[1]), h }, rotationDeg: r3(norm360(rotationDeg)) };
}

function hull(pts: XY[]): XY[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: XY, a: XY, b: XY) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: XY[] = [], up: XY[] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return [...lo.slice(0, -1), ...up.slice(0, -1)];
}

/** Minimum-area bounding rectangle (rotating calipers over hull edges): unit vector of its LONG side, side lengths. */
export function longAxis(pts: XY[]): { dir: XY; long: number; short: number } | null {
  const h = hull(pts);
  if (h.length < 3) return null;
  let best: { area: number; dir: XY; long: number; short: number } | null = null;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-9) continue;
    const u: XY = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], v: XY = [-u[1], u[0]];
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const q of h) { const pu = q[0] * u[0] + q[1] * u[1], pv = q[0] * v[0] + q[1] * v[1]; u0 = Math.min(u0, pu); u1 = Math.max(u1, pu); v0 = Math.min(v0, pv); v1 = Math.max(v1, pv); }
    const w = u1 - u0, hh = v1 - v0, area = w * hh;
    if (!best || area < best.area - 1e-9) best = w >= hh ? { area, dir: u, long: w, short: hh } : { area, dir: v, long: hh, short: w };
  }
  return best && { dir: best.dir, long: best.long, short: best.short };
}

/**
 * Default x-axis bearing for a new placement: the building's long axis along the parcel's long axis.
 * `parcelGrid` – own parcel ring in grid metres (E, N); `footprintPcs` – footprint in PCS mm (or null).
 * Result in [0, 180) (both directions align the axes); 0 without a parcel.
 */
export function defaultRotation(parcelGrid: XY[] | null | undefined, footprintPcs: XY[] | null | undefined): number {
  const pa = parcelGrid && parcelGrid.length >= 3 ? longAxis(parcelGrid) : null;
  if (!pa) return 0;
  const beta = (Math.atan2(pa.dir[0], pa.dir[1]) * 180) / Math.PI;           // grid bearing of the parcel's long axis
  const fa = footprintPcs && footprintPcs.length >= 3 ? longAxis(footprintPcs) : null;
  // a near-square footprint has no meaningful long axis: lay plan x along the parcel
  const phi = fa && fa.long > fa.short * 1.02 ? (Math.atan2(fa.dir[1], fa.dir[0]) * 180) / Math.PI : 0;   // plan angle x → y
  return r3(((((beta - phi) % 180) + 180) % 180));
}

// ---------- boundary distances: WT 2026 § 11 ust. 1 (3 m, wall) and ust. 2 pkt 1 (4 m, windows/doors facing the boundary);
// formerly WT 2002 § 12 ust. 1 pkt 1–2 – verified 2026-12-01 (kernel/rules/pack.ts lists the sources) ----------
export const WT_WITH_OPENINGS_MM = 4000;
export const WT_BLANK_WALL_MM = 3000;

export interface OpeningLite { type: 'window' | 'door' | 'passage'; footprint: XY[] }
export interface EdgeCheck {
  parcel: string; edge: number; distance_mm: number;
  /** Larger of the WT minimum and any setback line drawn for this edge. */
  required_mm: number;
  /** true/false = windows or doors face this edge; null = no opening data (4 m assumed). */
  openings: boolean | null;
  setback_mm: number;
  /** What sets `required_mm`: a drawn setback line, or WT 2026 § 11 for a wall with / without openings (or assumed). */
  rule: 'setback' | 'openings' | 'blank' | 'assumed';
  warn: boolean;
}
export interface PlacementCheck { outside: boolean; parcel: string | null; edges: EdgeCheck[]; warnings: string[] }

/** Citation of the rule behind an edge's minimum (English UI; WT 2026 with the former WT 2002 paragraph). */
export function edgeBasis(e: Pick<EdgeCheck, 'rule'>): { kind: 'regulation'; label: string } {
  if (e.rule === 'setback') return { kind: 'regulation', label: 'Setback line drawn for this plot (local plan or decision)' };
  if (e.rule === 'blank') return { kind: 'regulation', label: 'WT 2026 §11 ust. 1 (formerly WT 2002 §12 ust. 1 pkt 2)' };
  return { kind: 'regulation', label: 'WT 2026 §11 ust. 2 pkt 1 (formerly WT 2002 §12 ust. 1 pkt 1)' };
}
/** One sentence explaining the minimum of an edge. */
export function edgeWhy(e: Pick<EdgeCheck, 'rule'>): string {
  return e.rule === 'setback' ? 'the setback line drawn for this plot'
    : e.rule === 'blank' ? 'a wall without windows or doors must be at least 3 m from the boundary'
    : e.rule === 'openings' ? 'a wall with windows or doors facing the boundary must be at least 4 m from it'
    : 'no window data from the plan, so a wall with windows is assumed (4 m)';
}

/** Metres with two decimals (English: decimal point). */
export const fmtM = (mm: number) => (mm / 1000).toFixed(2);

/** Does any window/door face boundary segment a–b from the wall nearest to it? (all PCS mm) */
function facingOpenings(openings: OpeningLite[], a: XY, b: XY, dist_mm: number): boolean {
  const ex = b[0] - a[0], ey = b[1] - a[1], el = Math.hypot(ex, ey) || 1;
  return openings.some(o => {
    if (o.type === 'passage' || o.footprint.length < 2) return false;
    const la = longAxis(o.footprint)?.dir ?? [1, 0];
    const parallel = Math.abs((la[0] * ex + la[1] * ey) / el) > Math.cos((30 * Math.PI) / 180);
    const c = footprintCentre(o.footprint);
    return parallel && distToSegment(c, a, b) <= dist_mm + 1000;   // in the wall closest to that boundary
  });
}

/**
 * Footprint (PCS mm) against the own parcel(s): outside test and per-edge distances with the WT 2026 § 11 minimum
 * (4 m for a wall with windows/doors facing the boundary, 3 m for a blank wall; 4 m when openings are unknown)
 * and any setback lines of the parcel.
 */
export function placementCheck(p: SitePart, footprintPcs: XY[] | null | undefined, openings?: OpeningLite[] | null): PlacementCheck {
  const none: PlacementCheck = { outside: false, parcel: null, edges: [], warnings: [] };
  if (!p.geo || !footprintPcs || footprintPcs.length < 3) return none;
  const own = p.parcels.filter(x => x.role === 'own').map(x => ({ x, ring: x.outline.map(q => toPcs(p.geo!, x.crs, q)) }));
  if (!own.length) return none;
  const inside = (ring: XY[]) => footprintPcs.every(q => pointInPolygon(q, ring)) && !ring.some(q => pointInPolygon(q, footprintPcs));
  const host = own.find(o => inside(o.ring)) ?? own.find(o => footprintPcs.some(q => pointInPolygon(q, o.ring))) ?? own[0];
  const outside = !inside(host.ring);
  const warnings: string[] = [];
  if (outside) warnings.push('Part of the building is outside the plot boundary.');
  const edges: EdgeCheck[] = host.ring.map((a, i) => {
    const b = host.ring[(i + 1) % host.ring.length];
    const d = Math.round(Math.min(...footprintPcs.map(q => distToSegment(q, a, b))));
    const op = openings ? facingOpenings(openings, a, b, d) : null;
    const wt = op === false ? WT_BLANK_WALL_MM : WT_WITH_OPENINGS_MM;
    const sb = Math.max(0, ...p.setbacks.filter(s => s.parcel === host.x.id && (!s.edges || s.edges.includes(i))).map(s => s.distance_mm));
    const required = Math.max(wt, sb);
    const rule: EdgeCheck['rule'] = sb > 0 && sb >= wt ? 'setback' : op === false ? 'blank' : op ? 'openings' : 'assumed';
    return { parcel: host.x.id, edge: i, distance_mm: d, required_mm: required, openings: op, setback_mm: sb, rule, warn: outside || d < required - 0.5 };
  });
  for (const e of edges) if (!outside && e.warn) warnings.push(`Boundary ${e.edge + 1}: ${fmtM(e.distance_mm)} m from the building – at least ${fmtM(e.required_mm)} m required (${edgeBasis(e).label}).`);
  return { outside, parcel: host.x.id, edges, warnings };
}
