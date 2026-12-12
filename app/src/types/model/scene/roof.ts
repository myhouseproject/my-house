// Roof and slab tools (E16-F02-S01): the inspector edits a roof per footprint edge (pitch, overhang, gable end);
// the draft maps onto the model's own `model.putRoof` payload when representable and is previewed locally until saved.
// Plan axes: N = min y edge, S = max y, W = min x, E = max x (plan drawn north-up, y down). Lengths mm.
import type { P3, Rect, RoofEdgeS } from '../model';
import type { ModelCommands, Pt } from './routing';

export type Side = 'N' | 'E' | 'S' | 'W';
export const SIDES: Side[] = ['N', 'E', 'S', 'W'];
export interface RoofEdge { side: Side; slope: boolean; pitchDeg: number; overhang: number }
export interface RoofDraft { id: string; level: string; edges: RoofEdge[]; footprint?: Pt[] }
/** Roof shape (level-independent); `toPutRoof` adds the level and the payload naming of model.putRoof. */
export interface RoofPayload { id: string; kind: 'gable' | 'hip' | 'mono' | 'flat'; pitchDeg: number; overhang: number; ridgeAxis?: 'x' | 'y'; footprint?: Pt[];
  /** Per-side slopes (R2): override kind / pitch / overhang when present – always passed through on a put. */
  edges?: RoofEdgeS[];
  /** Flat roof build-up and parapet (mm; rebuild bug 7) – passed through on every put so an edit never drops them. */
  buildup?: number; parapet?: number }
const flatOf = (r: { buildup?: number; parapet?: number }) => ({ ...(r.buildup !== undefined ? { buildup_mm: r.buildup } : {}), ...(r.parapet !== undefined ? { parapet_mm: r.parapet } : {}) });
export const toPutRoof = (r: RoofPayload, level: string): ModelCommands['model.putRoof'] =>
  ({ id: r.id, level, kind: r.kind, pitchDeg: r.pitchDeg, overhang_mm: r.overhang, ...(r.ridgeAxis && (r.kind === 'gable' || r.kind === 'mono') ? { ridgeAxis: r.ridgeAxis } : {}), ...(r.footprint ? { footprint: r.footprint } : {}), ...(r.edges ? { edges: r.edges.map(e => ({ ...e })) } : {}), ...flatOf(r) });
/** A stored model roof (model.yaml) → the put payload, per-side data included (never dropped on an edit). */
export const payloadOfRoof = (r: { id: string; kind: RoofPayload['kind']; pitchDeg: { value: number }; overhang_mm: { value: number }; ridgeAxis?: 'x' | 'y'; footprint?: Pt[]; edges?: RoofEdgeS[]; buildup_mm?: number; parapet_mm?: number }): RoofPayload =>
  ({ id: r.id, kind: r.kind, pitchDeg: r.pitchDeg.value, overhang: r.overhang_mm.value, ...(r.ridgeAxis ? { ridgeAxis: r.ridgeAxis } : {}), ...(r.footprint ? { footprint: r.footprint } : {}), ...(r.edges ? { edges: r.edges.map(e => ({ ...e })) } : {}),
    ...(r.buildup_mm !== undefined ? { buildup: r.buildup_mm } : {}), ...(r.parapet_mm !== undefined ? { parapet: r.parapet_mm } : {}) });
/** A stored model roof (model.yaml) → draft. */
export const roofFromModel = (r: { id: string; level: string; kind: RoofPayload['kind']; pitchDeg: { value: number }; overhang_mm: { value: number }; ridgeAxis?: 'x' | 'y'; footprint?: Pt[] }): RoofDraft =>
  roofFromPayload({ id: r.id, kind: r.kind, pitchDeg: r.pitchDeg.value, overhang: r.overhang_mm.value, ...(r.ridgeAxis ? { ridgeAxis: r.ridgeAxis } : {}), ...(r.footprint ? { footprint: r.footprint } : {}) }, r.level);

/** Ridge of a new gable roof: along the longer side of the footprint – the kernel's default when no axis is stored and
 *  the assumption the sections make when they draw the roof from Geometry.Building (outline, pitch, ridge height). */
export const defaultRidgeAxis = (ext: Rect | null): 'x' | 'y' => (ext && ext[3] - ext[1] > ext[2] - ext[0] ? 'y' : 'x');

export const defaultRoof = (id: string, level: string, kind: RoofPayload['kind'] = 'gable', pitchDeg = 38, overhang = 500, ridgeAxis: 'x' | 'y' = 'x'): RoofDraft =>
  roofFromPayload({ id, kind, pitchDeg, overhang, ridgeAxis }, level);

