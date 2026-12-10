// INTERIORS KIT – shared by furnishing, lighting, plumbing, kitchen and bathroom. It lives in the kernel (types may
// import kernel/, never each other) so the boot chunk carries ONE copy; each of those types re-exports it from its own
// `kit.ts` (`export * from '../../kernel/interiors/kit'`) – `furnishing/kit.test.ts` checks the re-exports stay equal.
// Until boot-budget (v2) it was copied verbatim into each folder (5 copies, ~10 KB gz of boot).
//
// What it gives: plan geometry helpers (mm, plan axes as in the kernel: x right, y down on screen) and ONE adapter
// that turns whatever room inputs are connected – Geometry.Level 1.2 `solution` (best), SurfaceSet (frames), or a
// bare RoomSet (polygon only) – into `RoomGeo`: walls S1…Sn with named corners and inward normals, doors with hinge
// and swing side, clear height, level elevation. Pure TS; no React.
import { displayOpeningName } from '../doors';

/** The resolved inputs of a compute (structurally the sdk `ResolvedInputs`; the kernel does not import sdk/). */
type ResolvedInputs = Record<string, readonly { payload: unknown }[]>;

export type Pt = [number, number];
export const r1 = (v: number) => Math.round(v * 10) / 10;
export const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
export const mul = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k];
export const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];
export const cross = (a: Pt, b: Pt) => a[0] * b[1] - a[1] * b[0];
export const len = (a: Pt) => Math.hypot(a[0], a[1]);
export const dist = (a: Pt, b: Pt) => len(sub(a, b));
export const unit = (a: Pt): Pt => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
export const rot = (a: Pt, deg: number): Pt => { const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return [a[0] * c - a[1] * s, a[0] * s + a[1] * c]; };
export const angleOf = (d: Pt) => (Math.atan2(d[1], d[0]) * 180) / Math.PI;
export const normDeg = (d: number) => { const x = ((d % 360) + 360) % 360; return r1(x === 360 ? 0 : x); };
export const lastSeg = (urn: string) => { const i = urn.lastIndexOf('#'); return i >= 0 ? urn.slice(i + 1) : urn; };

export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function polygonArea(p: Pt[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; }
  return a / 2;
}
export function bbox(pts: Pt[]): [number, number, number, number] {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, y] of pts) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
  return pts.length ? [a, b, c, d] : [0, 0, 1000, 1000];
}
/** Proper segment intersection (touching end points do not count, tolerance `eps` mm). */
export function segmentsCross(a: Pt, b: Pt, c: Pt, d: Pt, eps = 0.5): boolean {
  const d1 = cross(sub(b, a), sub(c, a)), d2 = cross(sub(b, a), sub(d, a)), d3 = cross(sub(d, c), sub(a, c)), d4 = cross(sub(d, c), sub(b, c));
  const lab = len(sub(b, a)) || 1, lcd = len(sub(d, c)) || 1;
  return ((d1 / lab > eps && d2 / lab < -eps) || (d1 / lab < -eps && d2 / lab > eps)) && ((d3 / lcd > eps && d4 / lcd < -eps) || (d3 / lcd < -eps && d4 / lcd > eps));
}
/** Convex polygons overlap with positive depth (separating axis test; touching edges do not count). Returns the
 *  minimum penetration depth in mm (0 = no overlap). */
export function convexOverlap(a: Pt[], b: Pt[], eps = 0.5): number {
  let best = Infinity;
  for (const poly of [a, b]) for (let i = 0; i < poly.length; i++) {
    const e = sub(poly[(i + 1) % poly.length], poly[i]); const n = unit([-e[1], e[0]]);
    if (!len(e)) continue;
    let amin = Infinity, amax = -Infinity, bmin = Infinity, bmax = -Infinity;
    for (const p of a) { const v = dot(p, n); amin = Math.min(amin, v); amax = Math.max(amax, v); }
    for (const p of b) { const v = dot(p, n); bmin = Math.min(bmin, v); bmax = Math.max(bmax, v); }
    const o = Math.min(amax, bmax) - Math.max(amin, bmin);
    if (o <= eps) return 0;
    best = Math.min(best, o);
  }
  return best === Infinity ? 0 : r1(best);
}
/** General (possibly concave) polygon vs convex polygon: overlap if edges cross or one contains a vertex of the other. */
export function polygonsTouch(a: Pt[], b: Pt[]): boolean {
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++)
    if (segmentsCross(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
  const ca = centroid(a), cb = centroid(b);
  return pointInPolygon(cb, a) || pointInPolygon(ca, b);
}
export const centroid = (p: Pt[]): Pt => { let x = 0, y = 0; for (const q of p) { x += q[0]; y += q[1]; } return [x / (p.length || 1), y / (p.length || 1)]; };
/** True when every vertex of `inner` lies inside or on `outer` (tolerance `eps`). */
export function polygonInside(inner: Pt[], outer: Pt[], eps = 1): boolean {
  return inner.every(p => pointInPolygon(p, outer) || distToPolygonEdge(p, outer) <= eps);
}
export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const ab = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1)));
  return dist(p, add(a, mul(ab, t)));
}
export const distToPolygonEdge = (p: Pt, poly: Pt[]) => Math.min(...poly.map((q, i) => distToSegment(p, q, poly[(i + 1) % poly.length])));

