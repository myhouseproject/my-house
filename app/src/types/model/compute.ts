// Building model compute: rooms, surfaces (walls net of openings, floors, ceilings), the semantic model
// (entity tables + measure catalogue, §2.8) and the 3D scene node list (ported from ui/Scene3D.tsx geometry).
import type { ComputeContext, MeasureDef, OutputDef, Parts, ResolvedInputs, Status } from '../../sdk';
import { RANK, inputPayloads, r1, readPart, weakest } from '../../sdk';
import { MODEL, type GeometryLevel, type ModelPart, type P2, type P3, type RoomSet, type Scene3D, type SceneMaterial, type SceneNode, type SemanticModel, type Surface, type SurfaceSet } from './model';

const levelsOf = (inputs: ResolvedInputs) => inputPayloads<GeometryLevel>(inputs, 'levels').slice().sort((a, b) => a.level.elevation_mm - b.level.elevation_mm || a.level.id.localeCompare(b.level.id));
const status = <T extends { status: Status }>(xs: T[]) => weakest(xs.map(x => x.status));
const minStatus = (...s: Status[]): Status => s.reduce((a, b) => (RANK[b] < RANK[a] ? b : a));
const round = (v: number, d = 4) => Math.round(v * 10 ** d) / 10 ** d;

export function rooms(levels: GeometryLevel[]): RoomSet {
  const out = levels.flatMap(g => g.rooms.map(r => ({
    urn: r.urn, id: r.id, number: r.number, name: r.name, level: g.level.id, polygon: r.polygon, area_m2: r.area_m2, perimeter_mm: r.perimeter_mm, clearHeight_mm: r.clearHeight_mm,
    openings: g.openings.filter(o => o.rooms.includes(r.number)).map(o => ({ urn: o.urn, id: o.id, type: o.type, width_mm: o.width_mm, height_mm: r1(o.head_mm - o.sill_mm), sill_mm: o.sill_mm })),
    status: r.status,
  })));
  const s = status(out);
  return { rooms: out, ...(s ? { status: s } : {}) };
}

/** Openings of a room lying on its edge a→b (axis-aligned), in edge-local coordinates. */
function holesOnEdge(g: GeometryLevel, roomNumber: number, a: P2, b: P2, h: number): Surface['openings'] {
  const horizontal = Math.abs(a[1] - b[1]) < 0.5, out: Surface['openings'] = [];
  const lo = horizontal ? Math.min(a[0], b[0]) : Math.min(a[1], b[1]), hi = horizontal ? Math.max(a[0], b[0]) : Math.max(a[1], b[1]);
  const c = horizontal ? a[1] : a[0], forward = horizontal ? b[0] > a[0] : b[1] > a[1];
  for (const o of g.openings) {
    if (!o.rooms.includes(roomNumber)) continue;
    const [x0, y0, x1, y1] = o.rect;
    const crossLo = horizontal ? y0 : x0, crossHi = horizontal ? y1 : x1, alongLo = horizontal ? x0 : y0, alongHi = horizontal ? x1 : y1;
    if (c < crossLo - 1 || c > crossHi + 1) continue;               // the face line must run through the opening
    const s = Math.max(lo, alongLo), e = Math.min(hi, alongHi);
    if (e - s < 1) continue;
    const top = Math.min(o.head_mm, h), bottom = Math.max(0, o.sill_mm);
    if (top - bottom < 1) continue;
    const x = forward ? s - lo : hi - e;
    out.push({ urn: o.urn, x: r1(x), y: r1(bottom), w: r1(e - s), h: r1(top - bottom) });
  }
  return out.sort((p, q) => p.x - q.x);
}

