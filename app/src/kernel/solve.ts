// solvePlan (system-design §2.5): parameters + claims → driving dimensions → wall graph → joins → wall
// solids → boundary arrangement → rooms → openings → surfaces; slabs, roofs, stairs. Pure, deterministic,
// never throws: every failure becomes a KProblem. `preview` skips surfaces, slabs and roofs (drag frames).
import { ROOF_KIND, ROOM_KIND, SLAB_KIND, STAIR_KIND, classificationOr, openingKind, wallKind } from '../contracts/classification';
import type { Classification, Cell, KProblem, PlanModel, PlanSolution, SolveOptions, SolvedRoom, SolvedSurface, SolvedWall, Status, WallType } from './api';
import { buildArrangement, type ArrPolygon } from './arrangement';
import { cell, src, weakestStatus } from './cells';
import { dimensionResults, linePath, solveDimensions } from './dimensions';
import { solveRoofs, solveSlabs, solveStairs } from './extras';
import { fromQpt, simplifyLoop, type V } from './geom';
import { alongGap, resolveOpenings } from './openings';
import { Problems } from './problems';
import { deriveRooms } from './rooms';
import { roomSurfaces } from './surfaces';
import { m2, m3dec, qmm, toQ } from './tolerance';
import { computeJoins, faceKey, faceStatus, resolveWalls, solvedWall } from './walls';

const empty = (m: Partial<PlanModel> | undefined, problems: KProblem[]): PlanSolution => {
  const z = (v: number, s: Status = 'derived'): Cell => ({ v, status: s });
  const lv = m?.level;
  return {
    level: { id: lv?.id ?? '', name: lv?.name ?? '', elevation: z(lv?.elevation?.value ?? 0), ceiling: z(lv?.ceiling?.value ?? 0), wallTop: z(lv?.wallTop?.value ?? 0), slab: z(lv?.slab?.value ?? 0) },
    walls: [], openings: [], rooms: [], surfaces: [], slabs: [], roofs: [], stairs: [], frozen: [], dimensions: [], driven: {}, problems,
  };
};

export function solvePlan(model: PlanModel, opts: SolveOptions = {}): PlanSolution {
  try {
    return solve(normalise(model), opts);
  } catch (e) {
    return empty(model, [{ code: 'internal', severity: 'error', message: { en: `Kernel error: ${(e as Error)?.message ?? e}`, pl: `Błąd jądra: ${(e as Error)?.message ?? e}` }, elements: [] }]);
  }
}

/** Defensive defaults so partial or old data never crash the solver. */
function normalise(m: PlanModel): PlanModel {
  const pv0 = (v: number) => ({ value: v, status: 'assumed' as Status });
  const lv = m?.level ?? ({} as PlanModel['level']);
  return {
    level: { id: lv.id ?? 'L0', name: lv.name ?? '', elevation: lv.elevation ?? pv0(0), ceiling: lv.ceiling ?? pv0(2600), wallTop: lv.wallTop ?? pv0(2700), slab: lv.slab ?? pv0(250) },
    types: m?.types ?? [], nodes: m?.nodes ?? [], walls: m?.walls ?? [], openings: m?.openings ?? [], rooms: m?.rooms ?? [], separators: m?.separators ?? [],
    dimensions: m?.dimensions ?? [], slabs: m?.slabs ?? [], roofs: m?.roofs ?? [], stairs: m?.stairs ?? [], frozen: m?.frozen ?? [],
  };
}

const aborted = (opts: SolveOptions) => !!opts.signal?.aborted;

