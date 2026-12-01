// Build a PlanSolution from an axis-aligned "rect plan": wall rectangles (with optional layer stacks), openings,
// room polygons. Used for the synthetic fixtures and by the Building model to read storeys published as
// Geometry.Level@1.1 (which carries rects, not the full kernel solution). Surfaces (S1…Sn, F, C) are derived from
// the room polygons: wall surfaces net of the openings on that face, bound to the wall face they lie on.
import type { Cell, FrozenSolid, KOpening, LayerFunction, Loop, PlanSolution, Pt, SolvedLayer, SolvedOpening, SolvedRoom, SolvedSurface, SolvedWall, Status } from '../api';
import { cell, weakestStatus } from './cells';
import { area, perimeter, q, rect, round } from './geom';

export type Rect = [number, number, number, number];
export interface RectLayer { name: string; material: string; fn: LayerFunction; t: number; status?: Status }
export interface RectPlanSpec {
  level: { id: string; name: string; elevation: number; ceiling: number; wallTop: number; slab: number; status?: Status };
  walls: { id: string; group?: string; kind: SolvedWall['kind']; type?: string; axis: 'x' | 'y'; rect: Rect; layers?: RectLayer[]; base?: number; top?: number; status: Status }[];
  openings: { id: string; host: string; kind: KOpening['kind']; rect?: Rect; along?: number; width: number; sill: number; head: number; rooms: string[]; status: Status }[];
  rooms: { id: string; number: number; name: string; polygon: Loop; clearHeight?: number; status: Status }[];
  frozen?: FrozenSolid[];
}

const c = (v: number, s: Status): Cell => cell(q(v), s);

function solveWall(w: RectPlanSpec['walls'][number], wallTop: number): SolvedWall {
  const [x0, y0, x1, y1] = w.rect, alongX = w.axis === 'x';
  const T = alongX ? y1 - y0 : x1 - x0, lo = alongX ? y0 : x0, mid = lo + T / 2;
  const layers = w.layers?.length ? w.layers : [{ name: 'core', material: w.kind, fn: 'core' as const, t: T }];
  const sum = layers.reduce((s, l) => s + l.t, 0), scale = sum > 0 ? T / sum : 1;
  let pos = lo;
  const solved: SolvedLayer[] = layers.map(l => {
    const t = l.t * scale, a = pos, b = pos + t; pos = b;
    return { name: l.name, material: l.material, fn: l.fn, thickness: c(t, l.status ?? w.status), outline: alongX ? rect(x0, a, x1, b) : rect(a, y0, b, y1) };
  });
  const faces: Record<string, Cell> = { 'axis:-1': c(0, w.status), 'axis:1': c(0, w.status) };
  for (const fn of ['core', 'finish', 'insulation', 'membrane', 'air'] as LayerFunction[]) {
    const idx = solved.map((l, i) => (l.fn === fn ? i : -1)).filter(i => i >= 0);
    if (!idx.length) continue;
    // outer face of the outermost layer of `fn` on each side, relative to the wall axis
    let a = lo; for (let i = 0; i < idx[0]; i++) a += solved[i].thickness.v;
    let b = lo; for (let i = 0; i <= idx[idx.length - 1]; i++) b += solved[i].thickness.v;
    faces[`${fn}:-1`] = c(a - mid, w.status); faces[`${fn}:1`] = c(b - mid, w.status);
  }
  const a: Pt = alongX ? [x0, mid] : [mid, y0], b: Pt = alongX ? [x1, mid] : [mid, y1];
  return {
    id: w.id, group: w.group ?? w.id.split('.')[0], kind: w.kind, type: w.type ?? `${w.kind}-${q(T)}`,
    a: [q(a[0]), q(a[1])], b: [q(b[0]), q(b[1])], length: c(alongX ? x1 - x0 : y1 - y0, w.status), thickness: c(T, w.status),
    faces, outline: rect(x0, y0, x1, y1), layers: solved, base: c(w.base ?? 0, w.status), top: c(w.top ?? wallTop, w.status), status: w.status,
  };
}

