// Scene3D generation from the assembled building (computed in project mm, published in metres, z up).
// Node ids are stable functions of element URNs; every node carries the element URN (`pick`, `element`), the owning
// component (`owner`, for EditorProps.dispatchTo), `level`, `kind`, layer `materials` and `status`.
import type { BuildingSolution, Loop, PlanSolution, Status } from '../../kernel/api';
import type { SolvedRoofEx } from '../../kernel/building/roof';
import type { SolvedSlabEx } from '../../kernel/building/slab';
import type { SolvedStairEx } from '../../kernel/building/stair';
import { parseUrn } from '../../sdk';
import type { ModelColumn, ModelRailing, ModelRoof, ModelStair, P2, P3, Scene3D, SceneKind, SceneMaterial, SceneNode } from './model';
import { edgeRoof } from './roofedges';
import { BAR_PITCH_MM, drawnRailRun, stairRailRuns, type RailRun } from './railings';
import { placeRoofWindows, roofPlanesOf, type PlacedRoofWindow } from './roofwindows';
import { elementStage } from '../../contracts/stages';

/** Scene materials by node material id; unknown ids fall back to grey. */
export const SCENE_MATERIALS: Record<string, Omit<SceneMaterial, 'id'>> = {
  wall_core: { color: '#e9e5dd', roughness: 0.9 }, exterior: { color: '#e9e5dd', roughness: 0.9 }, structural: { color: '#e4dfd6', roughness: 0.9 },
  partition: { color: '#f2efe9', roughness: 0.9 }, column: { color: '#d9d4ca', roughness: 0.9 }, frozen: { color: '#d8cfc0', roughness: 0.9 },
  floor: { color: '#cdbfa8', roughness: 0.9 }, glass: { color: '#9fc6d8', roughness: 0.05, opacity: 0.45 },
  slab: { color: '#c9c4bb', roughness: 0.95 }, roof: { color: '#8a4b3c', roughness: 0.8 }, gable: { color: '#e9e5dd', roughness: 0.9 }, stair: { color: '#b89a74', roughness: 0.7 },
  frame: { color: '#3d4247', roughness: 0.5 }, door_leaf: { color: '#6b4a2f', roughness: 0.6 }, garage_door: { color: '#5d636b', roughness: 0.5 },
  railing: { color: '#2f3337', roughness: 0.45 }, railing_panel: { color: '#d8d4cc', roughness: 0.7 },
  post_timber: { color: '#a5774b', roughness: 0.75 }, post_steel: { color: '#4a4f55', roughness: 0.45 }, post_concrete: { color: '#bdbab3', roughness: 0.95 },
};
const DEFAULT_MATERIAL: Omit<SceneMaterial, 'id'> = { color: '#dddddd', roughness: 0.9 };

/** mm (0.1 mm grid) → m, without float noise. */
const m = (mm: number) => { const r = Math.round(mm * 10) / 10000; return Object.is(r, -0) ? 0 : r; };
const m2 = (p: P2): P2 => [m(p[0]), m(p[1])];
const r6 = (v: number) => { const r = Math.round(v * 1e6) / 1e6; return Object.is(r, -0) ? 0 : r; };

export interface SceneInput {
  building: BuildingSolution;
  urn: (levelId: string, element: string) => string;     // element URN (floor plan elements or model-owned)
  cut: number | null;
  /** The model's own roofs: those with per-edge `edges` are drawn exactly (roofedges.ts). */
  roofs?: ModelRoof[];
  /** The model's stairs (their railing setting) and drawn railings (E11-F02-S01). */
  stairs?: ModelStair[];
  railings?: ModelRailing[];
  /** Posts and columns (E11-F03-S01). */
  columns?: ModelColumn[];
}

