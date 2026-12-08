// Adapter: floor plan parts (v2, or v1 migrated on the fly) + connected inputs → kernel PlanModel, and a
// memoised solve. Claim stacks resolve to effective values here; bound claims (source_id 'bind:…') are
// re-read from the connected Measurements on every compute, so a refresh re-resolves them (E04-F03-S02).
import type { Json, Param, Parts, ResolvedInputs } from '../../sdk';
import {
  DEFAULT_WALL_TYPES, lookupType, parseBind, resolveBind, solvePlan, wallFrames,
  type BoundReading, type KOpening, type KWall, type LevelDef, type PlanModel, type PlanSolution, type PValue, type SolveOptions, type Status, type WallType,
} from '../../kernel';
import { migrateOpenings1to2, migrateRooms1to2, migrateWalls1to2 } from './migrate';
import {
  ANNOTATIONS, LEVELS, OPENINGS, ROOMS, WALLS,
  type AnnotationsPart, type LevelsPart, type Measurements, type OpeningsPart2, type RoomsPart2, type Wall2, type WallsPart2,
} from './model';

export interface PlanParts { walls: WallsPart2; openings: OpeningsPart2; rooms: RoomsPart2; levels: LevelsPart; annotations: AnnotationsPart }

const partCache = new WeakMap<object, PlanParts>();
/** Typed v2 view of the parts (absent new parts → empty, v1 parts migrated in memory). */
export function planParts(parts: Readonly<Parts>): PlanParts {
  const hit = partCache.get(parts);
  if (hit) return hit;
  const lv = parts[LEVELS] as unknown as LevelsPart | undefined;
  const out: PlanParts = {
    walls: migrateWalls1to2((parts[WALLS] ?? {}) as Json) as unknown as WallsPart2,
    openings: migrateOpenings1to2((parts[OPENINGS] ?? {}) as Json) as unknown as OpeningsPart2,
    rooms: migrateRooms1to2((parts[ROOMS] ?? {}) as Json) as unknown as RoomsPart2,
    levels: lv?.levels?.length ? lv : { levels: [{ id: 'L0', name: 'Parter', elevation_mm: 0, ceiling_mm: 2600, wall_top_mm: 2700, slab_thickness_mm: 250 }] },
    annotations: (parts[ANNOTATIONS] as unknown as AnnotationsPart | undefined) ?? { annotations: [] },
  };
  partCache.set(parts, out);
  return out;
}

export interface AdapterProblem { id: string; severity: 'error' | 'warning' | 'info'; element: string; message: { pl: string; en: string } }
export interface Built { model: PlanModel; problems: AdapterProblem[]; level: LevelsPart['levels'][number] }

/** Readings of all connected Measurements payloads (component taken from spec.id or the connector id). */
export function readingsOf(inputs: ResolvedInputs | undefined): BoundReading[] {
  return (inputs?.measurements ?? []).flatMap(x => {
    const m = x.payload as Measurements | undefined;
    const component = m?.spec?.id ?? x.connectorId.replace(/^c-measurements-/, '');
    return (m?.readings ?? []).map(r => ({ component, port: 'measurements', key: r.key, value_mm: r.value_mm, status: r.status }));
  });
}

