// Geometry helpers over a PlanSolution for the editor: wall frames and faces, neighbours, opening frames,
// corner offsets, next free ids, element kinds. Pure.
import type { FaceRef, PlanSolution, SolvedOpening, SolvedWall } from '../../../kernel/api';
import type { Pt } from '../../../sdk/ui';
import { add, dist, dot, mul, norm, perp, projectOnSegment, sub } from '../../../sdk/ui';
import { wallMeta } from '../plan-model';

export interface WallFrame { a: Pt; b: Pt; dir: Pt; n: Pt; L: number }
/** Wall frame. n points to side +1 as in the kernel (walls.ts normalOf): +y for X walls, +x for Y walls, else (−dy, dx).
 *  A general wall (no axis in the model) that happens to run along x or y keeps (−dy, dx), as in the kernel (B4/M12). */
export const frame = (w: Pick<SolvedWall, 'a' | 'b'> & { id?: string }): WallFrame => {
  const d = sub(w.b, w.a), dir = norm(d);
  const n: Pt = w.id && wallMeta(w as { id: string })?.general ? perp(dir) : Math.abs(dir[1]) < 1e-9 ? [0, 1] : Math.abs(dir[0]) < 1e-9 ? [1, 0] : perp(dir);
  return { a: w.a, b: w.b, dir, n, L: Math.hypot(d[0], d[1]) };
};

export const faceOffset = (w: SolvedWall, side: -1 | 1, face: 'core' | 'finish' | 'axis' = 'core'): number =>
  face === 'axis' ? 0 : (w.faces[`${face}:${side}`]?.v ?? side * w.thickness.v / 2);

export function faceLine(w: SolvedWall, side: -1 | 1, face: 'core' | 'finish' | 'axis' = 'core'): [Pt, Pt] {
  const f = frame(w), o = faceOffset(w, side, face);
  return [add(w.a, mul(f.n, o)), add(w.b, mul(f.n, o))];
}

export type ElementKind = 'wall' | 'opening' | 'room' | 'frozen' | 'annotation' | 'dimension' | 'measurement' | 'other';
export function kindIndex(sol: PlanSolution, separators: Iterable<string> = []): (id: string) => ElementKind {
  const m = new Map<string, ElementKind>();
  for (const id of separators) m.set(id, 'room');     // a room separator belongs to the rooms (selection filter)
  for (const w of sol.walls) m.set(w.id, 'wall');
  for (const o of sol.openings) m.set(o.id, 'opening');
  for (const r of sol.rooms) m.set(r.id, 'room');
  for (const f of sol.frozen) m.set(f.id, 'frozen');
  return id => m.get(id) ?? (id.startsWith('dim:') || id.startsWith('ddim:') || id.startsWith('odim:') ? 'dimension' : id.startsWith('meas:') ? 'measurement' : id.startsWith('ann:') ? 'annotation' : 'other');
}

export const wallOf = (sol: PlanSolution, id: string) => sol.walls.find(w => w.id === id);
export const openingOf = (sol: PlanSolution, id: string) => sol.openings.find(o => o.id === id);
export const roomOf = (sol: PlanSolution, id: string) => sol.rooms.find(r => r.id === id);

const parallel = (a: WallFrame, b: WallFrame) => Math.abs(Math.abs(dot(a.dir, b.dir)) - 1) < 1e-6;

/** Facing neighbour on each side of a wall: the nearest parallel wall whose span overlaps, and the clear distance. */
export interface Neighbour { side: -1 | 1; wall: SolvedWall; otherSide: -1 | 1; distance: number; at: Pt; to: Pt }
export function neighbours(sol: PlanSolution, w: SolvedWall): Neighbour[] {
  const f = frame(w), out: Neighbour[] = [];
  for (const side of [-1, 1] as const) {
    let best: Neighbour | null = null;
    const myFace = faceOffset(w, side);
    for (const o of sol.walls) {
      if (o.id === w.id || o.group === w.group && Math.abs(dot(sub(o.a, w.a), f.n)) < 0.5) continue;
      const g = frame(o);
      if (!parallel(f, g)) continue;
      const along = (p: Pt) => dot(sub(p, w.a), f.dir), ta = along(o.a), tb = along(o.b);
      const lo = Math.max(0, Math.min(ta, tb)), hi = Math.min(f.L, Math.max(ta, tb));
      if (hi - lo < 1) continue;
      const off = dot(sub(o.a, w.a), f.n);                 // reference line offset of o along w's normal
      if (side * off <= 0) continue;
      const same = dot(g.n, f.n) > 0 ? 1 : -1, otherSide = (-side * same) as -1 | 1;
      const otherFace = off + same * faceOffset(o, otherSide);
      const d = side * (otherFace - myFace);
      if (d < 0) continue;
      if (!best || d < best.distance) {
        const t = (lo + hi) / 2, base = add(w.a, mul(f.dir, t));
        best = { side, wall: o, otherSide, distance: d, at: add(base, mul(f.n, myFace)), to: add(base, mul(f.n, otherFace)) };
      }
    }
    if (best) out.push(best);
  }
  return out;
}

