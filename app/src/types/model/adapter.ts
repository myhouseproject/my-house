// Storeys as the kernel sees them: Geometry.Level payloads → kernel PlanSolution. A floor plan that publishes the
// staged Geometry.Level@1.2 `solution` (the full kernel solution) is used as-is; a 1.1 payload (rects, polygons) is
// rebuilt with the kernel's rect-plan builder. The model's own level definitions override the storey heights.
import type { PlanSolution, Status } from '../../kernel/api';
import { planFromRects, type RectPlanSpec } from '../../kernel/building/plan';
import type { GeometryLevel, ModelLevel } from './model';

const KIND: Record<string, PlanSolution['walls'][number]['kind'] | undefined> = { wall_core: 'structural', partition: 'partition', column: 'column', exterior: 'exterior', structural: 'structural' };
const st = (s: string | undefined): Status => (s === 'measured' || s === 'ordered' || s === 'project' || s === 'assumed' || s === 'derived' ? s : 'assumed');   // to_verify → assumed

/** 'ws/comp#R01' → 'ws/comp' (the URN prefix of a storey, taken from its first element). */
export function urnPrefixOf(g: GeometryLevel): string {
  const any = g.rooms[0]?.urn ?? g.walls[0]?.urn ?? g.openings[0]?.urn ?? '';
  const i = any.lastIndexOf('#');
  return i >= 0 ? any.slice(0, i) : `level-${g.level.id}`;
}

function isSolution(x: unknown): x is PlanSolution {
  const s = x as PlanSolution | undefined;
  return !!s && typeof s === 'object' && !!s.level && Array.isArray(s.walls) && Array.isArray(s.rooms) && Array.isArray(s.surfaces) && Array.isArray(s.openings);
}

export function levelHeights(g: GeometryLevel, own?: ModelLevel) {
  return {
    elevation: own?.elevation_mm ?? { value: g.level.elevation_mm, status: 'project' as Status },
    ceiling: own?.ceiling_mm ?? { value: g.level.ceiling_mm, status: 'project' as Status },
    wallTop: own?.wallTop_mm ?? { value: (g.level as { wall_top_mm?: number }).wall_top_mm ?? Math.max(g.level.ceiling_mm, ...g.walls.map(w => w.z_top_mm), 0), status: 'project' as Status },
    slab: own?.slab_mm ?? { value: g.level.slab_mm, status: 'project' as Status },
  };
}

export function planOf(g: GeometryLevel, own?: ModelLevel): PlanSolution {
  const h = levelHeights(g, own);
  if (isSolution(g.solution)) {
    const s = g.solution, dz = h.elevation.value - s.level.elevation.v;
    const cellOf = (p: { value: number; status: Status }) => ({ v: p.value, status: p.status });
    return {
      ...s,
      level: { ...s.level, ...(own ? { name: own.name } : {}), elevation: cellOf(h.elevation), ...(own?.ceiling_mm ? { ceiling: cellOf(own.ceiling_mm) } : {}), ...(own?.wallTop_mm ? { wallTop: cellOf(own.wallTop_mm) } : {}), ...(own?.slab_mm ? { slab: cellOf(own.slab_mm) } : {}) },
      // surface frames are in project z: follow the model's elevation of the storey
      surfaces: dz ? s.surfaces.map(f => ({ ...f, frame: { ...f.frame, origin: [f.frame.origin[0], f.frame.origin[1], f.frame.origin[2] + dz] as [number, number, number] } })) : s.surfaces,
      // slabs/roofs/stairs are owned by the Building model (R1): the plan's are ignored
      slabs: [], roofs: [], stairs: [],
    };
  }
  const roomId = new Map(g.rooms.map(r => [r.number, r.id]));
  const spec: RectPlanSpec = {
    level: { id: g.level.id, name: own?.name ?? g.level.name, elevation: h.elevation.value, ceiling: h.ceiling.value, wallTop: h.wallTop.value, slab: h.slab.value, status: h.elevation.status },
    walls: g.walls.map(w => ({ id: w.id, group: w.group, kind: KIND[w.kind] ?? 'structural', type: w.kind, axis: w.axis, rect: w.rect, base: w.z_bottom_mm, top: w.z_top_mm, status: st(w.status), layers: [{ name: w.kind, material: w.kind, fn: 'core' as const, t: w.thickness_mm }] })),
    openings: g.openings.map(o => ({ id: o.id, host: o.host, kind: o.type, rect: o.rect, along: o.along_mm, width: o.width_mm, sill: o.sill_mm, head: o.head_mm, rooms: o.rooms.map(n => roomId.get(n) ?? `#${n}`), status: st(o.status) })),
    rooms: g.rooms.map(r => ({ id: r.id, number: r.number, name: r.name, polygon: r.polygon, clearHeight: r.clearHeight_mm, status: st(r.status) })),
    frozen: (g.frozen ?? []).map(f => ({ id: f.id, kind: KIND[f.kind] ?? 'structural', footprint: f.footprint, base: f.z_bottom_mm, top: f.z_top_mm, reason: 'frozen', status: st(f.status) })),
  };
  return planFromRects(spec);
}
