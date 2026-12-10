// Bathroom façade – how a move or a nudge of a member element becomes ONE command of the part that owns it (pure,
// unit-tested; review of S6a). A nudge keeps how the element is placed: a fixture on a wall keeps its wall, its
// reference corner (`from`) and slides along it (perpendicular = gap from the wall face); a free fixture keeps its
// rotation; a point on a wall slides along the wall from its own corner. A delta that changes nothing → no command
// (no empty undo step). Clamping limits only the delta: an element already past a limit is never pulled across.
import { type Pt, type RoomGeo, type WallGeo, add, dot, lastSeg, mul, nearestWall, normDeg, r1, rot, wallOf, wallRot } from './kit';
import type { PlacementLoose, PointLoose } from './model';
import { CMD } from './facade';
import { extentAlong, slideAlong } from '../../kernel/interiors/fit';

export interface MemberCommand { component: string; type: string; payload: Record<string, unknown> }
const compOf = (urn: string) => urn.split('#')[0].split('/').pop() ?? '';
const wallOfSurface = (room: RoomGeo, surface: string | undefined) => wallOf(room, surface ? lastSeg(surface).split('.').pop() : undefined);

const pointRole = (p: PointLoose) => (['socket', 'switch', 'light', 'data', 'other'].includes(p.kind) ? 'lighting' : 'plumbing');

export function nudgePlacement(room: RoomGeo, p: PlacementLoose, d: Pt): MemberCommand | null {
  const id = lastSeg(p.urn), component = compOf(p.urn);
  const w = p.host ? wallOfSurface(room, p.host.surface) : undefined;
  if (p.host && w) {
    const du = dot(d, w.dir), dn = dot(d, w.n);
    const rel = normDeg(p.transform.rotDeg - wallRot(w));
    const ext = extentAlong(p.size_mm?.w ?? 0, p.size_mm?.d ?? 0, rel);
    const curAlong = p.host.from === 'end' ? w.length - p.host.u_mm : p.host.u_mm;
    const along = slideAlong(curAlong, du, w.length, ext);
    const u = r1(p.host.from === 'end' ? w.length - along : along);
    const gap0 = p.host.gap_mm ?? 0, gap = r1(Math.max(0, gap0 + dn));
    const payload: Record<string, unknown> = { id };
    if (Math.abs(u - p.host.u_mm) >= 0.05) payload.u = Math.max(0, u);
    if (Math.abs(gap - gap0) >= 0.05) payload.gap = gap;
    return Object.keys(payload).length > 1 ? { component, type: CMD.furnishing.setOffset, payload } : null;
  }
  if (!d[0] && !d[1]) return null;
  // free item: keep its rotation (no `rot` in the payload) and its room
  return { component, type: CMD.furnishing.move, payload: { id, at: [r1(p.transform.x_mm + d[0]), r1(p.transform.y_mm + d[1])] } };
}

export function nudgePoint(room: RoomGeo, p: PointLoose, d: Pt): MemberCommand | null {
  const id = lastSeg(p.urn), component = compOf(p.urn), role = pointRole(p);
  const w = wallOfSurface(room, p.surface);
  if (w && p.u_mm !== undefined) {
    const fromEnd = p.corner !== undefined && p.corner === w.corners[1] && p.corner !== w.corners[0];
    const along = slideAlong(p.u_mm, dot(d, w.dir), w.length, 0);
    if (Math.abs(along - p.u_mm) < 0.05) return null;
    return { component, type: role === 'plumbing' ? CMD.plumbing.set : CMD.lighting.set, payload: { id, u: r1(fromEnd ? w.length - along : along) } };
  }
  if (!d[0] && !d[1]) return null;
  return { component, type: role === 'plumbing' ? CMD.plumbing.move : CMD.lighting.move, payload: { id, at: [Math.round(p.position[0] + d[0]), Math.round(p.position[1] + d[1])] } };
}

/** Move (drag, M + Enter): a fixture on a wall goes to the wall nearest its back at the new place and keeps its
 *  reference corner, gap and rotation; a free fixture keeps its rotation; points as before. */
export function movePlacement(room: RoomGeo, p: PlacementLoose, to: Pt): MemberCommand {
  const id = lastSeg(p.urn), component = compOf(p.urn);
  if (!p.host) return { component, type: CMD.furnishing.move, payload: { id, room: room.id, at: [r1(to[0]), r1(to[1])] } };
  const d = p.size_mm?.d ?? 0, back = add(to, mul(rot([0, 1], p.transform.rotDeg), -d / 2));
  const nw = nearestWall(room, back)!, w: WallGeo = nw.wall;
  const old = wallOfSurface(room, p.host.surface);
  const rel = old ? normDeg(p.transform.rotDeg - wallRot(old)) : 0;
  const ext = extentAlong(p.size_mm?.w ?? 0, d, rel);
  const along = w.length >= ext ? Math.min(w.length - ext / 2, Math.max(ext / 2, nw.u)) : w.length / 2;
  const from = p.host.from === 'end' ? 'end' as const : 'start' as const;
  return { component, type: CMD.furnishing.move, payload: { id, room: room.id, host: { wall: w.id, u: r1(from === 'end' ? w.length - along : along), from, gap: p.host.gap_mm ?? 0, ...(w.host ? { onWall: w.host } : {}) } } };
}
