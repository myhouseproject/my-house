// Solution source for the editor: the kernel (plan-model.ts `solveParts`, memoised) on the floor plan parts
// (v2, v1 migrated in memory). Fallback when the parts cannot be read: the `solution` carried by the
// Geometry.Level output (R1-A1). Also: authored parameters (claim stacks) and stored annotations.
import type { PlanSolution } from '../../../kernel/api';
import type { Param, Parts, ResolvedInputs } from '../../../sdk';
import { planParts, solveParts } from '../plan-model';
import type { WallsPart2 } from '../model';
import { ROOM_USE_SYSTEM } from '../../../kernel/rules/classify';

/** Solve the parts (kernel). `preview` skips surfaces for drag frames. */
export function solvePlanView(parts: Readonly<Parts>, settings: Record<string, unknown>, inputs?: ResolvedInputs, preview = false): PlanSolution {
  return solveParts(parts, settings, inputs, preview ? { preview: true } : {}).solution;
}

/** Can the editor read these parts? */
export function readable(parts: Readonly<Parts>): boolean {
  try { return Array.isArray(planParts(parts).walls.walls); } catch { return false; }
}

/** B5: authored room facts the inspector edits – the use code ('myhouse.use', without the legacy 'vent' token) and
 *  the stated ventilation. */
export function roomMeta(parts: Readonly<Parts>, id: string): { use: string; ventilation?: 'gravity' | 'mechanical' | 'none' } {
  try {
    const r = planParts(parts).rooms.rooms.find(x => x.id === id);
    const code = r?.classification?.find(c => c.system === ROOM_USE_SYSTEM)?.code ?? '';
    return { use: code.split(/[,+\s]+/).filter(u => u && u !== 'vent').join(','), ...(r?.ventilation ? { ventilation: r.ventilation } : {}) };
  } catch { return { use: '' }; }
}

/** The plan's own wall types (library entries copied into walls.yaml). */
export function planTypes(parts: Readonly<Parts>): WallsPart2['types'] {
  try { return planParts(parts).walls.types; } catch { return []; }
}

/** Authored parameters with their claim stacks, keyed by element id → parameter name. */
export function authoredParams(parts: Readonly<Parts>): Map<string, Record<string, Param>> {
  const out = new Map<string, Record<string, Param>>();
  try {
    const pp = planParts(parts);
    for (const w of pp.walls.walls) {
      const r: Record<string, Param> = {};
      if (w.line) r.line = w.line;
      if (w.layers?.core) r.thickness = w.layers.core;
      for (const [k, v] of Object.entries(w.layers ?? {})) if (k !== 'core') r[`layer:${k}`] = v;
      r.base = w.base; r.top = w.top;
      out.set(w.id, r);
    }
    for (const o of pp.openings.openings) {
      const r: Record<string, Param> = { width: o.width, sill: o.sill, head: o.head };
      if (o.along && o.along.datum !== 'world') r.along = o.along;
      if (o.corner) r.offset = o.corner.offset;
      out.set(o.id, r);
    }
    for (const r of pp.rooms.rooms) if (r.clear_height) out.set(r.id, { clearHeight: r.clear_height });
    for (const d of pp.walls.dimensions) out.set('ddim:' + d.id, { target: d.target });
  } catch { /* unreadable parts */ }
  return out;
}

/** How a +1 `moveOpening.delta` moves the opening along its host direction (a→b): corner offsets run away from the
 *  corner, migrated 'world' coordinates along the plan axis, plain `along` from the host start. */
export function openingDeltaSign(parts: Readonly<Parts>, sol: PlanSolution, id: string): 1 | -1 {
  try {
    const o = planParts(parts).openings.openings.find(x => x.id === id);
    const so = sol.openings.find(x => x.id === id), host = so && sol.walls.find(w => w.id === so.host);
    if (!o || !so || !host) return 1;
    const d = [host.b[0] - host.a[0], host.b[1] - host.a[1]];
    if (o.corner) {
      const [rid, cname] = o.corner.corner.split('.');
      const c = sol.rooms.find(r => r.id === rid)?.corners.find(x => x.name === cname)?.at;
      if (!c) return 1;
      const t = ((c[0] - host.a[0]) * d[0] + (c[1] - host.a[1]) * d[1]) / Math.hypot(d[0], d[1]);
      return t <= so.along.v + 0.5 ? 1 : -1;
    }
    if (o.along?.datum === 'world') { const k = Math.abs(d[0]) >= Math.abs(d[1]) ? 0 : 1; return d[k] >= 0 ? 1 : -1; }
    return 1;
  } catch { return 1; }
}

/** Stored plan annotations (annotations.yaml). */
export interface AnnFace { wall: string; side: -1 | 1; face?: 'core' | 'finish' | 'axis' }
export interface StoredAnnotation { id: string; kind: 'text' | 'dimension' | 'leader'; at: [number, number]; to?: [number, number]; text?: string; a?: AnnFace; b?: AnnFace }
export function storedAnnotations(parts: Readonly<Parts>): StoredAnnotation[] {
  try { return planParts(parts).annotations.annotations as StoredAnnotation[]; } catch { return []; }
}

/** Stored room separators (rooms.yaml separators): lines that divide a room without a wall. */
export function storedSeparators(parts: Readonly<Parts>): { id: string; a: [number, number]; b: [number, number] }[] {
  try { return planParts(parts).rooms.separators; } catch { return []; }
}

/** Stored driving dimensions (walls.yaml dimensions). */
export function storedDimensions(parts: Readonly<Parts>): WallsPart2['dimensions'] {
  try { return planParts(parts).walls.dimensions; } catch { return []; }
}
