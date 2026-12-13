// Service points (lighting and electrics, plumbing) – the shared placement logic of their adapters: wall kinds go
// on the nearest finished wall face (stored as an offset from a named corner), ceiling / floor kinds at a plan
// position; nudges slide a wall point along its wall, never through it. Both types keep the same command shapes
// (<ns>.addPoint / movePoint / setPoint / removePoint), so one implementation serves both.
import { type Pt, type RoomContext, type RoomGeo, type WallGeo, dot, nearestWall, pointInPolygon, roomAt } from '../../../kernel/interiors/kit';
import type { IkResult } from './InteriorsEditor';
import { fail, ok } from './helpers';

export interface PtRec { id: string; kind: string; room?: string; host?: { wall: string; u: number; from: 'start' | 'end'; onWall?: string }; at?: [number, number] }
export interface PtResolved { p: PtRec; room?: RoomGeo; wall?: WallGeo; pos: Pt; placed: boolean; u?: number }

export interface PointOpsDeps {
  ns: string;
  ctx: RoomContext;
  points: PtResolved[];
  wallKinds: readonly string[];
  kindLabel(kind: string): string;
  nextId(kind: string): string;
  run(type: string, payload: unknown, label: string): void;
  grouped(type: string, payload: unknown, group: string, label: string): void;
  /** Extra payload of a new point of `kind` (default height …). */
  extra?(kind: string): Record<string, unknown>;
}

const r = (v: number) => Math.round(v);

/** A point inside the polygon: the vertex average when it is inside (convex rooms), else the first fan-triangle centre
 *  that is (L-shaped and other concave rooms). */
export function insidePoint(poly: Pt[]): Pt | undefined {
  const n = poly.length; if (n < 3) return undefined;
  const c: Pt = [poly.reduce((s, p) => s + p[0], 0) / n, poly.reduce((s, p) => s + p[1], 0) / n];
  if (pointInPolygon(c, poly)) return c;
  for (let i = 1; i < n - 1; i++) { const t: Pt = [(poly[0][0] + poly[i][0] + poly[i + 1][0]) / 3, (poly[0][1] + poly[i][1] + poly[i + 1][1]) / 3]; if (pointInPolygon(t, poly)) return t; }
  return undefined;
}

