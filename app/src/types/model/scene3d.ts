// Scene3D generation from the assembled building (computed in project mm, published in metres, z up).
// Node ids are stable functions of element URNs; every node carries the element URN (`pick`, `element`), the owning
// component (`owner`, for EditorProps.dispatchTo), `level`, `kind`, layer `materials` and `status`.
import type { BuildingSolution, Loop, PlanSolution, Status } from '../../kernel/api';
import type { SolvedRoofEx } from '../../kernel/building/roof';
import type { SolvedStairEx } from '../../kernel/building/stair';
import { parseUrn } from '../../sdk';
import type { ModelRoof, P2, P3, Scene3D, SceneKind, SceneMaterial, SceneNode } from './model';
import { edgeRoof } from './roofedges';

/** Scene materials by node material id; unknown ids fall back to grey. */
export const SCENE_MATERIALS: Record<string, Omit<SceneMaterial, 'id'>> = {
  wall_core: { color: '#e9e5dd', roughness: 0.9 }, exterior: { color: '#e9e5dd', roughness: 0.9 }, structural: { color: '#e4dfd6', roughness: 0.9 },
  partition: { color: '#f2efe9', roughness: 0.9 }, column: { color: '#d9d4ca', roughness: 0.9 }, frozen: { color: '#d8cfc0', roughness: 0.9 },
  floor: { color: '#cdbfa8', roughness: 0.9 }, glass: { color: '#9fc6d8', roughness: 0.05, opacity: 0.45 },
  slab: { color: '#c9c4bb', roughness: 0.95 }, roof: { color: '#8a4b3c', roughness: 0.8 }, gable: { color: '#e9e5dd', roughness: 0.9 }, stair: { color: '#b89a74', roughness: 0.7 },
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
}

const isRect = (o: Loop) => o.length === 4 && o.every((a, i) => { const b = o[(i + 1) % 4]; return Math.abs(a[0] - b[0]) < 0.05 || Math.abs(a[1] - b[1]) < 0.05; });

