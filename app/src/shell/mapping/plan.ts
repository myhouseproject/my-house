// Room sides, corners and openings read from a Geometry.Level@1.1 payload (what a floor plan publishes), for the
// sketch view and phone Capture. Convention (kernel api.ts RoomTag.s1): sides are numbered
// clockwise as drawn (y down) starting with S1 = the side holding the room's entrance door (else the first polygon
// edge); corner N(k) is the start of S(k). When the payload carries explicit `corners` (requested from the kernel as
// Geometry.Level 1.2) they win. NOTE: types/survey/plan.ts holds the same reader for phone Capture
// (the shell reaches types only through the registry); keep both in step.
export type Pt = [number, number];

/** The part of Geometry.Level@1.1 we read (all optional beyond 1.0 – degrade gracefully). */
export interface PlanLevelLike {
  level?: { id?: string; name?: string; ceiling_mm?: number };
  walls: { urn: string; id?: string; group?: string; kind?: string; axis?: 'x' | 'y'; rect?: [number, number, number, number]; footprint?: Pt[]; thickness_mm?: number; length_mm?: number; status?: string }[];
  openings: { urn: string; id?: string; type?: string; host?: string; rect?: [number, number, number, number]; footprint?: Pt[]; along_mm?: number; width_mm?: number; sill_mm?: number; head_mm?: number; rooms?: number[]; label?: string; status?: string }[];
  rooms: { urn: string; id?: string; number?: number; name?: string; polygon: Pt[]; area_m2?: number; clearHeight_mm?: number; status?: string; corners?: { name: string; at: Pt }[] }[];
}

export interface SideOpening { id: string; type: string; from: number; to: number; width: number }
export interface RoomSide {
  name: string;                                  // 'S1'
  element: string;                               // 'R01.S1'
  a: Pt; b: Pt; length: number;
  axis: 'x' | 'y';                               // direction of the side
  wall?: { id: string; side: -1 | 1 };          // wall face the side lies on (side: −1 smaller coordinate, +1 larger)
  walls: { id: string; side: -1 | 1 }[];        // every wall with a face on this side (a side may run over several walls and gaps)
  openings: SideOpening[];                       // along the side, measured from corner a
}
export interface RoomGeom {
  id: string; number?: number; name: string; element: string;
  polygon: Pt[]; corners: { name: string; element: string; at: Pt }[]; sides: RoomSide[];
  clearHeight_mm?: number; area_m2?: number; status?: string;
}

