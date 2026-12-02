// Placement snaps (E20-F01-S02): back-to-wall, edge-to-edge with neighbours on the same wall, and into corners.
// Pure; the editor turns the result into a `furnishing.move` / `furnishing.place` payload.
import { type Pt, type RoomContext, dot, nearestWall, r1, rectPoly, roomAt, roomById, sub } from './kit';
import { pushInside } from '../../kernel/interiors/fit';
import type { Resolved } from './compute';
import type { CatalogItem, Host } from './model';

export interface SnapResult { room: string; host?: Host; at?: Pt; snapped: 'wall' | 'edge' | 'corner' | 'free'; guide?: [Pt, Pt] }

export const WALL_SNAP = 350;   // mm: back within this distance of a wall face → back-to-wall
export const EDGE_SNAP = 120;   // mm: edges closer than this → edge-to-edge / into the corner

/** Snap a desired item centre. `self` = the item being moved (excluded from neighbours). */
export function snapPlacement(ctx: RoomContext, cat: Pick<CatalogItem, 'size' | 'mount'>, desired: Pt, opts: { roomHint?: string; self?: string; from?: 'start' | 'end'; resolved?: Resolved[]; free?: boolean; rot?: number } = {}): SnapResult | undefined {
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
  // neighbours on the same wall
  for (const r of opts.resolved ?? []) {
    if (r.item.id === opts.self || r.wall?.surface !== wall.surface || r.uCenter === undefined) continue;
    const half = r.cat.size.w / 2, lo = r.uCenter - half, hi = r.uCenter + half;
    if (Math.abs(u - w / 2 - hi) < EDGE_SNAP) { u = hi + w / 2; snapped = 'edge'; }
    else if (Math.abs(u + w / 2 - lo) < EDGE_SNAP) { u = lo - w / 2; snapped = 'edge'; }
  }
  // the whole width stays on the wall (no corner reaching into the side wall) when the wall is wide enough
  u = wall.length >= w ? Math.max(w / 2, Math.min(wall.length - w / 2, r1(u))) : Math.max(0, Math.min(wall.length, r1(u)));
  const from = opts.from ?? 'start';
  return { room: room.id, host: { wall: wall.id, u: from === 'end' ? r1(wall.length - u) : u, from, gap: 0 }, snapped };
}
