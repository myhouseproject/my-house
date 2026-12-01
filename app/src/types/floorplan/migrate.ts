// Part migrations v1 (myhouse.document/2) → v2 (kernel authoring model), E39-F01-S04 / E15-F02-S01.
// Each part migrates on its own (the platform migrates parts independently) and every function is
// idempotent: v2 input is returned unchanged, so a part migrated twice stays the same.
//   walls:    thickness → per-wall core override (claim stack kept) on a single-core type per kind/thickness;
//             wall_core → exterior/structural by whether the wall borders the outside; at/attach ends kept
//             (attach to the host's core face, exactly document/2's face rule); z → base/top.
//   openings: type → kind; `along` keeps its absolute axis coordinate (datum 'world'), converted to the
//             host-relative value by the kernel adapter; per-opening room numbers are derived now.
//   rooms:    seed = interior point of vertices_mm; vertices_mm + reported area kept as evidence; unbound
//             (reconstructed) edges become separators; edges bound to wall faces become derived faces.
import type { Json, Param } from '../../sdk';
import { param } from '../../sdk';
import { coreType, exteriorWalls, type KWall, type PlanModel, type PValue } from '../../kernel';
import type { Opening, Opening2, OpeningsPart2, Room, Room2, RoomsPart2, Wall, Wall2, WallsPart2, WallTypeP } from './model';

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const pv = (p: Param): PValue => ({ value: p.value, status: p.status });
const num = (v: number, status: Param['status'] = 'project'): Param => param(v, status);

export function migrateWalls1to2(old: Json): Json {
  if (!isObj(old)) return { types: [], nodes: [], walls: [], frozen_walls: [], dimensions: [] };
  if (Array.isArray(old.types)) return old as Json;                       // already v2
  const walls = (Array.isArray(old.walls) ? old.walls : []) as Wall[];
  const types = new Map<string, WallTypeP>();
  const typeOf = (w: Wall) => {
    const t = coreType(w.kind === 'partition' ? 'partition' : 'wall', w.thickness.value);
    if (!types.has(t.id)) types.set(t.id, { id: t.id, name: t.name, priority: t.priority, layers: t.layers.map(l => ({ name: l.name, material: l.material, thickness: num(l.thickness.value), fn: l.fn })), source: 'migration' });
    return t.id;
  };
  const end = (e: Wall['start']): Wall2['start'] => ('at' in e ? { at: num(e.at) } : { attach: { wall: e.attach.wall, side: e.attach.side, face: 'core' } });
  const draft: Wall2[] = walls.map(w => ({
    id: w.id, group: w.group, kind: w.kind === 'partition' ? 'partition' : w.kind === 'column' ? 'column' : 'structural', level: w.level,
    type: typeOf(w), axis: w.axis, line: w.line, reference: 'axis', start: end(w.start), end: end(w.end),
    base: num(w.z_bottom_mm), top: num(w.z_top_mm), layers: { core: w.thickness }, provenance: w.provenance,
  }));
  // wall_core walls that border the outside become exterior (priority 30 in joins, never driven)
  const model: Pick<PlanModel, 'walls' | 'types' | 'nodes'> = {
    types: [...types.values()].map(t => ({ ...t, layers: t.layers.map(l => ({ ...l, thickness: pv(l.thickness) })) })),
    nodes: [], walls: draft.map(toKWall),
  };
  const ext = new Set(exteriorWalls(model));
  const out: WallsPart2 = {
    types: [...types.values()].sort((a, b) => a.id.localeCompare(b.id)),
    nodes: [], walls: draft.map(w => (w.kind === 'structural' && ext.has(w.id) ? { ...w, kind: 'exterior' } : w)),
    frozen_walls: (Array.isArray(old.frozen_walls) ? old.frozen_walls : []) as WallsPart2['frozen_walls'], dimensions: [],
  };
  return out as unknown as Json;
}

/** Minimal kernel wall for analysis during migration. */
function toKWall(w: Wall2): KWall {
  const e = (x: Wall2['start']): KWall['start'] => ('at' in x ? { at: pv(x.at) } : 'attach' in x ? { attach: x.attach } : 'node' in x ? { node: x.node } : { pt: [pv(x.pt[0]), pv(x.pt[1])] });
  return { id: w.id, group: w.group, kind: w.kind, type: w.type, ...(w.axis ? { axis: w.axis } : {}), ...(w.line ? { line: pv(w.line) } : {}), reference: w.reference, start: e(w.start), end: e(w.end), base: pv(w.base), top: pv(w.top), ...(w.layers ? { layerOverrides: Object.fromEntries(Object.entries(w.layers).map(([k, v]) => [k, pv(v)])) } : {}) };
}

