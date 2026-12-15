// Joins survive typed edits (architect review B4): after a wall moves ("Położenie osi", moveWall) or one of its ends
// slides along its own line (typed length, end handle along the wall), the walls joined to it stay joined:
//   L corner  – the neighbour keeps its own line and is extended/trimmed to the moved wall's new line; when the moved
//               end slides along the wall, the neighbour is translated (it keeps its direction) so the corner stays;
//   T joint   – stems whose end lay on the moved wall's reference line follow it along their own lines; a stem whose
//               end slides moves its host with it (attach ends follow the host by themselves).
// A wall never drags a stronger wall (exterior 30 > structural/column 20 > partition 10): that end detaches instead.
// Everything happens inside the command that made the edit, so it is one undo step.
import type { ApplyContext, Parts } from '../../sdk';
import { r1 } from '../../sdk';
import { wallFrames } from '../../kernel';
import type { Edit } from './edit';
import { newP, setP } from './edit';
import { buildModel } from './plan-model';
import type { Wall2 } from './model';

export type V = [number, number];
export interface Fr { a: V; b: V; d: V; len: number; ok: boolean }
type EndKey = 'start' | 'end';

export const KIND_RANK: Record<Wall2['kind'], number> = { exterior: 30, structural: 20, column: 20, partition: 10 };
export const framesOf = (parts: Readonly<Parts>, settings: Record<string, unknown> = {}): Map<string, Fr> => wallFrames(buildModel(parts, settings).model) as Map<string, Fr>;

const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1];
const cross = (a: V, b: V) => a[0] * b[1] - a[1] * b[0];
export const near = (a: V, b: V, tol = 1) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;
function distToSeg(p: V, a: V, b: V): number {
  const ab = sub(b, a), L2 = dot(ab, ab);
  const t = L2 > 0 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / L2)) : 0;
  return Math.hypot(p[0] - a[0] - ab[0] * t, p[1] - a[1] - ab[1] * t);
}
export function intersect(p: V, d: V, q: V, e: V): V | null {
  const den = cross(d, e);
  if (Math.abs(den) < 1e-9) return null;
  const t = cross(sub(q, p), e) / den;
  return [p[0] + d[0] * t, p[1] + d[1] * t];
}
/** Kernel normal of a wall (side +1): +y for X walls, +x for Y walls, (−dy, dx) for the others (kernel walls.ts). */
export const kernelNormal = (w: Pick<Wall2, 'axis'>, d: V): V => (w.axis === 'x' ? [0, 1] : w.axis === 'y' ? [1, 0] : [-d[1], d[0]]);
const collinear = (f: Fr, g: Fr) => Math.abs(cross(f.d, g.d)) < 1e-6;
const endPt = (f: Fr, k: EndKey): V => (k === 'start' ? f.a : f.b);

export interface JoinedEnd { wall: Wall2; end: EndKey; at: V; kind: 'L' | 'T' | 'C'; corner?: EndKey }

/** Ends of other walls joined to wall `id` (old frames): at its start/end (L corner, C = collinear continuation) or
 *  on its reference segment (T). Attach ends are skipped – they follow their host by themselves. */
export function joinedEnds(e: Edit, fr: Map<string, Fr>, id: string, skip: ReadonlySet<string>): JoinedEnd[] {
  const f = fr.get(id);
  if (!f?.ok) return [];
  const out: JoinedEnd[] = [];
  for (const x of e.pp.walls.walls) {
    if (x.id === id || skip.has(x.id)) continue;
    const g = fr.get(x.id);
    if (!g?.ok) continue;
    for (const k of ['start', 'end'] as const) {
      if ('attach' in x[k]) continue;
      const at = endPt(g, k);
      const corner: EndKey | undefined = near(at, f.a) ? 'start' : near(at, f.b) ? 'end' : undefined;
      if (corner) out.push({ wall: x, end: k, at, kind: collinear(f, g) ? 'C' : 'L', corner });
      else if (!collinear(f, g) && distToSeg(at, f.a, f.b) <= 2) out.push({ wall: x, end: k, at, kind: 'T' });
    }
  }
  return out;
}

/** The wall whose reference segment (not its ends) contains point `p` – an auto-detected T host of an end at `p`. */
export function hostAt(e: Edit, fr: Map<string, Fr>, p: V, of: string): Wall2 | undefined {
  const f = fr.get(of);
  return e.pp.walls.walls.find(x => {
    const g = fr.get(x.id);
    return x.id !== of && g?.ok && f && !collinear(f, g) && distToSeg(p, g.a, g.b) <= 2 && !near(p, g.a, 2) && !near(p, g.b, 2);
  });
}