/** Existing payload → per-edge draft. */
export function roofFromPayload(r: RoofPayload, level: string): RoofDraft {
  const slopeOf = (s: Side) => {
    if (r.kind === 'flat') return false;
    if (r.kind === 'hip') return true;
    const alongX = (r.ridgeAxis ?? 'x') === 'x';
    if (r.kind === 'gable') return alongX ? s === 'N' || s === 'S' : s === 'E' || s === 'W';
    return alongX ? s === 'S' : s === 'E';      // mono: low side S (ridge x) or E (ridge y)
  };
  return { id: r.id, level, edges: SIDES.map(side => ({ side, slope: slopeOf(side), pitchDeg: r.kind === 'flat' ? 0 : r.pitchDeg, overhang: r.overhang })), ...(r.footprint ? { footprint: r.footprint } : {}) };
}

export type RoofMapping = { ok: true; roof: RoofPayload } | { ok: false; reason: 'pitch-differs' | 'overhang-differs' | 'adjacent-slopes' | 'pitch-range' };

/** Per-edge draft → frozen payload. Different pitches/overhangs per edge or a two-adjacent-slope roof are not
 *  expressible in floorplan.upsertRoof@R1 (interface request filed) and are refused with a reason. */
export function roofPayload(d: RoofDraft): RoofMapping {
  const e = Object.fromEntries(d.edges.map(x => [x.side, x])) as Record<Side, RoofEdge>;
  const sloped = SIDES.filter(s => e[s]?.slope);
  const overhangs = new Set(d.edges.map(x => x.overhang));
  if (overhangs.size > 1) return { ok: false, reason: 'overhang-differs' };
  const overhang = d.edges[0]?.overhang ?? 0;
  const pitches = new Set(sloped.map(s => e[s].pitchDeg));
  if (pitches.size > 1) return { ok: false, reason: 'pitch-differs' };
  const pitchDeg = sloped.length ? e[sloped[0]].pitchDeg : 0;
  if (sloped.length && (pitchDeg <= 0 || pitchDeg >= 75)) return { ok: false, reason: 'pitch-range' };
  const base = { id: d.id, pitchDeg, overhang, ...(d.footprint ? { footprint: d.footprint } : {}) };
  if (sloped.length === 0) return { ok: true, roof: { ...base, kind: 'flat', pitchDeg: 0 } };
  if (sloped.length === 4) return { ok: true, roof: { ...base, kind: 'hip' } };
  if (sloped.length === 1) return { ok: true, roof: { ...base, kind: 'mono', ridgeAxis: sloped[0] === 'N' || sloped[0] === 'S' ? 'x' : 'y' } };
  if (sloped.length === 2 && ((e.N.slope && e.S.slope) || (e.E.slope && e.W.slope))) return { ok: true, roof: { ...base, kind: 'gable', ridgeAxis: e.N.slope ? 'x' : 'y' } };
  return { ok: false, reason: 'adjacent-slopes' };
}

type Tri = [P3, P3, P3];

