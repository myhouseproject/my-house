// Placement snaps (E20-F01-S02): back-to-wall, edge-to-edge with neighbours on the same wall, and into corners.
// Pure; the editor turns the result into a `furnishing.move` / `furnishing.place` payload.
import { type Pt, type RoomContext, dot, nearestWall, r1, rectPoly, roomAt, roomById, sub } from './kit';
import { extentAlong, pushInside, slideAlong, wallPenetration } from '../../kernel/interiors/fit';
import type { Resolved } from './compute';
import type { CatalogItem, Host } from './model';

export interface SnapResult { room: string; host?: Host; at?: Pt; snapped: 'wall' | 'edge' | 'corner' | 'centre' | 'free'; guide?: [Pt, Pt] }

export const WALL_SNAP = 350;   // mm: back within this distance of a wall face → back-to-wall
export const EDGE_SNAP = 120;   // mm: edges closer than this → edge-to-edge / into the corner

/** Snap a desired item centre. `self` = the item being moved (excluded from neighbours). */
/** One arrow nudge of a placed item as a command (review of S6a): on a wall it slides along it (delta-limited, the
 *  rotated extent counts) or changes the gap from the face (never below 0); a free item moves by the delta unless that
 *  pushes it deeper into a wall – no jump back inside on a small nudge. `ok: false` = nothing to send. */
export function nudgeStep(r: Resolved, d: Pt): { ok: true; type: string; payload: Record<string, unknown> } | { ok: false; text: string } {
  const id = r.item.id;
  if (r.item.host && r.wall) {
    const du = dot(d, r.wall.dir), dn = dot(d, r.wall.n), len = r.wall.length;
    if (Math.abs(du) >= Math.abs(dn)) {
      const cur = r.uCenter ?? 0, ext = extentAlong(r.cat.size.w, r.cat.size.d, r.item.rot);
      const along = slideAlong(cur, du, len, ext);
      if (Math.abs(along - cur) < 0.05) return { ok: false, text: '{name} is already at the end of the wall.' };
      return { ok: true, type: 'furnishing.setOffset', payload: { id, u: Math.max(0, r1(r.item.host.from === 'end' ? len - along : along)) } };
    }
    const gap = r1(Math.max(0, r.item.host.gap + dn));
    if (Math.abs(gap - r.item.host.gap) < 0.05) return { ok: false, text: '{name} is already against the wall.' };
    return { ok: true, type: 'furnishing.setOffset', payload: { id, gap } };
  }
  if (!r.room) return { ok: false, text: '{name} is not in a room.' };
  const to: Pt = [r1(r.center[0] + d[0]), r1(r.center[1] + d[1])];
  const before = wallPenetration(r.room, r.footprint), after = wallPenetration(r.room, rectPoly(to, r.cat.size.w, r.cat.size.d, r.rot));
  if (after > before + 0.05 && after > 0.5) return { ok: false, text: '{name} stops at the wall face.' };
  return { ok: true, type: 'furnishing.move', payload: { id, at: to, rot: r.rot } };
}

export function snapPlacement(ctx: RoomContext, cat: Pick<CatalogItem, 'size' | 'mount'>, desired: Pt, opts: { roomHint?: string; self?: string; from?: 'start' | 'end'; resolved?: Resolved[]; free?: boolean; rot?: number; relRot?: number } = {}): SnapResult | undefined {
  const room = roomAt(ctx, desired) ?? roomById(ctx, opts.roomHint);
  if (!room) return undefined;
  const { w, d } = cat.size;
  const nw = nearestWall(room, desired);
  if (opts.free || !nw || Math.abs(nw.d - d / 2) > WALL_SNAP) {
    // free placement never reaches through a wall face (architect m2): push it back inside the room
    const t = pushInside(room, rectPoly(desired, w, d, opts.rot ?? 0));
    const at: Pt = t ? [r1(desired[0] + t[0]), r1(desired[1] + t[1])] : [r1(desired[0]), r1(desired[1])];
    return { room: room.id, at, snapped: t ? 'wall' : 'free' };
  }
  const wall = nw.wall;
  let u = dot(sub(desired, wall.a), wall.dir);
  let snapped: SnapResult['snapped'] = 'wall';
  // corners
  if (Math.abs(u - w / 2) < EDGE_SNAP) { u = w / 2; snapped = 'corner'; }
  else if (Math.abs(wall.length - w / 2 - u) < EDGE_SNAP) { u = wall.length - w / 2; snapped = 'corner'; }
  // the middle of the wall (feature 8: magnetic points – corner, centre, next to the neighbour)
  else if (Math.abs(wall.length / 2 - u) < EDGE_SNAP) { u = wall.length / 2; snapped = 'centre'; }
  // neighbours on the same wall
  for (const r of opts.resolved ?? []) {
    if (r.item.id === opts.self || r.wall?.surface !== wall.surface || r.uCenter === undefined) continue;
    const half = r.cat.size.w / 2, lo = r.uCenter - half, hi = r.uCenter + half;
    if (Math.abs(u - w / 2 - hi) < EDGE_SNAP) { u = hi + w / 2; snapped = 'edge'; }
    else if (Math.abs(u + w / 2 - lo) < EDGE_SNAP) { u = lo - w / 2; snapped = 'edge'; }
  }
  // the whole width stays on the wall (no corner reaching into the side wall) when the wall is wide enough
  const ext = extentAlong(w, d, opts.relRot ?? 0);
  u = wall.length >= ext ? Math.max(ext / 2, Math.min(wall.length - ext / 2, r1(u))) : Math.max(0, Math.min(wall.length, r1(u)));
  const from = opts.from ?? 'start';
  return { room: room.id, host: { wall: wall.id, u: from === 'end' ? r1(wall.length - u) : u, from, gap: 0, ...(wall.host ? { onWall: wall.host } : {}) }, snapped };
}