export function buildScene({ building, urn, cut, roofs = [] }: SceneInput): Scene3D {
  const edgesOf = new Map(roofs.filter(r => r.edges).map(r => [r.id, r.edges!]));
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
  const meta = (L: PlanSolution, element: string, kind: SceneKind, status: Status, materials?: string[]) => ({ element, pick: element, level: L.level.id, kind, status, ...(materials?.length ? { materials } : {}) });

  for (const L of building.levels) {
    const z = L.level.elevation.v, lid = L.level.id;
    for (const w of L.walls) {
      const el = urn(lid, w.id), mats = [...new Set(w.layers.map(l => l.material))], mat = SCENE_MATERIALS[w.type] ? w.type : w.kind;
      const zb = z + w.base.v, zt = z + w.top.v, common = { layer: 'structure' as const, material: mat, ...meta(L, el, 'wall', w.status, mats) };
      if (!isRect(w.outline)) { add({ id: el, ...common, ...extrusion(w.outline, zb, zt) }); continue; }
      const xs = w.outline.map(p => p[0]), ys = w.outline.map(p => p[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const alongX = x1 - x0 >= y1 - y0, lo = alongX ? x0 : y0, hi = alongX ? x1 : y1;
      const piece = (a: number, b: number, za: number, zb2: number) => (alongX ? box(a, y0, za, b, y1, zb2) : box(x0, a, za, x1, b, zb2));
      const gaps = L.openings.filter(o => o.host === w.id).map(o => {
        const gx = o.gap.map(p => p[0]), gy = o.gap.map(p => p[1]);
        return { o, a: Math.max(lo, alongX ? Math.min(...gx) : Math.min(...gy)), b: Math.min(hi, alongX ? Math.max(...gx) : Math.max(...gy)) };
      }).filter(g => g.b - g.a > 0.5).sort((p, q) => p.a - q.a);
      let cur = lo, k = 0;
      for (const g of gaps) {
        if (g.a > cur + 0.5) add({ id: `${el}:s${k++}`, ...common, ...piece(cur, g.a, zb, zt) });
        const oel = urn(lid, g.o.id);
        if (z + g.o.sill.v > zb + 0.5) add({ id: `${oel}:below`, ...common, ...piece(g.a, g.b, zb, Math.min(zt, z + g.o.sill.v)) });
        if (z + g.o.head.v < zt - 0.5) add({ id: `${oel}:above`, ...common, ...piece(g.a, g.b, Math.max(zb, z + g.o.head.v), zt) });
        if (g.o.kind === 'window') {
          const c = alongX ? (y0 + y1) / 2 : (x0 + x1) / 2, gz0 = z + g.o.sill.v, gz1 = Math.min(zt, z + g.o.head.v);
          add({ id: `${oel}:glass`, layer: 'openings', material: 'glass', ...meta(L, oel, 'glass', g.o.status), ...(alongX ? box(g.a, c - 10, gz0, g.b, c + 10, gz1) : box(c - 10, g.a, gz0, c + 10, g.b, gz1)) });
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
    for (const s of L.slabs) {
      const el = urn(lid, s.id);
      add({ id: el, layer: 'structure', material: 'slab', ...meta(L, el, 'slab', s.status), ...extrusion(s.outline, s.top.v - s.thickness.v, s.top.v, s.holes) });
    }
    for (const r of L.roofs as SolvedRoofEx[]) {
      const el = urn(lid, r.id);
      const exact = edgesOf.get(r.id) && r.wallPlate?.length >= 3 ? edgeRoof(r.wallPlate as P2[], r.base, edgesOf.get(r.id)!) : null;
      (exact?.planes ?? r.planes ?? []).forEach((p, i) => add({ id: `${el}:p${i + 1}`, layer: 'roof', material: 'roof', ...meta(L, el, 'roof', r.status), ...planar(p.outline3d, true) }));
      (exact?.gables ?? r.gables ?? []).forEach((g, i) => add({ id: `${el}:g${i + 1}`, layer: 'structure', material: 'gable', ...meta(L, el, 'gable', r.status), ...planar(g, false) }));
    }
    for (const s of L.stairs as SolvedStairEx[]) {
      const el = urn(lid, s.id), h = s.riser.v;
      (s.treads ?? []).forEach((t, i) => add({ id: `${el}:t${i + 1}`, layer: 'structure', material: 'stair', ...meta(L, el, 'stair', s.status), ...extrusion(t.outline, t.z - h, t.z) }));
      (s.landings ?? []).forEach((t, i) => add({ id: `${el}:l${i + 1}`, layer: 'structure', material: 'stair', ...meta(L, el, 'landing', s.status), ...extrusion(t.outline, t.z - h, t.z) }));
    }
  }
  const b: Scene3D['bounds'] = pts.length
    ? [[m(Math.min(...pts.map(p => p[0]))), m(Math.min(...pts.map(p => p[1]))), m(Math.min(...pts.map(p => p[2])))], [m(Math.max(...pts.map(p => p[0]))), m(Math.max(...pts.map(p => p[1]))), m(Math.max(...pts.map(p => p[2])))]]
    : [[0, 0, 0], [0, 0, 0]];
  const materials = [...new Set(nodes.map(n => n.material))].sort().map(id => ({ id, ...(SCENE_MATERIALS[id] ?? DEFAULT_MATERIAL) }));
  return { units: 'm', nodes, materials, bounds: b, ...(cut ? { cut: m(cut) } : {}) };
}

/** A planar 3D polygon (mm) as a `polygon` node in a local frame + column-major transform (metres). */
function planar(pts3: P3[], up: boolean): { geometry: { kind: 'polygon'; outline: P2[]; z: number }; transform: number[]; world: P3[] } {
  const p0 = pts3[0], sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit = (a: P3): P3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const u = unit(sub(pts3[1], p0));
  let n: P3 = [0, 0, 1];
  for (let i = 2; i < pts3.length; i++) { const c = cross(sub(pts3[1], p0), sub(pts3[i], p0)); if (Math.hypot(...c) > 1e-6) { n = unit(c); break; } }
  if (up && n[2] < 0) n = [-n[0], -n[1], -n[2]];
  const v = cross(n, u);
  const outline = pts3.map(p => { const d = sub(p, p0); return [m(dot(d, u)), m(dot(d, v))] as P2; });
  return { geometry: { kind: 'polygon', outline, z: 0 }, transform: [r6(u[0]), r6(u[1]), r6(u[2]), 0, r6(v[0]), r6(v[1]), r6(v[2]), 0, r6(n[0]), r6(n[1]), r6(n[2]), 0, m(p0[0]), m(p0[1]), m(p0[2]), 1], world: pts3 };
}
