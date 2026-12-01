// Rooms (E11-F03-S01): faces of the planar arrangement of wall outlines (finish faces), frozen footprints
// and separators, identified by seeds. Two seeds in one face, a seed outside every closed face and a closed
// face without a seed are Problems. Corners N1…Nn and sides follow the drawn-clockwise convention (y axis
// pointing down/south in plan = positive shoelace orientation), starting at S1: the room-local `s1` setting,
// else the wall with the room's entrance door, else the north-west corner.
import type { FaceRef, KOpening, Pt, RoomTag } from './api';
import type { ArrCycle, ArrEdge, ArrFace, Arrangement } from './arrangement';
import { area, dist, dot, fromQpt, perimeter, pointInPolygon, signedArea, sub, unit, type V } from './geom';
import { fmtPl, type Problems } from './problems';
import { AREA_TOL_M2, COINCIDE_Q, Q, SLIVER_MM2, fromQ, toQ } from './tolerance';
import type { WCtx } from './walls';

export interface Side {
  a: V; b: V;                      // mm, drawn clockwise around the room
  wall?: string;                   // dominant wall (or frozen id) behind the side
  face?: FaceRef;                  // that wall's face towards the room
  walls: string[];                 // all walls along the side
  sep: boolean;                    // virtual boundary only
  hole: boolean;                   // side of an island (column) inside the room
  cn?: [string, string];           // corner names at start/end
}
export interface RoomGeom {
  tag: RoomTag; face: ArrFace | null;
  polygon: V[]; holes: V[][];      // mm
  area_mm2: number; perimeter_mm: number;
  sides: Side[];                   // outer sides from S1 clockwise, then island sides
  corners: { name: string; at: V }[];
  walls: string[];                 // walls bounding the room
}


/** Merge collinear consecutive edges of a cycle into sides; returns sides in cycle order. */
function sidesOf(c: ArrCycle, walls: Map<string, WCtx>, hole: boolean): Side[] {
  const E = c.edges;
  if (!E.length) return [];
  // collinear within the coincidence tolerance: the shared vertex lies ≤ 0.5 mm off the merged line
  const coll = (x: ArrEdge, y: ArrEdge, from: V = x.a) => {
    const ux = [x.b[0] - x.a[0], x.b[1] - x.a[1]], uy = [y.b[0] - y.a[0], y.b[1] - y.a[1]];
    if (ux[0] * uy[0] + ux[1] * uy[1] <= 0) return false;
    const cr = ux[0] * uy[1] - ux[1] * uy[0];
    if (cr === 0) return true;
    const L = [y.b[0] - from[0], y.b[1] - from[1]], l = Math.hypot(L[0], L[1]);
    return l > 0 && Math.abs(L[0] * (x.b[1] - from[1]) - L[1] * (x.b[0] - from[0])) / l <= COINCIDE_Q;
  };
  // start at an edge that is not collinear with its predecessor
  let s0 = 0;
  for (let i = 0; i < E.length; i++) if (!coll(E[(i + E.length - 1) % E.length], E[i])) { s0 = i; break; }
  const groups: ArrEdge[][] = [];
  for (let k = 0; k < E.length; k++) {
    const e = E[(s0 + k) % E.length];
    const g = groups[groups.length - 1];
    if (g && coll(g[g.length - 1], e, g[0].a)) g.push(e);
    else groups.push([e]);
  }
  return groups.map(g => {
    const share = new Map<string, number>();
    let sepLen = 0;
    for (const e of g) {
      const l = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]);
      for (const w of e.right) share.set(w, (share.get(w) ?? 0) + l);
      if (!e.right.length && e.sep.length) sepLen += l;
    }
    const ranked = [...share.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
    const a = fromQpt(g[0].a) as V, b = fromQpt(g[g.length - 1].b) as V;
    const wall = ranked[0]?.[0];
    let face: FaceRef | undefined;
    const ctx = wall ? walls.get(wall) : undefined;
    if (ctx) {
      const d = unit(sub(b, a)), left: V = [-d[1], d[0]];
      face = { wall: ctx.w.id, side: dot(ctx.n, left) > 0 ? 1 : -1, face: 'finish' };
    }
    return { a, b, ...(wall ? { wall } : {}), ...(face ? { face } : {}), walls: ranked.map(r => r[0]), sep: !ranked.length && sepLen > 0, hole };
  });
}

export interface RoomsOut { rooms: Map<string, RoomGeom>; locate: (p: V) => string | null; faceOf: (p: V) => ArrFace | null }