/** Kernel priority of what moves when a dimension changes: partition before structural before exterior. */
export const KIND_PRIORITY: Record<SolvedWall['kind'], number> = { exterior: 30, structural: 20, partition: 10, column: 15 };

/** Opening frame along its host: start/end points on the reference line. */
export function openingSpan(sol: PlanSolution, o: Pick<SolvedOpening, 'host' | 'along' | 'width'>): { host: SolvedWall; s: Pt; e: Pt } | null {
  const host = wallOf(sol, o.host);
  if (!host) return null;
  const f = frame(host);
  // legacy 'y' walls run towards smaller y while `along` is measured from the smaller coordinate
  const t0 = legacyAlong(host, o.along.v), t1 = legacyAlong(host, o.along.v + o.width.v);
  return { host, s: add(host.a, mul(f.dir, Math.min(t0, t1))), e: add(host.a, mul(f.dir, Math.max(t0, t1))) };
}

/** Distance from the authored start of a wall (where the kernel measures openings' `along` from) to its start as
 *  drawn (`a`, after joins – e.g. a partition ending on a wall axis is drawn from the wall face). */
export function startShift(host: SolvedWall): number {
  const a0 = wallMeta(host)?.a0;
  return a0 ? dot(sub(host.a, a0), frame(host).dir) : 0;
}
/** M13: every position along a wall the owner sees or types is measured from the wall's start as drawn (`a`).
 *  Position along the reference line (from a) of an opening's stored `along` value (from the authored start). */
export function legacyAlong(host: SolvedWall, along: number): number { return along - startShift(host); }
/** Inverse of legacyAlong: stored `along` of a point at distance t from a. */
export function alongToLegacy(host: SolvedWall, t: number): number { return t + startShift(host); }

/** Room corners lying on a face of a host wall, with their distance along the wall (from a). */
export function cornersOnWall(sol: PlanSolution, host: SolvedWall, tol = 2): { room: string; name: string; t: number; at: Pt; side: -1 | 1 }[] {
  const out: { room: string; name: string; t: number; at: Pt; side: -1 | 1 }[] = [];
  for (const side of [-1, 1] as const) {
    const [a, b] = faceLine(host, side);
    for (const r of sol.rooms) for (const c of r.corners) {
      const pr = projectOnSegment(c.at, a, b, false);
      if (pr.d <= tol && pr.t >= -0.01 && pr.t <= 1.01) out.push({ room: r.id, name: `${r.id}.${c.name}`, t: pr.t * dist(a, b), at: c.at, side });
    }
  }
  return out.sort((x, y) => x.t - y.t);
}

/** Next free id with a prefix: 'W' → W1, W2…; respects existing ids of any kind. */
export function nextId(sol: PlanSolution, prefix: string, taken: Iterable<string> = []): string {
  const used = new Set([...sol.walls.map(w => w.id), ...sol.openings.map(o => o.id), ...sol.rooms.map(r => r.id), ...sol.frozen.map(f => f.id), ...taken]);
  for (let i = 1; ; i++) { const id = prefix + (prefix === 'R' ? String(i).padStart(2, '0') : i); if (!used.has(id)) return id; }
}
export const nextRoomNumber = (sol: PlanSolution) => sol.rooms.reduce((m, r) => Math.max(m, r.number), 0) + 1;

export function faceRefFor(w: SolvedWall, side: -1 | 1, face: 'core' | 'finish' | 'axis' = 'core'): FaceRef { return { wall: w.id, side, face }; }

/** Plan bounds (walls + rooms), or null for an empty plan. */
export function planBounds(sol: PlanSolution): [number, number, number, number] | null {
  const pts: Pt[] = [...sol.walls.flatMap(w => w.outline), ...sol.rooms.flatMap(r => r.polygon), ...sol.frozen.flatMap(f => f.footprint)];
  if (!pts.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return [x0, y0, x1, y1];
}

/** Change of an opening's `along` value for a drag vector (legacy: plan axis direction; kernel: host direction). */
export function alongDelta(host: SolvedWall, v: Pt): number { return dot(v, frame(host).dir); }
/** Unit vector in which a positive `along` change moves the opening. */
export function alongUnit(host: SolvedWall): Pt { return frame(host).dir; }

/** Ids of solved elements (walls, openings, rooms, frozen) – to drop deleted elements from the selection. */
export const elementIds = (sol: PlanSolution): Set<string> => new Set([...sol.walls.map(w => w.id), ...sol.openings.map(o => o.id), ...sol.rooms.map(r => r.id), ...sol.frozen.map(f => f.id)]);
/** Selection without elements that existed before and are gone now (null = unchanged). Ids the solution never
 *  had (just created, not solved yet; annotations) are kept. */
export function prunedSelection(selection: readonly string[], before: ReadonlySet<string>, now: ReadonlySet<string>): string[] | null {
  const keep = selection.filter(id => !(before.has(id) && !now.has(id)));
  return keep.length === selection.length ? null : keep;
}
