// Building model compute (E16-F01-S01): composes the storeys (Geometry.Level inputs) with what the model owns
// (levels, slabs, roofs, stairs) through the kernel – assembleBuilding → semantic tables → measures – and publishes
// LevelDefs, Geometry.Building, RoomSet, SurfaceSet, SemanticModel and Scene3D.
import type { BuildingSolution, KProblem } from '../../kernel/api';
import { assembleBuilding, type AuthoredBuilding } from '../../kernel/building/assemble';
import { standardMeasures } from '../../kernel/measure';
import { CONTRACT_RELATIONSHIPS } from '../../kernel/semantic/schema';
import { semanticEx } from '../../kernel/semantic/semantic';
import type { CheckDef, ComputeContext, MeasureDef, OutputDef, Parts, Problem, ResolvedInputs, Status } from '../../sdk';
import { inputPayloads, r1, readPart, weakest } from '../../sdk';
import { roomCode } from '../../sdk/roomCode';
import { levelHeights, planOf, urnPrefixOf } from './adapter';
import { MODEL, type GeometryLevel, type ModelPart, type P2, type RoomSet, type SemanticModel, type Surface, type SurfaceSet } from './model';
import { buildScene } from './scene3d';
import { finishScene, furnitureScene, productIndex } from './finish';
import type { FinishLayout } from '../../contracts/r2';
import { roofPlanDrawing } from './roofplan';
import type { Scene3D, SceneCamera, SceneMaterial } from './model';
import { edgeRoof, kindOfEdges, roofKernelOf } from './roofedges';
import type { SolvedRoofEx } from '../../kernel/building/roof';
import type { SolvedStairEx } from '../../kernel/building/stair';
import type { RoofEdgeS } from './model';
import { RAIL_MM } from './railings';
import { insidePlan, placeRoofWindows, roofPlanesOf, type PlacedRoofWindow, type RoofWindowProblem } from './roofwindows';

const levelsOf = (inputs: ResolvedInputs) => inputPayloads<GeometryLevel>(inputs, 'levels').slice().sort((a, b) => a.level.elevation_mm - b.level.elevation_mm || a.level.id.localeCompare(b.level.id));
const status = <T extends { status: Status }>(xs: T[]) => weakest(xs.map(x => x.status));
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


// ───────────── assembly ─────────────
export interface Assembly {
  building: BuildingSolution;
  inputs: GeometryLevel[];
  urn: (levelId: string, element: string) => string;
  owned: Set<string>;                       // element ids owned by the model (slabs/roofs/stairs incl. auto slabs)
  modelPrefix: string;
}

const settings = (parts: Parts): ModelPart => readPart<ModelPart>(parts, MODEL);

/** A slab on a room reads the room's outline from the floor plan now (one owner of the outline); a room that is gone
 *  leaves an empty outline (area 0) until the slab is pointed at another room. */
export function authored(part: ModelPart, levels: readonly GeometryLevel[] = []): AuthoredBuilding {
  const roomLoop = (urn: string) => levels.flatMap(g => g.rooms).find(r => r.urn === urn)?.polygon.map(p => [p[0], p[1]] as [number, number]) ?? [];
  return {
    autoSlabs: part.autoSlabs !== false,
    slabs: (part.slabs ?? []).map(s => ({ id: s.id, level: s.level, thickness: s.thickness_mm, boundary: 'room' in s.boundary ? { loop: roomLoop(s.boundary.room) } : s.boundary, holes: s.holes, ...(s.over ? { over: true } : {}) })),
    roofs: (part.roofs ?? []).map(r => roofKernelOf(r)),
    stairs: (part.stairs ?? []).map(s => ({ id: s.id, from: s.from, to: s.to, kind: s.kind, path: s.path, width: s.width_mm, going: s.going_mm, ...(s.risers ? { risers: s.risers } : {}) })),
  };
}