export function deriveRooms(arr: Arrangement, tags: RoomTag[], walls: Map<string, WCtx>, openings: KOpening[], probs: Problems): RoomsOut {
  const free = arr.faces.filter(f => !f.solid);
  const inFace = (f: ArrFace, p: V) => pointInPolygon(p, f.outer.pts) && !f.holes.some(h => pointInPolygon(p, h.pts));
  const faceOf = (pmm: V): ArrFace | null => {
    const p: V = [toQ(pmm[0]), toQ(pmm[1])];
    let best: ArrFace | null = null;
    for (const f of arr.faces) if (inFace(f, p) && (!best || f.area2 < best.area2)) best = f;
    return best;
  };
  const owner = new Map<ArrFace, RoomTag>();
  const rooms = new Map<string, RoomGeom>();
  const sortedTags = [...tags].sort((a, b) => a.number - b.number || a.id.localeCompare(b.id));
  const seen = new Set<string>();
  for (const t of sortedTags) {
    if (seen.has(t.id)) { probs.error('duplicate-id', [t.id], `Duplicate room id ${t.id}`, `Powtórzony identyfikator pomieszczenia ${t.id}`); continue; }
    seen.add(t.id);
    const f = faceOf(t.seed);
    const empty: RoomGeom = { tag: t, face: null, polygon: [], holes: [], area_mm2: 0, perimeter_mm: 0, sides: [], corners: [], walls: [] };
    if (!f) {
      probs.error('room-no-face', [t.id], `${t.id} ${t.name}: the room is not closed – its seed lies outside every closed outline`, `${t.id} ${t.name}: pomieszczenie nie jest zamknięte – punkt pomieszczenia leży poza zamkniętym obrysem`);
      rooms.set(t.id, empty); continue;
    }
    if (f.solid) {
      probs.error('room-no-face', [t.id], `${t.id} ${t.name}: the seed lies inside a wall`, `${t.id} ${t.name}: punkt pomieszczenia leży wewnątrz ściany`);
      rooms.set(t.id, empty); continue;
    }
    const prev = owner.get(f);
    if (prev) {
      probs.error('room-two-seeds', [prev.id, t.id], `${prev.id} and ${t.id} lie in one closed outline – add a wall or a separator, or delete one room`, `${prev.id} i ${t.id} leżą w jednym obrysie – dodaj ścianę lub linię podziału albo usuń jedno pomieszczenie`);
      rooms.set(t.id, empty); continue;
    }
    owner.set(f, t);
    rooms.set(t.id, geometry(t, f, walls, openings, probs));
  }
  for (const f of free) {
    if (owner.has(f)) continue;
    // a face enclosed only by opening fills ('fill:' separators) is the opening itself, not a room
    const fillLen = f.outer.edges.filter(e => e.sep.some(x => x.startsWith('fill:'))).reduce((t, e) => t + Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]), 0);
    const perim = f.outer.edges.reduce((t, e) => t + Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]), 0);
    if (!f.holes.length && fillLen >= perim / 2 && f.outer.edges.every(e => e.right.length || e.sep.some(x => x.startsWith('fill:')))) continue;
    const a = Math.abs(f.area2) / 2 / (Q * Q);
    const c = interiorPoint(f.outer.pts.map(fromQpt), f.holes.map(h => h.pts.map(fromQpt)));
    if (a < SLIVER_MM2) probs.info('sliver', [], `Gap of ${fmtPl(a / 1e6 * 1e4)} cm² between walls near (${c[0]}, ${c[1]})`, `Szczelina ${fmtPl(a / 1e6 * 1e4)} cm² między ścianami w pobliżu (${c[0]}, ${c[1]})`, { params: [`at/${c[0]},${c[1]}`] });
    else probs.warn('face-no-seed', [], `Closed area of ${fmtPl(Math.round(a / 1e4) / 100)} m² near (${c[0]}, ${c[1]}) has no room – place a room there`, `Zamknięty obszar ${fmtPl(Math.round(a / 1e4) / 100)} m² w pobliżu (${c[0]}, ${c[1]}) nie ma pomieszczenia – wstaw pomieszczenie`, { params: [`at/${c[0]},${c[1]}`] });
  }
  const byFace = new Map<ArrFace, string>([...owner.entries()].map(([f, t]) => [f, t.id]));
  const locate = (p: V): string | null => { const f = faceOf(p); return f ? byFace.get(f) ?? null : null; };
  return { rooms, locate, faceOf };
}

