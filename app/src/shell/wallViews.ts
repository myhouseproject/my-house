// Plan + wall (#826) and Unfolded room (#827): which room and which wall the 2D wall views show. Pure helpers over
// the computed outputs: rooms come from the floor plans behind the item (RoomSet), wall surfaces from the building's
// 3D model item (SurfaceSet: S1…Sn per room, clockwise on the plan, the order the room sheet's unfolding uses).
// Nothing here loads the 3D engine; the drawing itself is editor/WallViewsPane.tsx (a lazy chunk).
import type { ComponentId, ProjectState } from '../core/model';
import { modelFor, plansOf } from './viewModes';

type P = [number, number];
export interface ViewRoom { urn: string; name?: string; polygon: P[] }
export interface ViewSurface { urn: string; room: string; kind: string; polygon2d: P[]; frame3d?: { origin: number[]; u: number[]; v: number[] } }
interface WallGeom { urn: string; footprint: P[] }
type Outputs = Record<string, Record<string, unknown> | undefined>;

export const frag = (urn: string) => urn.split('#').pop()!.split('/').pop()!;
const same = (a: string, b: string) => a === b || frag(a) === frag(b);

/** Rooms of the floor plans behind the item. */
export function roomsFor(state: ProjectState, outputs: Outputs, id: ComponentId): ViewRoom[] {
  return plansOf(state, id).flatMap(p => ((outputs[p]?.rooms as { rooms?: ViewRoom[] } | undefined)?.rooms ?? []));
}
/** Walls (footprints) of the floor plans behind the item. */
export function wallsFor(state: ProjectState, outputs: Outputs, id: ComponentId): WallGeom[] {
  return plansOf(state, id).flatMap(p => ((outputs[p]?.level as { walls?: WallGeom[] } | undefined)?.walls ?? []));
}
/** Wall surfaces of the building, from its 3D model item (undefined when there is no model). */
export function surfacesFor(state: ProjectState, outputs: Outputs, id: ComponentId): ViewSurface[] | undefined {
  const m = modelFor(state, id);
  if (!m) return undefined;
  return (outputs[m]?.surfaces as { surfaces?: ViewSurface[] } | undefined)?.surfaces ?? [];
}

const width = (poly: P[]) => Math.max(...poly.map(p => p[0])) - Math.min(...poly.map(p => p[0]));
const unit = (v: number[] | undefined): P => { const l = v ? Math.hypot(v[0], v[1]) : 0; return l ? [v![0] / l, v![1] / l] : [1, 0]; };
/** A wall surface's base line on the plan: start, direction, length and midpoint. */
export function baseOf(s: ViewSurface) {
  const o: P = s.frame3d ? [s.frame3d.origin[0], s.frame3d.origin[1]] : [0, 0], U = unit(s.frame3d?.u), w = width(s.polygon2d);
  return { o, U, w, mid: [o[0] + U[0] * w / 2, o[1] + U[1] * w / 2] as P };
}
/** The room's wall surfaces in S1…Sn order (clockwise on the plan). */
export function roomWalls(surfaces: ViewSurface[], roomUrn: string): ViewSurface[] {
  const no = (s: ViewSurface) => Number(/S(\d+)$/.exec(frag(s.urn))?.[1] ?? NaN);
  return surfaces.filter(s => s.kind === 'wall' && same(s.room, roomUrn) && Number.isFinite(no(s))).sort((a, b) => no(a) - no(b));
}

/** The room the selection points at: a selected room, or the room of a selected wall face. */
export function selectedRoom(rooms: ViewRoom[], sel: readonly string[], face?: ViewSurface): ViewRoom | undefined {
  for (const u of sel) { const r = rooms.find(x => same(x.urn, u)); if (r) return r; }
  return face ? rooms.find(r => same(r.urn, face.room)) : undefined;
}

const segDist = (p: P, a: P, b: P) => {
  const d: P = [b[0] - a[0], b[1] - a[1]], l2 = d[0] ** 2 + d[1] ** 2;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * d[0], p[1] - a[1] - t * d[1]);
};
/** The wall face (room surface) of a selected floor-plan wall: the face whose base midpoint lies on the wall's
 *  footprint outline, preferring a face of `room`. A wall between two rooms has a face in each. */
export function faceOfWall(walls: WallGeom[], surfaces: ViewSurface[], sel: readonly string[], room?: string): ViewSurface | undefined {
  const w = walls.find(x => sel.some(u => same(x.urn, u)));
  if (!w || w.footprint.length < 2) return undefined;
  const fp = w.footprint, best = (list: ViewSurface[]) => {
    let hit: ViewSurface | undefined, d0 = 120;   // finished faces sit a plaster layer off the core outline
    for (const s of list) {
      const { mid } = baseOf(s);
      const d = Math.min(...fp.map((a, i) => segDist(mid, a, fp[(i + 1) % fp.length])));
      if (d < d0) { d0 = d; hit = s; }
    }
    return hit;
  };
  const faces = surfaces.filter(s => s.kind === 'wall');
  return (room ? best(faces.filter(s => same(s.room, room))) : undefined) ?? best(faces);
}

/** Where the walk starts with no wall clicked: the wall whose midpoint is highest on the plan (plan y grows down, as on
 *  screen, so the smallest y); ties: leftmost. */
export function topWall(walls: ViewSurface[]): number {
  let k = 0;
  walls.forEach((s, i) => {
    const a = baseOf(s).mid, b = baseOf(walls[k]).mid;
    if (a[1] < b[1] - 1 || (Math.abs(a[1] - b[1]) <= 1 && a[0] < b[0])) k = i;
  });
  return k;
}
/** Next = clockwise (S order), previous = anticlockwise. */
export const stepWall = (n: number, i: number, dir: 1 | -1) => (n ? ((i + dir) % n + n) % n : 0);