export function assembly(ctx: Pick<ComputeContext, 'workspace' | 'componentId'>, parts: Parts, inputs: ResolvedInputs): Assembly {
  const part = settings(parts), own = new Map((part.levels ?? []).map(l => [l.id, l]));
  const levels = levelsOf(inputs);
  const prefixes = new Map(levels.map(g => [g.level.id, urnPrefixOf(g)]));
  const building = assembleBuilding(levels.map(g => planOf(g, own.get(g.level.id))), authored(part, levels));
  const owned = new Set([...(part.slabs ?? []).map(s => s.id), ...(part.roofs ?? []).flatMap(r => [r.id, ...(r.windows ?? []).map(w => w.id)]), ...(part.stairs ?? []).map(s => s.id), ...(part.railings ?? []).map(r => r.id), ...(part.columns ?? []).map(c => c.id), ...building.levels.flatMap(l => [`SL-${l.level.id}`, `SL-${l.level.id}-top`])]);
  const modelPrefix = `${ctx.workspace}/${ctx.componentId}`;
  const urn = (levelId: string, el: string) => `${owned.has(el) ? modelPrefix : prefixes.get(levelId) ?? `level-${levelId}`}#${el}`;
  return { building, inputs: levels, urn, owned, modelPrefix };
}

// ───────────── outputs ─────────────
export function surfaces(a: Assembly, datum: ModelPart['surfaceDatum']): SurfaceSet {
  const out: Surface[] = [];
  for (const L of a.building.levels) {
    const names = new Map(L.rooms.map(r => [r.id, r.name?.trim() ?? '']));
    const codes = new Map(L.rooms.map(r => [r.id, roomCode(r)]));
    for (const f of L.surfaces) {
      const holes = f.openings.map(o => o.outline as P2[]);
      const roomName = names.get(f.room), code = codes.get(f.room);
      out.push({
        urn: a.urn(L.level.id, f.urn), room: a.urn(L.level.id, f.room), kind: f.kind, polygon2d: f.outline as P2[], frame3d: f.frame, holes,
        openings: f.openings.map(o => { const xs = o.outline.map(p => p[0]), ys = o.outline.map(p => p[1]); const x = Math.min(...xs), y = Math.min(...ys); return { urn: a.urn(L.level.id, o.id), x, y, w: r1(Math.max(...xs) - x), h: r1(Math.max(...ys) - y) }; }),
        grossArea_m2: f.grossArea_m2.v, netArea_m2: f.netArea_m2.v, perimeter_m: f.perimeter_m.v, datum, status: f.status,
        ...(roomName ? { roomName } : {}),
        ...(code ? { roomCode: code } : {}),
      });
    }
  }
  const s = weakest(out.map(x => x.status));
  return { surfaces: out, ...(s ? { status: s } : {}) };
}

/** The measure catalogue (SemanticModel@1.1: '%' unit, 'opening' grain, PL/EN descriptions). */
export const SEMANTIC_MEASURES: SemanticModel['measures'] = standardMeasures();

/** The model's roof windows placed on the solved roofs (E12-F02-S02), with the level they belong to and what did not fit. */
export function roofWindows(a: Assembly, part?: ModelPart): { placed: (PlacedRoofWindow & { level: string })[]; problems: RoofWindowProblem[] } {
  const byId = new Map((part?.roofs ?? []).filter(r => r.windows?.length).map(r => [r.id, r]));
  const placed: (PlacedRoofWindow & { level: string })[] = [], problems: RoofWindowProblem[] = [];
  if (!byId.size) return { placed, problems };
  for (const L of a.building.levels) for (const r of L.roofs) {
    const own = byId.get(r.id);
    if (!own) continue;
    const res = placeRoofWindows(r.id, roofPlanesOf(r as SolvedRoofEx, own.edges), own.windows!);
    placed.push(...res.placed.map(w => ({ ...w, level: L.level.id })));
    problems.push(...res.problems);
  }
  return { placed, problems };
}