// ---------- walls with openings ----------
/** Wall frame: origin, unit vector along the wall (s) and across it (t), plan mm. */
export interface WallFrame { o: P2; u: P2; n: P2 }
const toUV = (f: WallFrame, p: readonly number[]): P2 => { const dx = p[0] - f.o[0], dy = p[1] - f.o[1]; return [dx * f.u[0] + dy * f.u[1], dx * f.n[0] + dy * f.n[1]]; };
const fromUV = (f: WallFrame, [s, t]: P2): P2 => [Math.round((f.o[0] + s * f.u[0] + t * f.n[0]) * 10) / 10, Math.round((f.o[1] + s * f.u[1] + t * f.n[1]) * 10) / 10];
function frameOf(a: readonly number[], b: readonly number[]): WallFrame | null {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
  if (l < 1) return null;
  return { o: [a[0], a[1]], u: [dx / l, dy / l], n: [-dy / l, dx / l] };
}
const signedArea = (p: Loop) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
const ccwLoop = (p: Loop): Loop => (signedArea(p) < 0 ? [...p].reverse() : p);
/** Sutherland–Hodgman: the part of a (wall) outline in frame coordinates with a ≤ s ≤ b. */
export function clipBand(poly: P2[], a: number, b: number): P2[] {
  const clip = (pts: P2[], keep: (p: P2) => number): P2[] => {
    const out: P2[] = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length], dp = keep(p), dq = keep(q);
      if (dp >= 0) out.push(p);
      if ((dp >= 0) !== (dq >= 0)) { const t = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    }
    return out;
  };
  const r = clip(clip(poly, p => p[0] - a), p => b - p[0]);
  const dedup = r.filter((p, i) => { const q = r[(i + 1) % r.length]; return Math.abs(p[0] - q[0]) > 0.05 || Math.abs(p[1] - q[1]) > 0.05; });
  return dedup;
}

/** Frame profile (face width) and depth of window/door frames, leaf and pane thickness (mm). */
export const FRAME = { width: 60, depth: 80, leaf: 40, glass: 20, garage: 60 } as const;
/** A garage door: a door at least 2.2 m wide or labelled as one. */
export const isGarageDoor = (kind: string, width: number, label?: string) => kind === 'door' && (width >= 2200 || /gara|brama|garage/i.test(label ?? ''));
export interface InfillPart { id: string; material: 'frame' | 'glass' | 'door_leaf' | 'garage_door'; s0: number; s1: number; t0: number; t1: number; z0: number; z1: number }
/** What fills an opening (wall frame coordinates, mm): window = frame (4 members) + pane; door = frame (jambs + head)
 *  + leaf to the floor; garage door = one panel; passages and niches stay open. */
export function openingInfill(kind: string, width: number, label: string | undefined, a: number, b: number, t0: number, t1: number, z0: number, z1: number): InfillPart[] {
  const tc = (t0 + t1) / 2, th = Math.min(FRAME.depth, Math.max(10, t1 - t0)) / 2, fw = Math.min(FRAME.width, (b - a) / 4, (z1 - z0) / 4);
  const fr = (id: string, s0: number, s1: number, za: number, zb: number): InfillPart => ({ id, material: 'frame', s0, s1, t0: tc - th, t1: tc + th, z0: za, z1: zb });
  if (kind === 'window') return [
    fr('frame-l', a, a + fw, z0, z1), fr('frame-r', b - fw, b, z0, z1), fr('frame-b', a + fw, b - fw, z0, z0 + fw), fr('frame-t', a + fw, b - fw, z1 - fw, z1),
    { id: 'glass', material: 'glass', s0: a + fw, s1: b - fw, t0: tc - FRAME.glass / 2, t1: tc + FRAME.glass / 2, z0: z0 + fw, z1: z1 - fw },
  ];
  if (kind !== 'door') return [];
  if (isGarageDoor(kind, width, label)) return [{ id: 'panel', material: 'garage_door', s0: a, s1: b, t0: tc - FRAME.garage / 2, t1: tc + FRAME.garage / 2, z0, z1 }];
  return [
    fr('frame-l', a, a + fw, z0, z1), fr('frame-r', b - fw, b, z0, z1), fr('frame-t', a + fw, b - fw, z1 - fw, z1),
    { id: 'leaf', material: 'door_leaf', s0: a + fw, s1: b - fw, t0: tc - FRAME.leaf / 2, t1: tc + FRAME.leaf / 2, z0, z1: z1 - fw },
  ];
}