export function surfaces(levels: GeometryLevel[], datum: ModelPart['surfaceDatum']): SurfaceSet {
  const out: Surface[] = [];
  for (const g of levels) for (const r of g.rooms) {
    const z0 = g.level.elevation_mm, h = r.clearHeight_mm, p = r.polygon;
    const area = r.area_m2, per = r.perimeter_mm / 1000;
    out.push({ urn: `${r.urn}.F`, room: r.urn, kind: 'floor', polygon2d: p, frame3d: { origin: [0, 0, z0], u: [1, 0, 0], v: [0, 1, 0] }, holes: [], openings: [], grossArea_m2: area, netArea_m2: area, perimeter_m: round(per, 3), datum, status: r.status });
    out.push({ urn: `${r.urn}.C`, room: r.urn, kind: 'ceiling', polygon2d: p, frame3d: { origin: [0, 0, z0 + h], u: [1, 0, 0], v: [0, 1, 0] }, holes: [], openings: [], grossArea_m2: area, netArea_m2: area, perimeter_m: round(per, 3), datum, status: r.status });
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1) return;
      const openings = holesOnEdge(g, r.number, a, b, h), gross = (len * h) / 1e6, openArea = openings.reduce((s, x) => s + x.w * x.h, 0) / 1e6;
      const holes = openings.map(({ x, y, w, h: oh }): P2[] => [[x, y], [r1(x + w), y], [r1(x + w), r1(y + oh)], [x, r1(y + oh)]]);
      out.push({
        urn: `${r.urn}.S${i + 1}`, room: r.urn, kind: 'wall', polygon2d: [[0, 0], [r1(len), 0], [r1(len), h], [0, h]],
        frame3d: { origin: [a[0], a[1], z0], u: [round((b[0] - a[0]) / len, 6), round((b[1] - a[1]) / len, 6), 0], v: [0, 0, 1] },
        holes, openings, grossArea_m2: round(gross), netArea_m2: round(gross - openArea), perimeter_m: round((2 * (len + h)) / 1000, 3), datum,
        status: minStatus(r.status, ...g.openings.filter(o => openings.some(x => x.urn === o.urn)).map(o => o.status)),
      });
    });
  }
  const s = status(out);
  return { surfaces: out, ...(s ? { status: s } : {}) };
}

export const SEMANTIC_MEASURES: SemanticModel['measures'] = [
  { id: 'room.area', label: { pl: 'Powierzchnia pomieszczenia', en: 'Room area' }, unit: 'm2', expr: 'sum(Rooms.area_m2)', grain: ['house', 'level', 'room'] },
  { id: 'room.perimeter', label: { pl: 'Obwód (listwy)', en: 'Perimeter (skirting)' }, unit: 'm', expr: 'sum(Rooms.perimeter_m)', grain: ['house', 'level', 'room'] },
  { id: 'room.netWallArea', label: { pl: 'Ściany netto', en: 'Net wall area' }, unit: 'm2', expr: "sum(Surfaces.netArea_m2 where kind = 'wall')", grain: ['house', 'room', 'surface'] },
  { id: 'room.ceilingArea', label: { pl: 'Sufity', en: 'Ceiling area' }, unit: 'm2', expr: "sum(Surfaces.netArea_m2 where kind = 'ceiling')", grain: ['house', 'room'] },
  { id: 'room.volume', label: { pl: 'Kubatura', en: 'Volume' }, unit: 'm3', expr: 'sum(Rooms.volume_m3)', grain: ['house', 'level', 'room'] },
  { id: 'openings.area', label: { pl: 'Powierzchnia otworów', en: 'Openings area' }, unit: 'm2', expr: 'sum(Openings.area_m2)', grain: ['house', 'room'] },
];

