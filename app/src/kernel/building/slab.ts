// Slabs (E11-F02-S05): boundary bound to the outer core / finish faces of a storey's walls, or an explicit loop;
// holes for stair voids and chimneys. Top of the structural slab = level FFL (floor build-ups come in R2).
import type { KProblem, KSlab, Loop, PlanSolution, SolvedSlab } from '../api';
import { cell, problem, weakestStatus } from './cells';
import { area, areaInside, bbox, ccw, filledOutline, offset, q, round, simplify } from './geom';
import type { Pt, SolvedWall } from '../api';

export type Follow = 'outer-core' | 'outer-finish';

/** Thickness of the layers between a wall's face lying on the outline edge a→b and its core (0 if no core). */
function outsideCore(w: SolvedWall, a: Pt, b: Pt): number | undefined {
  const [x0, y0, x1, y1] = bbox(w.outline);
  const horizontal = Math.abs(a[1] - b[1]) < 0.05, vertical = Math.abs(a[0] - b[0]) < 0.05;
  if (!horizontal && !vertical) return undefined;
  const lo = horizontal ? Math.min(a[0], b[0]) : Math.min(a[1], b[1]), hi = horizontal ? Math.max(a[0], b[0]) : Math.max(a[1], b[1]);
  const s0 = horizontal ? x0 : y0, s1 = horizontal ? x1 : y1;
  if (Math.min(hi, s1) - Math.max(lo, s0) < 1) return undefined;
  const line = horizontal ? a[1] : a[0], f0 = horizontal ? y0 : x0, f1 = horizontal ? y1 : x1;
  const side = Math.abs(line - f0) < 0.5 ? 'lo' : Math.abs(line - f1) < 0.5 ? 'hi' : null;
  if (!side) return undefined;
  const cores = w.layers.filter(l => l.fn === 'core' && l.outline.length >= 3).map(l => bbox(l.outline));
  if (!cores.length) return 0;
  const c0 = Math.min(...cores.map(c => (horizontal ? c[1] : c[0]))), c1 = Math.max(...cores.map(c => (horizontal ? c[3] : c[2])));
  return side === 'lo' ? c0 - f0 : f1 - c1;
}

/** Outer boundary of a storey: the filled union of its wall footprints (outer finish faces); for 'outer-core' each
 *  edge is moved in by the non-core layers of the wall whose face it is (render, insulation …). */
export function storeyOutline(plan: PlanSolution, follow: Follow): { loop: Loop; problems: KProblem[]; walls: string[] } {
  const problems: KProblem[] = [];
  const polys: Loop[] = [...plan.walls.map(w => w.outline), ...plan.frozen.map(f => f.footprint)];
  const { loops, orthogonal } = filledOutline(polys);
  if (!loops.length) return { loop: [], problems: [problem('slab-no-walls', 'warning', `Level ${plan.level.id}: no walls to bind the outline to`, `Kondygnacja ${plan.level.id}: brak ścian, do których można przypiąć obrys`, [plan.level.id])], walls: [] };
  if (!orthogonal) problems.push(problem('outline-approx', 'info', `Level ${plan.level.id}: outline of non-orthogonal walls is approximated`, `Kondygnacja ${plan.level.id}: obrys ścian ukośnych jest przybliżony`, [plan.level.id]));
  if (loops.length > 1) problems.push(problem('outline-parts', 'warning', `Level ${plan.level.id}: walls form ${loops.length} separate outlines; the largest is used`, `Kondygnacja ${plan.level.id}: ściany tworzą ${loops.length} osobne obrysy; użyto największego`, [plan.level.id]));
  let loop = loops[0];
  const used = new Set<string>();
  if (follow === 'outer-core') loop = offset(loop, ([a, b]) => {
    let best: number | undefined;
    for (const w of plan.walls) { const d = outsideCore(w, a, b); if (d !== undefined && (best === undefined || d > best)) { best = d; used.add(w.id); } }
    return -(best ?? 0);
  });
  else for (const w of plan.walls) if (loop.some((a, i) => outsideCore(w, a, loop[(i + 1) % loop.length]) !== undefined)) used.add(w.id);
  return { loop, problems, walls: [...used].sort() };
}