export function migrateOpenings1to2(old: Json): Json {
  if (!isObj(old)) return { openings: [] };
  const list = (Array.isArray(old.openings) ? old.openings : []) as (Opening | Opening2)[];
  if (list.some(o => 'kind' in o)) return old as Json;                    // already v2
  const out: OpeningsPart2 = {
    openings: (list as Opening[]).map(o => ({
      id: o.id, kind: o.type, level: o.level, host: o.host,
      along: { ...o.along, datum: 'world' as const }, width: o.width, sill: o.sill, head: o.head,
      ...(o.label ? { label: o.label } : {}), ...(o.cross_mm ? { cross_mm: o.cross_mm, ...(o.axis ? { axis: o.axis } : {}) } : {}), provenance: o.provenance,
    })),
  };
  return out as unknown as Json;
}

export function migrateRooms1to2(old: Json): Json {
  if (!isObj(old)) return { rooms: [], separators: [] };
  if (Array.isArray(old.separators)) return old as Json;                  // already v2
  const rooms = (Array.isArray(old.rooms) ? old.rooms : []) as Room[];
  const seps = new Map<string, { id: string; a: [number, number]; b: [number, number] }>();
  const out: Room2[] = rooms.map(r => {
    const v = r.vertices_mm as [number, number][];
    r.edges.forEach((e, i) => {
      if (e.bind) return;
      const p = v[i], q = v[(i + 1) % v.length];
      if (!p || !q) return;
      // the edge line is x = c (axis 'x') or y = c (axis 'y'); extend 2 mm into the walls at both ends
      let a: [number, number] = e.axis === 'x' ? [e.c, p[1]] : [p[0], e.c], b: [number, number] = e.axis === 'x' ? [e.c, q[1]] : [q[0], e.c];
      const k = e.axis === 'x' ? 1 : 0, s = Math.sign(b[k] - a[k]) || 1;
      a = k ? [a[0], a[1] - 2 * s] : [a[0] - 2 * s, a[1]];
      b = k ? [b[0], b[1] + 2 * s] : [b[0] + 2 * s, b[1]];
      const [lo, hi] = a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? [a, b] : [b, a];
      const key = `${lo.join(',')}|${hi.join(',')}`;
      if (!seps.has(key)) seps.set(key, { id: `X-${r.id}-${i + 1}`, a: lo, b: hi });
    });
    return {
      id: r.id, number: r.number, name: r.name, level: r.level, seed: interiorPoint(v),
      ...(r.clear_height_mm !== undefined ? { clear_height: num(r.clear_height_mm) } : {}),
      evidence: { polygon_mm: v, ...(r.reported_area_m2 !== undefined ? { area_m2: r.reported_area_m2 } : {}) },
      provenance: r.provenance,
    };
  });
  const result: RoomsPart2 = { rooms: out, separators: [...seps.values()].sort((a, b) => a.id.localeCompare(b.id)) };
  return result as unknown as Json;
}

/** A point well inside a polygon (approximate pole of inaccessibility on a grid, refined), quantised to 1 mm. */
export function interiorPoint(poly: [number, number][]): [number, number] {
  if (poly.length < 3) return poly[0] ?? [0, 0];
  const inside = (x: number, y: number) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const edgeDist = (x: number, y: number) => {
    let d = Infinity;
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
      d = Math.min(d, Math.hypot(x - ax - t * dx, y - ay - t * dy));
    }
    return d;
  };
  const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  let best: [number, number] | null = null, bd = -1;
  for (let round = 0; round < 4; round++) {
    const N = 24;
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      const x = x0 + ((x1 - x0) * i) / N, y = y0 + ((y1 - y0) * j) / N;
      if (!inside(x, y)) continue;
      const d = edgeDist(x, y);
      if (d > bd) { bd = d; best = [x, y]; }
    }
    if (!best) break;
    const wx = (x1 - x0) / 6, wy = (y1 - y0) / 6;
    x0 = best[0] - wx; x1 = best[0] + wx; y0 = best[1] - wy; y1 = best[1] + wy;
  }
  const p = best ?? [poly.reduce((s, q) => s + q[0], 0) / poly.length, poly.reduce((s, q) => s + q[1], 0) / poly.length];
  return [Math.round(p[0]), Math.round(p[1])];
}