export function semantic(levels: GeometryLevel[], surf: SurfaceSet): SemanticModel {
  const roomUrn = new Map(levels.flatMap(g => g.rooms.map(r => [`${g.level.id}:${r.number}`, r.urn] as [string, string])));
  const Rooms = levels.flatMap(g => g.rooms.map(r => ({ urn: r.urn, number: r.number, name: r.name, level: g.level.id, area_m2: r.area_m2, perimeter_m: round(r.perimeter_mm / 1000, 3), clearHeight_mm: r.clearHeight_mm, volume_m3: round(r.area_m2 * r.clearHeight_mm / 1000, 3), status: r.status })));
  const Walls = levels.flatMap(g => g.walls.map(w => {
    const height = w.z_top_mm - w.z_bottom_mm, gross = (w.length_mm * height) / 1e6;
    const holes = g.openings.filter(o => o.host === w.id).reduce((s, o) => s + o.width_mm * Math.max(0, Math.min(o.head_mm, w.z_top_mm) - Math.max(o.sill_mm, w.z_bottom_mm)), 0) / 1e6;
    return { urn: w.urn, level: g.level.id, type: `${w.kind}-${w.thickness_mm}`, length_m: round(w.length_mm / 1000, 3), height_m: round(height / 1000, 3), grossArea_m2: round(gross), netArea_m2: round(gross - holes), status: w.status };
  }));
  const Surfaces = surf.surfaces.map(s => ({ urn: s.urn, room: s.room, kind: s.kind, grossArea_m2: s.grossArea_m2, netArea_m2: s.netArea_m2, openingsArea_m2: round(s.grossArea_m2 - s.netArea_m2), perimeter_m: s.perimeter_m, status: s.status }));
  const Openings = levels.flatMap(g => g.openings.map(o => ({ urn: o.urn, kind: o.type, host: o.host, width_mm: o.width_mm, height_mm: r1(o.head_mm - o.sill_mm), area_m2: round(o.width_mm * (o.head_mm - o.sill_mm) / 1e6), rooms: o.rooms.map(n => roomUrn.get(`${g.level.id}:${n}`) ?? `#${n}`), status: o.status })));
  const Levels = levels.map(g => ({ id: g.level.id, name: g.level.name, elevation_mm: g.level.elevation_mm, ffl_mm: g.level.elevation_mm }));
  const s = weakest([...Rooms, ...Walls, ...Openings].map(x => x.status));
  return {
    tables: { Levels, Rooms, Walls, Surfaces, Openings, Slabs: [], Roofs: [] },
    relationships: [{ from: 'Levels', to: 'Rooms', cardinality: '1:n' }, { from: 'Rooms', to: 'Surfaces', cardinality: '1:n' }, { from: 'Rooms', to: 'Openings', cardinality: 'n:n' }, { from: 'Walls', to: 'Openings', cardinality: '1:n' }],
    measures: SEMANTIC_MEASURES,
    ...(s ? { status: s } : {}),
  };
}

/** Scene materials by node material id (colours ported from ui/Scene3D.tsx); unknown ids fall back to grey. */
export const SCENE_MATERIALS: Record<string, Omit<SceneMaterial, 'id'>> = {
  wall_core: { color: '#e9e5dd', roughness: 0.9 }, partition: { color: '#f2efe9', roughness: 0.9 }, column: { color: '#d9d4ca', roughness: 0.9 },
  frozen: { color: '#d8cfc0', roughness: 0.9 }, floor: { color: '#cdbfa8', roughness: 0.9 }, glass: { color: '#9fc6d8', roughness: 0.05, opacity: 0.45 },
};
const DEFAULT_MATERIAL: Omit<SceneMaterial, 'id'> = { color: '#dddddd', roughness: 0.9 };

/** mm (0.1 mm grid) → m, without float noise. */
const m = (mm: number) => Math.round(mm * 10) / 10000;
const m2 = (p: P2): P2 => [m(p[0]), m(p[1])];
const m3 = (p: P3): P3 => [m(p[0]), m(p[1]), m(p[2])];