/** Preview triangles (project metres) of a representable roof over a rectangular footprint (mm) at wall top z (mm). */
export function roofPreview(roof: RoofPayload, rect: Rect, zTop: number): Tri[] {
  const o = roof.overhang, m = (v: number) => v / 1000;
  const x0 = rect[0] - o, y0 = rect[1] - o, x1 = rect[2] + o, y1 = rect[3] + o, z = zTop;
  // eaves drop by the overhang run so the roof plane passes over the wall line at zTop
  const t = Math.tan((roof.pitchDeg * Math.PI) / 180), ze = z - o * t;
  const P = (x: number, y: number, h: number): P3 => [m(x), m(y), m(h)];
  const quad = (a: P3, b: P3, c: P3, d: P3): Tri[] => [[a, b, c], [a, c, d]];
  const W = x1 - x0, D = y1 - y0, xm = (x0 + x1) / 2, ym = (y0 + y1) / 2;
  if (roof.kind === 'flat') { const h = z + 200; return quad(P(x0, y0, h), P(x1, y0, h), P(x1, y1, h), P(x0, y1, h)); }
  if (roof.kind === 'gable') {
    if ((roof.ridgeAxis ?? 'x') === 'x') {
      const h = ze + (D / 2) * t;
      return [...quad(P(x0, y0, ze), P(x1, y0, ze), P(x1, ym, h), P(x0, ym, h)), ...quad(P(x0, y1, ze), P(x1, y1, ze), P(x1, ym, h), P(x0, ym, h)),
        [P(x0, y0, ze), P(x0, y1, ze), P(x0, ym, h)], [P(x1, y0, ze), P(x1, y1, ze), P(x1, ym, h)]];
    }
    const h = ze + (W / 2) * t;
    return [...quad(P(x0, y0, ze), P(x0, y1, ze), P(xm, y1, h), P(xm, y0, h)), ...quad(P(x1, y0, ze), P(x1, y1, ze), P(xm, y1, h), P(xm, y0, h)),
      [P(x0, y0, ze), P(x1, y0, ze), P(xm, y0, h)], [P(x0, y1, ze), P(x1, y1, ze), P(xm, y1, h)]];
  }
  if (roof.kind === 'mono') {
    // low side: S (ridge x) or E (ridge y); rises towards the opposite side
    if ((roof.ridgeAxis ?? 'x') === 'x') {
      const h = ze + D * t;
      return [...quad(P(x0, y1, ze), P(x1, y1, ze), P(x1, y0, h), P(x0, y0, h)), [P(x0, y0, ze), P(x0, y1, ze), P(x0, y0, h)], [P(x1, y0, ze), P(x1, y1, ze), P(x1, y0, h)]];
    }
    const h = ze + W * t;
    return [...quad(P(x1, y0, ze), P(x1, y1, ze), P(x0, y1, h), P(x0, y0, h)), [P(x0, y0, ze), P(x1, y0, ze), P(x0, y0, h)], [P(x0, y1, ze), P(x1, y1, ze), P(x0, y1, h)]];
  }
  // hip: ridge along the longer side
  if (W >= D) {
    const h = ze + (D / 2) * t, a = x0 + D / 2, b = x1 - D / 2;
    return [...quad(P(x0, y0, ze), P(x1, y0, ze), P(b, ym, h), P(a, ym, h)), ...quad(P(x0, y1, ze), P(x1, y1, ze), P(b, ym, h), P(a, ym, h)),
      [P(x0, y0, ze), P(x0, y1, ze), P(a, ym, h)], [P(x1, y0, ze), P(x1, y1, ze), P(b, ym, h)]];
  }
  const h = ze + (W / 2) * t, a = y0 + W / 2, b = y1 - W / 2;
  return [...quad(P(x0, y0, ze), P(x0, y1, ze), P(xm, b, h), P(xm, a, h)), ...quad(P(x1, y0, ze), P(x1, y1, ze), P(xm, b, h), P(xm, a, h)),
    [P(x0, y0, ze), P(x1, y0, ze), P(xm, a, h)], [P(x0, y1, ze), P(x1, y1, ze), P(xm, b, h)]];
}

// ---------- slabs ----------
export type SlabPayload = ModelCommands['model.putSlab'];
/** `over`: the slab above the storey (strop nad kondygnacją, under the roof). */
export interface SlabDraft { id: string; level: string; thickness: number; boundary: 'outer-core' | 'outer-finish' | 'room'; room?: string; holes?: Pt[][]; over?: boolean }

export function slabPayload(d: SlabDraft, roomPolygon?: Pt[]): { ok: true; slab: SlabPayload } | { ok: false; reason: 'no-room' | 'thickness' } {
  if (!(d.thickness > 0 && d.thickness <= 1000)) return { ok: false, reason: 'thickness' };
  const holes = { ...(d.holes?.length ? { holes: d.holes } : {}), ...(d.over ? { over: true } : {}) };
  if (d.boundary === 'room') {
    // a chosen room is referenced (its outline stays the floor plan's); only an own outline is stored as a loop
    if (d.room) return { ok: true, slab: { id: d.id, level: d.level, thickness_mm: d.thickness, room: d.room, ...holes } };
    if (!roomPolygon || roomPolygon.length < 3) return { ok: false, reason: 'no-room' };
    return { ok: true, slab: { id: d.id, level: d.level, thickness_mm: d.thickness, loop: roomPolygon.map(p => [p[0], p[1]] as Pt), ...holes } };
  }
  return { ok: true, slab: { id: d.id, level: d.level, thickness_mm: d.thickness, follow: d.boundary, ...holes } };
}

/** A stored model slab → draft (a custom loop is kept as `room` boundary without a room – shown as "own outline"). */
export const slabFromModel = (s: { id: string; level: string; thickness_mm: { value: number }; boundary: { follow: 'outer-core' | 'outer-finish' } | { loop: Pt[] } | { room: string }; holes?: Pt[][]; over?: boolean }): SlabDraft & { loop?: Pt[] } =>
  ({ id: s.id, level: s.level, thickness: s.thickness_mm.value, boundary: 'follow' in s.boundary ? s.boundary.follow : 'room', ...('loop' in s.boundary ? { loop: s.boundary.loop } : {}), ...('room' in s.boundary ? { room: s.boundary.room } : {}), ...(s.holes?.length ? { holes: s.holes } : {}), ...(s.over ? { over: true } : {}) });

/** Next free id with a prefix ('RF1', 'SL2'). */
export function nextId(prefix: string, taken: Iterable<string>): string {
  const t = new Set(taken);
  for (let i = 1; ; i++) if (!t.has(`${prefix}${i}`)) return `${prefix}${i}`;
}
