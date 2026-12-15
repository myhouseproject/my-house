// Geometry helpers over a PlanSolution for the editor: wall frames and faces, neighbours, opening frames,
// corner offsets, next free ids, element kinds. Pure.
import type { FaceRef, PlanSolution, SolvedOpening, SolvedWall } from '../../../kernel/api';
import type { Pt } from '../../../sdk/ui';
import { add, dist, dot, mul, norm, perp, projectOnSegment, sub } from '../../../sdk/ui';

export interface WallFrame { a: Pt; b: Pt; dir: Pt; n: Pt; L: number }
/** Wall frame. n points to side +1 as in the kernel (walls.ts normalOf): +y for X walls, +x for Y walls, else (−dy, dx). */
export const frame = (w: Pick<SolvedWall, 'a' | 'b'>): WallFrame => {
  const d = sub(w.b, w.a), dir = norm(d);
  const n: Pt = Math.abs(dir[1]) < 1e-9 ? [0, 1] : Math.abs(dir[0]) < 1e-9 ? [1, 0] : perp(dir);
  return { a: w.a, b: w.b, dir, n, L: Math.hypot(d[0], d[1]) };
};

export const faceOffset = (w: SolvedWall, side: -1 | 1, face: 'core' | 'finish' | 'axis' = 'core'): number =>
  face === 'axis' ? 0 : (w.faces[`${face}:${side}`]?.v ?? side * w.thickness.v / 2);

export function faceLine(w: SolvedWall, side: -1 | 1, face: 'core' | 'finish' | 'axis' = 'core'): [Pt, Pt] {
  const f = frame(w), o = faceOffset(w, side, face);
  return [add(w.a, mul(f.n, o)), add(w.b, mul(f.n, o))];
}

export type ElementKind = 'wall' | 'opening' | 'room' | 'frozen' | 'annotation' | 'dimension' | 'measurement' | 'other';
export function kindIndex(sol: PlanSolution): (id: string) => ElementKind {
  const m = new Map<string, ElementKind>();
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

/** Facing neighbour on each side of a wall: the nearest parallel wall whose span overlaps, and the clear distance
 *  between the finish faces – the room size, as the room shows it (#905; a wall without finish layers: its core). */
export interface Neighbour { side: -1 | 1; wall: SolvedWall; otherSide: -1 | 1; distance: number; at: Pt; to: Pt; face: 'core' | 'finish' }
export function neighbours(sol: PlanSolution, w: SolvedWall, face: 'core' | 'finish' = 'finish'): Neighbour[] {
  const f = frame(w), out: Neighbour[] = [];
  for (const side of [-1, 1] as const) {
    let best: Neighbour | null = null;
    const myFace = faceOffset(w, side, face);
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
      const otherFace = off + same * faceOffset(o, otherSide, face);
      const d = side * (otherFace - myFace);
      if (d < 0) continue;
      if (!best || d < best.distance) {
        const t = (lo + hi) / 2, base = add(w.a, mul(f.dir, t));
        best = { side, wall: o, otherSide, distance: d, at: add(base, mul(f.n, myFace)), to: add(base, mul(f.n, otherFace)), face };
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

/** Legacy openings store `along` as an absolute plan coordinate; the kernel (KOpening.from.along) measures from
 *  the host start. INTEGRATION: set to false when the editor runs on kernel.solvePlan. */
export const LEGACY_ALONG = false;

/** Position along the reference line (from a) of an opening `along` value. */
export function legacyAlong(host: SolvedWall, along: number): number {
  if (!LEGACY_ALONG) return along;
  const f = frame(host);
  if (Math.abs(f.dir[1]) < 1e-9) return f.dir[0] > 0 ? along - host.a[0] : host.a[0] - along;
  return f.dir[1] > 0 ? along - host.a[1] : host.a[1] - along;
}
/** Inverse of legacyAlong: legacy along coordinate of a point at distance t from a. */
export function alongToLegacy(host: SolvedWall, t: number): number {
  if (!LEGACY_ALONG) return t;
  const p = add(host.a, mul(frame(host).dir, t));
  return Math.abs(frame(host).dir[1]) < 1e-9 ? p[0] : p[1];
}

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
/** Usability round 6: rooms are numbered per storey – 1, 2 … on the ground floor, 101, 102 … on L1, 201 … on L2. */
export const storeyBase = (levelId: string | undefined) => { const n = Number(/^L(\d+)$/.exec(levelId ?? '')?.[1] ?? 0); return n >= 1 ? n * 100 : 0; };
export const nextRoomNumber = (sol: PlanSolution) => sol.rooms.reduce((m, r) => Math.max(m, r.number), storeyBase(sol.level.id)) + 1;
/** Room id that matches its number (R01, R101) when free, else the next free R-id. */
export const roomIdFor = (sol: PlanSolution, number: number, taken: Iterable<string> = []) => {
  const used = new Set([...sol.rooms.map(r => r.id), ...taken]), id = `R${String(number).padStart(2, '0')}`;
  if (!used.has(id)) return id;
  let k = number + 1; while (used.has(`R${String(k).padStart(2, '0')}`)) k++; return `R${String(k).padStart(2, '0')}`;
};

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
export function alongDelta(host: SolvedWall, v: Pt): number {
  const f = frame(host);
  if (!LEGACY_ALONG) return dot(v, f.dir);
  return Math.abs(f.dir[1]) < 1e-9 ? v[0] : v[1];
}
/** Unit vector in which a positive `along` change moves the opening. */
export function alongUnit(host: SolvedWall): Pt {
  const f = frame(host);
  if (!LEGACY_ALONG) return f.dir;
  return Math.abs(f.dir[1]) < 1e-9 ? [1, 0] : [0, 1];
}

/** Ids of solved elements (walls, openings, rooms, frozen) – to drop deleted elements from the selection. */
export const elementIds = (sol: PlanSolution): Set<string> => new Set([...sol.walls.map(w => w.id), ...sol.openings.map(o => o.id), ...sol.rooms.map(r => r.id), ...sol.frozen.map(f => f.id)]);
/** Selection without elements that existed before and are gone now (null = unchanged). Ids the solution never
 *  had (just created, not solved yet; annotations) are kept. */
export function prunedSelection(selection: readonly string[], before: ReadonlySet<string>, now: ReadonlySet<string>): string[] | null {
  const keep = selection.filter(id => !(before.has(id) && !now.has(id)));
  return keep.length === selection.length ? null : keep;
}