const idOf = (x: { id?: string; urn: string }) => x.id ?? x.urn.slice(x.urn.indexOf('#') + 1);
const rectOf = (x: { rect?: [number, number, number, number]; footprint?: Pt[] }): [number, number, number, number] | undefined => {
  if (x.rect) return x.rect;
  if (!x.footprint?.length) return undefined;
  const xs = x.footprint.map(p => p[0]), ys = x.footprint.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
const r1 = (v: number) => Math.round(v * 10) / 10;

export function isPlanLevel(v: unknown): v is PlanLevelLike {
  const o = v as PlanLevelLike | null;
  return !!o && typeof o === 'object' && Array.isArray(o.walls) && Array.isArray(o.rooms) && Array.isArray(o.openings);
}

/** Rooms with sides S1…Sn, corners N1…Nn, the wall face under each side and the openings along it. */
export function roomsOf(level: PlanLevelLike, tol = 2): RoomGeom[] {
  return level.rooms.map(r => {
    const id = idOf(r), poly = r.corners ? r.polygon : orderFromDoor(level, r, tol);
    const corners = (r.corners ?? poly.map((at, i) => ({ name: `N${i + 1}`, at }))).map(c => ({ ...c, element: `${id}.${c.name}` }));
    const sides: RoomSide[] = poly.map((a, i) => {
      const b = poly[(i + 1) % poly.length], horizontal = Math.abs(a[1] - b[1]) <= tol, axis: 'x' | 'y' = horizontal ? 'x' : 'y';
      const lo = horizontal ? Math.min(a[0], b[0]) : Math.min(a[1], b[1]), hi = horizontal ? Math.max(a[0], b[0]) : Math.max(a[1], b[1]);
      const c = horizontal ? a[1] : a[0];
      let wall: RoomSide['wall'];
      let best = 0;
      const walls: RoomSide['walls'] = [];
      for (const w of level.walls) {
        const q = rectOf(w); if (!q) continue;
        const [qlo, qhi, f0, f1] = horizontal ? [q[0], q[2], q[1], q[3]] : [q[1], q[3], q[0], q[2]];
        const overlap = Math.min(hi, qhi) - Math.max(lo, qlo);
        if (overlap <= 1) continue;
        const side: -1 | 1 | 0 = Math.abs(f1 - c) <= tol ? 1 : Math.abs(f0 - c) <= tol ? -1 : 0;
        if (!side) continue;
        walls.push({ id: idOf(w), side });
        if (overlap > best) { wall = { id: idOf(w), side }; best = overlap; }
      }
      const dir = horizontal ? Math.sign(b[0] - a[0]) || 1 : Math.sign(b[1] - a[1]) || 1;
      const start = horizontal ? a[0] : a[1];
      const openings: SideOpening[] = [];
      for (const o of level.openings) {
        const q = rectOf(o); if (!q) continue;
        const [qlo, qhi, f0, f1] = horizontal ? [q[0], q[2], q[1], q[3]] : [q[1], q[3], q[0], q[2]];
        const onSide = (wall && o.host && (o.host === wall.id || o.host.endsWith('#' + wall.id))) || (c >= f0 - tol - 1 && c <= f1 + tol + 1);
        if (!onSide || Math.min(hi, qhi) - Math.max(lo, qlo) <= 1) continue;
        const d0 = (qlo - start) * dir, d1 = (qhi - start) * dir;
        openings.push({ id: idOf(o), type: o.type ?? 'door', from: r1(Math.min(d0, d1)), to: r1(Math.max(d0, d1)), width: r1(o.width_mm ?? qhi - qlo) });
      }
      openings.sort((p, q) => p.from - q.from);
      return { name: `S${i + 1}`, element: `${id}.S${i + 1}`, a, b, length: r1(Math.hypot(b[0] - a[0], b[1] - a[1])), axis, ...(wall ? { wall } : {}), walls, openings };
    });
    return { id, ...(r.number !== undefined ? { number: r.number } : {}), name: r.name ?? id, element: id, polygon: poly, corners, sides,
      ...(r.clearHeight_mm !== undefined ? { clearHeight_mm: r.clearHeight_mm } : {}), ...(r.area_m2 !== undefined ? { area_m2: r.area_m2 } : {}), ...(r.status ? { status: r.status } : {}) };
  });
}

/** Polygon re-ordered clockwise (y down = positive shoelace) and rotated so that vertex 0 starts the door side. */
export function orderFromDoor(level: PlanLevelLike, r: PlanLevelLike['rooms'][number], tol = 2): Pt[] {
  let poly = [...r.polygon];
  let a2 = 0;
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a2 += p[0] * q[1] - q[0] * p[1]; }
  if (a2 < 0) poly = poly.reverse();
  const doors = level.openings.filter(o => (o.type ?? 'door') === 'door' && (r.number === undefined || !o.rooms || o.rooms.includes(r.number)));
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], horizontal = Math.abs(a[1] - b[1]) <= tol;
    const lo = horizontal ? Math.min(a[0], b[0]) : Math.min(a[1], b[1]), hi = horizontal ? Math.max(a[0], b[0]) : Math.max(a[1], b[1]), c = horizontal ? a[1] : a[0];
    const hit = doors.some(o => {
      const q = rectOf(o); if (!q) return false;
      const [qlo, qhi, f0, f1] = horizontal ? [q[0], q[2], q[1], q[3]] : [q[1], q[3], q[0], q[2]];
      return c >= f0 - tol - 1 && c <= f1 + tol + 1 && Math.min(hi, qhi) - Math.max(lo, qlo) > 1;
    });
    if (hit) return [...poly.slice(i), ...poly.slice(0, i)];
  }
  return poly;
}

/** Current plan value for a target hint (used for the Δ shown on the phone and in the sketch). */
export function planValue(level: PlanLevelLike, rooms: RoomGeom[], t: { element: string; quantity: string; from?: string; to?: string }): number | undefined {
  const room = rooms.find(r => r.element === t.element || t.element.startsWith(r.element + '.'));
  if (t.quantity === 'length') return room?.sides.find(s => s.element === t.element)?.length;
  if (t.quantity === 'height') return rooms.find(r => r.element === t.element)?.clearHeight_mm;
  if (t.quantity === 'diagonal' && room && t.from && t.to) {
    const a = room.corners.find(c => c.element === t.from)?.at, b = room.corners.find(c => c.element === t.to)?.at;
    return a && b ? r1(Math.hypot(b[0] - a[0], b[1] - a[1])) : undefined;
  }
  if (t.quantity === 'thickness') {
    const ws = level.walls.filter(w => idOf(w) === t.element || w.group === t.element || idOf(w).startsWith(t.element + '.'));
    return ws[0]?.thickness_mm;
  }
  const o = level.openings.find(x => idOf(x) === t.element);
  if (!o) return undefined;
  if (t.quantity === 'width') return o.width_mm;
  if (t.quantity === 'sill') return o.sill_mm;
  if (t.quantity === 'head') return o.head_mm;
  if (t.quantity === 'offset' && t.from) {
    for (const r of rooms) {
      const ci = r.corners.findIndex(c => c.element === t.from);
      if (ci < 0) continue;
      for (const s of [r.sides[ci], r.sides[(ci - 1 + r.sides.length) % r.sides.length]]) {
        const op = s.openings.find(x => x.id === t.element);
        if (!op) continue;
        return s === r.sides[ci] ? op.from : r1(s.length - op.to);
      }
    }
  }
  return undefined;
}