const isRect = (o: Loop) => o.length === 4 && o.every((a, i) => { const b = o[(i + 1) % 4]; return Math.abs(a[0] - b[0]) < 0.05 || Math.abs(a[1] - b[1]) < 0.05; });

export function buildScene({ building, urn, cut, roofs = [], stairs = [], railings = [], columns = [] }: SceneInput): Scene3D {
  const railOf = new Map(stairs.map(st => [st.id, st.railing]));
  const edgesOf = new Map(roofs.filter(r => r.edges).map(r => [r.id, r.edges!]));
  const windowsOf = new Map(roofs.filter(r => r.windows?.length).map(r => [r.id, r.windows!]));
  const nodes: SceneNode[] = [], pts: P3[] = [];
  const add = (n: Omit<SceneNode, 'owner' | 'element'> & { element: string; world: P3[] }) => {
    const { world, ...rest } = n;
    const owner = parseUrn(n.element).component;
    nodes.push({ ...rest, ...(owner ? { owner } : {}) });
    pts.push(...world);
  };
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => ({ geometry: { kind: 'box' as const, min: [m(x0), m(y0), m(z0)] as P3, max: [m(x1), m(y1), m(z1)] as P3 }, world: [[x0, y0, z0], [x1, y1, z1]] as P3[] });
  const extrusion = (outline: Loop, z0: number, z1: number, holes: Loop[] = []) => ({
    geometry: { kind: 'extrusion' as const, outline: outline.map(m2), z0: m(z0), z1: m(z1), ...(holes.length ? { holes: holes.map(h => h.map(m2)) } : {}) },
    world: outline.flatMap(([x, y]) => [[x, y, z0], [x, y, z1]] as P3[]),
  });
  /** A block in a wall frame (s along, t across, plan mm): an axis-aligned box when the frame is, else a prism. */
  const prism = (f: WallFrame, s0: number, s1: number, t0: number, t1: number, z0: number, z1: number) => {
    const loop: Loop = [fromUV(f, [s0, t0]), fromUV(f, [s1, t0]), fromUV(f, [s1, t1]), fromUV(f, [s0, t1])];
    if (isRect(loop)) { const xs = loop.map(p => p[0]), ys = loop.map(p => p[1]); return box(Math.min(...xs), Math.min(...ys), z0, Math.max(...xs), Math.max(...ys), z1); }
    return extrusion(ccwLoop(loop), z0, z1);
  };
  const meta = (L: PlanSolution, element: string, kind: SceneKind, status: Status, materials?: string[]) => ({ element, pick: element, level: L.level.id, kind, status, ...(materials?.length ? { materials } : {}) });

  for (const L of building.levels) {
    const z = L.level.elevation.v, lid = L.level.id;
    for (const w of L.walls) {
      const el = urn(lid, w.id), mats = [...new Set(w.layers.map(l => l.material))], mat = SCENE_MATERIALS[w.type] ? w.type : w.kind;
      const zb = z + w.base.v, zt = z + w.top.v, common = { layer: 'structure' as const, material: mat, ...meta(L, el, 'wall', w.status, mats), ...(w.stage ? { stage: w.stage } : {}) };
      const hosted = L.openings.filter(o => o.host === w.id && o.kind !== 'niche' && o.gap.length >= 3);   // a niche is a recess, not a hole
      const rect = isRect(w.outline);
      // wall frame: s along the wall, t across it (rectangles: plan axes; other outlines: the reference line a→b)
      let F: WallFrame | null;
      if (rect) {
        const xs = w.outline.map(p => p[0]), ys = w.outline.map(p => p[1]);
        F = (Math.max(...xs) - Math.min(...xs)) >= (Math.max(...ys) - Math.min(...ys)) ? { o: [0, 0], u: [1, 0], n: [0, 1] } : { o: [0, 0], u: [0, 1], n: [1, 0] };
      } else F = frameOf(w.a, w.b);
      if (!F || !hosted.length) {
        if (rect) { const xs = w.outline.map(p => p[0]), ys = w.outline.map(p => p[1]); add({ id: el, ...common, ...box(Math.min(...xs), Math.min(...ys), zb, Math.max(...xs), Math.max(...ys), zt) }); }
        else add({ id: el, ...common, ...extrusion(w.outline, zb, zt) });
        continue;
      }
      const f = F;
      const uv = w.outline.map(p => toUV(f, p)), ss = uv.map(p => p[0]), ts = uv.map(p => p[1]);
      const lo = Math.min(...ss), hi = Math.max(...ss), tLo = Math.min(...ts), tHi = Math.max(...ts);
      /** The wall between s = a and s = b, from za to zb2: a box (rectangles) or the outline clipped to the band. */
      const piece = (a: number, b: number, za: number, zb2: number) => {
        if (rect) return prism(f, a, b, tLo, tHi, za, zb2);
        const loop = clipBand(uv, a, b).map(p => fromUV(f, p));
        return extrusion(loop, za, zb2);
      };
      const gaps = hosted.map(o => {
        const g = o.gap.map(p => toUV(f, p)), gs = g.map(p => p[0]), gt = g.map(p => p[1]);
        return { o, a: Math.max(lo, Math.min(...gs)), b: Math.min(hi, Math.max(...gs)), t0: Math.max(tLo, Math.min(...gt)), t1: Math.min(tHi, Math.max(...gt)) };
      }).filter(g => g.b - g.a > 0.5).sort((p, q) => p.a - q.a);
      let cur = lo, k = 0;
      for (const g of gaps) {
        if (g.a > cur + 0.5) add({ id: `${el}:s${k++}`, ...common, ...piece(cur, g.a, zb, zt) });
        const oel = urn(lid, g.o.id);
        const z0 = Math.max(zb, z + g.o.sill.v), z1 = Math.min(zt, z + g.o.head.v);
        if (z0 > zb + 0.5) add({ id: `${oel}:below`, ...common, ...piece(g.a, g.b, zb, z0) });
        if (z1 < zt - 0.5) add({ id: `${oel}:above`, ...common, ...piece(g.a, g.b, z1, zt) });
        if (z1 - z0 > 1) for (const d of openingInfill(g.o.kind, g.o.width.v, g.o.label, g.a, g.b, g.t0 > g.t1 ? tLo : g.t0, g.t0 > g.t1 ? tHi : g.t1, z0, z1)) {
          add({ id: `${oel}:${d.id}`, layer: 'openings', material: d.material, ...meta(L, oel, d.material === 'glass' ? 'glass' : 'opening', g.o.status), stage: elementStage(g.o.kind, g.o.stage, w.kind), ...prism(f, d.s0, d.s1, d.t0, d.t1, d.z0, d.z1) });
        }
        cur = Math.max(cur, g.b);
      }
      if (hi > cur + 0.5) add({ id: k ? `${el}:s${k}` : el, ...common, ...piece(cur, hi, zb, zt) });
    }
    for (const f of L.frozen) { const el = urn(lid, f.id); add({ id: el, layer: 'structure', material: 'frozen', ...meta(L, el, 'frozen', f.status), ...extrusion(f.footprint, z + f.base, z + f.top) }); }
    for (const r of L.rooms) {
      const el = urn(lid, r.id);
      add({ id: `${el}.F`, layer: 'finishes', material: 'floor', ...meta(L, el, 'floor', r.status), geometry: { kind: 'polygon', outline: r.polygon.map(m2), z: m(z + 2) }, world: r.polygon.map(([x, y]) => [x, y, z + 2] as P3) });
    }
    for (const s of L.slabs as SolvedSlabEx[]) {
      const el = urn(lid, s.id), z0 = s.top.v - s.thickness.v, z1 = s.top.v;
      // a ceiling slab rising above the wall tops: the part above them is wrapped by the façade (rim on the outer-finish outline)
      const rimFrom = s.rim && s.rimFrom !== undefined && s.rimFrom > z0 + 0.5 && s.rimFrom < z1 - 0.5 ? s.rimFrom : null;
      add({ id: el, layer: 'structure', material: 'slab', ...meta(L, el, 'slab', s.status), ...extrusion(s.outline, z0, rimFrom ?? z1, s.holes) });
      if (rimFrom !== null) add({ id: `${el}:rim`, layer: 'structure', material: 'exterior', ...meta(L, el, 'slab', s.status), ...extrusion(s.rim!, rimFrom, z1, s.holes) });
    }
    for (const r of L.roofs as SolvedRoofEx[]) {
      const el = urn(lid, r.id);
      // a flat roof is a solid build-up on the wall plate (never a sheet lying on the wall tops: rebuild bug 7), with
      // its parapet carried up from the outer walls
      const rw = windowsOf.has(r.id) ? placeRoofWindows(r.id, roofPlanesOf(r, edgesOf.get(r.id)), windowsOf.get(r.id)!).placed : [];
      const holesOf = (i: number) => rw.filter(w => w.plane === i);
      if (r.kind === 'flat' && r.buildup !== undefined) {
        r.planes.forEach((p, i) => add({ id: `${el}:p${i + 1}`, layer: 'roof', material: 'roof', ...meta(L, el, 'roof', r.status), ...extrusion(p.plan, r.base, Math.max(r.base + 1, p.eq[2]), holesOf(i).map(w => ccwLoop(w.plan))) }));
        // roof windows are in the Roof layer (hiding the roof hides them); a flat roof window sits on a 150 mm kerb: frame ring from the roof up, glass on top
        for (const w of rw) {
          const wel = urn(lid, w.id), top = w.zMax, inner = insetCorners(w.world, FRAME.width).map(p => [p[0], p[1]] as P2);
          add({ id: `${wel}:kerb`, layer: 'roof', material: 'frame', ...meta(L, wel, 'opening', r.status), ...extrusion(ccwLoop(w.plan), top, top + 150, [ccwLoop(inner)]) });
          add({ id: `${wel}:glass`, layer: 'roof', material: 'glass', ...meta(L, wel, 'glass', r.status), geometry: { kind: 'polygon', outline: ccwLoop(inner).map(m2), z: m(top + 140) }, world: inner.map(([x, y]) => [x, y, top + 140] as P3) });
        }
        if (r.parapet) add({ id: `${el}:parapet`, layer: 'structure', material: 'exterior', ...meta(L, el, 'roof', r.status), ...extrusion(r.parapet.outer, r.base, r.parapet.top, [r.parapet.inner]) });
        continue;
      }
      const exact = edgesOf.get(r.id) && r.wallPlate?.length >= 3 ? edgeRoof(r.wallPlate as P2[], r.base, edgesOf.get(r.id)!) : null;
      (exact?.planes ?? r.planes ?? []).forEach((p, i) => add({ id: `${el}:p${i + 1}`, layer: 'roof', material: 'roof', ...meta(L, el, 'roof', r.status), ...planar(p.outline3d, true, holesOf(i).map(w => w.world)) }));
      for (const w of rw) roofWindowNodes(w, urn(lid, w.id)).forEach(n => add({ ...n, layer: 'roof', ...meta(L, urn(lid, w.id), n.material === 'glass' ? 'glass' : 'opening', r.status) }));
      (exact?.gables ?? r.gables ?? []).forEach((g, i) => add({ id: `${el}:g${i + 1}`, layer: 'structure', material: 'gable', ...meta(L, el, 'gable', r.status), ...planar(g, false) }));
    }
    for (const s of L.stairs as SolvedStairEx[]) {
      const el = urn(lid, s.id), h = s.riser.v;
      (s.treads ?? []).forEach((t, i) => add({ id: `${el}:t${i + 1}`, layer: 'structure', material: 'stair', ...meta(L, el, 'stair', s.status), ...extrusion(t.outline, t.z - h, t.z) }));
      (s.landings ?? []).forEach((t, i) => add({ id: `${el}:l${i + 1}`, layer: 'structure', material: 'stair', ...meta(L, el, 'landing', s.status), ...extrusion(t.outline, t.z - h, t.z) }));
      for (const run of stairRailRuns(s, railOf.get(s.id), L.walls)) railNodes(run, `${el}:${run.id}`).forEach(n => add({ ...n, ...meta(L, el, 'other', s.status) }));
    }
    for (const c of columns.filter(x => x.level === lid)) {
      const el = urn(lid, c.id), h = c.height_mm ?? L.level.wallTop.v, [x, y] = c.at, d = c.size_mm / 2;
      const outline: Loop = c.shape === 'round' ? Array.from({ length: 16 }, (_, i) => [x + d * Math.cos((i * Math.PI) / 8), y + d * Math.sin((i * Math.PI) / 8)] as [number, number]) : [[x - d, y - d], [x + d, y - d], [x + d, y + d], [x - d, y + d]];
      add({ id: el, layer: 'structure', material: `post_${c.material}`, ...meta(L, el, 'other', 'project'), ...extrusion(outline, z, z + h) });
    }
    for (const r of railings.filter(x => x.level === lid && x.path.length >= 2)) {
      const el = urn(lid, r.id);
      railNodes(drawnRailRun(r, z), el).forEach(n => add({ ...n, ...meta(L, el, 'other', 'project') }));
    }
  }
  const b: Scene3D['bounds'] = pts.length
    ? [[m(Math.min(...pts.map(p => p[0]))), m(Math.min(...pts.map(p => p[1]))), m(Math.min(...pts.map(p => p[2])))], [m(Math.max(...pts.map(p => p[0]))), m(Math.max(...pts.map(p => p[1]))), m(Math.max(...pts.map(p => p[2])))]]
    : [[0, 0, 0], [0, 0, 0]];
  const materials = [...new Set(nodes.map(n => n.material))].sort().map(id => ({ id, ...(SCENE_MATERIALS[id] ?? DEFAULT_MATERIAL) }));
  return { units: 'm', nodes, materials, bounds: b, ...(cut ? { cut: m(cut) } : {}) };
}