export function planFromRects(spec: RectPlanSpec): PlanSolution {
  const L = spec.level, ls = L.status ?? 'project';
  const walls = spec.walls.map(w => solveWall(w, L.wallTop));
  const wallById = new Map(spec.walls.map(w => [w.id, w]));
  const openings: SolvedOpening[] = [];
  const orect = new Map<string, Rect>();
  for (const o of spec.openings) {
    const host = wallById.get(o.host);
    let r = o.rect;
    if (!r && host) {
      const [x0, y0, x1, y1] = host.rect, s = (host.axis === 'x' ? x0 : y0) + (o.along ?? 0);
      r = host.axis === 'x' ? [s, y0, s + o.width, y1] : [x0, s, x1, s + o.width];
    }
    if (!r) continue;
    orect.set(o.id, r);
    const along = o.along ?? (host ? (host.axis === 'x' ? r[0] - host.rect[0] : r[1] - host.rect[1]) : 0);
    openings.push({
      id: o.id, host: o.host, kind: o.kind, along: c(along, o.status), width: c(o.width, o.status), sill: c(o.sill, o.status), head: c(o.head, o.status),
      gap: rect(...r), rooms: [...o.rooms], status: o.status,
    });
  }
  const surfaces: SolvedSurface[] = [], rooms: SolvedRoom[] = [];
  for (const r of spec.rooms) {
    const h = r.clearHeight ?? L.ceiling, p = r.polygon, z0 = L.elevation;
    const urns: string[] = [];
    const a2 = area(p) / 1e6, per = perimeter(p) / 1000;
    const flat = (kind: 'floor' | 'ceiling', z: number): SolvedSurface => ({
      urn: `${r.id}.${kind === 'floor' ? 'F' : 'C'}`, room: r.id, kind, frame: { origin: [0, 0, z], u: [1, 0, 0], v: [0, 1, 0] }, outline: p, openings: [],
      width: c(0, r.status), height: c(0, r.status), grossArea_m2: cell(round(a2), r.status), netArea_m2: cell(round(a2), r.status), openingsArea_m2: cell(0, r.status), perimeter_m: cell(round(per), r.status), status: r.status,
    });
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1) return;
      const horizontal = Math.abs(a[1] - b[1]) < 0.5, vertical = Math.abs(a[0] - b[0]) < 0.5;
      const lo = horizontal ? Math.min(a[0], b[0]) : Math.min(a[1], b[1]), hi = horizontal ? Math.max(a[0], b[0]) : Math.max(a[1], b[1]);
      const line = horizontal ? a[1] : a[0], forward = horizontal ? b[0] > a[0] : b[1] > a[1];
      // the wall whose face lies on this edge
      let face: SolvedSurface['face'];
      let host: RectPlanSpec['walls'][number] | undefined;
      if (horizontal || vertical) for (const w of spec.walls) {
        if ((w.axis === 'x') !== horizontal) continue;
        const [x0, y0, x1, y1] = w.rect, f0 = horizontal ? y0 : x0, f1 = horizontal ? y1 : x1, s0 = horizontal ? x0 : y0, s1 = horizontal ? x1 : y1;
        if (Math.min(hi, s1) - Math.max(lo, s0) < 1) continue;
        if (Math.abs(line - f0) < 1) { face = { wall: w.id, side: -1, face: 'finish' }; host = w; break; }
        if (Math.abs(line - f1) < 1) { face = { wall: w.id, side: 1, face: 'finish' }; host = w; break; }
      }
      const holes: SolvedSurface['openings'] = [];
      let open = 0;
      const ost: Status[] = [];
      for (const o of spec.openings) {
        if (host ? o.host !== host.id : !o.rooms.includes(r.id)) continue;
        const or = orect.get(o.id); if (!or) continue;
        const crossLo = horizontal ? or[1] : or[0], crossHi = horizontal ? or[3] : or[2];
        if (line < crossLo - 1 || line > crossHi + 1) continue;
        const s = Math.max(lo, horizontal ? or[0] : or[1]), e = Math.min(hi, horizontal ? or[2] : or[3]);
        if (e - s < 1) continue;
        const top = Math.min(o.head, h), bottom = Math.max(0, o.sill);
        if (top - bottom < 1) continue;
        const x = forward ? s - lo : hi - e;
        holes.push({ id: o.id, outline: rect(q(x), q(bottom), q(x + e - s), q(top)) });
        open += (e - s) * (top - bottom); ost.push(o.status);
      }
      holes.sort((m, n) => m.outline[0][0] - n.outline[0][0]);
      const st = weakestStatus([r.status, ...ost]);
      const gross = (len * h) / 1e6;
      surfaces.push({
        urn: `${r.id}.S${i + 1}`, room: r.id, kind: 'wall', ...(face ? { face } : {}),
        frame: { origin: [q(a[0]), q(a[1]), z0], u: [round((b[0] - a[0]) / len, 6), round((b[1] - a[1]) / len, 6), 0], v: [0, 0, 1] },
        outline: rect(0, 0, q(len), q(h)), openings: holes,
        width: c(len, r.status), height: c(h, r.status),
        grossArea_m2: cell(round(gross, 4), r.status), netArea_m2: cell(round(gross - open / 1e6, 4), st), openingsArea_m2: cell(round(open / 1e6, 4), st),
        perimeter_m: cell(round((2 * (len + h)) / 1000), r.status), status: st,
      });
      urns.push(`${r.id}.S${i + 1}`);
    });
    surfaces.push(flat('floor', z0), flat('ceiling', z0 + h));
    urns.push(`${r.id}.F`, `${r.id}.C`);
    rooms.push({
      id: r.id, number: r.number, name: r.name, polygon: p, corners: p.map((at, i) => ({ name: `N${i + 1}`, at })),
      area_m2: cell(round(a2), r.status), perimeter_m: cell(round(per), r.status), clearHeight: c(h, r.status), volume_m3: cell(round(a2 * h / 1000), r.status),
      surfaces: urns, openings: spec.openings.filter(o => o.rooms.includes(r.id)).map(o => o.id), status: r.status,
    });
  }
  return {
    level: { id: L.id, name: L.name, elevation: c(L.elevation, ls), ceiling: c(L.ceiling, ls), wallTop: c(L.wallTop, ls), slab: c(L.slab, ls) },
    walls, openings, rooms, surfaces, slabs: [], roofs: [], stairs: [], frozen: spec.frozen ?? [], dimensions: [], driven: {}, problems: [],
  };
}
