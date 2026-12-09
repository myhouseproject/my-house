// Roof windows (E12-F02-S02): a window set into one plane of a model roof. Stored on the roof as a fact – which slope
// (the side it faces, or 'top' on a flat roof), the offset sideways from the middle of that slope, the distance up the
// slope from the eave and the size; everything else (plan outline, 3D corners, sill and head, the room under it) is
// derived from the solved roof every time, so a window follows when the pitch or the walls change.
import type { RoofEdgeS, RoofWindow, P2, P3 } from './model';
import type { SolvedRoofEx } from '../../kernel/building/roof';
import { edgeRoof } from './roofedges';

/** Standard sizes offered first (outer frame, mm): the common 78×118, 78×140 and 114×118 cm. */
export const ROOF_WINDOW_SIZES: readonly [number, number][] = [[780, 1180], [780, 1400], [1140, 1180]];
const SIDE_VEC: Record<Exclude<RoofWindow['side'], 'top'>, P2> = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] };

export interface RoofPlaneG { plan: P2[]; eq: [number, number, number] }
export interface PlacedRoofWindow {
  id: string; roof: string; side: RoofWindow['side']; plane: number;
  plan: P2[];          // 4 corners in plan, mm (bottom-left, bottom-right, top-right, top-left seen from outside)
  world: P3[];         // the same corners on the roof plane, mm above ±0
  centre: P2;
  width_mm: number; height_mm: number; zMin: number; zMax: number;
}
export interface RoofWindowProblem { id: string; roof: string; reason: 'no-slope' | 'outside' | 'overlap' }

/** The planes a roof is drawn with: per-side roofs use the exact edge planes, everything else the kernel's. */
export function roofPlanesOf(r: SolvedRoofEx, edges?: RoofEdgeS[]): RoofPlaneG[] {
  const exact = edges && r.wallPlate?.length >= 3 && !(r.kind === 'flat' && r.buildup !== undefined) ? edgeRoof(r.wallPlate as P2[], r.base, edges) : null;
  return (exact?.planes ?? r.planes ?? []).map(p => ({ plan: p.plan as P2[], eq: [p.eq[0], p.eq[1], p.eq[2]] }));
}

const areaOf = (p: P2[]) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
/** Inside or on the edge (1 mm tolerance), so a window may touch the eave or the verge exactly. */
function inside(p: P2, poly: P2[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    const dx = xj - xi, dy = yj - yi, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p[0] - xi) * dx + (p[1] - yi) * dy) / l2)) : 0;
    if (Math.hypot(p[0] - (xi + t * dx), p[1] - (yi + t * dy)) <= 1) return true;
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const zAt = (eq: [number, number, number], [x, y]: P2) => eq[0] * x + eq[1] * y + eq[2];
const r1 = (v: number) => Math.round(v * 10) / 10;

/** The slope a window on `side` sits in: the largest plane whose fall points that way (within ~45°). */
export function planeForSide(planes: RoofPlaneG[], side: RoofWindow['side']): number {
  let best = -1, bestArea = 0;
  planes.forEach((p, i) => {
    const g = Math.hypot(p.eq[0], p.eq[1]);
    const ok = side === 'top' ? g < 0.02 : g >= 0.02 && (-p.eq[0] / g) * SIDE_VEC[side][0] + (-p.eq[1] / g) * SIDE_VEC[side][1] > 0.7;
    const a = areaOf(p.plan);
    if (ok && a > bestArea) { best = i; bestArea = a; }
  });
  return best;
}

/** The sides a roof window can go on: every slope direction the roof has (and 'top' for a flat roof). */
export function sidesOf(planes: RoofPlaneG[]): RoofWindow['side'][] {
  return (['S', 'E', 'W', 'N', 'top'] as const).filter(s => planeForSide(planes, s) >= 0);
}

