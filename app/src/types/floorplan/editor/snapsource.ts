// Snap sources of a plan: wall corners and reference-line ends (endpoint), face and axis midpoints, wall faces
// (on-face core with a FaceRef so new walls attach), reference lines, room corners, opening edges, and the
// underlay vectors in Trace mode. Scoped to the visible level.
import type { PlanSolution } from '../../../kernel/api';
import type { Pt, SnapPoint, SnapSeg, SnapSources } from '../../../sdk/ui';
import { mid } from '../../../sdk/ui';
import { faceLine } from './plan';

export interface FaceData { wall: string; side: -1 | 1; face: 'core' | 'finish' | 'axis' }

export function planSnapSources(sol: PlanSolution, extra: { underlay?: Pt[][] } = {}): SnapSources<FaceData> {
  const points: SnapPoint[] = [], segments: SnapSeg<FaceData>[] = [];
  for (const w of sol.walls) {
    for (const p of w.outline) points.push({ p, kind: 'endpoint', ref: w.id });
    points.push({ p: w.a, kind: 'endpoint', ref: w.id }, { p: w.b, kind: 'endpoint', ref: w.id }, { p: mid(w.a, w.b), kind: 'midpoint', ref: w.id });
    segments.push({ a: w.a, b: w.b, kind: 'axis', ref: w.id, data: { wall: w.id, side: 1, face: 'axis' } });
    for (const side of [-1, 1] as const) {
      const [a, b] = faceLine(w, side);
      segments.push({ a, b, kind: 'face', ref: w.id, data: { wall: w.id, side, face: 'core' } });
      points.push({ p: mid(a, b), kind: 'midpoint', ref: w.id });
    }
  }
  for (const r of sol.rooms) for (const c of r.corners) points.push({ p: c.at, kind: 'endpoint', ref: r.id });
  for (const o of sol.openings) for (let i = 0; i < o.gap.length; i++) points.push({ p: o.gap[i], kind: 'endpoint', ref: o.id });
  for (const f of sol.frozen) f.footprint.forEach((p, i, a) => { points.push({ p, kind: 'endpoint', ref: f.id }); segments.push({ a: p, b: a[(i + 1) % a.length], kind: 'edge', ref: f.id }); });
  for (const line of extra.underlay ?? []) appendUnderlay(line, points, segments);
  return { points, segments };
}

function appendUnderlay<R>(line: Pt[], points: SnapPoint[], segments: SnapSeg<R>[]) {
  for (let i = 0; i + 1 < line.length; i++) segments.push({ a: line[i], b: line[i + 1], kind: 'underlay' });
  for (const p of line) points.push({ p, kind: 'endpoint', ref: 'underlay' });
}
/** The underlay's vector line layer as its own snap sources (acceptance-5 minor 12 / review): segments (the engine
 *  finds their intersections) and BOTH ends of every line as endpoints tagged ref 'underlay' (they follow the
 *  "underlay" snap toggle). Indexed once per underlay (Editor: a SnapEngine layer memoised on the lines). */
export function underlaySnapSources(lines: Pt[][]): SnapSources<FaceData> {
  const points: SnapPoint[] = [], segments: SnapSeg<FaceData>[] = [];
  for (const line of lines) appendUnderlay(line, points, segments);
  return { points, segments };
}