/** Scene3D@1.1: computed in project mm (x, y plan; z up), published in metres (AGENTS.md rule 5). */
export function scene(levels: GeometryLevel[], cut: number | null): Scene3D {
  const nodes: SceneNode[] = [];
  const box = (min: P3, max: P3) => ({ kind: 'box' as const, min: m3(min), max: m3(max) });
  for (const g of levels) {
    const z = g.level.elevation_mm, walls = new Map(g.walls.map(w => [w.id, w]));
    for (const w of g.walls) {
      const [x0, y0, x1, y1] = w.rect;
      if (x1 - x0 < 0.5 || y1 - y0 < 0.5) continue;
      nodes.push({ id: w.urn, pick: w.urn, layer: 'structure', material: w.kind, geometry: box([x0, y0, z + w.z_bottom_mm], [x1, y1, z + w.z_top_mm]) });
    }
    for (const o of g.openings) {
      const host = walls.get(o.host);
      if (!host) continue;
      const [x0, y0, x1, y1] = o.rect;
      if (o.sill_mm > host.z_bottom_mm + 1) nodes.push({ id: `${o.urn}:below`, pick: host.urn, layer: 'structure', material: host.kind, geometry: box([x0, y0, z + host.z_bottom_mm], [x1, y1, z + o.sill_mm]) });
      if (o.head_mm < host.z_top_mm - 1) nodes.push({ id: `${o.urn}:above`, pick: host.urn, layer: 'structure', material: host.kind, geometry: box([x0, y0, z + o.head_mm], [x1, y1, z + host.z_top_mm]) });
      if (o.type === 'window') {
        const horizontal = x1 - x0 >= y1 - y0, c = horizontal ? (y0 + y1) / 2 : (x0 + x1) / 2;
        nodes.push({ id: `${o.urn}:glass`, pick: o.urn, layer: 'openings', material: 'glass', geometry: horizontal
          ? box([x0, c - 10, z + o.sill_mm], [x1, c + 10, z + o.head_mm])
          : box([c - 10, y0, z + o.sill_mm], [c + 10, y1, z + o.head_mm]) });
      }
    }
    for (const f of g.frozen) nodes.push({ id: f.urn, pick: f.urn, layer: 'structure', material: 'frozen', geometry: { kind: 'extrusion', outline: f.footprint.map(m2), z0: m(z + f.z_bottom_mm), z1: m(z + f.z_top_mm) } });
    for (const r of g.rooms) nodes.push({ id: `${r.urn}.F`, pick: r.urn, layer: 'finishes', material: 'floor', geometry: { kind: 'polygon', outline: r.polygon.map(m2), z: m(z + 2) } });
  }
  const xs: number[] = [], ys: number[] = [], zs: number[] = [];
  for (const n of nodes) {
    const g = n.geometry;
    if (g.kind === 'box') { xs.push(g.min[0], g.max[0]); ys.push(g.min[1], g.max[1]); zs.push(g.min[2], g.max[2]); }
    else { for (const p of g.outline) { xs.push(p[0]); ys.push(p[1]); } if (g.kind === 'extrusion') zs.push(g.z0, g.z1); else zs.push(g.z); }
  }
  const b: Scene3D['bounds'] = xs.length ? [[Math.min(...xs), Math.min(...ys), Math.min(...zs)], [Math.max(...xs), Math.max(...ys), Math.max(...zs)]] : [[0, 0, 0], [0, 0, 0]];
  const materials = [...new Set(nodes.map(n => n.material))].sort().map(id => ({ id, ...(SCENE_MATERIALS[id] ?? DEFAULT_MATERIAL) }));
  return { units: 'm', nodes, materials, bounds: b, ...(cut ? { cut: m(cut) } : {}) };
}

const settings = (parts: Parts) => readPart<ModelPart>(parts, MODEL);
const surf = (parts: Parts, inputs: ResolvedInputs) => surfaces(levelsOf(inputs), settings(parts).surfaceDatum);

export const outputs: Record<string, OutputDef> = {
  rooms: { dependsOn: { inputs: ['levels'] }, compute: (_c: ComputeContext, _p, inputs) => rooms(levelsOf(inputs)) },
  surfaces: { dependsOn: { parts: [MODEL], inputs: ['levels'] }, compute: (_c, parts, inputs) => surf(parts, inputs) },
  semantic: { dependsOn: { parts: [MODEL], inputs: ['levels'] }, compute: (_c, parts, inputs) => semantic(levelsOf(inputs), surf(parts, inputs)) },
  scene: { dependsOn: { parts: [MODEL], inputs: ['levels'] }, compute: (_c, parts, inputs) => scene(levelsOf(inputs), settings(parts).cut_mm) },
};

export const measures: MeasureDef[] = [
  { id: 'model.netWallArea', label: { pl: 'Ściany netto', en: 'Net wall area' }, unit: 'm2', port: 'surfaces', evaluate: p => round((p as SurfaceSet).surfaces.filter(s => s.kind === 'wall').reduce((a, s) => a + s.netArea_m2, 0), 2) },
  { id: 'model.floorArea', label: { pl: 'Powierzchnia podłóg', en: 'Floor area' }, unit: 'm2', port: 'rooms', evaluate: p => round((p as RoomSet).rooms.reduce((a, r) => a + r.area_m2, 0), 2) },
];