/** SolvedSlab plus the ceiling-slab extras (JSON-safe): `over` = the slab above the storey (strop nad kondygnacją, under the
 *  roof); `rim` = the storey's outer-finish outline closing the façade where the slab rises above the wall tops (from `rimFrom`). */
export interface SolvedSlabEx extends SolvedSlab { over?: boolean; rim?: Loop; rimFrom?: number }

export function solveSlab(slab: KSlab, plan: PlanSolution, extraHoles: Loop[] = [], opts: { top?: number } = {}): { slab: SolvedSlabEx; problems: KProblem[] } {
  const problems: KProblem[] = [];
  let outline: Loop, from: string[] = [];
  const statuses = [slab.thickness.status];
  if ('loop' in slab.boundary) outline = ccw(simplify(slab.boundary.loop));
  else {
    const r = storeyOutline(plan, slab.boundary.follow);
    outline = r.loop; problems.push(...r.problems.map(p => ({ ...p, elements: [slab.id, ...p.elements] })));
    from = r.walls.map(w => `walls/${w}`);
    statuses.push(...plan.walls.map(w => w.status));
  }
  const holes = [...(slab.holes ?? []), ...extraHoles].map(h => ccw(simplify(h))).filter(h => h.length >= 3);
  const gross = area(outline);
  let holeArea = 0;
  holes.forEach((h, i) => {
    const a = areaInside(h, outline);
    if (a < area(h) - 1) problems.push(problem('slab-hole-outside', 'warning', `Slab ${slab.id}: hole ${i + 1} reaches outside the slab`, `Strop ${slab.id}: otwór ${i + 1} wychodzi poza strop`, [slab.id]));
    holeArea += a;
  });
  const t = slab.thickness.value;
  if (!(t > 0)) problems.push(problem('slab-thickness', 'error', `Slab ${slab.id}: thickness must be positive`, `Strop ${slab.id}: grubość musi być dodatnia`, [slab.id]));
  if (outline.length < 3) problems.push(problem('slab-empty', 'error', `Slab ${slab.id}: empty outline`, `Strop ${slab.id}: pusty obrys`, [slab.id]));
  const status = weakestStatus(statuses);
  const net = Math.max(0, gross - holeArea) / 1e6;
  return {
    slab: {
      id: slab.id, outline, holes,
      thickness: cell(q(t), slab.thickness.status, [`slabs/${slab.id}/thickness`]),
      top: opts.top !== undefined ? cell(q(opts.top), weakestStatus([plan.level.elevation.status, plan.level.ceiling.status, slab.thickness.status])) : cell(plan.level.elevation.v, plan.level.elevation.status),
      area_m2: cell(round(net, 3), status, from), volume_m3: cell(round((net * Math.max(0, t)) / 1000, 3), status),
      status,
    },
    problems,
  };
}

/** The slab above a storey (strop nad kondygnacją): underside at the rooms' ceiling height (FFL + ceiling), top one slab
 *  thickness higher. Where it rises above the wall tops the façade is closed by a rim on the outer-finish outline. */
export function solveCeilingSlab(slab: KSlab, plan: PlanSolution): { slab: SolvedSlabEx; problems: KProblem[] } {
  const e = plan.level.elevation.v, top = e + plan.level.ceiling.v + slab.thickness.value, wallTop = e + plan.level.wallTop.v;
  const r = solveSlab(slab, plan, [], { top });
  r.slab.over = true;
  if (top > wallTop + 0.5 && plan.walls.length) {
    const rim = storeyOutline(plan, 'outer-finish').loop;
    if (rim.length >= 3) { r.slab.rim = rim; r.slab.rimFrom = q(wallTop); }
  }
  return r;
}