export function semantic(a: Assembly, part?: ModelPart): SemanticModel {
  const prefixes = new Map(a.building.levels.map(l => [l.level.id, a.urn(l.level.id, '').slice(0, -1)]));
  const t = semanticEx(a.building, lid => prefixes.get(lid) ?? `level-${lid}`);
  const fix = <T extends { urn: string; id: string; level: string }>(rows: T[]) => rows.map(r => (a.owned.has(r.id) ? { ...r, urn: `${a.modelPrefix}#${r.id}` } : r));
  // roof windows are windows: they count in the window schedule and in the daylight of the room under them
  const solved = new Map(a.building.levels.map(L => [L.level.id, L]));
  const roofUrn = (id: string) => `${a.modelPrefix}#${id}`;
  const rw: SemanticModel['tables']['Openings'] = roofWindows(a, part).placed.map(w => {
    const L = solved.get(w.level)!, ffl = L.level.elevation.v;
    const room = L.rooms.find(r => r.polygon.length >= 3 && insidePlan(w.centre, r.polygon as P2[]));
    return { urn: roofUrn(w.id), id: w.id, kind: 'window', host: roofUrn(w.roof), level: w.level, label: 'Roof window', width_mm: w.width_mm, height_mm: w.height_mm,
      sill_mm: r1(w.zMin - ffl), head_mm: r1(w.zMax - ffl), area_m2: round((w.width_mm * w.height_mm) / 1e6, 4), rooms: room ? [`${prefixes.get(w.level)}#${room.id}`] : [], stage: 'raw-closed', status: 'project' as Status };
  });
  const tables = { ...t, Openings: [...t.Openings, ...rw], Slabs: fix(t.Slabs), Roofs: fix(t.Roofs), Stairs: fix(t.Stairs) };
  const s = weakest(Object.values(tables).flatMap(rows => (rows as { status: Status }[]).map(r => r.status)));
  return { tables, relationships: CONTRACT_RELATIONSHIPS, measures: SEMANTIC_MEASURES, ...(s ? { status: s } : {}) };
}

export function levelDefs(a: Assembly, part: ModelPart) {
  const own = new Map((part.levels ?? []).map(l => [l.id, l]));
  const fromInputs = a.inputs.map(g => {
    const h = levelHeights(g, own.get(g.level.id));
    return { id: g.level.id, name: own.get(g.level.id)?.name ?? g.level.name, elevation_mm: h.elevation.value, ffl_mm: h.elevation.value, ceiling_mm: h.ceiling.value, slab_mm: Math.max(0, h.slab.value), status: weakest([h.elevation.status, h.ceiling.status]) };
  });
  const onlyOwn = (part.levels ?? []).filter(l => !a.inputs.some(g => g.level.id === l.id)).map(l => ({
    id: l.id, name: l.name, elevation_mm: l.elevation_mm.value, ffl_mm: l.elevation_mm.value, ceiling_mm: l.ceiling_mm?.value ?? 2600, slab_mm: Math.max(0, l.slab_mm?.value ?? 250), status: weakest([l.elevation_mm.status, l.ceiling_mm?.status]),
  }));
  const levels = [...fromInputs, ...onlyOwn].sort((x, y) => x.elevation_mm - y.elevation_mm || x.id.localeCompare(y.id)).map(({ status, ...l }) => ({ ...l, ...(status ? { status } : {}) }));
  const s = weakest(levels.map(l => (l as { status?: Status }).status));
  return { levels, ...(s ? { status: s } : {}) };
}

/** Geometry.Building@1.1 roof fields (ux-v2 S6d, finding D1): kind, ridge direction, eave height and the planes the 3D
 *  shows (per-side roofs: the exact edge planes), so sections and elevations never guess the roof shape. */
/** Ridge direction of the planes: every sloped plane of a gable / mono rises along one axis only (eq a = 0 → ridge
 *  along x, b = 0 → ridge along y); null when that does not hold (hip, flat). */