function geometry(t: RoomTag, f: ArrFace, walls: Map<string, WCtx>, openings: KOpening[], probs: Problems): RoomGeom {
  let sides = sidesOf(f.outer, walls, false);
  // S1: room-local setting, else the wall with the entrance door, else the north-west corner
  let s1 = -1;
  if (t.s1) {
    s1 = pickLongest(sides, s => s.face?.wall === t.s1!.wall && s.face?.side === t.s1!.side);
    if (s1 < 0) probs.warn('room-s1-missing', [t.id, t.s1.wall], `${t.id}: S1 wall face ${t.s1.wall}:${t.s1.side} does not bound the room – numbering starts at the door`, `${t.id}: lico S1 ${t.s1.wall}:${t.s1.side} nie ogranicza pomieszczenia – numeracja od drzwi`);
  }
  if (s1 < 0) {
    const doors = openings.filter(o => o.kind === 'door' || o.kind === 'passage').sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'door' ? -1 : 1) || a.id.localeCompare(b.id));
    for (const o of doors) {
      const h = walls.get(o.host);
      if (!h) continue;
      const k = pickLongest(sides, s => s.walls.includes(o.host) && opensOn(o, h, s));
      if (k >= 0) { s1 = k; break; }
    }
  }
  if (s1 < 0) {
    let k = 0;
    sides.forEach((s, i) => { const b = sides[k].a; if (s.a[1] < b[1] || (s.a[1] === b[1] && s.a[0] < b[0])) k = i; });
    s1 = k;
  }
  sides = [...sides.slice(s1), ...sides.slice(0, s1)];
  const holeGroups = f.holes.map(h => sidesOf(h, walls, true));
  const all = [...sides, ...holeGroups.flat()];
  let base = 0;
  for (const g of [sides, ...holeGroups]) {
    g.forEach((s, i) => { s.cn = [`N${base + i + 1}`, `N${base + ((i + 1) % g.length) + 1}`]; });
    base += g.length;
  }
  const polygon = sides.map(s => s.a);
  const holes = f.holes.map(h => sidesOf(h, walls, true).map(s => s.a));
  const area_mm2 = area(polygon) - holes.reduce((s, h) => s + area(h), 0);
  const per = perimeter(polygon) + holes.reduce((s, h) => s + perimeter(h), 0);
  const corners = all.map((s, i) => ({ name: `N${i + 1}`, at: s.a }));
  const ev = t.evidence?.polygon;
  if (ev && ev.length >= 3) {
    const d = (area_mm2 - area(ev as V[])) / 1e6;
    if (Math.abs(d) > AREA_TOL_M2) probs.warn('evidence-mismatch', [t.id], `${t.id} ${t.name}: derived area ${fmt3(area_mm2 / 1e6)} m² differs from the evidence polygon (${fmt3(area(ev as V[]) / 1e6)} m²) by ${fmt3(d)} m²`, `${t.id} ${t.name}: pole wyliczone ${fmt3(area_mm2 / 1e6, true)} m² różni się od obrysu źródłowego (${fmt3(area(ev as V[]) / 1e6, true)} m²) o ${fmt3(d, true)} m²`, { params: [`rooms/${t.id}/evidence`] });
  }
  void signedArea;
  return { tag: t, face: f, polygon, holes, area_mm2, perimeter_mm: per, sides: all, corners, walls: [...new Set(all.flatMap(s => s.walls))].sort() };
}

const fmt3 = (v: number, pl = false) => { const s = (Math.round(v * 1000) / 1000).toFixed(3); return pl ? s.replace('.', ',') : s; };

function pickLongest(sides: Side[], pred: (s: Side) => boolean): number {
  let best = -1, bl = -1;
  sides.forEach((s, i) => { if (pred(s)) { const l = dist(s.a, s.b); if (l > bl) { bl = l; best = i; } } });
  return best;
}

/** Does the opening (approximately, by its authored position) fall on this side? Corner-based openings match by host. */
function opensOn(o: KOpening, h: WCtx, s: Side): boolean {
  if (!('along' in o.from)) return true;
  const p0 = h.a0, d = h.d;
  const c: V = [p0[0] + d[0] * (o.from.along.value + o.width.value / 2), p0[1] + d[1] * (o.from.along.value + o.width.value / 2)];
  const u = unit(sub(s.b, s.a)), L = dist(s.a, s.b), t = dot(sub(c, s.a), u);
  return t >= -1 && t <= L + 1;
}

export const roomPt = (p: V): Pt => [p[0], p[1]];
export { fromQ };

/** A point strictly inside a face (outside its holes), rounded to mm – the seed a "place a room" fix can use.
 *  Area centroid when it is inside, else the first inside centroid of a fan triangle, else a nudged vertex. */
function interiorPoint(poly: V[], holes: V[][]): V {
  const ok = (p: V) => pointInPolygon(p, poly) && !holes.some(h => pointInPolygon(p, h));
  const r = (p: V): V => [Math.round(p[0]), Math.round(p[1])];
  let cx = 0, cy = 0, a2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length], k = x0 * y1 - x1 * y0;
    a2 += k; cx += (x0 + x1) * k; cy += (y0 + y1) * k;
  }
  if (a2) { const c = r([cx / (3 * a2), cy / (3 * a2)]); if (ok(c)) return c; }
  for (let i = 1; i + 1 < poly.length; i++) {
    const c = r([(poly[0][0] + poly[i][0] + poly[i + 1][0]) / 3, (poly[0][1] + poly[i][1] + poly[i + 1][1]) / 3]);
    if (ok(c)) return c;
  }
  return r(poly[0]);
}
