// Stairs on the floor plan (Building item 4): the plan reads the stairs the building model publishes
// (Geometry.Building@^1.3: tread outlines bottom → top with their tops, landings, walking line, riser height) and draws them the
// Polish way. On the storey the stair starts from: the treads below the cut plane (1.00 m above the floor) solid,
// a break line across the first tread above it, the rest dashed. On the storey it arrives at: all treads solid
// (seen from above). Both carry the walking line with a dot at the bottom and an arrow at the top (up the stair).
// Editing stays in the model. Read tolerantly from the 'building' input; no geometry output of the plan depends on it.
import type { ResolvedInputs } from '../../sdk';

type P = [number, number];
export const STAIR_CUT_MM = 1000;

export interface StairPlan {
  urn: string;
  /** solid outlines (treads / landings below the cut, or the whole stair on the upper storey) */
  solid: P[][];
  /** dashed outlines above the cut plane */
  hidden: P[][];
  /** break line across the stair at the cut plane */
  cut?: [P, P];
  /** walking line bottom → top */
  walk: P[];
  /** 'up' on the storey it starts from, 'down' on the storey it arrives at */
  dir: 'up' | 'down';
}

const pt = (v: unknown): v is P => Array.isArray(v) && v.length >= 2 && typeof v[0] === 'number' && typeof v[1] === 'number' && Number.isFinite(v[0]) && Number.isFinite(v[1]);
const poly = (v: unknown): v is P[] => Array.isArray(v) && v.length >= 3 && v.every(pt);
const centroid = (p: P[]): P => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
const d2 = (a: P, b: P) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

interface InStair { urn?: unknown; from?: unknown; to?: unknown; outline?: unknown; risers?: unknown; treads?: unknown; treadTops_mm?: unknown; landings?: unknown; walk?: unknown; riser_mm?: unknown }

/** The stairs of one storey, ready to draw. A stair without treads (an older producer) draws its outline only. */
export function stairPlans(building: unknown, level: string): StairPlan[] {
  const stairs = (building as { stairs?: unknown })?.stairs;
  if (!Array.isArray(stairs)) return [];
  const out: StairPlan[] = [];
  for (const s of stairs as InStair[]) {
    const up = s.from === level, down = !up && s.to === level;
    if ((!up && !down) || typeof s.urn !== 'string') continue;
    const treads = Array.isArray(s.treads) ? s.treads.filter(poly) : [];
    const landings = Array.isArray(s.landings) ? s.landings.filter(poly) : [];
    const walk = Array.isArray(s.walk) ? s.walk.filter(pt) : [];
    if (!treads.length) { if (poly(s.outline)) out.push({ urn: s.urn, solid: [s.outline], hidden: [], walk, dir: up ? 'up' : 'down' }); continue; }
    if (down) { out.push({ urn: s.urn, solid: [...treads, ...landings], hidden: [], walk, dir: 'down' }); continue; }
    // the number of treads whose top lies below the cut plane: from the published tread tops (a landing adds a riser),
    // else counted from the riser (tread i at (i + 1) risers – exact for straight stairs)
    const tops = Array.isArray(s.treadTops_mm) && s.treadTops_mm.length === treads.length && s.treadTops_mm.every(z => typeof z === 'number') ? s.treadTops_mm as number[] : null;
    const riser = typeof s.riser_mm === 'number' && s.riser_mm > 0 ? s.riser_mm : 175;
    const k = tops ? tops.filter(z => z <= STAIR_CUT_MM).length : Math.min(treads.length, Math.floor(STAIR_CUT_MM / riser));
    const solid = treads.slice(0, k), hidden = treads.slice(k + 1);
    // a landing goes with its nearest tread
    for (const l of landings) {
      const c = centroid(l);
      let best = 0;
      treads.forEach((t, i) => { if (d2(centroid(t), c) < d2(centroid(treads[best]), c)) best = i; });
      (best < k ? solid : hidden).push(l);
    }
    const at = treads[k];
    let cut: [P, P] | undefined;
    if (at) { solid.push(at); cut = [at[0], at[2]]; }
    out.push({ urn: s.urn, solid, hidden, ...(cut ? { cut } : {}), walk, dir: 'up' });
  }
  return out;
}

export const stairsOf = (inputs: ResolvedInputs | undefined, level: string) => stairPlans(inputs?.building?.[0]?.payload, level);

/** Arrow head at the end of a polyline (two short strokes), size in model mm. */
export function arrowHead(walk: P[], size: number): [P, P, P] | null {
  if (walk.length < 2) return null;
  const b = walk[walk.length - 1], a = walk[walk.length - 2], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (L < 1e-6) return null;
  const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, w = size * 0.45;
  return [[b[0] - ux * size + uy * w, b[1] - uy * size - ux * w], b, [b[0] - ux * size - uy * w, b[1] - uy * size + ux * w]];
}
