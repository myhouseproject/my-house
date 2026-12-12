// Roofs (E11-F02-S06): gable / hip / mono / flat generated from the outer wall footprint (outer finish faces of the
// storey the roof sits on) + overhang, rebuilt whenever the walls move (the footprint is derived, never stored).
// Planes pass through the wall plate (outer wall face at the top of the walls); eaves drop by overhang·tan(pitch).
// Slope area = Σ plan area / cos(pitch) – exact for any footprint because every plane has the same pitch.
import type { KProblem, KRoof, Loop, PlanSolution, SolvedRoof } from '../api';
import { cell, problem, weakestStatus } from './cells';
import { area, bbox, ccw, clipConvex, clipHalfPlane, filledOutline, isConvex, offset, perimeter, q, rect, round, simplify } from './geom';
import { storeyOutline } from './slab';

export type P3 = [number, number, number];
/** A roof plane with its equation z = a·x + b·y + c (mm, project coordinates) and plan outline. */
export interface RoofPlane { outline3d: P3[]; plan: Loop; eq: [number, number, number] }
/** SolvedRoof plus what the scene and the semantic model need (extra fields, JSON-safe). */
export interface SolvedRoofEx extends SolvedRoof {
  planes: RoofPlane[];
  kind: KRoof['kind'];
  gables: P3[][];                  // gable end infill triangles (scene; not part of the slope area)
  wallPlate: Loop;                 // footprint at the wall faces (before overhang)
  base: number;                    // wall-plate height (mm above ±0)
  eave: number;                    // eave height at the overhang edge
  level: string;
  /** Flat roof (rebuild bug 7): build-up from the wall plate to the finished roof (the plane), and the parapet – a ring
   *  from the outer face of the walls inwards by the outer wall thickness, up to `top`. */
  buildup?: number;
  parapet?: { outer: Loop; inner: Loop; top: number; thickness: number };
}

/** Default build-up of a flat roof without one set: slab-top membrane, insulation laid to falls, waterproofing. */
export const FLAT_BUILDUP = 300;

const lift = (plan: Loop, eq: [number, number, number]): P3[] => plan.map(([x, y]) => [q(x), q(y), q(eq[0] * x + eq[1] * y + eq[2])]);

