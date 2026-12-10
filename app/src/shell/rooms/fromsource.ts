// Scan, photo or plan into an editable room (room planner feature 4): every source ends as the same custom room spec
// (wall table, feature 1) that the start view builds with plain floor plan commands. Pure: no runtime, no React.
// - a traced plan image: corners clicked on the picture, scaled by two points of a known length;
// - a 3D scan: an Apple RoomPlan export (CapturedRoom JSON: walls, doors, windows with dimensions and transforms),
//   as saved by iPhone/iPad scanning apps that export RoomPlan JSON.
import { defaultSpec, turnsFromPoints, validateSpec, type RoomSpec } from './shapes';

type P = [number, number];
const area2 = (o: P[]) => { let a = 0; for (let i = 0; i < o.length; i++) { const p = o[i], q = o[(i + 1) % o.length]; a += p[0] * q[1] - q[0] * p[1]; } return a; };

/** A custom spec from an outline in mm (any order, any start): made clockwise (y down), started at its top-left
 *  corner, lengths rounded to `snapLen` mm and angles to `snapDeg`°. Wall A runs along +x afterwards. */
export function specFromPolygon(name: string, pts: P[], opts: { ceiling?: number; snapLen?: number; snapDeg?: number } = {}): RoomSpec {
  let o = pts.slice();
  // drop repeated points and points on a straight line
  o = o.filter((p, i) => { const q = o[(i + o.length - 1) % o.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1; });
  if (area2(o) < 0) o.reverse();
  const start = o.reduce((bi, p, i) => (p[0] + p[1] < o[bi][0] + o[bi][1] ? i : bi), 0);
  o = [...o.slice(start), ...o.slice(0, start)];
  const sl = opts.snapLen ?? 10, sd = opts.snapDeg ?? 1;
  const turns = turnsFromPoints(o).map(t => ({ len: Math.round(t.len / sl) * sl, angle: Math.round(t.angle / sd) * sd }));
  const xs = o.map(p => p[0]), ys = o.map(p => p[1]);
  const base = defaultSpec(name, 'rect', [Math.round(Math.max(...xs) - Math.min(...xs)), Math.round(Math.max(...ys) - Math.min(...ys))], opts.ceiling ?? 2600);
  return { ...base, shape: 'custom', turns, door: null, window: null };
}

/** Plan image trace: clicked corners (picture pixels) and a scale from two clicked points of a known length (mm). */
export function specFromTrace(name: string, corners: P[], scale: { a: P; b: P; mm: number }, ceiling?: number): RoomSpec {
  const px = Math.hypot(scale.b[0] - scale.a[0], scale.b[1] - scale.a[1]);
  if (!(px > 0) || !(scale.mm > 0)) throw new Error('room.err.scale');
  if (corners.length < 3) throw new Error('room.err.corners');
  const k = scale.mm / px;
  return specFromPolygon(name, corners.map(p => [p[0] * k, p[1] * k] as P), { ceiling });
}

// ---------- Apple RoomPlan (CapturedRoom JSON) ----------
interface RpSurface { dimensions?: number[]; transform?: number[]; category?: unknown }
interface RpRoom { walls?: RpSurface[]; doors?: RpSurface[]; windows?: RpSurface[]; openings?: RpSurface[] }

/** Plan points (mm, y down = RoomPlan +z) of a surface: centre, the direction of its width, width, height, bottom. */
function frame(s: RpSurface) {
  const t = s.transform, d = s.dimensions;
  if (!Array.isArray(t) || t.length !== 16 || !Array.isArray(d) || d.length < 2) return undefined;
  const c: P = [t[12] * 1000, t[14] * 1000], u: P = [t[0], t[2]];
  const ul = Math.hypot(u[0], u[1]); if (!(ul > 1e-6)) return undefined;
  return { c, u: [u[0] / ul, u[1] / ul] as P, w: d[0] * 1000, h: d[1] * 1000, y: t[13] * 1000 };
}

export interface ScanResult { spec: RoomSpec; skipped: { doors: number; windows: number }; walls: number }

/** RoomPlan JSON → room spec: walls chained into a closed outline, the widest door and the widest window kept (the
 *  start view holds one of each), the ceiling from the wall heights. Throws an i18n key when it cannot be read. */
export function specFromRoomPlan(name: string, json: unknown): ScanResult {
  const r = json as RpRoom;
  const walls = (Array.isArray(r?.walls) ? r.walls : []).map(frame).filter((x): x is NonNullable<ReturnType<typeof frame>> => !!x);
  if (walls.length < 3) throw new Error('room.err.scan');
  // wall segments end to end, chained by the nearest free end
  const segs = walls.map(w => ({ a: [w.c[0] - w.u[0] * w.w / 2, w.c[1] - w.u[1] * w.w / 2] as P, b: [w.c[0] + w.u[0] * w.w / 2, w.c[1] + w.u[1] * w.w / 2] as P }));
  const d = (p: P, q: P) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const left = segs.slice(1), chain: P[] = [segs[0].a];
  let end = segs[0].b;
  while (left.length) {
    let bi = 0, flip = false, best = Infinity;
    left.forEach((s, i) => { const da = d(end, s.a), db = d(end, s.b); if (da < best) { best = da; bi = i; flip = false; } if (db < best) { best = db; bi = i; flip = true; } });
    if (best > 600) throw new Error('room.err.scanGap');
    const s = left.splice(bi, 1)[0];
    chain.push(end.map((v, k) => (v + (flip ? s.b : s.a)[k]) / 2) as P);     // the shared corner, averaged
    end = flip ? s.a : s.b;
  }
  if (d(end, chain[0]) > 600) throw new Error('room.err.scanGap');
  chain[0] = [(chain[0][0] + end[0]) / 2, (chain[0][1] + end[1]) / 2];
  const floor = Math.min(...walls.map(w => w.y - w.h / 2));
  const ceiling = Math.round(Math.min(...walls.map(w => w.y + w.h / 2 - floor)) / 10) * 10;
  let spec = specFromPolygon(name, chain, { ceiling: Math.max(1800, Math.min(8000, ceiling)) });
  // openings: on the nearest wall of the built outline (outline wall i ↔ chain order after normalising)
  const nearestWall = (o: NonNullable<ReturnType<typeof frame>>) => {
    // compare directions and positions against the original chain (same walls, maybe reversed / rotated start)
    let bi = 0, best = Infinity;
    // the same point clean-up as specFromPolygon, so wall i here is wall i of the spec
    let pts = chain.filter((p, i) => d(p, chain[(i + chain.length - 1) % chain.length]) > 1); if (area2(pts) < 0) pts = pts.reverse();
    const start = pts.reduce((b, p, i) => (p[0] + p[1] < pts[b][0] + pts[b][1] ? i : b), 0);
    const ord = [...pts.slice(start), ...pts.slice(0, start)];
    // distance from the opening's centre to each wall segment; walls not roughly parallel to the opening are skipped
    ord.forEach((a, i) => {
      const b = ord[(i + 1) % ord.length], vx = b[0] - a[0], vy = b[1] - a[1], L = Math.hypot(vx, vy) || 1;
      if (Math.abs((vx * o.u[0] + vy * o.u[1]) / L) < 0.7) return;
      const t = Math.max(0, Math.min(1, ((o.c[0] - a[0]) * vx + (o.c[1] - a[1]) * vy) / (L * L)));
      const dd = d([a[0] + t * vx, a[1] + t * vy], o.c); if (dd < best) { best = dd; bi = i; }
    });
    return bi;
  };
  const doors = (r.doors ?? []).map(frame).filter((x): x is NonNullable<typeof x> => !!x).sort((a, b) => b.w - a.w);
  const wins = (r.windows ?? []).map(frame).filter((x): x is NonNullable<typeof x> => !!x).sort((a, b) => b.w - a.w);
  if (doors[0]) spec = { ...spec, door: { wall: nearestWall(doors[0]), width: Math.round(doors[0].w / 10) * 10 } };
  if (wins[0]) spec = { ...spec, window: { wall: nearestWall(wins[0]), width: Math.round(wins[0].w / 10) * 10, sill: Math.max(0, Math.round((wins[0].y - wins[0].h / 2 - floor) / 10) * 10) } };
  // an opening that does not fit its wall (validation) is dropped rather than refusing the whole scan
  const e = validateSpec(spec);
  if (e.door) spec = { ...spec, door: null };
  if (e.window) spec = { ...spec, window: null };
  return { spec, skipped: { doors: Math.max(0, doors.length - (spec.door ? 1 : 0)), windows: Math.max(0, wins.length - (spec.window ? 1 : 0)) }, walls: walls.length };
}