export function placeRoofWindows(roofId: string, planes: RoofPlaneG[], windows: readonly RoofWindow[]): { placed: PlacedRoofWindow[]; problems: RoofWindowProblem[] } {
  const placed: PlacedRoofWindow[] = [], problems: RoofWindowProblem[] = [];
  for (const w of windows) {
    const k = planeForSide(planes, w.side);
    if (k < 0) { problems.push({ id: w.id, roof: roofId, reason: 'no-slope' }); continue; }
    const P = planes[k];
    let plan: P2[];
    if (w.side === 'top') {
      // flat roof: offsets from the middle of the roof, width along x, height along y
      const xs = P.plan.map(p => p[0]), ys = P.plan.map(p => p[1]);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2 + w.along_mm, cy = (Math.min(...ys) + Math.max(...ys)) / 2 + w.up_mm;
      const hw = w.width_mm / 2, hh = w.height_mm / 2;
      plan = [[cx - hw, cy + hh], [cx + hw, cy + hh], [cx + hw, cy - hh], [cx - hw, cy - hh]];
    } else {
      const g = Math.hypot(P.eq[0], P.eq[1]);
      const up: P2 = [P.eq[0] / g, P.eq[1] / g];           // uphill, in plan
      const across: P2 = [-up[1], up[0]];                  // along the eave: to the right seen from outside, below
      const cos = 1 / Math.sqrt(1 + g * g);                // plan length of 1 mm measured on the slope
      const ss = P.plan.map(p => p[0] * up[0] + p[1] * up[1]), ts = P.plan.map(p => p[0] * across[0] + p[1] * across[1]);
      const tm = (Math.min(...ts) + Math.max(...ts)) / 2 + w.along_mm, t0 = tm - w.width_mm / 2, t1 = tm + w.width_mm / 2;
      // the eave right below the window (an L-shaped slope has its edge further up where the walls step back)
      const cuts: number[] = [];
      ss.forEach((sa, i) => { const j = (i + 1) % ss.length, ta = ts[i], tb = ts[j]; if ((ta - tm) * (tb - tm) <= 0 && ta !== tb) cuts.push(sa + ((tm - ta) / (tb - ta)) * (ss[j] - sa)); });
      const s0 = (cuts.length ? Math.min(...cuts) : Math.min(...ss)) + w.up_mm * cos, s1 = s0 + w.height_mm * cos;
      const at = (t: number, s: number): P2 => [t * across[0] + s * up[0], t * across[1] + s * up[1]];
      plan = [at(t0, s0), at(t1, s0), at(t1, s1), at(t0, s1)];
    }
    plan = plan.map(([x, y]) => [r1(x), r1(y)]);
    if (!plan.every(p => inside(p, P.plan))) { problems.push({ id: w.id, roof: roofId, reason: 'outside' }); continue; }
    // two windows in one place would cut one hole twice and count twice: the later one is reported instead
    if (placed.some(o => o.plane === k && overlaps(o.plan, plan))) { problems.push({ id: w.id, roof: roofId, reason: 'overlap' }); continue; }
    const world = plan.map(p => [p[0], p[1], r1(zAt(P.eq, p))] as P3), zs = world.map(p => p[2]);
    const centre: P2 = [r1(plan.reduce((s, p) => s + p[0], 0) / 4), r1(plan.reduce((s, p) => s + p[1], 0) / 4)];
    placed.push({ id: w.id, roof: roofId, side: w.side, plane: k, plan, world, centre, width_mm: w.width_mm, height_mm: w.height_mm, zMin: Math.min(...zs), zMax: Math.max(...zs) });
  }
  return { placed, problems };
}

/** Two convex quadrilaterals overlap (more than touching): separating-axis test on their edge normals. */
function overlaps(a: P2[], b: P2[]): boolean {
  for (const poly of [a, b]) for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], n: P2 = [q[1] - p[1], p[0] - q[0]], l = Math.hypot(...n) || 1;
    const pa = a.map(v => (v[0] * n[0] + v[1] * n[1]) / l), pb = b.map(v => (v[0] * n[0] + v[1] * n[1]) / l);
    if (Math.max(...pa) <= Math.min(...pb) + 1 || Math.max(...pb) <= Math.min(...pa) + 1) return false;
  }
  return true;
}

/** The next free roof window id over all roofs (RW1, RW2…). */
export function nextRoofWindowId(roofs: readonly { windows?: readonly { id: string }[] }[]): string {
  const taken = new Set(roofs.flatMap(r => (r.windows ?? []).map(w => w.id)));
  let i = 1;
  while (taken.has(`RW${i}`)) i++;
  return `RW${i}`;
}

export { inside as insidePlan };