export function ridgeAxisOfPlanes(planes: { eq: [number, number, number] | number[] }[]): 'x' | 'y' | null {
  const sloped = planes.filter(p => Math.abs(p.eq[0]) > 1e-9 || Math.abs(p.eq[1]) > 1e-9);
  if (!sloped.length) return null;
  if (sloped.every(p => Math.abs(p.eq[0]) <= 1e-9)) return 'x';
  if (sloped.every(p => Math.abs(p.eq[1]) <= 1e-9)) return 'y';
  return null;
}
function roofShape(r: SolvedRoofEx, edges: RoofEdgeS[] | undefined, stored?: 'x' | 'y') {
  // a flat roof with its build-up: the kernel's planes are the finished roof (edgeRoof would put it on the wall plate)
  const exact = edges && r.wallPlate?.length >= 3 && !(r.kind === 'flat' && r.buildup !== undefined) ? edgeRoof(r.wallPlate as P2[], r.base, edges) : null;
  const planes = (exact?.planes ?? r.planes ?? []).map(p => ({ outline: p.plan as P2[], eq: p.eq.map(v => round(v, 9)) as [number, number, number] }));
  const [x0, y0, x1, y1] = r.wallPlate?.length ? bboxOf(r.wallPlate as P2[]) : bboxOf(r.outline as P2[]);
  const k = edges ? kindOfEdges(edges) : undefined;
  const kind = k?.kind ?? r.kind;
  // the stored direction (model part), else what the planes say, else the kernel default (longer side of the wall plate)
  const ridgeAxis = kind === 'gable' || kind === 'mono' ? (k?.ridgeAxis ?? stored ?? ridgeAxisOfPlanes(planes) ?? (x1 - x0 >= y1 - y0 ? 'x' : 'y')) : undefined;
  const zs = planes.flatMap(p => p.outline.map(([x, y]) => p.eq[0] * x + p.eq[1] * y + p.eq[2]));
  const flat = kind === 'flat' && r.buildup !== undefined ? { buildup_mm: r1(r.buildup), ...(r.parapet ? { parapet_mm: r1(r.parapet.top - r.base - r.buildup), parapetThickness_mm: r1(r.parapet.thickness) } : {}) } : {};
  return { kind, ...flat, ...(ridgeAxis ? { ridgeAxis } : {}), eave_mm: r1(zs.length ? Math.min(...zs) : r.eave), ...(planes.length ? { planes } : {}), ...(exact && zs.length ? { ridge_mm: r1(Math.max(...zs)) } : {}) };
}
const bboxOf = (p: P2[]): [number, number, number, number] => [Math.min(...p.map(q => q[0])), Math.min(...p.map(q => q[1])), Math.max(...p.map(q => q[0])), Math.max(...p.map(q => q[1]))];

export function geometryBuilding(a: Assembly, part?: ModelPart) {
  const edgesOf = new Map((part?.roofs ?? []).filter(r => r.edges).map(r => [r.id, r.edges!]));
  const axisOf = new Map((part?.roofs ?? []).filter(r => r.ridgeAxis).map(r => [r.id, r.ridgeAxis!]));
  const roofs = a.building.levels.flatMap(L => L.roofs.map(r => ({ urn: a.urn(L.level.id, r.id), outline: r.outline as P2[], pitchDeg: r.pitchDeg.v, ridge_mm: r.ridge.v, status: r.status, ...roofShape(r as SolvedRoofEx, edgesOf.get(r.id), axisOf.get(r.id)) })));
  // 1.3.0: treads (bottom → top), landings, walking line and riser height, so floor plans draw the stair
  const pathOf = new Map((part?.stairs ?? []).map(s => [s.id, s.path as P2[]]));
  const stairs = a.building.levels.flatMap(L => L.stairs.map(s => {
    const x = s as Partial<SolvedStairEx>, walk = pathOf.get(s.id);
    return {
      urn: a.urn(L.level.id, s.id), from: L.level.id, to: x.to ?? '', outline: s.outline as P2[], risers: Math.max(1, s.risers),
      ...(x.treads?.length ? (() => { const ts = [...x.treads].sort((p, q) => p.z - q.z); return { treads: ts.map(t => t.outline as P2[]), treadTops_mm: ts.map(t => r1(t.z - L.level.elevation.v)) }; })() : {}),
      ...(x.landings?.length ? { landings: x.landings.map(t => t.outline as P2[]) } : {}),
      ...(walk && walk.length >= 2 ? { walk } : {}),
      ...(s.riser?.v > 0 ? { riser_mm: r1(s.riser.v) } : {}),
    };
  }));
  const voids = a.building.levels.flatMap(L => L.slabs.flatMap(s => s.holes.map((h, i) => ({ urn: `${a.urn(L.level.id, s.id)}.H${i + 1}`, level: L.level.id, outline: h as P2[] }))));
  // the model's slabs (floor slabs and the ceiling slab over the top storey) travel in their storey; top_mm relative to its FFL
  const solved = new Map(a.building.levels.map(L => [L.level.id, L]));
  const levels = a.inputs.map(({ solution: _s, ...g }) => {
    const L = solved.get(g.level.id);
    if (!L?.slabs.length) return g;
    const prev = (g as { slabs?: { urn: string }[] }).slabs ?? [];
    const have = new Set(prev.map(x => x.urn));
    const own = L.slabs.filter(x => x.outline.length >= 3 && x.thickness.v > 0).map(x => ({ urn: a.urn(L.level.id, x.id), outline: x.outline as P2[], thickness_mm: x.thickness.v, top_mm: r1(x.top.v - L.level.elevation.v), status: x.status, ...((x as { over?: boolean }).over ? { over: true } : {}) })).filter(x => !have.has(x.urn));
    return { ...g, slabs: [...prev, ...own] };
  });
  const s = weakest([...levels.map(l => l.status), ...roofs.map(r => r.status)]);
  // `problems` (kernel problems of the assembly, pl/en) travels as an extra key – read by the model's check.
  const problems = [...a.building.problems, ...a.building.levels.flatMap(l => l.problems), ...roofWindows(a, part).problems.map(roofWindowProblem), ...railingProblems(part)];
  return { levels, roofs, stairs, voids, problems, ...(s ? { status: s } : {}) };
}

