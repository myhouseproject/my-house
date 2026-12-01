// Wall drawing helpers (pure, unit-tested): walls hit along a drawing direction, snapping a typed end onto a
// wall that it nearly reaches, "to the next wall", closing a chain on its start, and the default wall type
// (exterior while the outline is drawn, partition inside a closed outline).
import type { PlanSolution } from '../../../kernel/api';
import type { Pt } from '../../../sdk/ui';
import { add, cross, dist, mul, sub } from '../../../sdk/ui';
import type { FaceData } from './snapsource';
import { faceLine } from './plan';
import { regionAt } from './loops';
import type { WallTypePreset } from './tools/context';

export interface WallHit { wall: string; side: -1 | 1; tNear: number; tFar: number; thickness: number }

/** Parameter t of the ray from + t·dir crossing segment ab (b-a extended by `ext` at both ends), or null. */
function rayCross(from: Pt, dir: Pt, a: Pt, b: Pt, ext: number): number | null {
  const L = dist(a, b);
  if (L < 1e-9) return null;
  const e = sub(b, a), den = cross(dir, e);
  if (Math.abs(den) < 1e-9) return null;
  const w = sub(a, from), t = cross(w, e) / den, u = cross(w, dir) / den;
  const x = ext / L;
  return u >= -x && u <= 1 + x ? t : null;
}

/** Walls crossed by the ray from `from` along the unit `dir`, nearest first. Walls containing `from` are skipped. */
export function wallHits(sol: PlanSolution, from: Pt, dir: Pt, exclude: ReadonlySet<string> = new Set()): WallHit[] {
  const out: WallHit[] = [];
  for (const w of sol.walls) {
    if (exclude.has(w.id)) continue;
    const ext = w.thickness.v / 2 + 1;
    const ts = ([-1, 1] as const).map(side => { const [a, b] = faceLine(w, side); return { side, t: rayCross(from, dir, a, b, ext) }; });
    if (ts[0].t === null || ts[1].t === null) continue;
    const [n, f] = ts[0].t <= ts[1].t ? [ts[0], ts[1]] : [ts[1], ts[0]];
    if (n.t! <= 1) continue;                     // behind, or the start lies in this wall
    out.push({ wall: w.id, side: n.side, tNear: n.t!, tFar: f.t!, thickness: w.thickness.v });
  }
  return out.sort((a, b) => a.tNear - b.tNear);
}

export interface EndSnap { t: number; at: Pt; snap: FaceData; wall: string }
const snapOf = (from: Pt, dir: Pt, h: WallHit): EndSnap => ({ t: h.tNear, at: add(from, mul(dir, h.tNear)), snap: { wall: h.wall, side: h.side, face: 'core' }, wall: h.wall });

/** Tolerance of the typed-end snap: 300 mm, or the target wall's thickness + 100 mm when that is more. */
export const endSnapTol = (thickness: number) => Math.max(300, thickness + 100);

/** A typed length that ends near (≤ tolerance before, inside, or just past) a wall crossed along the direction
 *  snaps onto that wall's near core face (the end attaches – snapB). null = keep the typed length. */
export function snapTypedEnd(sol: PlanSolution, from: Pt, dir: Pt, len: number, exclude?: ReadonlySet<string>): EndSnap | null {
  let best: { h: WallHit; d: number } | null = null;
  for (const h of wallHits(sol, from, dir, exclude)) {
    const d = len < h.tNear ? h.tNear - len : len > h.tFar ? len - h.tFar : 0;
    if (d > endSnapTol(h.thickness)) continue;
    if (!best || d < best.d) best = { h, d };
  }
  return best ? snapOf(from, dir, best.h) : null;
}

/** "Do ściany": the nearest wall crossed along the direction. */
export function toNextWall(sol: PlanSolution, from: Pt, dir: Pt, exclude?: ReadonlySet<string>): EndSnap | null {
  const h = wallHits(sol, from, dir, exclude)[0];
  return h ? snapOf(from, dir, h) : null;
}

/** Does a new chain point close the polyline on its start? (needs ≥ 2 drawn walls) */
export function closesChain(chain: readonly Pt[], p: Pt, tol: number): boolean {
  return chain.length >= 3 && dist(p, chain[0]) <= Math.max(tol, 1);
}

/** A closed outline exists: a room, or a closed area without a room. */
export const hasClosedOutline = (sol: PlanSolution) => sol.rooms.some(r => r.polygon.length >= 3) || sol.problems.some(p => p.code === 'face-no-seed' || p.code === 'room-two-seeds');

/** Default wall type: an exterior type in an empty plan and while the outline is open; a partition once a closed
 *  outline exists (or when the start point lies inside a closed area). Exterior when the start is outside. */
export function defaultWallType(types: readonly WallTypePreset[], sol: PlanSolution, start?: Pt): WallTypePreset | undefined {
  const ext = types.find(t => t.kind === 'exterior'), part = types.find(t => t.kind === 'partition');
  if (!sol.walls.length) return ext ?? types[0];
  if (start) {
    const r = regionAt(sol, start);
    if (r) return (r.closed ? part : ext) ?? types[0];
  }
  return (hasClosedOutline(sol) ? part : ext) ?? types[0];
}