/** Build the kernel model. */
export function buildModel(parts: Readonly<Parts>, settings: Record<string, unknown> = {}, inputs?: ResolvedInputs): Built {
  const pp = planParts(parts);
  const problems: AdapterProblem[] = [];
  const readings = readingsOf(inputs);
  const P = (p: Param | undefined, path: string, element: string, fallback = 0): PValue => {
    if (!p || !Number.isFinite(p.value)) return { value: fallback, status: 'assumed', ref: path };
    const eff = [...p.claims].reverse().find(c => c.value === p.value && c.status === p.status) ?? p.claims[p.claims.length - 1];
    const bind = parseBind(eff?.source_id);
    if (bind) {
      const r = resolveBind(bind, readings);
      if (r.ok) return { value: r.value, status: r.status, ref: path, ...(eff?.expression ? { expression: eff.expression } : {}) };
      problems.push({ id: `bind-${path}`, severity: 'warning', element, message: { pl: `${element}: ${r.message.pl} – użyto ostatniej wartości ${p.value} mm`, en: `${element}: ${r.message.en} – last value ${p.value} mm used` } });
    }
    return { value: p.value, status: p.status, ref: path, ...(eff?.expression ? { expression: eff.expression } : {}) };
  };
  const levels = pp.levels.levels;
  const lv = levels.find(l => l.id === settings.level) ?? levels[0];
  const defs = (inputs?.levelDefs?.[0]?.payload as { levels?: { id: string; elevation_mm: number; ceiling_mm: number; slab_mm: number }[]; status?: Status } | undefined);
  const ext = defs?.levels?.find(l => l.id === lv.id);
  const extSt: Status = defs?.status && defs.status !== ('to_verify' as never) ? defs.status : 'project';
  const level: LevelDef = {
    id: lv.id, name: lv.name,
    elevation: ext ? { value: ext.elevation_mm, status: extSt, ref: 'inputs/levelDefs/elevation' } : { value: lv.elevation_mm, status: 'project', ref: 'level/elevation' },
    ceiling: ext ? { value: ext.ceiling_mm, status: extSt, ref: 'inputs/levelDefs/ceiling' } : { value: lv.ceiling_mm, status: 'project', ref: 'level/ceiling' },
    wallTop: { value: lv.wall_top_mm, status: 'project', ref: 'level/wallTop' },
    slab: ext ? { value: ext.slab_mm, status: extSt, ref: 'inputs/levelDefs/slab' } : { value: lv.slab_thickness_mm, status: 'project', ref: 'level/slab' },
  };
  // types: plan library first, then a connected TypeLibrary, then the default Polish library
  const types = new Map<string, WallType>();
  // a type copied from the linked catalog (source 'catalog') follows the catalog while the link exists (H1-B1)
  const linked = libraryWallTypes(inputs), linkedById = new Map(linked.map(t => [t.id, t]));
  for (const t of pp.walls.types) {
    const live = t.source === 'catalog' ? lookupType(linkedById, t.id) : undefined;
    types.set(t.id, live ?? { id: t.id, name: t.name, priority: t.priority, layers: t.layers.map((l, i) => ({ name: l.name, material: l.material, fn: l.fn, thickness: P(l.thickness, `types/${t.id}/layers/${i}`, t.id) })) });
  }
  for (const t of linked) if (!types.has(t.id)) types.set(t.id, t);
  for (const t of DEFAULT_WALL_TYPES) if (!types.has(t.id)) types.set(t.id, t);

  const end = (w: Wall2, e: Wall2['start'], which: 'start' | 'end'): KWall['start'] => {
    if ('at' in e) return { at: P(e.at, `walls/${w.id}/${which}`, w.id) };
    if ('pt' in e) return { pt: [P(e.pt[0], `walls/${w.id}/${which}/x`, w.id), P(e.pt[1], `walls/${w.id}/${which}/y`, w.id)] };
    if ('node' in e) return { node: e.node };
    return { attach: e.attach };
  };
  const walls: KWall[] = pp.walls.walls.map(w => ({
    id: w.id, group: w.group, kind: w.kind, type: w.type, ...(w.axis ? { axis: w.axis } : {}),
    ...(w.line ? { line: P(w.line, `walls/${w.id}/line`, w.id) } : {}), reference: w.reference,
    start: end(w, w.start, 'start'), end: end(w, w.end, 'end'),
    base: P(w.base, `walls/${w.id}/base`, w.id), top: P(w.top, `walls/${w.id}/top`, w.id),
    ...(w.classification?.length ? { classification: w.classification } : {}),
    ...(w.layers && Object.keys(w.layers).length ? { layerOverrides: Object.fromEntries(Object.entries(w.layers).map(([k, v]) => [k, P(v, `walls/${w.id}/layers/${k}`, w.id)])) } : {}),
  }));
  const nodes = pp.walls.nodes.map(n => ({ id: n.id, at: [P(n.at[0], `nodes/${n.id}/x`, n.id), P(n.at[1], `nodes/${n.id}/y`, n.id)] as [PValue, PValue] }));
  const typeList = [...types.values()];
  // openings: 'world' along (document/2 absolute coordinate) → along the host from its start
  const needFrames = pp.openings.openings.some(o => o.along?.datum === 'world');
  const frames = needFrames ? wallFrames({ walls, types: typeList, nodes }) : null;
  const openings: KOpening[] = pp.openings.openings.map(o => {
    const width = P(o.width, `openings/${o.id}/width`, o.id);
    let from: KOpening['from'];
    // authored along (document/2 'world' coordinate → along the host from its start); for a corner-positioned
    // opening it is only the seed that closes its wall gap while the corner is derived (kernel solve.ts)
    let a: PValue | undefined;
    if (o.along) {
      a = P(o.along, `openings/${o.id}/along`, o.id);
      if (o.along.datum === 'world') {
        const f = frames?.get(o.host);
        if (f) {
          const k = Math.abs(f.d[0]) >= Math.abs(f.d[1]) ? 0 : 1, a0 = f.a[k], s = Math.sign(f.d[k]) || 1;
          a.value = s > 0 ? a.value - a0 : a0 - a.value - width.value;
          a.value = Math.round(a.value * 10) / 10;
        }
      }
    }
    if (o.corner) from = { corner: o.corner.corner, offset: P(o.corner.offset, `openings/${o.id}/offset`, o.id), ...(a ? { seedAlong: a.value } : {}) };
    else from = { along: a ?? P(o.along, `openings/${o.id}/along`, o.id) };
    return {
      id: o.id, host: o.host, kind: o.kind, from, width,
      sill: P(o.sill, `openings/${o.id}/sill`, o.id), head: P(o.head, `openings/${o.id}/head`, o.id),
      ...(o.depth ? { depth: P(o.depth, `openings/${o.id}/depth`, o.id) } : {}),
      ...(o.swing ? { swing: o.swing } : {}), ...(o.side ? { side: o.side } : {}), ...(o.label ? { label: o.label } : {}), ...(o.product ? { product: o.product } : {}),
      ...(o.classification?.length ? { classification: o.classification } : {}),
    };
  });
  const model: PlanModel = {
    level, types: typeList, nodes, walls, openings,
    rooms: pp.rooms.rooms.map(r => ({
      id: r.id, number: r.number, name: r.name, seed: r.seed,
      ...(r.clear_height ? { clearHeight: P(r.clear_height, `rooms/${r.id}/clearHeight`, r.id) } : {}),
      ...(r.s1 ? { s1: r.s1 } : {}),
      ...(r.classification?.length ? { classification: r.classification } : {}),
      ...(r.evidence ? { evidence: { polygon: r.evidence.polygon_mm, ...(r.evidence.area_m2 !== undefined ? { area_m2: r.evidence.area_m2 } : {}) } } : {}),
    })),
    // document/2 openings with an explicit cross-section (and possibly another axis than the host) close the
    // room boundary with their own rectangle: four 'fill:' separators (the enclosed face is not a room)
    separators: [...pp.rooms.separators, ...pp.openings.openings.flatMap(o => {
      if (!o.cross_mm || !o.along) return [];
      const axis = o.axis ?? pp.walls.walls.find(w => w.id === o.host)?.axis ?? 'x';
      const a0 = o.along.value, a1 = a0 + o.width.value, [c0, c1] = o.cross_mm;
      const P = (u: number, v: number): [number, number] => (axis === 'x' ? [u, v] : [v, u]);
      const q = [P(a0, c0), P(a1, c0), P(a1, c1), P(a0, c1)];
      return q.map((p, i) => ({ id: `fill:${o.id}:${i + 1}`, a: p, b: q[(i + 1) % 4] }));
    })],
    dimensions: pp.walls.dimensions.map(d => ({ id: d.id, a: d.a, b: d.b, axis: d.axis, target: P(d.target, `dimensions/${d.id}/target`, d.id), ...(d.drives ? { drives: d.drives } : {}) })),
    slabs: [], roofs: [], stairs: [],                 // owned by the building model
    frozen: pp.walls.frozen_walls.map(f => ({ id: f.id, kind: f.kind === 'wall_core' ? 'structural' : f.kind, footprint: f.footprint_mm, base: f.z_bottom_mm, top: f.z_top_mm, reason: f.reason, status: f.provenance.status })),
  };
  return { model, problems, level: lv };
}