/** A planar 3D polygon (mm) as a `polygon` node in a local frame + column-major transform (metres). */
function planar(pts3: P3[], up: boolean, holes3: P3[][] = []): { geometry: { kind: 'polygon'; outline: P2[]; z: number; holes?: P2[][] }; transform: number[]; world: P3[] } {
  const p0 = pts3[0], sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit = (a: P3): P3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const u = unit(sub(pts3[1], p0));
  let n: P3 = [0, 0, 1];
  for (let i = 2; i < pts3.length; i++) { const c = cross(sub(pts3[1], p0), sub(pts3[i], p0)); if (Math.hypot(...c) > 1e-6) { n = unit(c); break; } }
  if (up && n[2] < 0) n = [-n[0], -n[1], -n[2]];
  const v = cross(n, u);
  const local = (p: P3) => { const d = sub(p, p0); return [m(dot(d, u)), m(dot(d, v))] as P2; };
  const outline = pts3.map(local), holes = holes3.map(h => h.map(local));
  return { geometry: { kind: 'polygon', outline, z: 0, ...(holes.length ? { holes } : {}) }, transform: [r6(u[0]), r6(u[1]), r6(u[2]), 0, r6(v[0]), r6(v[1]), r6(v[2]), 0, r6(n[0]), r6(n[1]), r6(n[2]), 0, m(p0[0]), m(p0[1]), m(p0[2]), 1], world: pts3 };
}