/** A drawn railing lower than 1.10 m (WT §298 ust. 1 – verify): stairs inside a single-family house may have 0.90 m,
 *  galleries, landings and balconies need 1.10 m. */
function railingProblems(part?: ModelPart): KProblem[] {
  return (part?.railings ?? []).filter(r => r.height_mm < RAIL_MM).map(r => ({ code: 'railing-height', severity: 'warning', elements: [r.id],
    message: { en: `Railing ${r.id} is ${r.height_mm} mm high – a gallery, landing or balcony railing needs at least ${RAIL_MM} mm (WT §298 ust. 1 – verify)`, pl: `Balustrada ${r.id} ma ${r.height_mm} mm – balustrada antresoli, podestu lub balkonu musi mieć co najmniej ${RAIL_MM} mm (WT §298 ust. 1 – verify)` } }));
}
function roofWindowProblem(p: RoofWindowProblem): KProblem {
  return p.reason === 'no-slope'
    ? { code: 'roof-window-no-slope', severity: 'warning', elements: [p.id], message: { en: `Roof window ${p.id}: roof ${p.roof} has no slope facing that way – the window is not shown`, pl: `Okno dachowe ${p.id}: dach ${p.roof} nie ma połaci w tę stronę – okna nie pokazano` } }
    : p.reason === 'overlap'
    ? { code: 'roof-window-overlap', severity: 'warning', elements: [p.id], message: { en: `Roof window ${p.id} overlaps another roof window – move it`, pl: `Okno dachowe ${p.id} nachodzi na inne okno dachowe – przesuń je` } }
    : { code: 'roof-window-outside', severity: 'warning', elements: [p.id], message: { en: `Roof window ${p.id} does not fit on its roof slope – move it or pick a smaller size`, pl: `Okno dachowe ${p.id} nie mieści się na połaci – przesuń je albo wybierz mniejszy rozmiar` } };
}

/** Kernel problems → platform Problems (Polish message; ids stable per code + elements). */
/** A trailing "(WT §68)" citation of a kernel message → the remark's basis (ux-v2 Check pane); the text keeps the rest. */
const WT_CITE = /\s*\((WT §\d+[^)]*)\)\s*$/;
export function remarkOf(p: Pick<KProblem, 'message'>): Pick<Problem, 'text' | 'basis'> {
  const m = WT_CITE.exec(p.message.en), mp = WT_CITE.exec(p.message.pl);
  const en = m ? p.message.en.slice(0, m.index) : p.message.en, pl = mp ? p.message.pl.slice(0, mp.index) : p.message.pl;
  if (!m) return { text: { en, pl } };          // drawing-consistency remarks carry no basis (as the floor plan's)
  const cite = m[1].replace(/\s*[–-]\s*not binding.*$/, '');
  return { text: { en, pl }, basis: /not binding/.test(m[1]) ? { kind: 'practice', label: `Good practice – ${cite} does not apply to single-family houses` } : { kind: 'regulation', label: cite } };
}
export function problemsOf(componentId: string, workspace: string, all: KProblem[]): Problem[] {
  const seen = new Set<string>();
  return all.flatMap((p, i) => {
    const id = `${componentId}:${p.code}:${p.elements.join(',') || i}`;
    if (seen.has(id)) return [];
    seen.add(id);
    return [{ id, severity: p.severity, component: componentId, ...(p.elements[0] ? { urn: `${workspace}/${componentId}#${p.elements[0]}` } : {}), message: p.message.pl, ...remarkOf(p) }];
  });
}