// memoised solve: the same parts object + settings + inputs → the same solution (pointer-up, outputs, checks)
const solveCache = new WeakMap<object, { key: string; inputs: unknown; built: Built; solution: PlanSolution }[]>();
export function solveParts(parts: Readonly<Parts>, settings: Record<string, unknown> = {}, inputs?: ResolvedInputs, opts: SolveOptions = {}): { built: Built; solution: PlanSolution } {
  const key = JSON.stringify([settings.level ?? null, !!opts.preview]);
  const list = solveCache.get(parts) ?? [];
  const hit = list.find(x => x.key === key && x.inputs === inputs);
  if (hit) return hit;
  const built = buildModel(parts, settings, inputs);
  const solved = solvePlan(built.model, opts);
  const solution = built.problems.length
    ? { ...solved, problems: [...solved.problems, ...built.problems.map(p => ({ code: 'unresolved-bind', severity: p.severity, message: p.message, elements: [p.element], params: [p.id.slice(5)] }))] }
    : solved;
  const entry = { key, inputs, built, solution };
  solveCache.set(parts, [entry, ...list].slice(0, 4));
  return entry;
}

type LibLayer = { material: string; thickness_mm: number; function?: string };
/** Use of a catalog wall type: TypeLibrary 1.2 `use`, else read from the id/name ("zewn…", "exterior"), else from the
 *  build-up (insulation ≥ 50 mm on a structure ≥ 150 mm → exterior; structure < 150 mm → partition; otherwise interior). */