/** Rectangle footprint: centre, width (local x), depth (local y), rotation (deg, plan). Corner order: back-left,
 *  back-right, front-right, front-left, where "front" is local +y. */
export function rectPoly(c: Pt, w: number, d: number, rotDeg: number): Pt[] {
  return ([[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]] as Pt[]).map(p => { const q = rot(p, rotDeg); return [r1(c[0] + q[0]), r1(c[1] + q[1])] as Pt; });
}
/** Quarter-circle door swing sector (hinge, closed-leaf direction, open-leaf direction), as a polygon. */
export function sectorPoly(hinge: Pt, radius: number, from: Pt, to: Pt, steps = 12): Pt[] {
  const a0 = Math.atan2(from[1], from[0]); let a1 = Math.atan2(to[1], to[0]);
  let da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI; a1 = a0 + da;
  const out: Pt[] = [hinge];
  for (let i = 0; i <= steps; i++) { const a = a0 + (da * i) / steps; out.push([r1(hinge[0] + Math.cos(a) * radius), r1(hinge[1] + Math.sin(a) * radius)]); }
  return out;
}

// ───────────────────────────── room adapter ─────────────────────────────

export interface WallGeo {
  /** Surface id within the room ('S1'); urn element 'R07.S1'. */
  id: string; surface: string;
  a: Pt; b: Pt; length: number;
  dir: Pt;            // unit a → b
  n: Pt;              // unit normal into the room
  corners: [string, string];
  host?: string;      // kernel wall id (P1), when known
}
export interface OpeningGeo {
  id: string; label: string; kind: 'door' | 'window' | 'passage' | 'niche';
  wall?: string;                // wall surface id in this room ('S2'), when the position is known
  u0: number; u1: number;       // along the wall surface from its start corner (mm)
  sill: number; head: number;
  /** Door leaf: hinge end on this wall ('a' = at u0, 'b' = at u1) and whether the leaf opens into this room. */
  hinge?: 'a' | 'b'; intoRoom?: boolean; swingKnown: boolean;
}
export interface RoomGeo {
  id: string; urn: string; number: number; name: string; level: string;
  polygon: Pt[];
  clearHeight: number; clearHeightKnown: boolean;
  corners: { name: string; at: Pt }[];
  walls: WallGeo[];
  openings: OpeningGeo[];
  elevation: number;            // level FFL (mm)
  source: 'solution' | 'surfaces' | 'rooms';
}
export interface RoomContext { rooms: RoomGeo[]; ceiling?: number; source: RoomGeo['source'] | 'none' }