/** `opts.base`: wall-plate height when the roof sits higher than the wall tops (on the ceiling slab of the storey). */
export function solveRoof(roof: KRoof, plan: PlanSolution, opts: { base?: number } = {}): { roof: SolvedRoofEx; problems: KProblem[] } {
  const problems: KProblem[] = [];
  const statuses = [roof.pitchDeg.status, roof.overhang.status, plan.level.elevation.status, plan.level.wallTop.status];
  let W: Loop;
  if (roof.footprint && roof.footprint.length >= 3) W = ccw(simplify(roof.footprint));
  else {
    const r = storeyOutline(plan, 'outer-finish');
    W = r.loop; problems.push(...r.problems.map(p => ({ ...p, elements: [roof.id, ...p.elements] })));
    statuses.push(...plan.walls.map(w => w.status));
  }
  const kind = roof.kind;
  const pitch = kind === 'flat' ? 0 : roof.pitchDeg.value;
  if (kind !== 'flat' && !(pitch > 0 && pitch < 75)) problems.push(problem('roof-pitch', 'error', `Roof ${roof.id}: pitch ${pitch}° outside 0–75°`, `Dach ${roof.id}: kąt ${pitch}° poza zakresem 0–75°`, [roof.id]));
  const p = Math.min(Math.max(pitch, 0), 75), t = Math.tan((p * Math.PI) / 180), o = Math.max(0, roof.overhang.value);
  const base = q(Math.max(plan.level.elevation.v + plan.level.wallTop.v, opts.base ?? -Infinity));
  // a flat roof sits on its build-up; with a parapet it stops at the parapet's inner face (no overhang)
  const buildup = kind === 'flat' ? Math.max(0, roof.buildup ?? FLAT_BUILDUP) : 0;
  const parH = kind === 'flat' ? Math.max(0, roof.parapet ?? 0) : 0;
  const outerWalls = plan.walls.filter(w => w.kind === 'exterior').map(w => w.thickness.v).sort((x, y) => x - y);
  const thk = outerWalls.length ? outerWalls[Math.floor(outerWalls.length / 2)] : 250;
  // outer walls drawn higher than the finished roof already are its parapet: the roof stops at their inner face too
  const wallsUp = kind === 'flat' && !roof.footprint && plan.walls.some(w => w.kind === 'exterior' && plan.level.elevation.v + w.top.v > base + buildup + 1);
  let inner = (parH > 0 || wallsUp) && W.length >= 3 ? offset(W, -thk) : [];
  // an inset folds over itself where the outline is narrower than two parapets (a bay, a small footprint): an edge of
  // the inset then runs against its outer edge – no parapet then, and a problem says why
  const Wn = ccw(simplify(W));
  let folded = inner.length !== Wn.length || inner.some((a, i) => {
    const b = inner[(i + 1) % inner.length], c = Wn[i], d = Wn[(i + 1) % Wn.length];
    return (b[0] - a[0]) * (d[0] - c[0]) + (b[1] - a[1]) * (d[1] - c[1]) <= 0;
  });
  // round 8: a stepped outline with 58 cm walls (Porotherm 30 + EPS 26) folded the inset at every short step, so the
  // parapet vanished. The inner face of the outer walls is known from the plan itself: the rooms and the inner walls
  // fill exactly the inside of the outer walls – their outline is the parapet's inner edge.
  if (folded && inner.length && !roof.footprint) {
    // accepted only as a ring as wide as the outer walls (a room past the walls, a missing room or an outer wall of
    // another kind gives no parapet, as before)
    const fill = filledOutline([...plan.rooms.map(r => r.polygon), ...plan.walls.filter(w => w.kind != 'exterior').map(w => w.outline)]).loops[0];
    if (fill && Math.abs((area(Wn) - area(fill)) / perimeter(Wn) / thk - 1) < 0.2) inner = fill, folded = false;
  }
  if (parH > 0 && inner.length && folded) problems.push(problem('roof-parapet', 'warning', `Roof ${roof.id}: the outline is too narrow in places for a ${Math.round(thk)} mm parapet – drawn without it`, `Dach ${roof.id}: obrys miejscami za wąski na attykę ${Math.round(thk)} mm – narysowano bez niej`, [roof.id]));
  const insetOk = !folded && inner.length >= 3 && area(inner) > 1;
  const parapet = insetOk && parH > 0 ? { outer: W, inner, top: q(base + buildup + parH), thickness: thk } : undefined;
  const F = insetOk ? inner : W.length >= 3 ? offset(W, o) : [];
  const planes: RoofPlane[] = [], gables: P3[][] = [];
  const status = weakestStatus(statuses);
  if (F.length >= 3) {
    const [x0, y0, x1, y1] = bbox(W);
    const axis = roof.ridgeAxis ?? (x1 - x0 >= y1 - y0 ? 'x' : 'y');
    const push = (pl: Loop, eq: [number, number, number]) => { const s = simplify(pl); if (s.length >= 3 && area(s) > 1) planes.push({ plan: s.map(([x, y]) => [q(x), q(y)]), eq, outline3d: lift(s, eq) }); };
    if (kind === 'flat') push(F, [0, 0, q(base + buildup)]);
    else if (kind === 'mono') push(F, axis === 'x' ? [0, t, base - t * y0] : [t, 0, base - t * x0]);
    else if (kind === 'gable') {
      if (axis === 'x') {
        const mid = (y0 + y1) / 2;
        push(clipHalfPlane(F, 0, 1, mid), [0, t, base - t * y0]);
        push(clipHalfPlane(F, 0, -1, -mid), [0, -t, base + t * y1]);
        const top = base + t * (mid - y0);
        for (const x of [x0, x1]) gables.push([[x, y0, base], [x, y1, base], [x, mid, top]].map(v => v.map(q) as P3));
      } else {
        const mid = (x0 + x1) / 2;
        push(clipHalfPlane(F, 1, 0, mid), [t, 0, base - t * x0]);
        push(clipHalfPlane(F, -1, 0, -mid), [-t, 0, base + t * x1]);
        const top = base + t * (mid - x0);
        for (const y of [y0, y1]) gables.push([[x0, y, base], [x1, y, base], [mid, y, top]].map(v => v.map(q) as P3));
      }
      if (!isConvex(W)) problems.push(problem('roof-approx', 'info', `Roof ${roof.id}: gable over a non-rectangular footprint – one ridge over the bounding box`, `Dach ${roof.id}: dach dwuspadowy nad obrysem nieprostokątnym – jedna kalenica nad prostokątem otaczającym`, [roof.id]));
    } else {
      // hip: straight skeleton of a convex footprint = for each eave edge, the region where it is the nearest edge line.
      const exact = isConvex(F);
      const S = exact ? F : (() => { const [a, b, c, d] = bbox(F); return rect(a, b, c, d); })();
      if (!exact) problems.push(problem('roof-approx', 'info', `Roof ${roof.id}: hip over a non-convex footprint – planes of the bounding rectangle, clipped`, `Dach ${roof.id}: dach kopertowy nad obrysem wklęsłym – połacie prostokąta otaczającego, przycięte`, [roof.id]));
      const eave = base - o * t, n = S.length;
      // distance to edge i line (inside positive): d_i(p) = n_i·p + k_i
      const lines = S.map((a, i) => {
        const b = S[(i + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;                 // inward normal of a CCW polygon
        return { nx, ny, k: -(nx * a[0] + ny * a[1]) };
      });
      lines.forEach((L, i) => {
        let region: Loop = S;
        lines.forEach((M, j) => { if (j !== i && region.length) region = clipHalfPlane(region, L.nx - M.nx, L.ny - M.ny, M.k - L.k); });
        if (!region.length) return;
        const pl = exact ? region : clipConvex(F, region);
        if (pl.length) push(pl, [t * L.nx, t * L.ny, eave + t * L.k]);
      });
    }
  }
  const zs = planes.flatMap(pl => pl.outline3d.map(v => v[2]));
  const ridge = zs.length ? Math.max(...zs) : base;
  const planArea = planes.reduce((s, pl) => s + area(pl.plan), 0);
  const slope = planArea / Math.cos((p * Math.PI) / 180) / 1e6;
  return {
    roof: {
      id: roof.id, kind, level: plan.level.id, outline: insetOk ? W : F, wallPlate: W, planes, gables, base, eave: q(kind === 'flat' ? base + buildup : base - o * t),
      ...(kind === 'flat' ? { buildup } : {}), ...(parapet ? { parapet } : {}),
      pitchDeg: cell(p, roof.pitchDeg.status, [`roofs/${roof.id}/pitchDeg`]),
      ridge: cell(q(ridge), status), slopeArea_m2: cell(round(slope, 3), status), status,
    },
    problems,
  };
}
