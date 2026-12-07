// Keep fixtures and furniture inside the room (ux-v2 S6a, architect finding m2 "fixtures through walls", backlog
// E10-F03-S01). Pure TS, shared by the interiors types: a footprint that crosses a wall face is pushed back along
// the wall's inward normal until it touches the face. Works for every convex room and for the usual L-shaped ones
// (a wall only pushes the vertices that lie in front of it).
import { type Pt, type RoomGeo, dot, polygonInside, r1, sub } from './kit';

/** How far (mm) the footprint reaches into the walls of the room; 0 = fully inside. */
export function wallPenetration(room: Pick<RoomGeo, 'walls'>, footprint: Pt[]): number {
  let worst = 0;
  for (const w of room.walls) for (const p of footprint) {
    const u = dot(sub(p, w.a), w.dir), d = dot(sub(p, w.a), w.n);
    if (u > -1 && u < w.length + 1 && d < 0 && d > -1000) worst = Math.max(worst, -d);
  }
  return r1(worst);
}

/** Translation that moves `footprint` inside the room (touching the wall faces it crossed), or undefined when it
 *  already is inside / cannot be fitted (larger than the room). */
export function pushInside(room: Pick<RoomGeo, 'walls' | 'polygon'>, footprint: Pt[]): Pt | undefined {
  if (polygonInside(footprint, room.polygon, 2)) return undefined;
  let fp = footprint, total: Pt = [0, 0];
  for (let it = 0; it < 6; it++) {
    let moved = false;
    for (const w of room.walls) {
      let worst = 0;
      for (const p of fp) {
        const u = dot(sub(p, w.a), w.dir), d = dot(sub(p, w.a), w.n);
        if (u > -1 && u < w.length + 1 && d < -0.5 && d > -1500) worst = Math.max(worst, -d);
      }
      if (worst > 0) {
        const t: Pt = [w.n[0] * worst, w.n[1] * worst];
        fp = fp.map(p => [p[0] + t[0], p[1] + t[1]] as Pt); total = [total[0] + t[0], total[1] + t[1]]; moved = true;
      }
    }
    if (!moved) break;
  }
  return polygonInside(fp, room.polygon, 2) ? [r1(total[0]), r1(total[1])] : undefined;
}

/** Extent of a w × d footprint along a wall when turned `relDeg` from "back to the wall". */
export const extentAlong = (w: number, d: number, relDeg: number) => { const a = (relDeg * Math.PI) / 180; return Math.abs(w * Math.cos(a)) + Math.abs(d * Math.sin(a)); };
/** New axis position after moving by `du`, kept so the extent stays on the wall – limiting only the delta: an item
 *  already past the limit (legacy data) is never pulled back across its current position. */
export function slideAlong(cur: number, du: number, len: number, extent: number): number {
  const lo = Math.min(cur, extent / 2), hi = Math.max(cur, len - extent / 2);
  return r1(Math.min(hi, Math.max(lo, cur + du)));
}