/** One assembly per (parts, inputs) object pair: the engine computes the six outputs from the same objects. */
const memo = new WeakMap<object, WeakMap<object, Map<string, Assembly>>>();
const asm = (c: ComputeContext, parts: Parts, inputs: ResolvedInputs): Assembly => {
  const byParts = memo.get(inputs) ?? memo.set(inputs, new WeakMap()).get(inputs)!;
  const byCtx = byParts.get(parts) ?? byParts.set(parts, new Map()).get(parts)!;
  const key = `${c.workspace}/${c.componentId}`;
  return byCtx.get(key) ?? byCtx.set(key, assembly(c, parts, inputs)).get(key)!;
};

export const outputs: Record<string, OutputDef> = {
  rooms: { dependsOn: { inputs: ['levels'] }, compute: (_c: ComputeContext, _p, inputs) => rooms(levelsOf(inputs)) },
  surfaces: { dependsOn: { parts: [MODEL], inputs: ['levels'] }, compute: (c, parts, inputs) => surfaces(asm(c, parts, inputs), settings(parts).surfaceDatum) },
  semantic: { dependsOn: { parts: [MODEL], inputs: ['levels'] }, compute: (c, parts, inputs) => semantic(asm(c, parts, inputs), settings(parts)) },
  scene: { dependsOn: { parts: [MODEL], inputs: ['levels', 'finishes', 'products', 'placements'] }, compute: (c, parts, inputs) => {
    const a = asm(c, parts, inputs), part = settings(parts);
    return dropDegenerate(withInteriors(buildScene({ building: a.building, urn: a.urn, cut: part.cut_mm, roofs: part.roofs ?? [], stairs: part.stairs ?? [], railings: part.railings ?? [], columns: part.columns ?? [] }), a, part, inputs));
  } },
  levelDefs: { dependsOn: { parts: [MODEL], inputs: ['levels'] }, compute: (c, parts, inputs) => levelDefs(asm(c, parts, inputs), settings(parts)) },
  building: { dependsOn: { parts: [MODEL], inputs: ['levels'] }, compute: (c, parts, inputs) => geometryBuilding(asm(c, parts, inputs), settings(parts)) },
  // rebuild bug 3: the roof plan placed on sheets
  roofPlan: { dependsOn: { parts: [MODEL], inputs: ['levels'] }, compute: (c, parts, inputs) => roofPlanDrawing(asm(c, parts, inputs), settings(parts)) },
};

/** One broken element (a room or slab whose outline collapsed to < 3 points while the plan is being edited) must not
 *  invalidate the whole Scene3D – the plan's own problems list reports it; the 3D shows everything else. */
export function dropDegenerate(scene: Scene3D): Scene3D {
  const ok = (g: unknown): boolean => {
    const x = g as { outline?: unknown[]; holes?: unknown[][]; pieces?: { outline?: unknown[] }[] };
    if (x.outline && x.outline.length < 3) return false;
    if (x.holes?.some(h => h.length < 3)) return false;
    return true;
  };
  const nodes = scene.nodes.filter(n => ok(n.geometry));
  return nodes.length === scene.nodes.length ? scene : { ...scene, nodes };
}