/** The corners of a roof window (bottom-left, bottom-right, top-right, top-left) moved `d` mm inwards along its edges. */
function insetCorners(c: P3[], d: number): P3[] {
  const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const unit = (a: P3): P3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const ux = unit(sub(c[1], c[0])), uy = unit(sub(c[3], c[0])), sx = [1, -1, -1, 1], sy = [1, 1, -1, -1];
  return c.map((p, i) => [p[0] + (ux[0] * sx[i] + uy[0] * sy[i]) * d, p[1] + (ux[1] * sx[i] + uy[1] * sy[i]) * d, p[2] + (ux[2] * sx[i] + uy[2] * sy[i]) * d] as P3);
}
/** A roof window on a sloped plane: the frame (a ring 60 mm wide) standing 50 mm proud of the roof, the pane inside it. */
function roofWindowNodes(w: PlacedRoofWindow, el: string): { id: string; element: string; material: 'frame' | 'glass'; geometry: { kind: 'polygon'; outline: P2[]; z: number; holes?: P2[][] }; transform: number[]; world: P3[] }[] {
  const [a, b, , d] = w.world;
  const e1: P3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2: P3 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
  let n: P3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const l = Math.hypot(...n) || 1; n = [n[0] / l, n[1] / l, n[2] / l]; if (n[2] < 0) n = [-n[0], -n[1], -n[2]];
  const lift = (ps: P3[], h: number) => ps.map(p => [p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h] as P3);
  const inner = insetCorners(w.world, FRAME.width);
  return [
    { id: `${el}:frame`, element: el, material: 'frame', ...planar(lift(w.world, 50), true, [lift(inner, 50)]) },
    { id: `${el}:glass`, element: el, material: 'glass', ...planar(lift(inner, 30), true) },
  ];
}

