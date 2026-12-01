// Adapter: today's Geometry.Level@1 output (R0 floor plan, axis-aligned walls) → a PlanSolution-shaped view
// (kernel/api.ts), so the editor is written against the kernel output type. After integration the tech lead
// replaces `solvePlanView` with `kernel.solvePlan(model)`; everything downstream stays.
// Conventions: wall a→b is the reference line; the face normal n = (−dy, dx); side +1 lies at +n. For the legacy
// data this makes side +1 the larger coordinate (as in walls.yaml) – hence 'y' walls run from larger to smaller y.
import type { Cell, KWall, PlanSolution, SolvedOpening, SolvedRoom, SolvedWall, Status } from '../../../kernel/api';
import type { Param, Parts } from '../../../sdk';
import { readPart } from '../../../sdk';
import type { GeometryLevel, Opening, OpeningsPart, P2, Wall, WallsPart } from '../model';
import { OPENINGS, WALLS } from '../model';
import { geometryLevel } from '../compute';
import { planData } from '../plan-data';

const cell = (v: number, status: Status = 'derived'): Cell => ({ v, status });
const KIND: Record<Wall['kind'], KWall['kind']> = { wall_core: 'structural', partition: 'partition', column: 'column' };
const statusOf = (s: string): Status => (s === 'to_verify' ? 'assumed' : (s as Status));

function signedArea(p: P2[]): number { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; }

/** Clockwise on screen (y down = positive shoelace), starting at the top-left-most vertex: N1, N2, … */
export function namedCorners(polygon: P2[]): { name: string; at: P2 }[] {
  let p = [...polygon];
  if (signedArea(p) < 0) p.reverse();
  let s = 0;
  p.forEach((q, i) => { const b = p[s]; if (q[1] < b[1] - 0.5 || (Math.abs(q[1] - b[1]) <= 0.5 && q[0] < b[0])) s = i; });
  p = [...p.slice(s), ...p.slice(0, s)];
  return p.map((at, i) => ({ name: 'N' + (i + 1), at }));
}

export function fromGeometryLevel(g: GeometryLevel): PlanSolution {
  const walls: SolvedWall[] = g.walls.map(w => {
    const [x0, y0, x1, y1] = w.rect, t = w.thickness_mm, st = statusOf(w.status);
    const a: P2 = w.axis === 'x' ? [x0, (y0 + y1) / 2] : [(x0 + x1) / 2, y1];
    const b: P2 = w.axis === 'x' ? [x1, (y0 + y1) / 2] : [(x0 + x1) / 2, y0];
    return {
      id: w.id, group: w.group, kind: KIND[w.kind], type: `${w.kind}-${t}`, a, b,
      length: cell(w.length_mm, st), thickness: cell(t, st),
      faces: { 'core:-1': cell(-t / 2, st), 'core:1': cell(t / 2, st), 'finish:-1': cell(-t / 2, st), 'finish:1': cell(t / 2, st), 'axis:1': cell(0, st) },
      outline: w.footprint,
      layers: [{ name: 'core', material: '', fn: 'core', thickness: cell(t, st), outline: w.footprint }],
      base: cell(w.z_bottom_mm, 'project'), top: cell(w.z_top_mm, 'project'), status: st,
    };
  });
  const roomIdByNumber = new Map(g.rooms.map(r => [r.number, r.id]));
  const openings: SolvedOpening[] = g.openings.map(o => ({
    id: o.id, host: o.host, kind: o.type, along: cell(o.along_mm, statusOf(o.status)), width: cell(o.width_mm, statusOf(o.status)),
    sill: cell(o.sill_mm, statusOf(o.status)), head: cell(o.head_mm, statusOf(o.status)), gap: o.footprint,
    rooms: o.rooms.map(n => roomIdByNumber.get(n) ?? 'R' + String(n).padStart(2, '0')), status: statusOf(o.status),
  }));
  const rooms: SolvedRoom[] = g.rooms.map(r => ({
    id: r.id, number: r.number, name: r.name, polygon: r.polygon, corners: namedCorners(r.polygon),
    area_m2: cell(r.area_m2, 'derived'), perimeter_m: cell(r.perimeter_mm / 1000, 'derived'), clearHeight: cell(r.clearHeight_mm, 'project'),
    volume_m3: cell(r.area_m2 * r.clearHeight_mm / 1000, 'derived'), surfaces: [], openings: openings.filter(o => o.rooms.includes(r.id)).map(o => o.id), status: statusOf(r.status),
  }));
  return {
    level: { id: g.level.id, name: g.level.name, elevation: cell(g.level.elevation_mm, 'project'), ceiling: cell(g.level.ceiling_mm, 'project'), wallTop: cell(g.level.wall_top_mm, 'project'), slab: cell(g.level.slab_mm, 'project') },
    walls, openings, rooms, surfaces: [], slabs: [], roofs: [], stairs: [],
    frozen: g.frozen.map(f => ({ id: f.id, kind: KIND[f.kind], footprint: f.footprint, base: f.z_bottom_mm, top: f.z_top_mm, reason: '', status: statusOf(f.status) })),
    dimensions: [], driven: {}, problems: [],
  };
}

/** Solve the parts of this component into a PlanSolution view (legacy derive today; kernel.solvePlan later). */
export function solvePlanView(parts: Readonly<Parts>, settings: Record<string, unknown>, ws: string, comp: string): PlanSolution {
  return fromGeometryLevel(geometryLevel(planData(parts, settings), ws, comp));
}

/** Can this editor read the parts (legacy schema)? */
export function readable(parts: Readonly<Parts>): boolean {
  try { return Array.isArray(readPart<WallsPart>(parts, WALLS).walls); } catch { return false; }
}

/** Authored parameters with their claim stacks, keyed by element id → parameter name (ParamPath 'walls/P1/line'). */
export function authoredParams(parts: Readonly<Parts>): Map<string, Record<string, Param>> {
  const out = new Map<string, Record<string, Param>>();
  try {
    for (const w of readPart<WallsPart>(parts, WALLS).walls) out.set(w.id, { line: w.line, thickness: w.thickness });
    for (const o of readPart<OpeningsPart>(parts, OPENINGS).openings as Opening[]) out.set(o.id, { along: o.along, width: o.width, sill: o.sill, head: o.head });
  } catch { /* new parts format: claim stacks come from the kernel model after integration */ }
  return out;
}

/** Stored plan annotations (annotations.yaml, written by floorplan.addAnnotation) – tolerant reader. */
export interface StoredAnnotation { id: string; kind: 'text' | 'dimension' | 'leader'; at: P2; to?: P2; text?: string }
export function storedAnnotations(parts: Readonly<Parts>): StoredAnnotation[] {
  const raw = (parts as Record<string, unknown>)['annotations.yaml'] as { annotations?: unknown } | undefined;
  const list = Array.isArray(raw?.annotations) ? raw!.annotations as unknown[] : [];
  return list.filter((a): a is StoredAnnotation => !!a && typeof a === 'object' && Array.isArray((a as StoredAnnotation).at));
}
