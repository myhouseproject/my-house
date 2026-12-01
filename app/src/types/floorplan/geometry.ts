// Derived geometry of a floor plan (ported from doc/derive.ts): wall rectangles from axis + thickness and
// attached ends, opening rectangles, room polygons from edges bound to wall faces, areas. Pure, 0.1 mm policy.
import { r1 } from '../../sdk';
import type { Opening, P2, PlanData, Rect, Room, Wall } from './model';

export interface Derived {
  walls: Map<string, Rect>;
  frozen: Map<string, P2[]>;
  openings: Map<string, Rect>;
  rooms: Map<string, { polygon: P2[]; area_m2: number; perimeter_mm: number }>;
}

export const wallById = (plan: Pick<PlanData, 'walls'>, id: string): Wall | undefined => plan.walls.find(w => w.id === id);

/** Face of a segment on `side` (−1 = smaller coordinate, +1 = larger). */
export const face = (w: Wall, side: -1 | 1): number => w.line.value + side * w.thickness.value / 2;

export function endCoord(plan: Pick<PlanData, 'walls'>, w: Wall, which: 'start' | 'end'): number {
  const end = w[which];
  if ('at' in end) return end.at;
  const host = wallById(plan, end.attach.wall);
  return host ? face(host, end.attach.side) : 0;
}

export function wallRect(plan: Pick<PlanData, 'walls'>, w: Wall): Rect {
  const a = endCoord(plan, w, 'start'), b = endCoord(plan, w, 'end');
  const lo = Math.min(a, b), hi = Math.max(a, b), l0 = face(w, -1), l1 = face(w, 1);
  return w.axis === 'x' ? [r1(lo), r1(l0), r1(hi), r1(l1)] : [r1(l0), r1(lo), r1(l1), r1(hi)];
}

export function openingRect(plan: Pick<PlanData, 'walls'>, o: Opening): Rect {
  const host = wallById(plan, o.host);
  const a = o.along.value, b = a + o.width.value;
  const axis = o.axis ?? host?.axis ?? 'x';
  const [l0, l1] = o.cross_mm ?? (host ? [face(host, -1), face(host, 1)] : [0, 0]);
  return axis === 'x' ? [r1(a), r1(l0), r1(b), r1(l1)] : [r1(l0), r1(a), r1(l1), r1(b)];
}

export function edgeCoord(plan: Pick<PlanData, 'walls'>, e: Room['edges'][number]): number {
  if (!e.bind) return e.c;
  const w = wallById(plan, e.bind.wall);
  return w ? face(w, e.bind.side) : e.c;
}

/** Room vertices as intersections of consecutive edges (orthogonal rooms). */
export function roomPolygon(plan: Pick<PlanData, 'walls'>, room: Room): P2[] {
  const n = room.edges.length, cs = room.edges.map(e => edgeCoord(plan, e)), out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const prev = room.edges[(i + n - 1) % n], next = room.edges[i];
    const pc = cs[(i + n - 1) % n], nc = cs[i], v = room.vertices_mm[i] ?? [0, 0];
    if (prev.axis === 'x' && next.axis === 'y') out.push([r1(pc), r1(nc)]);
    else if (prev.axis === 'y' && next.axis === 'x') out.push([r1(nc), r1(pc)]);
    else out.push(prev.axis === 'x' ? [r1(pc), v[1]] : [v[0], r1(pc)]);   // collinear edges
  }
  return out;
}

export function polygonArea(p: P2[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; }
  return Math.abs(a) / 2;
}

export const perimeter = (p: P2[]): number => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + Math.hypot(b[0] - a[0], b[1] - a[1]); }, 0);

export function centroid(p: P2[]): P2 {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length], f = x1 * y2 - x2 * y1; a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f; }
  return a ? [cx / (3 * a), cy / (3 * a)] : p[0];
}

export function derive(plan: PlanData): Derived {
  return {
    walls: new Map(plan.walls.map(w => [w.id, wallRect(plan, w)] as [string, Rect])),
    frozen: new Map(plan.frozen.map(w => [w.id, w.footprint_mm as P2[]] as [string, P2[]])),
    openings: new Map(plan.openings.map(o => [o.id, openingRect(plan, o)] as [string, Rect])),
    rooms: new Map(plan.rooms.map(r => {
      const polygon = roomPolygon(plan, r);
      return [r.id, { polygon, area_m2: polygonArea(polygon) / 1e6, perimeter_mm: r1(perimeter(polygon)) }] as [string, { polygon: P2[]; area_m2: number; perimeter_mm: number }];
    })),
  };
}

/** Segments of the same wall on the same axis line – moved together (e.g. a wall with doors on both sides). */
export function wallRun(plan: Pick<PlanData, 'walls'>, id: string): Wall[] {
  const w = wallById(plan, id);
  if (!w) return [];
  return plan.walls.filter(x => x.group === w.group && x.axis === w.axis && Math.abs(x.line.value - w.line.value) < 0.5);
}

export function bounds(plan: PlanData, d: Derived): [number, number, number, number] {
  const xs: number[] = [], ys: number[] = [];
  for (const r of d.walls.values()) { xs.push(r[0], r[2]); ys.push(r[1], r[3]); }
  for (const p of d.rooms.values()) for (const q of p.polygon) { xs.push(q[0]); ys.push(q[1]); }
  if (!xs.length) return [0, 0, 10000, 8000];
  void plan;
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
