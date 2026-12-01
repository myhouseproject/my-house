// Floor plan outputs: Geometry.Level@1 and RoomSet@1, plus checks ported from ui/Bottom.tsx.
import type { CheckDef, ComputeContext, MeasureDef, OutputDef, Parts, Problem, Status } from '../../sdk';
import { RANK, urnOf, weakest } from '../../sdk';
import { derive } from './geometry';
import { LEVELS, OPENINGS, ROOMS, WALLS, type GeometryLevel, type PlanData, type RoomSet } from './model';
import { planData } from './plan-data';

const minStatus = (...s: Status[]): Status => s.reduce((a, b) => (RANK[b] < RANK[a] ? b : a));

export function geometryLevel(plan: PlanData, ws: string, comp: string): GeometryLevel {
  const d = derive(plan), urn = (id: string) => urnOf(ws, comp, id);
  const wallStatus = new Map(plan.walls.map(w => [w.id, minStatus(w.line.status, w.thickness.status)]));
  const fp = (r: number[]): [number, number][] => [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
  const walls = plan.walls.map(w => {
    const rect = d.walls.get(w.id)!;
    return { urn: urn(w.id), id: w.id, group: w.group, kind: w.kind, axis: w.axis, rect, footprint: fp(rect), thickness_mm: w.thickness.value,
      length_mm: Math.max(rect[2] - rect[0], rect[3] - rect[1]), z_bottom_mm: w.z_bottom_mm, z_top_mm: w.z_top_mm, status: wallStatus.get(w.id)! };
  });
  const frozen = plan.frozen.map(f => ({ urn: urn(f.id), id: f.id, kind: f.kind, footprint: f.footprint_mm as [number, number][], z_bottom_mm: f.z_bottom_mm, z_top_mm: f.z_top_mm, status: f.provenance.status }));
  const openings = plan.openings.map(o => {
    const host = plan.walls.find(w => w.id === o.host);
    return { urn: urn(o.id), id: o.id, type: o.type, host: o.host, axis: o.axis ?? host?.axis ?? 'x', rect: d.openings.get(o.id)!, footprint: fp(d.openings.get(o.id)!),
      along_mm: o.along.value, width_mm: o.width.value, sill_mm: o.sill.value, head_mm: o.head.value, rooms: o.rooms,
      ...(o.label ? { label: o.label } : {}), status: minStatus(o.along.status, o.width.status) };
  });
  const rooms = plan.rooms.map(r => {
    const g = d.rooms.get(r.id)!;
    const bound = r.edges.flatMap(e => (e.bind && wallStatus.has(e.bind.wall) ? [wallStatus.get(e.bind.wall)!] : []));
    return { urn: urn(r.id), id: r.id, number: r.number, name: r.name, polygon: g.polygon, area_m2: Math.round(g.area_m2 * 1e4) / 1e4,
      perimeter_mm: g.perimeter_mm, clearHeight_mm: r.clear_height_mm ?? plan.level.ceiling_mm,
      ...(r.reported_area_m2 !== undefined ? { reported_area_m2: r.reported_area_m2 } : {}), status: minStatus(r.provenance.status, ...bound) };
  });
  const status = weakest([...walls, ...openings, ...rooms].map(x => x.status));
  const lv = plan.level as typeof plan.level & { slab_thickness_mm?: number; slab_mm?: number };
  return { level: { ...plan.level, slab_mm: lv.slab_mm ?? lv.slab_thickness_mm ?? 0 } as typeof plan.level, ...({ slabs: [] } as object), walls, frozen, openings, rooms, ...(status ? { status } : {}) };
}

export function roomSet(g: GeometryLevel): RoomSet {
  const rooms = g.rooms.map(r => ({
    urn: r.urn, id: r.id, number: r.number, name: r.name, level: g.level.id, polygon: r.polygon, area_m2: r.area_m2,
    perimeter_mm: r.perimeter_mm, clearHeight_mm: r.clearHeight_mm,
    openings: g.openings.filter(o => o.rooms.includes(r.number)).map(o => ({ urn: o.urn, id: o.id, type: o.type, width_mm: o.width_mm, height_mm: Math.round((o.head_mm - o.sill_mm) * 10) / 10, sill_mm: o.sill_mm })),
    status: r.status,
  }));
  const status = weakest(rooms.map(r => r.status));
  return { rooms, ...(status ? { status } : {}) };
}

const level = (ctx: ComputeContext, parts: Parts) => geometryLevel(planData(parts, ctx.settings), ctx.workspace, ctx.componentId);
const ALL = [WALLS, OPENINGS, ROOMS, LEVELS];

export const outputs: Record<string, OutputDef> = {
  level: { dependsOn: { parts: ALL, settings: true }, compute: level },
  rooms: { dependsOn: { parts: ALL, settings: true }, compute: (ctx, parts) => roomSet(level(ctx, parts)) },
};

const m2 = (v: number) => v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Checks v0 (ported from ui/Bottom.tsx). */
export function planProblems(ctx: Pick<ComputeContext, 'componentId' | 'workspace'>, plan: PlanData): Problem[] {
  const d = derive(plan), out: Problem[] = [], component = ctx.componentId, urn = (id: string) => urnOf(ctx.workspace, component, id);
  for (const w of plan.walls) for (const [name, p] of [['oś', w.line], ['grubość', w.thickness]] as const) {
    const last = p.claims.at(-1)!;
    if (last.intent === 'unlock') out.push({ id: `unlock-${w.id}-${name}`, severity: 'warning', component, urn: urn(w.id), message: `${w.id}: pomiar (${name}) odblokowany jako założenie – wymaga sprawdzenia` });
    if (last.intent === 'change' && p.claims.some(c => c.status === 'measured')) out.push({ id: `change-${w.id}-${name}`, severity: 'info', component, urn: urn(w.id), message: `${w.id}: planowana zmiana względem stanu zmierzonego (${name})` });
  }
  for (const o of plan.openings) {
    const r = d.openings.get(o.id)!;
    for (const w of plan.walls) {
      if (w.id === o.host) continue;
      const q = d.walls.get(w.id)!, ix = Math.min(r[2], q[2]) - Math.max(r[0], q[0]), iy = Math.min(r[3], q[3]) - Math.max(r[1], q[1]);
      if (ix > 1 && iy > 1) { out.push({ id: `overlap-${o.id}-${w.id}`, severity: 'error', component, urn: urn(o.id), message: `${o.id} nachodzi na ścianę ${w.id} (${Math.round(Math.min(ix, iy))} mm)` }); break; }
    }
    if (!plan.walls.some(w => w.id === o.host)) out.push({ id: `host-${o.id}`, severity: 'error', component, urn: urn(o.id), message: `${o.id}: nieznana ściana ${o.host}` });
    if (o.sill.status === 'derived' || o.head.status === 'derived') out.push({ id: `height-${o.id}`, severity: 'info', component, urn: urn(o.id), message: `${o.id}: wysokość otworu przyjęta z parametrów domu – do pomiaru` });
  }
  for (const r of plan.rooms) {
    const a = d.rooms.get(r.id)!.area_m2;
    if (r.reported_area_m2 && Math.abs(a - r.reported_area_m2) / r.reported_area_m2 > 0.05)
      out.push({ id: `area-${r.id}`, severity: 'warning', component, urn: urn(r.id), message: `${r.id} ${r.name}: pole w modelu ${m2(a)} m² różni się od projektu (${m2(r.reported_area_m2)} m²) o ponad 5%` });
  }
  for (const f of plan.frozen) out.push({ id: `frozen-${f.id}`, severity: 'info', component, urn: urn(f.id), message: `${f.id}: ściana zamrożona – ${f.reason}` });
  return out.sort((a, b) => ['error', 'warning', 'info'].indexOf(a.severity) - ['error', 'warning', 'info'].indexOf(b.severity));
}

export const checks: CheckDef[] = [{ id: 'floorplan.v0', run: (ctx, parts) => planProblems(ctx, planData(parts, ctx.settings)) }];

export const measures: MeasureDef[] = [
  { id: 'floorplan.roomArea', label: { pl: 'Powierzchnia pomieszczeń', en: 'Room area' }, unit: 'm2', port: 'rooms', evaluate: p => Math.round((p as RoomSet).rooms.reduce((s, r) => s + r.area_m2, 0) * 100) / 100 },
];

/** Structural validation beyond zod: references between walls, openings and rooms. */
export function validate(parts: Parts): Problem[] {
  const plan = planData(parts), out: Problem[] = [], ids = new Set<string>(), walls = new Set(plan.walls.map(w => w.id));
  const err = (id: string, message: string): Problem => ({ id, severity: 'error', component: '', message });
  for (const e of [...plan.walls, ...plan.frozen, ...plan.openings, ...plan.rooms]) { if (ids.has(e.id)) out.push(err(`dup-${e.id}`, `Powtórzony identyfikator ${e.id}`)); ids.add(e.id); }
  for (const w of plan.walls) for (const end of [w.start, w.end]) if ('attach' in end && !walls.has(end.attach.wall)) out.push(err(`attach-${w.id}`, `${w.id}: przypięcie do nieznanej ściany ${end.attach.wall}`));
  for (const o of plan.openings) if (!walls.has(o.host)) out.push(err(`host-${o.id}`, `${o.id}: nieznana ściana ${o.host}`));
  for (const r of plan.rooms) for (const e of r.edges) if (e.bind && !walls.has(e.bind.wall)) out.push(err(`bind-${r.id}`, `${r.id}: krawędź związana z nieznaną ścianą ${e.bind.wall}`));
  return out;
}