interface LooseRoomSet { rooms: { urn: string; id?: string; number: number; name: string; level: string; polygon: Pt[]; clearHeight_mm?: number; openings: { urn: string; id?: string; type: string; width_mm: number; sill_mm?: number; head_mm?: number; height_mm?: number; label?: string }[] }[] }
interface LooseSurface { urn: string; room: string; kind: string; polygon2d: Pt[]; frame3d?: { origin: number[]; u: number[]; v: number[] }; openings?: { urn: string; x: number; y: number; w: number; h: number }[] }
interface LooseCell { v: number }
interface LooseSolution {
  level?: { id: string; elevation?: LooseCell; ceiling?: LooseCell };
  walls: { id: string; a: Pt; b: Pt }[];
  rooms: { id: string; number: number; name: string; polygon: Pt[]; corners?: { name: string; at: Pt }[]; clearHeight?: LooseCell; openings?: string[] }[];
  surfaces: { urn: string; room: string; kind: string; corners?: [string, string]; frame?: { origin: number[]; u: number[] }; width?: LooseCell; openings?: { id: string; outline: Pt[] }[]; face?: { wall: string } }[];
  openings: { id: string; host: string; kind: string; along: LooseCell; width: LooseCell; sill: LooseCell; head: LooseCell; rooms: string[]; swing?: 'L' | 'R' | 'none'; side?: -1 | 1; label?: string }[];
}
interface LooseLevel { level?: { id?: string; elevation_mm?: number; ffl_mm?: number; ceiling_mm?: number }; walls?: { urn: string; id?: string; axis?: 'x' | 'y' }[]; solution?: LooseSolution }
interface LooseLevelDefs { levels: { id: string; elevation_mm: number; ffl_mm?: number; ceiling_mm: number }[] }

const payloads = <T>(inputs: ResolvedInputs | undefined, port: string): T[] =>
  (inputs?.[port] ?? []).map(x => x.payload as T).filter(x => x !== undefined && x !== null && typeof x === 'object');

/** Unit normal pointing to side +1 of a kernel wall (same rule as kernel/walls.ts normalOf). */
function sidePlusNormal(a: Pt, b: Pt, axis?: 'x' | 'y'): Pt {
  const d = unit(sub(b, a));
  const ax = axis ?? (Math.abs(a[1] - b[1]) < 0.5 ? 'x' : Math.abs(a[0] - b[0]) < 0.5 ? 'y' : undefined);
  if (ax === 'x') return [0, 1];
  if (ax === 'y') return [1, 0];
  return [-d[1], d[0]];
}

function inwardNormal(a: Pt, b: Pt, poly: Pt[]): Pt {
  const d = unit(sub(b, a)), m = mul(add(a, b), 0.5);
  const n1: Pt = [-d[1], d[0]];
  const probe = Math.min(50, Math.max(1, dist(a, b) / 4));
  return pointInPolygon(add(m, mul(n1, probe)), poly) ? n1 : [d[1], -d[0]];
}

function wallsFromPolygon(roomId: string, poly: Pt[]): WallGeo[] {
  // Clockwise numbering in plan view (y down on screen = positive signed area in these coordinates).
  const p = polygonArea(poly) >= 0 ? poly : [...poly].reverse();
  return p.map((a, i) => {
    const b = p[(i + 1) % p.length];
    return { id: `S${i + 1}`, surface: `${roomId}.S${i + 1}`, a, b, length: r1(dist(a, b)), dir: unit(sub(b, a)), n: inwardNormal(a, b, p), corners: [`N${i + 1}`, `N${((i + 1) % p.length) + 1}`] as [string, string] };
  }).filter(w => w.length > 0.5);
}

/** Read the connected room inputs into plan geometry. Ports: rooms (RoomSet), level (Geometry.Level ≥1.2 with
 *  `solution`), surfaces (SurfaceSet), levelDefs (LevelDefs) – each optional. */
