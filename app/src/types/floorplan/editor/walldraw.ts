// Wall drawing helpers (pure, unit-tested): walls hit along a drawing direction, snapping a typed end onto a
// wall that it nearly reaches, "to the next wall", closing a chain on its start, and the default wall type
// (exterior while the outline is drawn, partition inside a closed outline).
import type { PlanSolution } from '../../../kernel/api';
import type { Pt } from '../../../sdk/ui';
import { add, cross, dist, dot, mul, sub } from '../../../sdk/ui';
import type { FaceData } from './snapsource';
import { faceLine, faceOffset, frame } from './plan';
import { regionAt } from './loops';
import type { LocationLine, WallTypePreset } from './tools/context';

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

/** B5: the face a drawn wall's end at P attaches to (so the wall follows when that wall moves): a wall whose body
 *  contains P – not near its ends (corners stay free joins) and not parallel to the drawing – on the core face of the
 *  side the new wall runs to (`dir` points from the end into the new wall). */
export function attachAt(sol: PlanSolution, P: Pt, dir: Pt, exclude: ReadonlySet<string> = new Set()): FaceData | undefined {
  let best: { f: FaceData; d: number } | undefined;
  for (const w of sol.walls) {
    const f = frame(w);
    if (exclude.has(w.id) || Math.abs(cross(f.dir, dir)) < 0.05) continue;
    const t = dot(sub(P, w.a), f.dir), o = dot(sub(P, w.a), f.n), m = w.thickness.v / 2 + 1;
    const lo = Math.min(faceOffset(w, -1, 'finish'), faceOffset(w, 1, 'finish')) - 1, hi = Math.max(faceOffset(w, -1, 'finish'), faceOffset(w, 1, 'finish')) + 1;
    if (o < lo || o > hi || t <= m || t >= f.L - m) continue;
    const d = Math.abs(o - (lo + hi) / 2);
    if (!best || d < best.d) best = { f: { wall: w.id, side: dot(f.n, dir) >= 0 ? 1 : -1, face: 'core' }, d };
  }
  return best?.f;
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

// ───────────── location line → kernel reference (architect review B4) ─────────────
// The kernel numbers wall sides by coordinate for axis walls (−1 = smaller x / y) and by direction for the others
// (+1 = normal (−dy, dx), on screen – y down – the RIGHT of the drawing direction). The tool's options are relative
// to what the owner sees: left/right of the drawing direction, or the exterior/interior face of the outline.
export type KernelReference = 'axis' | 'core:-1' | 'core:1' | 'finish:-1' | 'finish:1';
const r1 = (v: number) => Math.round(v * 10) / 10;

/** Side of the inside of a chain of points relative to the drawing direction (+1 = right on screen): the sign of the
 *  shoelace area of the closed chain (y down: positive = clockwise on screen = inside on the right). A straight or
 *  single segment has no inside yet: +1 (drawn clockwise is assumed until the chain turns). */
export function chainInside(pts: readonly Pt[], sol?: PlanSolution): 1 | -1 {
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
  if (Math.abs(a) > 1e-6 || !sol?.walls.length || pts.length < 2) return a < -1e-6 ? -1 : 1;
  // B5: a chain without a turn yet (e.g. started on an exterior corner) has its inside towards the existing building
  const c = sol.walls.reduce<Pt>((s, w) => [s[0] + (w.a[0] + w.b[0]) / 2 / sol.walls.length, s[1] + (w.a[1] + w.b[1]) / 2 / sol.walls.length], [0, 0]);
  const d = sub(pts[pts.length - 1], pts[0]), k = dot([-d[1], d[0]], sub(c, pts[0]));
  return Math.abs(k) < 1e-6 ? 1 : k > 0 ? 1 : -1;
}

/** Kernel side of a side relative to the drawing direction a→b (+1 = right on screen). Same axis rule as addWall. */
export function kernelSide(a: Pt, b: Pt, rel: 1 | -1): 1 | -1 {
  const A = [r1(a[0]), r1(a[1])], B = [r1(b[0]), r1(b[1])], d = [B[0] - A[0], B[1] - A[1]];
  const nRel = [-d[1], d[0]];
  const nK = A[1] === B[1] ? [0, 1] : A[0] === B[0] ? [1, 0] : nRel;
  return (nRel[0] * nK[0] + nRel[1] * nK[1] < 0 ? -rel : rel) as 1 | -1;
}

const symmetric = (t: Pick<WallTypePreset, 'layers'>) => t.layers.every((l, i) => { const m = t.layers[t.layers.length - 1 - i]; return m.fn === l.fn && Math.abs(m.thickness - l.thickness) < 0.05; });

/** Reference and type id for a wall a→b drawn with location `loc` in a chain whose inside is `inside` (relative
 *  side). Asymmetric types (exterior: room on the type's side −1) are mirrored ('<id>~') so the plaster faces the
 *  inside and the insulation the outside. `rel` = the reference face side relative to the drawing direction. */
export function wallPlacement(loc: LocationLine, a: Pt, b: Pt, inside: 1 | -1, type: Pick<WallTypePreset, 'id' | 'layers'>): { reference: KernelReference; type: string; rel: 0 | 1 | -1 } {
  const base = type.id.endsWith('~') ? type.id.slice(0, -1) : type.id;
  const typeId = symmetric(type) ? type.id : kernelSide(a, b, inside) === 1 ? `${base}~` : base;
  if (loc === 'axis') return { reference: 'axis', type: typeId, rel: 0 };
  const [face, s] = loc.split(':') as ['finish' | 'core', string];
  const rel: 1 | -1 = s === 'out' ? (-inside as 1 | -1) : s === 'in' ? inside : (Number(s) as 1 | -1);
  return { reference: `${face}:${kernelSide(a, b, rel)}` as KernelReference, type: typeId, rel };
}
