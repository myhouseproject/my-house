// Legacy view (document/2 shapes) of a v2 floor plan for the R0 editor and its geometry helpers
// (geometry.ts). Built from the kernel solution so it always shows the solved truth: axis walls with their
// effective line and total thickness, openings at absolute axis coordinates, rooms as solved polygons.
// New code should use plan-model.ts (solveParts) and the kernel solution directly.
import type { Parts } from '../../sdk';
import { param } from '../../sdk';
import { planParts, solveParts } from './plan-model';
import type { Opening, PlanData, Room, Wall } from './model';

const viewCache = new WeakMap<object, Map<string, PlanData>>();

/** The active level: settings.level if it names one, else the first. */
export function planData(parts: Readonly<Parts>, settings: Record<string, unknown> = {}): PlanData {
  const key = String(settings.level ?? '');
  const c = viewCache.get(parts)?.get(key);
  if (c) return c;
  const pp = planParts(parts);
  const { built, solution: s } = solveParts(parts, settings);
  const byId = new Map(s.walls.map(w => [w.id, w]));
  const walls: Wall[] = pp.walls.walls.filter(w => w.axis && w.line).map(w => {
    const sw = byId.get(w.id);
    const lineV = s.driven[`walls/${w.id}/line`]?.v ?? w.line!.value;
    const thick = w.layers?.core && Object.keys(w.layers).length === 1 ? w.layers.core : param(sw?.thickness.v ?? 0, sw?.thickness.status ?? 'derived');
    const end = (e: typeof w.start, p: [number, number] | undefined): Wall['start'] =>
      'attach' in e ? { attach: { wall: e.attach.wall, side: e.attach.side } } : { at: p ? (w.axis === 'x' ? p[0] : p[1]) : 0 };
    return {
      id: w.id, group: w.group, kind: w.kind === 'partition' ? 'partition' : w.kind === 'column' ? 'column' : 'wall_core', level: w.level, axis: w.axis!,
      line: { ...w.line!, value: lineV }, thickness: thick, start: end(w.start, sw?.a), end: end(w.end, sw?.b),
      z_bottom_mm: w.base.value, z_top_mm: w.top.value, provenance: w.provenance,
    };
  });
  const numberOf = new Map(s.rooms.map(r => [r.id, r.number]));
  const openings: Opening[] = pp.openings.openings.flatMap(o => {
    const so = s.openings.find(x => x.id === o.id), host = walls.find(w => w.id === o.host), sw = byId.get(o.host);
    if (!so || !host || !sw || o.kind === 'niche') return [];
    const k = host.axis === 'x' ? 0 : 1;
    // absolute axis coordinate of the opening's lower end (document/2 semantics), from the gap
    const lo = Math.min(...so.gap.map(p => p[k]));
    const along = o.along ?? param(so.along.v, so.along.status);
    return [{
      id: o.id, type: o.kind as Opening['type'], level: o.level, host: o.host, along: { ...along, value: Math.round(lo * 10) / 10 }, width: o.width, sill: o.sill, head: o.head,
      ...(o.label ? { label: o.label } : {}), rooms: so.rooms.map(r => numberOf.get(r) ?? 0), provenance: o.provenance,
    }];
  });
  const rooms: Room[] = pp.rooms.rooms.map(r => {
    const sr = s.rooms.find(x => x.id === r.id);
    const poly = (sr?.polygon.length ? sr.polygon : r.evidence?.polygon_mm ?? [[0, 0], [1, 0], [1, 1], [0, 1]]) as [number, number][];
    const ortho = poly.every((p, i) => { const q = poly[(i + 1) % poly.length]; return p[0] === q[0] || p[1] === q[1]; });
    const verts = ortho && poly.length >= 4 ? poly : boxOf(poly);
    // edges: edge i runs from vertex i to i+1; a vertical edge is axis 'x' (x = c)
    const edges = verts.map((p, i) => { const q = verts[(i + 1) % verts.length]; return p[0] === q[0] ? { axis: 'x' as const, c: p[0] } : { axis: 'y' as const, c: p[1] }; });
    return {
      id: r.id, number: r.number, name: r.name, level: r.level, edges, vertices_mm: verts,
      ...(r.evidence?.area_m2 !== undefined ? { reported_area_m2: r.evidence.area_m2 } : {}),
      ...(r.clear_height ? { clear_height_mm: r.clear_height.value } : {}), provenance: r.provenance,
    };
  });
  const lv = built.level;
  const out: PlanData = { level: lv, walls, frozen: pp.walls.frozen_walls, openings, rooms };
  const m = viewCache.get(parts) ?? new Map<string, PlanData>();
  m.set(key, out); viewCache.set(parts, m);
  return out;
}

function boxOf(p: [number, number][]): [number, number][] {
  const xs = p.map(q => q[0]), ys = p.map(q => q[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}