const roomCache = new WeakMap<object, RoomContext>();
export function readRooms(inputs: ResolvedInputs | undefined): RoomContext {
  if (!inputs) return readRoomsUncached(inputs);
  // memoised per inputs object (inputs are immutable snapshots; every output of a component reads them)
  let c = roomCache.get(inputs); if (!c) { c = readRoomsUncached(inputs); roomCache.set(inputs, c); }
  return c;
}
function readRoomsUncached(inputs: ResolvedInputs | undefined): RoomContext {
  const roomSets = payloads<LooseRoomSet>(inputs, 'rooms').filter(r => Array.isArray(r.rooms));
  const levels = payloads<LooseLevel>(inputs, 'level');
  const surfaceSets = payloads<{ surfaces: LooseSurface[] }>(inputs, 'surfaces').filter(s => Array.isArray(s.surfaces));
  const defs = payloads<LooseLevelDefs>(inputs, 'levelDefs').flatMap(d => (Array.isArray(d.levels) ? d.levels : []));
  const sol = levels.map(l => l.solution).find(s => s && Array.isArray(s.rooms) && Array.isArray(s.surfaces));
  const lvl = levels[0]?.level;
  const ceiling = lvl?.ceiling_mm ?? sol?.level?.ceiling?.v ?? defs[0]?.ceiling_mm;
  const elevation = lvl?.ffl_mm ?? lvl?.elevation_mm ?? sol?.level?.elevation?.v ?? defs[0]?.ffl_mm ?? defs[0]?.elevation_mm ?? 0;
  const out: RoomGeo[] = [];
  const seen = new Set<string>();
  const axisOf = new Map<string, 'x' | 'y'>();
  for (const l of levels) for (const w of l.walls ?? []) if (w.axis) axisOf.set(w.id ?? lastSeg(w.urn), w.axis);

  if (sol) {
    for (const r of sol.rooms) {
      const rs = roomSets.flatMap(s => s.rooms).find(x => (x.id ?? lastSeg(x.urn)) === r.id);
      const walls: WallGeo[] = [];
      for (const s of sol.surfaces.filter(x => x.room === r.id && x.kind === 'wall' && x.frame)) {
        const id = lastSeg(s.urn).split('.').pop() ?? s.urn;
        const a: Pt = [s.frame!.origin[0], s.frame!.origin[1]], dir = unit([s.frame!.u[0], s.frame!.u[1]]);
        const w = s.width?.v ?? 0, b = add(a, mul(dir, w));
        walls.push({ id, surface: `${r.id}.${id}`, a: [r1(a[0]), r1(a[1])], b: [r1(b[0]), r1(b[1])], length: r1(w), dir, n: inwardNormal(a, b, r.polygon), corners: s.corners ?? [`N${walls.length + 1}`, `N${walls.length + 2}`], ...(s.face?.wall ? { host: s.face.wall } : {}) });
      }
      const openings: OpeningGeo[] = [];
      for (const o of sol.openings.filter(x => x.rooms.includes(r.id))) {
        const surf = sol.surfaces.find(s => s.room === r.id && s.kind === 'wall' && s.openings?.some(q => q.id === o.id));
        const wid = surf ? lastSeg(surf.urn).split('.').pop() : undefined;
        const wall = walls.find(w => w.id === wid);
        const ol = surf?.openings?.find(q => q.id === o.id)?.outline ?? [];
        const us = ol.map(q => q[0]);
        const u0 = us.length ? Math.min(...us) : 0, u1 = us.length ? Math.max(...us) : o.width.v;
        const kind = (['door', 'window', 'passage', 'niche'].includes(o.kind) ? o.kind : 'passage') as OpeningGeo['kind'];
        let hinge: OpeningGeo['hinge'], intoRoom: boolean | undefined, swingKnown = false;
        if (kind === 'door' && wall && o.swing !== 'none') {
          const hw = sol.walls.find(x => x.id === o.host);
          if (hw) {
            const hd = unit(sub(hw.b, hw.a));
            const sideN = mul(sidePlusNormal(hw.a, hw.b, axisOf.get(hw.id)), o.side ?? 1);
            intoRoom = dot(sideN, wall.n) > 0;
            const hingeAlong = (o.swing ?? 'L') === 'L' ? o.along.v : o.along.v + o.width.v;
            const hp = add(hw.a, mul(hd, hingeAlong));
            const uh = dot(sub(hp, wall.a), wall.dir);
            hinge = Math.abs(uh - u0) <= Math.abs(uh - u1) ? 'a' : 'b';
            swingKnown = o.swing !== undefined;
          } else { hinge = 'a'; intoRoom = true; }
        }
        openings.push({ id: o.id, label: displayOpeningName({ kind: o.kind, swing: o.swing, width: o.width.v, height: o.head.v - o.sill.v, label: o.label, id: o.id }, o.rooms.map(rid => sol.rooms.find(x => x.id === rid)?.name)) || o.id, kind, ...(wall ? { wall: wall.id } : {}), u0: r1(u0), u1: r1(u1), sill: o.sill.v, head: o.head.v, ...(hinge ? { hinge } : {}), ...(intoRoom !== undefined ? { intoRoom } : {}), swingKnown });
      }
      const ch = rs?.clearHeight_mm ?? r.clearHeight?.v ?? ceiling;
      seen.add(r.id);
      out.push({
        id: r.id, urn: rs?.urn ?? r.id, number: r.number, name: r.name, level: sol.level?.id ?? rs?.level ?? 'L0', polygon: r.polygon,
        clearHeight: ch ?? 2600, clearHeightKnown: ch !== undefined, corners: r.corners ?? walls.map(w => ({ name: w.corners[0], at: w.a })),
        walls: walls.length ? walls : wallsFromPolygon(r.id, r.polygon), openings, elevation, source: 'solution',
      });
    }
  }
  for (const rs of roomSets.flatMap(s => s.rooms)) {
    const id = rs.id ?? lastSeg(rs.urn);
    if (seen.has(id)) continue;
    seen.add(id);
    const surfs = surfaceSets.flatMap(s => s.surfaces).filter(s => lastSeg(s.room) === id && s.kind === 'wall' && s.frame3d);
    let walls: WallGeo[]; const openings: OpeningGeo[] = []; let source: RoomGeo['source'] = 'rooms';
    if (surfs.length) {
      source = 'surfaces';
      walls = surfs.map((s, i) => {
        const sid = lastSeg(s.urn).split('.').pop() ?? `S${i + 1}`;
        const a: Pt = [s.frame3d!.origin[0], s.frame3d!.origin[1]], dir = unit([s.frame3d!.u[0], s.frame3d!.u[1]]);
        const w = Math.max(...s.polygon2d.map(q => q[0])) - Math.min(...s.polygon2d.map(q => q[0]));
        const b = add(a, mul(dir, w));
        for (const o of s.openings ?? []) {
          const oid = lastSeg(o.urn), ro = rs.openings.find(x => (x.id ?? lastSeg(x.urn)) === oid);
          const kind = (ro?.type ?? (o.y <= 1 ? 'door' : 'window')) as OpeningGeo['kind'];
          openings.push({ id: oid, label: ro?.label ?? oid, kind, wall: sid, u0: r1(o.x), u1: r1(o.x + o.w), sill: o.y, head: o.y + o.h, ...(kind === 'door' ? { hinge: 'a' as const, intoRoom: true } : {}), swingKnown: false });
        }
        return { id: sid, surface: `${id}.${sid}`, a, b, length: r1(w), dir, n: inwardNormal(a, b, rs.polygon), corners: [`N${i + 1}`, `N${((i + 1) % surfs.length) + 1}`] as [string, string] };
      });
    } else walls = wallsFromPolygon(id, rs.polygon);
    const ch = rs.clearHeight_mm ?? ceiling;
    out.push({
      id, urn: rs.urn, number: rs.number, name: rs.name, level: rs.level, polygon: rs.polygon, clearHeight: ch ?? 2600, clearHeightKnown: ch !== undefined,
      corners: walls.map(w => ({ name: w.corners[0], at: w.a })), walls, openings, elevation, source,
    });
  }
  out.sort((a, b) => a.number - b.number || a.id.localeCompare(b.id));
  return { rooms: out, ...(ceiling !== undefined ? { ceiling } : {}), source: out[0]?.source ?? 'none' };
}