// ───────────── interiors: finishes (FinishLayout), furniture (PlacementSet), cameras (saved views) ─────────────
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
export function sceneCameras(part: ModelPart): SceneCamera[] {
  return (part.views ?? []).map(v => ({
    id: v.id, name: v.name, position: v.camera.position, target: v.camera.target, fovDeg: v.camera.fovDeg,
    lens_mm: Math.round((12 / Math.tan((v.camera.fovDeg * Math.PI) / 360)) * 10) / 10,
    ...(v.camera.verticalCorrection ? { verticalCorrection: true } : {}), ...(v.options ? { options: v.options } : {}),
    categories: [...v.categories], level: v.level, section: v.section,
  }));
}
export function withInteriors(scene: Scene3D, a: Assembly, part: ModelPart, inputs: ResolvedInputs): Scene3D {
  const products = productIndex(inputPayloads<unknown>(inputs, 'products'));
  const layouts = (inputs.finishes ?? []).filter(x => x.payload).map(x => ({ connectorId: x.connectorId, payload: x.payload as FinishLayout }));
  const surf = layouts.length ? surfaces(a, part.surfaceDatum).surfaces : [];
  const names = new Map(a.building.levels.flatMap(L => L.rooms.map(r => [a.urn(L.level.id, r.id), r.name] as const)));
  const fin = finishScene(surf, layouts, products, urn => names.get(urn));
  const fur = furnitureScene(inputPayloads<unknown>(inputs, 'placements'), products);
  const extra = [...fin.nodes, ...fur.nodes];
  const cameras = sceneCameras(part);
  if (!extra.length && !cameras.length) return scene;
  const mats = new Map<string, SceneMaterial>(scene.materials.map(mt => [mt.id, mt]));
  for (const mt of [...fin.materials, ...fur.materials]) if (!mats.has(mt.id)) mats.set(mt.id, mt);
  // bounds grow by the placed furniture (finishes lie on surfaces inside the building)
  let [lo, hi] = scene.bounds;
  const empty = !scene.nodes.length;
  for (const n of fur.nodes) {
    const t = n.transform!, sz = (n as { size?: [number, number, number] }).size ?? [0, 0, 0], rr = Math.hypot(sz[0], sz[1]) / 2;
    const p0: [number, number, number] = [t[12] - rr, t[13] - rr, t[14]], p1: [number, number, number] = [t[12] + rr, t[13] + rr, t[14] + sz[2]];
    lo = empty && n === fur.nodes[0] ? p0 : [Math.min(lo[0], p0[0]), Math.min(lo[1], p0[1]), Math.min(lo[2], p0[2])].map(r4) as [number, number, number];
    hi = empty && n === fur.nodes[0] ? p1 : [Math.max(hi[0], p1[0]), Math.max(hi[1], p1[1]), Math.max(hi[2], p1[2])].map(r4) as [number, number, number];
  }
  return {
    ...scene, nodes: [...scene.nodes, ...extra], materials: [...mats.values()].sort((x, y) => x.id.localeCompare(y.id)), bounds: [lo, hi],
    ...(cameras.length ? { cameras } : {}), ...(fin.options.length ? { options: fin.options } : {}),
  };
}

export const checks: CheckDef[] = [
  { id: 'model.assembly', run: (ctx, _parts, out) => problemsOf(ctx.componentId, ctx.workspace, ((out.building as { problems?: KProblem[] } | undefined)?.problems) ?? []) },
];

export const measures: MeasureDef[] = [
  { id: 'model.netWallArea', label: { pl: 'Ściany netto', en: 'Net wall area' }, unit: 'm2', port: 'surfaces', evaluate: p => round((p as SurfaceSet).surfaces.filter(s => s.kind === 'wall').reduce((a, s) => a + s.netArea_m2, 0), 2) },
  { id: 'model.floorArea', label: { pl: 'Powierzchnia podłóg', en: 'Floor area' }, unit: 'm2', port: 'rooms', evaluate: p => round((p as RoomSet).rooms.reduce((a, r) => a + r.area_m2, 0), 2) },
  { id: 'model.roofSlopeArea', label: { pl: 'Połacie dachu', en: 'Roof slope area' }, unit: 'm2', port: 'semantic', evaluate: p => round(((p as SemanticModel).tables.Roofs ?? []).reduce((a, r) => a + r.slopeArea_m2, 0), 2) },
];