/** Write a wall end as point P (its own line is assumed to pass through P). Attach ends are left alone. */
export function setEndPoint(e: Edit, w: Wall2, k: EndKey, P: V, ctx: ApplyContext): boolean {
  const cur = w[k];
  if ('attach' in cur) return false;
  if ('node' in cur) {
    const n = e.pp.walls.nodes.find(x => x.id === cur.node);
    if (!n || near([n.at[0].value, n.at[1].value], P, 0.05)) return false;
    n.at = [setP(n.at[0], r1(P[0]), ctx), setP(n.at[1], r1(P[1]), ctx)];
  } else if ('pt' in cur) {
    if (near([cur.pt[0].value, cur.pt[1].value], P, 0.05)) return false;
    w[k] = { pt: [setP(cur.pt[0], r1(P[0]), ctx), setP(cur.pt[1], r1(P[1]), ctx)] };
  } else if (w.axis) {
    const v = r1(w.axis === 'x' ? P[0] : P[1]);
    if (Math.abs(cur.at.value - v) < 0.05) return false;
    w[k] = { at: setP(cur.at, v, ctx) };
  } else {
    w[k] = { pt: [newP(r1(P[0]), ctx), newP(r1(P[1]), ctx)] };
  }
  e.touch('walls');
  return true;
}

/** After the walls in `moved` changed position: every end joined to them (old frames `before`) is extended or
 *  trimmed along its own line to the moved wall's new reference line; L corners also set the moved wall's end to
 *  the corner (non-perpendicular corners). `skip`: walls that must not be changed. */
export function followMoved(e: Edit, before: Map<string, Fr>, moved: ReadonlySet<string>, skip: ReadonlySet<string> = new Set(), skipSeparators: ReadonlySet<string> = new Set()): void {
  const after = framesOf(e.touch('walls').done(), e.ctx.component.settings);
  const fixed = new Set([...moved, ...skip]);
  for (const id of moved) {
    const f1 = after.get(id), m = e.pp.walls.walls.find(w => w.id === id);
    if (!f1?.ok || !m) continue;
    for (const j of joinedEnds(e, before, id, fixed)) {
      const g = before.get(j.wall.id)!;
      if (j.kind === 'C') { if (j.corner) setEndPoint(e, j.wall, j.end, endPt(f1, j.corner), e.ctx); continue; }
      const P = intersect(g.a, g.d, f1.a, f1.d);
      if (!P) continue;
      setEndPoint(e, j.wall, j.end, P, e.ctx);
      if (j.kind === 'L' && j.corner && !near(endPt(f1, j.corner), P, 0.05)) setEndPoint(e, m, j.corner, P, e.ctx);
    }
  }
  followSeparators(e, before, after, moved, skipSeparators);
}

/** Room separators ending on a moved wall follow it (#861): the end slides along the separator's own line to the
 *  wall's new position, keeping its distance from the wall's reference line (it usually ends on a face). An end
 *  belongs to the nearest wall within SEP_REACH mm of the end, by the old frames. `skip`: separators moved as a whole. */
const SEP_REACH = 400;
export function followSeparators(e: Edit, before: Map<string, Fr>, after: Map<string, Fr>, moved: ReadonlySet<string>, skip: ReadonlySet<string> = new Set()): void {
  for (const sp of e.pp.rooms.separators) {
    if (skip.has(sp.id)) continue;
    for (const k of ['a', 'b'] as const) {
      const at = sp[k] as V, other = sp[k === 'a' ? 'b' : 'a'] as V;
      let best: { id: string; d: number } | undefined;
      for (const [id, g] of before) { if (!g.ok) continue; const d = distToSeg(at, g.a, g.b); if (d <= SEP_REACH && (!best || d < best.d)) best = { id, d }; }
      if (!best || !moved.has(best.id)) continue;
      const g = before.get(best.id)!, f1 = after.get(best.id);
      if (!f1?.ok) continue;
      const n0: V = [-g.d[1], g.d[0]], n1: V = [-f1.d[1], f1.d[0]], off = dot(sub(at, g.a), n0);
      const P = intersect(other, sub(at, other), [f1.a[0] + n1[0] * off, f1.a[1] + n1[1] * off], f1.d);
      if (!P || near(P, at, 0.05)) continue;
      sp[k] = [r1(P[0]), r1(P[1])];
      e.touch('rooms');
    }
  }
}
