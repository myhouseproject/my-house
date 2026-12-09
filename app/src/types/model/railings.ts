// Railings (E11-F02-S01). Two sources, one geometry:
//   • a stair's own railing – derived, on the open sides of each flight (a side running along a wall needs none),
//     900 mm above the nosing line (WT §298 – single-family house stairs; verify); the stair's `railing` setting can
//     force both sides, one side or none;
//   • a drawn railing – a fact: a path on a level (gallery, landing, balcony, terrace edge), its height (1100 mm by
//     default, WT §298 ust. 1 – verify) and infill (bars, glass or a solid panel).
// A run is a polyline whose base may rise (stairs) with a constant height above it.
import type { SolvedStairEx } from '../../kernel/building/stair';
import type { ModelRailing, ModelStair, P2 } from './model';

export const STAIR_RAIL_MM = 900;
export const RAIL_MM = 1100;
/** Largest clear gap between bars (WT §298: 0.12 m – verify); bars are placed 110 mm apart, centre to centre. */
export const BAR_PITCH_MM = 110;
export type Infill = ModelRailing['infill'];

export interface RailRun { id: string; points: { p: P2; z: number }[]; height: number; infill: Infill }

const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]];
const add = (a: P2, b: P2, k = 1): P2 => [a[0] + b[0] * k, a[1] + b[1] * k];
const unit = (a: P2): P2 => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; };
const centroid = (o: readonly (readonly number[])[]): P2 => [o.reduce((s, p) => s + p[0], 0) / o.length, o.reduce((s, p) => s + p[1], 0) / o.length];
function inside(p: P2, poly: readonly (readonly number[])[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Sides of each flight, walking up: `left` is on the left of the walking direction (plan y down). */
export function stairRailRuns(s: SolvedStairEx, mode: ModelStair['railing'], walls: readonly { outline: readonly (readonly number[])[] }[]): RailRun[] {
  if (mode === 'none' || !s.treads?.length) return [];
  const runs: RailRun[] = [], h = s.riser.v;
  let k = 0;
  (s.flights ?? [s.treads.length]).forEach((n, f) => {
    const treads = s.treads.slice(k, k + n); k += n;
    if (treads.length < 2) return;
    const c0 = centroid(treads[0].outline), c1 = centroid(treads[treads.length - 1].outline);
    const u = unit(sub(c1, c0)), going = Math.hypot(...sub(c1, c0)) / (treads.length - 1);
    const left: P2 = [u[1], -u[0]];
    for (const [side, sgn] of [['L', 1], ['R', -1]] as const) {
      const off = (s.width / 2) * sgn;
      const a = add(add(c0, u, -going / 2), left, off), b = add(add(c1, u, going / 2), left, off);
      if (mode === 'left' && side === 'R' || mode === 'right' && side === 'L') continue;
      if (!mode || mode === 'auto') {
        // a side is closed when a wall runs along it: most sample stations have a wall just outside the edge (a thin
        // partition included – several depths are tried)
        const hits = [0.1, 0.3, 0.5, 0.7, 0.9].filter(t => [30, 70, 150].some(d => { const q = add(add(a, sub(b, a), t), left, sgn * d); return walls.some(w => w.outline.length >= 3 && inside(q, w.outline)); })).length;
        if (hits >= 3) continue;
      }
      // the nosing line: the front edge of the first tread at its top, the back edge of the last at the floor above it
      runs.push({ id: `rail-${side}${f + 1}`, points: [{ p: a, z: treads[0].z }, { p: b, z: treads[treads.length - 1].z + h }], height: STAIR_RAIL_MM, infill: 'bars' });
    }
  });
  return runs;
}

export function drawnRailRun(r: ModelRailing, elevation: number): RailRun {
  return { id: r.id, points: r.path.map(p => ({ p: [p[0], p[1]] as P2, z: elevation })), height: r.height_mm, infill: r.infill };
}

/** Plan length of a run (mm). */
export const runLength = (r: Pick<RailRun, 'points'>) => r.points.slice(1).reduce((s, q, i) => s + Math.hypot(...sub(q.p, r.points[i].p)), 0);