function solve(m: PlanModel, opts: SolveOptions): PlanSolution {
  const probs = new Problems();
  const types = new Map<string, WallType>();
  for (const t of m.types) { if (types.has(t.id)) probs.warn('duplicate-id', [t.id], `Duplicate wall type ${t.id}`, `Powtórzony typ ściany ${t.id}`); else types.set(t.id, t); }

  // 1. driving dimensions → effective line values (authored data is not modified)
  const drive = solveDimensions(m.walls, types, m.dimensions, probs);
  // 2. wall graph and joins
  const ws = resolveWalls(m.walls, types, m.nodes, drive.lines, probs);
  computeJoins(ws, probs);
  const walls: SolvedWall[] = [];
  const wallStatus = new Map<string, Status>();
  const polys: ArrPolygon[] = [];
  for (const c of ws.order) {
    const lineSt = drive.lineStatus.get(c.w.id) ?? c.w.line?.status ?? 'derived';
    const { solved, outline } = solvedWall(c, c.w.base, c.w.top, lineSt, c.w.line?.ref ?? linePath(c.w.id));
    walls.push(solved);
    wallStatus.set(c.w.id, solved.status);
    if (c.ok && outline.length >= 3) polys.push({ id: c.w.id, pts: outline.map(p => [toQ(p[0]), toQ(p[1])] as V) });
  }
  for (const f of m.frozen) {
    if (f.footprint.length >= 3) polys.push({ id: f.id, pts: f.footprint.map(p => [toQ(p[0]), toQ(p[1])] as V) });
    wallStatus.set(f.id, f.status);
    probs.info('frozen', [f.id], `${f.id}: frozen wall – ${f.reason}`, `${f.id}: ściana zamrożona – ${f.reason}`);
  }
  if (aborted(opts)) return { ...empty(m, probs.sorted()), walls };

  // 3. arrangement → rooms, 4. openings. An opening standing in a gap between walls closes that gap in the
  // arrangement. A corner-positioned opening ("DR12 750 mm from R07.N1") needs the rooms to find its corner, so the
  // gap is closed at its seed position first; when the corner puts it elsewhere, rooms are derived once more with the
  // gap at the resolved position (otherwise the two rooms either side of the door merge – R1 D integration fix).
  const seps = m.separators.map(s => ({ id: s.id, a: [toQ(s.a[0]), toQ(s.a[1])] as V, b: [toQ(s.b[0]), toQ(s.b[1])] as V }));
  const gapPolys = (resolved: Map<string, number>) => m.openings.flatMap(o => { const g = alongGap(o, ws.ctx, resolved.get(o.id)); return g ? [{ id: o.host, pts: g.map(p => [toQ(p[0]), toQ(p[1])] as V) }] : []; });
  let resolvedAlong = new Map<string, number>();
  const cornered = m.openings.filter(o => 'corner' in o.from);
  if (cornered.length) {
    const scratch = new Problems();
    const arr0 = buildArrangement([...polys, ...gapPolys(resolvedAlong)], seps);
    const rg0 = deriveRooms(arr0, m.rooms, ws.ctx, m.openings, scratch);
    const ops0 = resolveOpenings(m.openings, ws.ctx, wallStatus, rg0.rooms, rg0.locate, scratch);
    const moved = ops0.filter(o => 'corner' in o.o.from && Math.abs(o.along - (o.o.from.seedAlong ?? Number.NaN)) > 0.05 || ('corner' in o.o.from && o.o.from.seedAlong === undefined));
    if (moved.length) resolvedAlong = new Map(moved.map(o => [o.o.id, o.along]));
  }
  const arr = buildArrangement([...polys, ...gapPolys(resolvedAlong)], seps);
  const rg = deriveRooms(arr, m.rooms, ws.ctx, m.openings, probs);
  const ops = resolveOpenings(m.openings, ws.ctx, wallStatus, rg.rooms, rg.locate, probs);
  // 5. rooms and surfaces
  const surfaces: SolvedSurface[] = [];
  const rooms: SolvedRoom[] = [];
  const ceil = m.level.ceiling;
  for (const t of [...m.rooms].sort((a, b) => a.number - b.number || a.id.localeCompare(b.id))) {
    const g = rg.rooms.get(t.id);
    if (!g || rooms.some(r => r.id === t.id)) continue;
    const geo = g.walls.map(w => ({ status: wallStatus.get(w) ?? 'derived' as Status }));
    const hp = t.clearHeight ?? ceil;
    const height = cell(hp.value, src(hp, t.clearHeight ? `rooms/${t.id}/clearHeight` : 'level/ceiling'));
    const areaC = cell(m2(g.area_mm2), ...geo);
    const st = g.face ? weakestStatus([...geo.map(x => x.status), height.status]) : 'assumed';
    const surfs = opts.preview || !g.face ? [] : roomSurfaces(g, height, ws.ctx, wallStatus, ops, st);
    surfaces.push(...surfs);
    rooms.push({
      id: t.id, number: t.number, name: t.name,
      polygon: g.polygon.map(p => [qmm(p[0]), qmm(p[1])] as [number, number]),
      corners: g.corners.map(c => ({ name: c.name, at: [qmm(c.at[0]), qmm(c.at[1])] as [number, number] })),
      area_m2: areaC, perimeter_m: cell(Math.round(g.perimeter_mm) / 1000, ...geo),
      clearHeight: height, volume_m3: cell(m3dec((g.area_mm2 * hp.value) / 1e9), areaC, height),
      surfaces: surfs.map(s => s.urn), openings: ops.filter(o => o.rooms.includes(t.id)).map(o => o.o.id),
      status: st,
    });
  }
  // 6. dimensions residuals
  const faceCoord = (f: { wall: string; side: -1 | 1; face: 'core' | 'finish' | 'axis' }, axis: 'x' | 'y') => {
    const c = ws.ctx.get(f.wall);
    if (!c) return null;
    const p = axis === 'x' ? c.a0[0] : c.a0[1];
    const nn = axis === 'x' ? c.n[0] : c.n[1];
    return { v: p + nn * (c.type.faces[faceKey(f)] ?? 0), status: weakestStatus([wallStatus.get(f.wall), faceStatus(c.type, faceKey(f))]) };
  };
  const dims = dimensionResults(drive.pending, faceCoord);
  // 7. slabs, roofs, stairs
  const geoAll = weakestStatus([...wallStatus.values()]);
  const outerOf = (cycles: { pts: V[]; area2: number }[]): V[] | null => {
    if (!cycles.length) return null;
    const big = [...cycles].sort((a, b) => a.area2 - b.area2)[0];
    return simplifyLoop([...big.pts].reverse()).map(p => fromQpt(p) as V);
  };
  const finishOuter = outerOf(arr.unbounded);
  let coreCache: V[] | null | undefined;
  const coreOuter = () => {
    if (coreCache !== undefined) return coreCache;
    const cp: ArrPolygon[] = [];
    for (const w of walls) for (const l of w.layers) if (l.fn === 'core' && l.outline.length >= 3) cp.push({ id: w.id, pts: l.outline.map(p => [toQ(p[0]), toQ(p[1])] as V) });
    coreCache = outerOf(buildArrangement(cp, []).unbounded);
    return coreCache;
  };
  const slabs = opts.preview ? [] : solveSlabs(m.slabs, { finish: finishOuter, core: coreOuter }, m.level, geoAll, probs);
  const roofs = opts.preview ? [] : solveRoofs(m.roofs, finishOuter, m.level, geoAll, probs);
  const stairs = solveStairs(m.stairs, m.level, probs);
  const L = m.level;
  // R2 classification: authored value or the default of the element kind (docs/design/standards/rules/classification.yaml)
  const wallKindOf = new Map(walls.map(w => [w.id, w.kind]));
  const kernelWalls = walls.map(w => { const a = m.walls.find(x => x.id === w.id); return withStage(withClass(w, a?.classification, wallKind(w.kind)), a); });
  const kernelOps = ops.map(o => withStage(withClass(o.solved, o.o.classification, openingKind(o.solved.kind, wallKindOf.get(o.solved.host))), o.o));
  const kernelRooms = rooms.map(r => withClass(r, m.rooms.find(x => x.id === r.id)?.classification, ROOM_KIND));
  const cls = <T extends { id: string }>(xs: T[], authored: { id: string; classification?: Classification }[], kind: string) => xs.map(x => withClass(x, authored.find(a => a.id === x.id)?.classification, kind));
  return {
    level: { id: L.id, name: L.name, elevation: cell(L.elevation.value, src(L.elevation, 'level/elevation')), ceiling: cell(L.ceiling.value, src(L.ceiling, 'level/ceiling')), wallTop: cell(L.wallTop.value, src(L.wallTop, 'level/wallTop')), slab: cell(L.slab.value, src(L.slab, 'level/slab')) },
    walls: kernelWalls, openings: kernelOps, rooms: kernelRooms, surfaces, slabs: cls(slabs, m.slabs, SLAB_KIND), roofs: cls(roofs, m.roofs, ROOF_KIND), stairs: cls(stairs, m.stairs, STAIR_KIND), frozen: m.frozen, dimensions: dims, driven: drive.driven,
    problems: probs.sorted(),
  };
}

/** Construction stages: the authored stage (and a wall's layer stages) travel with the solved element; defaults are
 *  resolved by the consumers (contracts/stages.ts). */
const withStage = <T extends object>(x: T, a?: { stage?: string; layerStages?: Record<string, string> }): T =>
  (a?.stage || a?.layerStages ? { ...x, ...(a.stage ? { stage: a.stage } : {}), ...(a.layerStages ? { layerStages: a.layerStages } : {}) } : x);

function withClass<T extends object>(x: T, authored: Classification | undefined, kind: string): T & { classification?: Classification } {
  const c = classificationOr(authored, kind);
  return c ? { ...x, classification: c } : x;
}