export function pointOps(d: PointOpsDeps) {
  const byId = (id: string) => d.points.find(x => x.p.id === id);
  const nameOf = (x: PtResolved) => `${d.kindLabel(x.p.kind)} ${x.p.id}`;
  const where = (kind: string, at: Pt, roomHint?: string): { room: RoomGeo; host?: { wall: string; u: number; from: 'start'; onWall?: string }; at?: [number, number] } | undefined => {
    const room = roomAt(d.ctx, at) ?? d.ctx.rooms.find(x => x.id === roomHint);
    if (!room) return undefined;
    if (d.wallKinds.includes(kind)) { const nw = nearestWall(room, at)!; return { room, host: { wall: nw.wall.id, u: r(Math.max(0, Math.min(nw.wall.length, nw.u))), from: 'start', ...(nw.wall.host ? { onWall: nw.wall.host } : {}) } }; }
    return pointInPolygon(at, room.polygon) ? { room, at: [r(at[0]), r(at[1])] } : undefined;
  };
  const add = (kind: string, at: Pt, label: string, group?: string, roomHint?: string): IkResult => {
    const w = where(kind, at, roomHint);
    if (!w) return fail('Click inside a room – points stay inside the room outline.');
    const id = d.nextId(kind);
    const payload = { id, kind, room: w.room.id, ...(w.host ? { host: w.host } : { at: w.at }), ...(d.extra?.(kind) ?? {}) };
    if (group) d.grouped(`${d.ns}.addPoint`, payload, group, label); else d.run(`${d.ns}.addPoint`, payload, label);
    return ok(w.host ? `${d.kindLabel(kind)} ${id} on wall ${w.host.wall} of ${w.room.id}.` : `${d.kindLabel(kind)} ${id} placed in ${w.room.id}.`, id);
  };
  return {
    nameOf,
    place: (kind: string, at: Pt) => add(kind, at, `Place ${d.kindLabel(kind)}`),
    move(id: string, to: Pt): IkResult {
      const x = byId(id); if (!x) return fail('That point is gone.');
      const w = where(x.p.kind, to, x.room?.id) ?? (x.p.host && x.room ? where(x.p.kind, to, x.room.id) : undefined);
      if (!w) return fail('Outside the rooms – the point stays where it was.');
      d.run(`${d.ns}.movePoint`, { id, room: w.room.id, ...(w.host ? { host: w.host } : { at: w.at }) }, `Move ${nameOf(x)}`);
      return ok(w.host ? `${nameOf(x)} on wall ${w.host.wall}.` : `${nameOf(x)} moved.`);
    },
    /** Put a point that is in no room yet (an electrical scheme point) into a room: wall kinds on the nearest wall. */
    placeIn(id: string, roomId: string): IkResult {
      const x = byId(id), room = d.ctx.rooms.find(q => q.id === roomId); if (!x || !room) return fail('That point or room is gone.');
      const at = insidePoint(room.polygon), w = at && where(x.p.kind, at, room.id);
      if (!w || w.room.id !== room.id) return fail(`No place found in ${room.id}.`);
      d.run(`${d.ns}.movePoint`, { id, room: room.id, ...(w.host ? { host: w.host } : { at: w.at }) }, `Place ${nameOf(x)}`);
      return ok(`${nameOf(x)} placed in ${room.id}${w.host ? ` on wall ${w.host.wall}` : ''} – drag it where it belongs.`);
    },
    nudge(id: string, delta: Pt, group: string): IkResult {
      const x = byId(id); if (!x) return fail('That point is gone.');
      if (x.p.host && x.wall) {
        const du = dot(delta, x.wall.dir);
        if (Math.abs(du) < 0.5) return fail('Wall points slide along their wall – use Move to put it on another wall.');
        const u = Math.max(0, Math.min(x.wall.length, (x.u ?? 0) + du));
        if (Math.abs(u - (x.u ?? 0)) < 0.5) return fail(`${nameOf(x)} is already at the corner.`);
        d.grouped(`${d.ns}.setPoint`, { id, u: x.p.host.from === 'end' ? Math.max(0, x.wall.length - u) : u }, group, `Nudge ${nameOf(x)}`);
        return ok();
      }
      const to: Pt = [x.pos[0] + delta[0], x.pos[1] + delta[1]];
      if (!x.room || !pointInPolygon(to, x.room.polygon)) return fail(`${nameOf(x)} stops at the wall face.`);
      d.grouped(`${d.ns}.movePoint`, { id, at: [r(to[0]), r(to[1])] }, group, `Nudge ${nameOf(x)}`);
      return ok();
    },
    remove(id: string): IkResult { const x = byId(id); if (!x) return fail('That point is gone.'); d.run(`${d.ns}.removePoint`, { id }, `Delete ${nameOf(x)}`); return ok(`${nameOf(x)} deleted.`); },
    duplicate(id: string): IkResult {
      const x = byId(id); if (!x) return fail('That point is gone.');
      const at: Pt = x.wall ? [x.pos[0] + x.wall.dir[0] * 300, x.pos[1] + x.wall.dir[1] * 300] : [x.pos[0] + 300, x.pos[1]];
      return add(x.p.kind, at, `Duplicate ${nameOf(x)}`, undefined, x.room?.id);
    },
    /** Replace = another kind at the same place: delete + add as ONE undo step. */
    replace(id: string, kind: string): IkResult {
      const x = byId(id); if (!x) return fail('That point is gone.');
      const g = `replace:${id}:${Date.now()}`;
      d.grouped(`${d.ns}.removePoint`, { id }, g, `Replace ${nameOf(x)}`);
      const res = add(kind, x.wall ? [x.pos[0] + x.wall.n[0] * 50, x.pos[1] + x.wall.n[1] * 50] : x.pos, `Replace ${nameOf(x)}`, g, x.room?.id);
      return res.ok ? ok(`${nameOf(x)} replaced by ${d.kindLabel(kind)}.`, res.select) : res;
    },
  };
}
