// Floor plan outputs on the kernel: Geometry.Level@1.4 (+ the PlanSolution as `solution`, room ventilation, plan north) and RoomSet@1.2,
// checks (kernel problems + claim checks) and measures. Pure and deterministic; the solve is memoised per
// parts object so outputs and checks share one solve.
import { heightWhy } from './heights';
import type { CheckDef, ComputeContext, MeasureDef, OutputDef, Parts, Problem, ResolvedInputs, Status } from '../../sdk';
import { problemFix, urnOf, weakest } from '../../sdk';
import type { PlanSolution } from '../../kernel';
import { libraryWallTypes, planParts, solveParts } from './plan-model';
import { typeLibrary } from './library';
import { planDrawing } from './drawing';
import { stairsOf } from './stairs';
import { furnitureOf } from './furniture';
import { floorTilesOf } from './finishes';
import { doorOperation } from '../../kernel/doors';
import { U_MAX_EXTERIOR_WALL, wallU } from '../../kernel/thermal';
import { ANNOTATIONS, LEVELS, OPENINGS, ROOMS, WALLS, type GeometryLevel, type P2, type Rect, type RoomSet } from './model';

const rectOf = (pts: readonly (readonly [number, number])[]): Rect => {
  if (!pts.length) return [0, 0, 0, 0];
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
/** Contract polygons keep the vertex order consumers saw before the kernel: start at the vertex nearest to the
 *  evidence polygon's first vertex (migrated rooms); otherwise at N1 (kernel order, drawn clockwise). */
function stableStart(p: P2[], first?: [number, number]): P2[] {
  if (!first || p.length < 3) return p;
  let k = 0, bd = Infinity;
  p.forEach((q, i) => { const d = Math.hypot(q[0] - first[0], q[1] - first[1]); if (d < bd) { bd = d; k = i; } });
  return [...p.slice(k), ...p.slice(0, k)];
}
const contractKind = (k: string): 'wall_core' | 'partition' | 'column' => (k === 'partition' ? 'partition' : k === 'column' ? 'column' : 'wall_core');
const openingType = (k: string): 'window' | 'door' | 'passage' => (k === 'window' ? 'window' : k === 'door' ? 'door' : 'passage');

/** The plan north (deg clockwise from plan up) from the floor plan settings; 0 when unset. */
export const planNorthDeg = (settings: Record<string, unknown> | undefined): number => {
  const v = settings?.northDeg;
  const n = v === undefined || v === null || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? ((n % 360) + 360) % 360 : 0;
};

export function geometryLevel(parts: Readonly<Parts>, s: PlanSolution, ws: string, comp: string, levelId: string, opts: { northDeg?: number } = {}): GeometryLevel {
  const pp = planParts(parts), urn = (id: string) => urnOf(ws, comp, id);
  const lv = pp.levels.levels.find(l => l.id === levelId) ?? pp.levels.levels[0];
  const authored = new Map(pp.walls.walls.map(w => [w.id, w]));
  const walls = s.walls.filter(w => w.outline.length >= 3 && w.thickness.v > 0).map(w => ({
    urn: urn(w.id), id: w.id, group: w.group, kind: contractKind(w.kind), ...(authored.get(w.id)?.axis ? { axis: authored.get(w.id)!.axis } : {}),
    rect: rectOf(w.outline), footprint: w.outline as P2[], thickness_mm: w.thickness.v, length_mm: w.length.v, z_bottom_mm: w.base.v, z_top_mm: w.top.v, type: w.type, ...(w.classification ? { classification: w.classification } : {}), status: w.status,
  }));
  const frozen = s.frozen.map(f => ({ urn: urn(f.id), id: f.id, kind: f.kind === 'exterior' || f.kind === 'structural' ? 'wall_core' : f.kind, footprint: f.footprint as P2[], z_bottom_mm: f.base, z_top_mm: f.top, status: f.status }));
  const numberOf = new Map(s.rooms.map(r => [r.id, r.number]));
  const hostAxis = (h: string) => authored.get(h)?.axis;
  const labels = new Map(pp.openings.openings.map(o => [o.id, o.label]));
  const openings = s.openings.filter(o => o.kind !== 'niche' && o.gap.length >= 3 && o.width.v > 0).map(o => ({
    urn: urn(o.id), id: o.id, type: openingType(o.kind), host: o.host, ...(hostAxis(o.host) ? { axis: hostAxis(o.host)! } : {}),
    rect: rectOf(o.gap), footprint: o.gap as P2[], along_mm: o.along.v, width_mm: o.width.v, sill_mm: o.sill.v, head_mm: o.head.v,
    rooms: o.rooms.map(r => numberOf.get(r) ?? 0), ...(labels.get(o.id) ? { label: labels.get(o.id)! } : {}), ...(o.classification ? { classification: o.classification } : {}), status: o.status,
  }));
  const ev = new Map(pp.rooms.rooms.map(r => [r.id, r.evidence?.area_m2]));
  const vent = new Map(pp.rooms.rooms.map(r => [r.id, r.ventilation]));
  const evStart = new Map(pp.rooms.rooms.map(r => [r.id, r.evidence?.polygon_mm[0]]));
  const rooms = s.rooms.filter(r => r.polygon.length >= 3).map(r => ({
    urn: urn(r.id), id: r.id, number: r.number, name: r.name, polygon: stableStart(r.polygon as P2[], evStart.get(r.id)), area_m2: r.area_m2.v, perimeter_mm: Math.round(r.perimeter_m.v * 10000) / 10,
    clearHeight_mm: r.clearHeight.v, ...(ev.get(r.id) !== undefined ? { reported_area_m2: ev.get(r.id)! } : {}), ...(r.classification ? { classification: r.classification } : {}), ...(vent.get(r.id) ? { ventilation: vent.get(r.id)! } : {}), status: r.status,
    // R2 heights (additive, read by engine/why.ts): level default vs room override vs measurement
    why: { clearHeight_mm: heightWhy(pp.rooms.rooms.find(x => x.id === r.id)?.clear_height, s.level.ceiling.v, r.clearHeight.v) },
  }));
  const slabs: GeometryLevel['slabs'] = [];          // slabs are owned by the building model
  const status = weakest([...walls, ...openings, ...rooms].map(x => x.status));
  return {
    level: { id: lv.id, name: lv.name, elevation_mm: s.level.elevation.v, ceiling_mm: s.level.ceiling.v, wall_top_mm: s.level.wallTop.v, slab_mm: s.level.slab.v },
    walls, frozen, openings, rooms, slabs, ...(status ? { status } : {}), northDeg: opts.northDeg ?? 0, solution: s,
  };
}

export function roomSet(g: GeometryLevel): RoomSet {
  const rooms = g.rooms.map(r => ({
    urn: r.urn, id: r.id, number: r.number, name: r.name, level: g.level.id, levelName: g.level.name, levelElevation_mm: g.level.elevation_mm, polygon: r.polygon, area_m2: r.area_m2,
    perimeter_mm: r.perimeter_mm, clearHeight_mm: r.clearHeight_mm, ...(r.reported_area_m2 !== undefined ? { reported_area_m2: r.reported_area_m2 } : {}),
    ...((r as { why?: unknown }).why ? { why: (r as { why?: unknown }).why } : {}),
    openings: g.openings.filter(o => o.rooms.includes(r.number)).map(o => ({ urn: o.urn, id: o.id, type: o.type, width_mm: o.width_mm, height_mm: Math.round((o.head_mm - o.sill_mm) * 10) / 10, sill_mm: o.sill_mm, ...(o.classification ? { classification: o.classification } : {}) })),
    ...(r.classification ? { classification: r.classification } : {}),
    status: r.status,
  }));
  const status = weakest(rooms.map(r => r.status));
  return { rooms, ...(status ? { status } : {}) };
}

const levelOf = (ctx: Pick<ComputeContext, 'settings'>, parts: Parts) => {
  const lv = planParts(parts).levels.levels;
  return (lv.find(l => l.id === ctx.settings?.level) ?? lv[0]).id;
};
const solved = (ctx: ComputeContext, parts: Parts, inputs?: ResolvedInputs) => solveParts(parts, ctx.settings, inputs);
const level = (ctx: ComputeContext, parts: Parts, inputs: ResolvedInputs) => geometryLevel(parts, solved(ctx, parts, inputs).solution, ctx.workspace, ctx.componentId, levelOf(ctx, parts), { northDeg: planNorthDeg(ctx.settings) });
const ALL = [WALLS, OPENINGS, ROOMS, LEVELS, ANNOTATIONS];
const INPUTS = ['measurements', 'wallTypes'];   // + 'levelDefs' once the port is declared (see index.ts)

export const outputs: Record<string, OutputDef> = {
  level: { dependsOn: { parts: ALL, settings: true, inputs: INPUTS }, compute: level },
  /** The wall types this plan owns (its own, not mirrored copies) plus the ones it reads: the storeys above read them,
   *  so every storey uses one definition of a wall type (owner rule "nothing is duplicated"). */
  types: { dependsOn: { parts: [WALLS], inputs: ['wallTypes'] }, compute: (_ctx, parts, inputs) => {
    const fromInput = libraryWallTypes(inputs), owned = new Set(fromInput.map(t => t.id));
    const own = planParts(parts).walls.types.filter(t => !t.id.endsWith('~') && !owned.has(t.id));
    const lib = typeLibrary([...fromInput.map(t => ({ ...t, layers: t.layers.map(l => ({ ...l, thickness: { value: l.thickness.value, status: 'project' as const } })) })), ...own] as never);
    return { ...lib, status: 'project' };
  } },
  rooms: { dependsOn: { parts: ALL, settings: true, inputs: INPUTS }, compute: (ctx, parts, inputs) => roomSet(level(ctx, parts, inputs)) },
  // B4: annotated plan for documentation (Drawing2D@1.2) – settings drawingScale (100 | 50) and northDeg are optional
  drawing: { dependsOn: { parts: ALL, settings: true, inputs: [...INPUTS, 'building', 'placements', 'finishes'] }, compute: (ctx, parts, inputs) => {
    const st = ctx.settings ?? {}, scale = Number(st.drawingScale) === 50 ? 50 : 100;
    const sol = solved(ctx, parts, inputs).solution;
    return planDrawing(parts, sol, { ws: ctx.workspace, comp: ctx.componentId, scale, northDeg: planNorthDeg(st), stairs: stairsOf(inputs, levelOf(ctx, parts)), furniture: furnitureOf(inputs, undefined, `${ctx.workspace}/${ctx.componentId}`), floorTiles: floorTilesOf(inputs, `${ctx.workspace}/${ctx.componentId}`, sol.surfaces) });
  } },
};

const m2 = (v: number) => v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const m2en = (v: number) => v.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Kernel messages read "A – what to do": the part before the first dash becomes the title, the rest the explanation. */
const titled = (en: string) => { const i = en.indexOf(' – '); return i > 0 ? `${en.slice(0, i)}\n${en.charAt(i + 3).toUpperCase()}${en.slice(i + 4)}` : en; };
const SEV: Record<string, Problem['severity']> = { error: 'error', warning: 'warning', info: 'info' };

/** Checks: kernel problems (rooms, joins, openings, over-constraints with residual), bound claims, claim intents,
 *  derived opening heights, reported vs derived area (> 5 %). */
export function planProblems(ctx: Pick<ComputeContext, 'componentId' | 'workspace'> & { settings?: Record<string, unknown> }, parts: Readonly<Parts>, given?: PlanSolution): Problem[] {
  const component = ctx.componentId, urn = (id: string) => urnOf(ctx.workspace, component, id);
  const s = given ?? solveParts(parts, ctx.settings ?? {}).solution;
  const pp = planParts(parts), out: Problem[] = [];
  // ux-v2 S3: English `text` (a first line break splits title and explanation in the Check pane); `message` stays the
  // Polish legacy line. Drawing-consistency remarks carry no `basis` (they are not regulations or good practice).
  const EN_PARAM: Record<string, string> = { 'oś': 'axis', 'grubość': 'thickness' };
  const enParam = (n: string) => EN_PARAM[n] ?? n.replace(/^warstwa /, 'layer ');
  const lvN = Number(/^L(\d+)$/.exec(s.level.id)?.[1] ?? 0);   // rooms are numbered per storey (101 … on L1)
  const nextNumber = Math.max(lvN >= 1 ? lvN * 100 : 0, ...s.rooms.map(r => Number((r as { number?: number }).number) || 0)) + 1;
  s.problems.forEach((p, i) => {
    const res = p.residual_mm !== undefined ? ` [${p.params?.join(', ')}]` : '';
    // two rooms in one outline: quick fix = delete the higher-numbered room (floorplan.deleteElements, undoable)
    // a closed area without a room: quick fix = place a room there (the Room tool's click, floorplan.addRoom)
    const at = p.code === 'face-no-seed' ? p.params?.map(String).find(q => q.startsWith('at/'))?.slice(3).split(',').map(Number) : undefined;
    const extra = p.code === 'room-two-seeds' && p.elements.length >= 2 && component
      ? (() => { const drop = [...p.elements].sort((a, b) => a.localeCompare(b, 'pl', { numeric: true })).at(-1)!; return { fix: problemFix(`Delete ${drop}`, ctx.workspace, component, 'floorplan.deleteElements', { ids: [drop] }) }; })()
      : at && at.length === 2 && at.every(Number.isFinite) && component
      ? { fix: problemFix('Place a room', ctx.workspace, component, 'floorplan.addRoom', { number: nextNumber, name: 'Room', seed: [at[0], at[1]] }) }
      : {};
    out.push({ id: `k-${p.code}-${p.elements.join('-') || i}`, severity: SEV[p.severity], component, ...(p.elements[0] ? { urn: urn(p.elements[0]) } : {}), message: p.message.pl + res,
      text: { en: titled(p.message.en) + res, pl: p.message.pl + res }, ...extra });
  });
  for (const w of pp.walls.walls) for (const [name, p] of [['oś', w.line], ['grubość', w.layers?.core], ...Object.entries(w.layers ?? {}).filter(([k]) => k !== 'core').map(([k, v]) => [`warstwa ${k}`, v] as const)] as const) {
    if (!p) continue;
    const last = p.claims.at(-1)!;
    if (last.intent === 'unlock') out.push({ id: `unlock-${w.id}-${name}`, severity: 'warning', component, urn: urn(w.id), message: `${w.id}: pomiar (${name}) odblokowany jako założenie – wymaga sprawdzenia`,
      text: { en: `${w.id}: measured ${enParam(name)} unlocked\nThe measured value is now an assumption – check it on site.`, pl: `${w.id}: pomiar (${name}) odblokowany jako założenie – wymaga sprawdzenia` } });
    if (last.intent === 'change' && p.claims.some(c => c.status === 'measured')) out.push({ id: `change-${w.id}-${name}`, severity: 'info', component, urn: urn(w.id), message: `${w.id}: planowana zmiana względem stanu zmierzonego (${name})`,
      text: { en: `${w.id}: planned change to the measured ${enParam(name)}\nThe design differs from what was measured on site.`, pl: `${w.id}: planowana zmiana względem stanu zmierzonego (${name})` } });
  }
  for (const o of pp.openings.openings) if (o.sill.status === 'derived' || o.head.status === 'derived')
    out.push({ id: `height-${o.id}`, severity: 'info', component, urn: urn(o.id), message: `${o.id}: wysokość otworu przyjęta z parametrów domu – do pomiaru`,
      text: { en: `${o.id}: opening height assumed\nTaken from the house defaults – measure it on site.`, pl: `${o.id}: wysokość otworu przyjęta z parametrów domu – do pomiaru` } });
  for (const r of pp.rooms.rooms) {
    const sr = s.rooms.find(x => x.id === r.id), rep = r.evidence?.area_m2;
    if (sr && rep && sr.area_m2.v > 0 && Math.abs(sr.area_m2.v - rep) / rep > 0.05)
      out.push({ id: `area-${r.id}`, severity: 'warning', component, urn: urn(r.id), message: `${r.id} ${r.name}: pole w modelu ${m2(sr.area_m2.v)} m² różni się od projektu (${m2(rep)} m²) o ponad 5%`,
        text: { en: `${r.id} ${r.name}: area differs from the design\nThe drawing gives ${m2en(sr.area_m2.v)} m², the design ${m2en(rep)} m² – more than 5 % apart.`, pl: `${r.id} ${r.name}: pole w modelu ${m2(sr.area_m2.v)} m² różni się od projektu (${m2(rep)} m²) o ponad 5%` } });
  }
  out.push(...doorProblems(s, pp.openings.openings, component, urn));
  out.push(...thermalProblems(s, component, urn));
  const rank = { error: 0, warning: 1, info: 2 } as const;
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

export const checks: CheckDef[] = [{ id: 'floorplan.v1', run: (ctx, parts, outs) => planProblems(ctx, parts, (outs?.level as GeometryLevel | undefined)?.solution as PlanSolution | undefined) }];

export const measures: MeasureDef[] = [
  { id: 'floorplan.roomArea', label: { pl: 'Powierzchnia pomieszczeń', en: 'Room area' }, unit: 'm2', port: 'rooms', evaluate: p => Math.round((p as RoomSet).rooms.reduce((t, r) => t + r.area_m2, 0) * 100) / 100 },
  { id: 'floorplan.wallLength', label: { pl: 'Długość ścian', en: 'Wall length' }, unit: 'm', port: 'level', evaluate: p => Math.round((p as GeometryLevel).walls.reduce((t, w) => t + w.length_mm, 0) / 10) / 100 },
  { id: 'floorplan.netWallArea', label: { pl: 'Powierzchnia ścian netto (wykończenie)', en: 'Net wall area (finishes)' }, unit: 'm2', port: 'level', evaluate: p => {
    const s = (p as GeometryLevel).solution as PlanSolution | undefined;
    return Math.round((s?.surfaces ?? []).filter(x => x.kind === 'wall').reduce((t, x) => t + x.netArea_m2.v, 0) * 100) / 100;
  } },
];

/** Structural validation beyond zod: references between walls, openings, rooms, dimensions. */
export function validate(parts: Parts): Problem[] {
  const pp = planParts(parts), out: Problem[] = [], ids = new Set<string>();
  const walls = new Set(pp.walls.walls.map(w => w.id)), types = new Set(pp.walls.types.map(t => t.id)), nodes = new Set(pp.walls.nodes.map(n => n.id));
  const err = (id: string, message: string): Problem => ({ id, severity: 'error', component: '', message });
  for (const e of [...pp.walls.walls, ...pp.walls.frozen_walls, ...pp.openings.openings, ...pp.rooms.rooms]) { if (ids.has(e.id)) out.push(err(`dup-${e.id}`, `Powtórzony identyfikator ${e.id}`)); ids.add(e.id); }
  for (const w of pp.walls.walls) {
    for (const end of [w.start, w.end]) {
      if ('attach' in end && !walls.has(end.attach.wall)) out.push(err(`attach-${w.id}`, `${w.id}: przypięcie do nieznanej ściany ${end.attach.wall}`));
      if ('node' in end && !nodes.has(end.node)) out.push(err(`node-${w.id}`, `${w.id}: nieznany węzeł ${end.node}`));
    }
    if (w.axis && !w.line) out.push(err(`line-${w.id}`, `${w.id}: ściana osiowa bez położenia osi`));
    if (!types.has(w.type) && !types.has(w.type.replace(/~$/, ''))) out.push({ id: `type-${w.id}`, severity: 'info', component: '', message: `${w.id}: typ ${w.type} z biblioteki domyślnej` });
  }
  for (const o of pp.openings.openings) if (!walls.has(o.host)) out.push(err(`host-${o.id}`, `${o.id}: nieznana ściana ${o.host}`));
  for (const d of pp.walls.dimensions) for (const f of [d.a, d.b]) if (!walls.has(f.wall)) out.push(err(`dim-${d.id}`, `${d.id}: wymiar do nieznanej ściany ${f.wall}`));
  for (const r of pp.rooms.rooms) if (r.s1 && !walls.has(r.s1.wall)) out.push(err(`s1-${r.id}`, `${r.id}: S1 na nieznanej ścianie ${r.s1.wall}`));
  return out;
}

export type { Status };

// ───── acceptance-5 C: openings that cannot be built as drawn ─────
type P2v = [number, number];
const pin = (p: P2v, poly: readonly (readonly [number, number])[]) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const BASIS_DRAWING = (label: string) => ({ kind: 'print' as const, label });
/** Width above which an opening in a non-load-bearing partition needs a designed lintel (good practice). */
export const PARTITION_OPENING_MAX_MM = 1500;

/** Doors (and other openings) that cross a wall junction, garage-type doors in interior walls, wide openings in
 *  partitions, doors wider than the room they serve and hinged leaves that hit the opposite wall. English text +
 *  basis (To fix: drawing errors; To consider: good practice). */
export function doorProblems(s: PlanSolution, authored: readonly { id: string; swing?: 'L' | 'R' | 'none'; side?: -1 | 1 }[], component: string, urn: (id: string) => string): Problem[] {
  const out: Problem[] = [];
  const add = (id: string, el: string, severity: Problem['severity'], en: string, basis: Problem['basis']) =>
    out.push({ id, severity, component, urn: urn(el), message: en.replace('\n', ' – '), text: { en }, ...(basis ? { basis } : {}) });
  const byId = new Map(s.walls.map(w => [w.id, w]));
  const swingOf = new Map(authored.map(o => [o.id, o]));
  for (const o of s.openings) {
    const h = byId.get(o.host);
    if (!h || o.gap.length < 3 || o.kind === 'niche') continue;
    const d = [h.b[0] - h.a[0], h.b[1] - h.a[1]], L = Math.hypot(d[0], d[1]) || 1, dir: P2v = [d[0] / L, d[1] / L];
    const n: P2v = Math.abs(dir[1]) < 1e-9 ? [0, 1] : Math.abs(dir[0]) < 1e-9 ? [1, 0] : [-dir[1], dir[0]];
    const rel = (p: readonly number[]): P2v => [p[0] - h.a[0], p[1] - h.a[1]];
    const u = (p: readonly number[]) => { const r = rel(p); return r[0] * dir[0] + r[1] * dir[1]; };
    const v = (p: readonly number[]) => { const r = rel(p); return r[0] * n[0] + r[1] * n[1]; };
    const us = o.gap.map(u), u0 = Math.min(...us), u1 = Math.max(...us), width = u1 - u0;
    const lo = h.faces['finish:-1']?.v ?? h.faces['core:-1']?.v ?? -h.thickness.v / 2, hi = h.faces['finish:1']?.v ?? h.faces['core:1']?.v ?? h.thickness.v / 2;
    const what = o.kind === 'door' ? 'Door' : o.kind === 'window' ? 'Window' : 'Opening';
    // 1. a wall meeting the host inside the opening
    for (const w of s.walls) {
      if (w.id === h.id || w.outline.length < 3) continue;
      const near = w.outline.filter(q => { const vv = v(q); return vv >= lo - 5 && vv <= hi + 5; });
      if (!near.length) continue;
      const wu = near.map(u), a = Math.min(...wu), b = Math.max(...wu);
      // the meeting wall's own finish (plaster) may reach into the opening: an opening that ends at the face of the
      // meeting wall's core, or fills the gap between two walls, is clear of the junction (rebuild bugs 4 and 5)
      // only 'finish' layers (plaster, render) at either end of the stack count – never insulation or the core
      const run = (ls: typeof w.layers) => { let t = 0; for (const l of ls) { if (l.fn !== 'finish') break; t += l.thickness.v; } return t; };
      const fin = Math.max(run(w.layers), run([...w.layers].reverse()));
      if (b - a < 1 || b <= u0 + 1 + fin || a >= u1 - 1 - fin) continue;
      add(`door-junction-${o.id}-${w.id}`, o.id, 'warning', `${o.id}: ${what.toLowerCase()} cuts the junction with wall ${w.id}\nThe opening in wall ${h.id} runs across the place where wall ${w.id} meets it. Move the opening along the wall or make it narrower.`,
        BASIS_DRAWING('Drawing: an opening must lie within one wall, clear of junctions'));
      break;
    }
    if (o.kind !== 'door' && o.kind !== 'passage') continue;
    const names = o.rooms.map(rid => s.rooms.find(r => r.id === rid)?.name ?? '');
    const auth = swingOf.get(o.id), op = o.kind === 'door' ? doorOperation({ swing: auth?.swing ?? o.swing, width }, names) : 'hinged';
    // 2. a garage door (garage room on one side, vehicle width, no hinged leaf) in an interior wall
    if (o.kind === 'door' && op === 'overhead' && h.kind !== 'exterior')
      add(`door-garage-interior-${o.id}`, o.id, 'warning', `${o.id}: garage door in an interior wall\nA ${fmtM(width)} m garage door belongs in an exterior wall. Use an interior door (e.g. 90) here, or move the garage door to the outside wall.`,
        BASIS_DRAWING('Drawing: a vehicle door is placed in an exterior wall'));
    // 3. wider than a partition can carry (independent of 2)
    if (h.kind === 'partition' && width > PARTITION_OPENING_MAX_MM + 0.5)
      add(`door-partition-width-${o.id}`, o.id, 'warning', `${o.id}: ${fmtM(width)} m opening in partition ${h.id}\nA non-load-bearing partition (${Math.round(h.thickness.v / 10)} cm) carries openings up to about ${fmtM(PARTITION_OPENING_MAX_MM)} m; a wider one needs a lintel designed by the structural engineer.`,
        { kind: 'practice', label: 'Good practice: openings in partitions up to about 1.5 m, wider with a designed lintel' });
    // 4. wider than a room it opens into
    for (const rid of o.rooms) {
      const r = s.rooms.find(x => x.id === rid);
      if (!r || r.polygon.length < 3) continue;
      const ru = r.polygon.map(u), ext = Math.max(...ru) - Math.min(...ru);
      if (width > ext + 1) {
        add(`door-room-width-${o.id}-${rid}`, o.id, 'warning', `${o.id}: ${what.toLowerCase()} wider than room ${r.id} ${r.name}\nThe opening is ${fmtM(width)} m wide but the room is only ${fmtM(ext)} m along this wall. Make the opening narrower.`,
          BASIS_DRAWING('Drawing: an opening fits within the rooms it connects'));
        break;
      }
    }
    // 5. a hinged leaf that hits the opposite wall (interior walls; exterior doors may open outwards)
    if (o.kind === 'door' && op === 'hinged' && h.kind !== 'exterior' && o.rooms.length) {
      const side = auth?.side ?? o.side ?? 1, atEnd = (auth?.swing ?? o.swing) === 'R';
      const hingeU = atEnd ? u1 : u0, face = side === 1 ? hi : lo;
      const tipV = face + side * (width - 20), p: P2v = [h.a[0] + dir[0] * hingeU + n[0] * tipV, h.a[1] + dir[1] * hingeU + n[1] * tipV];
      const inset: P2v = [p[0] + dir[0] * (atEnd ? -20 : 20), p[1] + dir[1] * (atEnd ? -20 : 20)];
      if (!s.rooms.some(r => r.polygon.length >= 3 && pin(inset, r.polygon)))
        add(`door-leaf-${o.id}`, o.id, 'warning', `${o.id}: door leaf hits a wall\nOpened, the ${fmtM(width)} m leaf reaches past the opposite wall. Flip the side it opens to, hinge it on the other jamb or use a narrower or sliding door.`,
          { kind: 'practice', label: 'Good practice: a door leaf opens fully (90°) inside the room' });
    }
  }
  return out;
}
const fmtM = (mm: number) => (mm / 1000).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ───── thermal: U-value of exterior walls (house test: a thicker insulation must be checkable) ─────
const U_BASIS = { kind: 'regulation' as const, label: 'WT annex 2 (since 2021): exterior walls of heated rooms U ≤ 0.20 W/(m²K) – verify in WT 2026' };
/** A garage room on either side of the wall (points just off both faces at mid-length). */
function bordersGarage(s: PlanSolution, w: PlanSolution['walls'][number]): boolean {
  const d = [w.b[0] - w.a[0], w.b[1] - w.a[1]], L = Math.hypot(d[0], d[1]) || 1, dir: P2v = [d[0] / L, d[1] / L];
  const n: P2v = Math.abs(dir[1]) < 1e-9 ? [0, 1] : Math.abs(dir[0]) < 1e-9 ? [1, 0] : [-dir[1], dir[0]];   // as doorProblems (face offsets)
  const m: P2v = [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2];
  const lo = (w.faces['finish:-1']?.v ?? -w.thickness.v / 2) - 100, hi = (w.faces['finish:1']?.v ?? w.thickness.v / 2) + 100;
  return [lo, hi].some(off => { const p: P2v = [m[0] + n[0] * off, m[1] + n[1] * off]; return s.rooms.some(r => /gara/i.test(r.name) && r.polygon.length >= 3 && pin(p, r.polygon)); });
}
const fmtU = (u: number) => u.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Exterior walls whose indicative U-value (ISO 6946, λ by material name, after per-wall layer changes) is above
 *  U_max: To fix. Materials without a known λ: one To consider per wall type, as the U-value cannot be worked out. */
export function thermalProblems(s: PlanSolution, component: string, urn: (id: string) => string): Problem[] {
  const out: Problem[] = [], unknown = new Map<string, { walls: string[]; missing: string[] }>();
  for (const w of s.walls) {
    if (w.kind !== 'exterior' || !w.layers.length) continue;
    const r = wallU(w.layers.map(l => ({ material: l.material, fn: l.fn, thickness_mm: l.thickness.v })));
    if (r.u === undefined) {
      const k = w.type.replace(/~$/, ''), e = unknown.get(k) ?? { walls: [], missing: r.missing };
      e.walls.push(w.id); unknown.set(k, e);
      continue;
    }
    if (r.u > U_MAX_EXTERIOR_WALL + 1e-9) {
      const ins = w.layers.filter(l => l.fn === 'insulation').reduce((t, l) => t + l.thickness.v, 0);
      const garage = bordersGarage(s, w);
      const en = garage
        ? `${w.id}: garage wall U = ${fmtU(r.u)} W/(m²K)\nAbove ${fmtU(U_MAX_EXTERIOR_WALL)}, the limit for a heated room. That is fine if the garage stays unheated (a lower requirement applies); if it is heated, make the insulation thicker.`
        : `${w.id}: exterior wall U = ${fmtU(r.u)} W/(m²K), above ${fmtU(U_MAX_EXTERIOR_WALL)}\nWith ${ins ? `${Math.round(ins / 10)} cm of insulation` : 'no insulation layer'} this wall loses more heat than the regulations allow for a heated room. Make the insulation thicker or pick a better wall type.`;
      out.push({ id: `wall-u-${w.id}`, severity: garage ? 'info' : 'warning', component, urn: urn(w.id), message: en.replace('\n', ' – '), text: { en },
        basis: garage ? { kind: 'practice', label: 'Unheated garage: the heated-room U_max may not apply – check how the garage will be used' } : U_BASIS });
    }
  }
  for (const [type, e] of unknown) {
    const en = `U-value not checked for ${e.walls.length === 1 ? `wall ${e.walls[0]}` : `${e.walls.length} exterior walls`} (${type})\nThe thermal conductivity of ${e.missing.join(', ')} is not known. Use a Catalog wall type whose materials have a λ value.`;
    out.push({ id: `wall-u-unknown-${type}`, severity: 'info', component, urn: urn(e.walls[0]), message: en.replace('\n', ' – '), text: { en }, basis: { kind: 'practice', label: 'Good practice: check the U-value of every exterior wall' } });
  }
  return out;
}