export const wallOf = (room: RoomGeo | undefined, id: string | undefined) => room?.walls.find(w => w.id === id || w.surface === id);
/** Building item 5 (stable references, the IFC pattern): a hosted item names the floor plan wall it sits on (`onWall`,
 *  e.g. 'Z03'); the room-local surface label ('S2') is only a label that can shift when a wall gets a jog. The wall id
 *  wins when this room has a face of that wall (the label picks between two faces of one wall); otherwise the label. */
export function hostWall(room: RoomGeo | undefined, label: string | undefined, onWall?: string): WallGeo | undefined {
  if (onWall && room) {
    const faces = room.walls.filter(w => w.host === onWall);
    if (faces.length) return faces.find(w => w.id === label || w.surface === label) ?? faces[0];
  }
  return wallOf(room, label);
}
/** Plan point on a wall surface: `u` along from its start corner, `off` into the room. */
export const onWall = (w: WallGeo, u: number, off = 0): Pt => { const p = add(add(w.a, mul(w.dir, u)), mul(w.n, off)); return [r1(p[0]), r1(p[1])]; };
/** Rotation (deg) of an item standing with its back to the wall: local +y (front) = the wall's inward normal. */
export const wallRot = (w: WallGeo) => normDeg(angleOf(w.n) - 90);
/** Nearest wall of a room to a plan point: wall, u along it (clamped) and distance from its face. */
export function nearestWall(room: RoomGeo, p: Pt): { wall: WallGeo; u: number; d: number } | undefined {
  let best: { wall: WallGeo; u: number; d: number } | undefined;
  for (const w of room.walls) {
    const u = Math.max(0, Math.min(w.length, dot(sub(p, w.a), w.dir)));
    const d = dot(sub(p, w.a), w.n);
    const dd = distToSegment(p, w.a, w.b);
    if (!best || dd < Math.abs(best.d) + 1e-6) best = { wall: w, u: r1(u), d: r1(d) };
  }
  return best;
}
export const roomAt = (ctx: RoomContext, p: Pt) => ctx.rooms.find(r => pointInPolygon(p, r.polygon));
export const roomById = (ctx: RoomContext, id: string | undefined) => ctx.rooms.find(r => r.id === id || r.urn === id);
/** Door swing sector in plan for a door opening of this room, if the leaf opens into it. A door without a hinged leaf
 *  (floor plan swing 'none': sliding / garage door – no `hinge` here) has no sector (acceptance-5 C: one swing
 *  definition; the floor plan's swing / side decide it, types/floorplan/doorSymbol.ts). */