/** A railing run as scene nodes: posts (ends, corners, at most 1.5 m apart), a handrail on top and the infill. */
function railNodes(run: RailRun, idBase: string): { id: string; layer: 'structure'; material: string; geometry: Scene3D['nodes'][number]['geometry']; transform?: number[]; world: P3[] }[] {
  const out: ReturnType<typeof railNodes> = [], H = run.height, P = 40, B = 20, rail = 50;
  const sq = (x: number, y: number, d: number): Loop => [[x - d / 2, y - d / 2], [x + d / 2, y - d / 2], [x + d / 2, y + d / 2], [x - d / 2, y + d / 2]];
  const ex = (outline: Loop, z0: number, z1: number) => ({ geometry: { kind: 'extrusion' as const, outline: outline.map(m2), z0: m(z0), z1: m(z1) }, world: outline.flatMap(([x, y]) => [[x, y, z0], [x, y, z1]] as P3[]) });
  let k = 0;
  run.points.slice(1).forEach((q, i) => {
    const a = run.points[i], len = Math.hypot(q.p[0] - a.p[0], q.p[1] - a.p[1]);
    if (len < 1) return;
    const u: P2 = [(q.p[0] - a.p[0]) / len, (q.p[1] - a.p[1]) / len], n: P2 = [-u[1], u[0]];
    const at = (t: number): { x: number; y: number; z: number } => ({ x: a.p[0] + u[0] * t, y: a.p[1] + u[1] * t, z: a.z + ((q.z - a.z) * t) / len });
    // posts: at the start of every segment (and the end of the last), then evenly at most 1.5 m apart
    const posts = Math.max(1, Math.ceil(len / 1500));
    for (let j = 0; j <= posts; j++) {
      if (j === posts && i < run.points.length - 2) continue;
      const c = at((len * j) / posts);
      out.push({ id: `${idBase}:post${k++}`, layer: 'structure', material: 'railing', ...ex(sq(c.x, c.y, P), c.z, c.z + H) });
    }
    // handrail: a strip on top following the slope
    const top = (t: number, s: number): P3 => { const c = at(t); return [c.x + n[0] * s, c.y + n[1] * s, c.z + H]; };
    out.push({ id: `${idBase}:rail${i + 1}`, layer: 'structure', material: 'railing', ...planar([top(0, -rail / 2), top(len, -rail / 2), top(len, rail / 2), top(0, rail / 2)], true) });
    if (run.infill === 'bars') {
      const bars = Math.max(0, Math.ceil(len / BAR_PITCH_MM) - 1);
      for (let j = 1; j <= bars; j++) { const c = at((len * j) / (bars + 1)); out.push({ id: `${idBase}:bar${i + 1}.${j}`, layer: 'structure', material: 'railing', ...ex(sq(c.x, c.y, B), c.z + 80, c.z + H - 20) }); }
    } else {
      const lo = (t: number): P3 => { const c = at(t); return [c.x, c.y, c.z + 100]; }, hi = (t: number): P3 => { const c = at(t); return [c.x, c.y, c.z + H - 60]; };
      out.push({ id: `${idBase}:infill${i + 1}`, layer: 'structure', material: run.infill === 'glass' ? 'glass' : 'railing_panel', ...planar([lo(0), lo(len), hi(len), hi(0)], false) });
    }
  });
  return out;
}