export function wallTypeUse(t: { id: string; name: string; use?: string; layers: LibLayer[] }): 'exterior' | 'interior' | 'partition' {
  if (t.use === 'exterior' || t.use === 'interior' || t.use === 'partition') return t.use;
  if (/zewn|ext/i.test(t.id + ' ' + t.name)) return 'exterior';
  if (/dział|partition/i.test(t.name)) return 'partition';
  const sum = (f: string) => t.layers.filter(l => l.function === f).reduce((s, l) => s + l.thickness_mm, 0);
  const structure = sum('structure');
  if (sum('insulation') >= 50 && structure >= 150) return 'exterior';
  return structure > 0 && structure < 150 ? 'partition' : 'interior';
}
const PRIORITY = { exterior: 30, interior: 20, partition: 10 } as const;

/** Wall types published by a connected TypeLibrary (Catalog → "Wall and opening types"), as plan wall types. */
export function libraryWallTypes(inputs: unknown): WallType[] {
  const lib = (inputs as { wallTypes?: { payload?: unknown }[] } | undefined)?.wallTypes?.[0]?.payload as { wallTypes?: { id: string; name: string; use?: string; layers: LibLayer[] }[] } | undefined;
  return (lib?.wallTypes ?? []).map(t => ({
    id: t.id, name: t.name, priority: PRIORITY[wallTypeUse(t)],
    layers: t.layers.map(l => ({ name: l.material, material: l.material, thickness: { value: l.thickness_mm, status: 'project' as const }, fn: (l.function === 'structure' ? 'core' : l.function === 'insulation' ? 'insulation' : l.function === 'membrane' ? 'membrane' : l.function === 'finish' ? 'finish' : 'air') as WallType['layers'][number]['fn'] })),
  }));
}

/** The definitions of linked-catalog types a command needs (H1-B1): ids (or their mirrored '<id>~') that are not in
 *  the plan yet but are offered by the linked catalog. Sent as the command's `typeDefs`. */
export function linkedTypeDefs(ids: readonly string[], parts: Readonly<Parts>, inputs: unknown) {
  let own: Set<string>;
  try { own = new Set(planParts(parts).walls.types.map(t => t.id)); } catch { own = new Set(); }
  const linked = new Map(libraryWallTypes(inputs).map(t => [t.id, t]));
  const out: { id: string; name: string; priority: number; layers: { name: string; material: string; thickness: number; fn: WallType['layers'][number]['fn'] }[] }[] = [];
  for (const id of ids) {
    const base = id.endsWith('~') ? id.slice(0, -1) : id;
    if (own.has(id) || own.has(base) || out.some(d => d.id === base)) continue;
    const t = linked.get(base);
    if (t) out.push({ id: t.id, name: t.name, priority: t.priority, layers: t.layers.map(l => ({ name: l.name, material: l.material, thickness: l.thickness.value, fn: l.fn })) });
  }
  return out;
}