export function doorSwing(room: RoomGeo, o: OpeningGeo): Pt[] | undefined {
  if (o.kind !== 'door' || !o.wall || !o.hinge || o.intoRoom === false) return undefined;
  const w = wallOf(room, o.wall); if (!w) return undefined;
  const width = o.u1 - o.u0;
  const hinge = onWall(w, o.hinge === 'b' ? o.u1 : o.u0);
  const closed = o.hinge === 'b' ? mul(w.dir, -1) : w.dir;
  return sectorPoly(hinge, width, closed, w.n);
}
/** Clear passage zone in front of an opening (rectangle on the room side, `depth` mm). */
export function openingZone(room: RoomGeo, o: OpeningGeo, depth: number): Pt[] | undefined {
  const w = wallOf(room, o.wall); if (!w) return undefined;
  return [onWall(w, o.u0), onWall(w, o.u1), onWall(w, o.u1, depth), onWall(w, o.u0, depth)];
}

// ───────────────────────────── Drawing2D builder ─────────────────────────────
// Conventions (Drawing2D@1, mm, plan axes): circle = [centre, point on circle]; arc = [centre, start, end];
// dimension = [from, to, (optional) offset point] + text; text = [anchor].
export type D2Kind = 'line' | 'polyline' | 'polygon' | 'circle' | 'arc' | 'text' | 'dimension' | 'hatch';
export interface D2Item { id: string; layer: string; kind: D2Kind; points: Pt[]; text?: string; style?: { stroke?: string; fill?: string; width_mm?: number; dash?: number[] }; pick?: string }
export class D2 {
  items: D2Item[] = [];
  private n = 0;
  constructor(public layers: { id: string; name: string }[]) {}
  add(layer: string, kind: D2Kind, points: Pt[], extra: Partial<Pick<D2Item, 'text' | 'style' | 'pick' | 'id'>> = {}) {
    const { id, ...rest } = extra;
    this.items.push({ id: id ?? `${layer}-${++this.n}`, layer, kind, points: points.map(p => [r1(p[0]), r1(p[1])] as Pt), ...rest });
  }
  /** Rooms, opening gaps and door swings as a thin background. */
  rooms(ctx: RoomContext, layer = 'rooms') {
    for (const r of ctx.rooms) {
      this.add(layer, 'polygon', r.polygon, { style: { stroke: '#111827', width_mm: 0.5 } });
      const b = bbox(r.polygon);
      this.add(layer, 'text', [[(b[0] + b[2]) / 2, b[1] + 250]], { text: `${r.id} ${r.name}` });
      for (const o of r.openings) {
        const w = wallOf(r, o.wall); if (!w) continue;
        this.add(layer, 'line', [onWall(w, o.u0), onWall(w, o.u1)], { style: { stroke: '#FFFFFF', width_mm: 1.2 } });
        const sw = doorSwing(r, o);
        if (sw) this.add(layer, 'polyline', sw, { style: { stroke: '#6B7280', width_mm: 0.18, dash: [3, 2] } });
      }
    }
  }
  payload(status: 'project' | 'derived' | 'to_verify' = 'project') {
    return { units: 'mm' as const, layers: this.layers.map(l => ({ ...l, visible: true })), items: this.items, status };
  }
}
