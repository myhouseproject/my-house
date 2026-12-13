// Lighting & electrics – resolution of points against the room geometry, requests, circuits, outputs, checks.
import type { CheckDef, ComputeContext, OutputDef, Parts, Problem, ResolvedInputs } from '../../sdk';
import { readPart } from '../../sdk';
import { productsOf } from '../../contracts/r2b';
import { D2, type Pt, type RoomContext, type RoomGeo, type WallGeo, bbox, lastSeg, onWall, polygonArea, r1, readRooms, roomById, wallOf, hostWall, wallRot } from './kit';
import {
  type Circuit, DEFAULT_HEIGHT, DEFAULT_WATTS, FIXTURE_DEFAULT, FIXTURE_LABEL, KIND_LABEL, type LightingPart, PART, type Point, type PointKind, isLinear,
  type ProductLoose, type RequestLoose,
} from './model';
import { LEGEND, type Shape, placeShapes, symbolShapes } from './symbols';

export interface RPoint { p: Point; room?: RoomGeo; wall?: WallGeo; pos: Pt; rot: number; height: number; placed: boolean; u?: number; corner?: string }
export interface Req { r: RequestLoose; room?: RoomGeo; wall?: WallGeo; resolvedBy?: string; host?: { wall: string; u: number; from: 'start' } }
export interface CircuitLoad { c: Circuit; points: RPoint[]; watts: number; capacity: number }
export interface Analysis { ctx: RoomContext; points: RPoint[]; requests: Req[]; circuits: CircuitLoad[]; findings: Finding[]; lux: { room: RoomGeo; lux: number; target: number; watts: number }[] }
export interface Finding { code: string; severity: 'error' | 'warning' | 'info'; item: string; message: { pl: string; en: string } }

export const ELECTRIC_KINDS = ['socket', 'data', 'switch', 'light'];

export function resolvePoint(p: Point, ctx: RoomContext): RPoint {
  const room = roomById(ctx, p.room);
  const defH = DEFAULT_HEIGHT[p.kind];
  const ceiling = room?.clearHeight ?? ctx.ceiling ?? 2600;
  // a pendant hangs by its cord: the cord length decides the height (a stored height is ignored)
  const height = p.kind === 'light' && p.fixture === 'pendant' ? Math.max(0, ceiling - (p.drop ?? FIXTURE_DEFAULT.drop)) : p.height ?? defH ?? ceiling;
  if (p.host) {
    const wall = hostWall(room, p.host.wall, p.host.onWall);
    if (wall) {
      const u = p.host.from === 'end' ? wall.length - p.host.u : p.host.u;
      return { p, room, wall, pos: onWall(wall, u), rot: wallRot(wall), height, placed: true, u: r1(u), corner: p.host.from === 'end' ? wall.corners[1] : wall.corners[0] };
    }
    return { p, ...(room ? { room } : {}), pos: room?.polygon[0] ?? [0, 0], rot: 0, height, placed: false };
  }
  return { p, ...(room ? { room } : {}), pos: p.at ?? [0, 0], rot: 0, height, placed: !!room };
}

const productWatts = (inputs: ResolvedInputs | undefined, urn?: string) => {
  if (!urn) return undefined;
  return (inputs?.products ?? []).flatMap(x => productsOf(x.payload as never) as unknown as ProductLoose['product'][]).find(x => x?.urn === urn || x?.urn?.split('#').pop() === urn)?.watts;
};
// tracks and strips: power follows spots / length (a stored `watts` is ignored – it could not be seen or edited)
export const wattsOf = (rp: RPoint, inputs?: ResolvedInputs) => (rp.p.kind === 'light' && isLinear(rp.p) ? fixtureWatts(rp.p)! : rp.p.watts ?? productWatts(inputs, rp.p.product) ?? DEFAULT_WATTS[rp.p.kind]);
/** Default power of a track (spots × 7 W) or strip (length × W/m); undefined for other points. */
export const fixtureWatts = (p: Point): number | undefined => (p.kind !== 'light' ? undefined
  : p.fixture === 'track' ? (p.spots ?? FIXTURE_DEFAULT.spots) * FIXTURE_DEFAULT.spotW
    : p.fixture === 'strip' ? r1(((p.length ?? FIXTURE_DEFAULT.length) / 1000) * (p.wPerM ?? FIXTURE_DEFAULT.wPerM)) : undefined);
/** Ends of a track or strip on the plan (centred on the point, along `dir`). */
export function linearEnds(x: RPoint): [Pt, Pt] {
  const L = x.p.length ?? FIXTURE_DEFAULT.length, a = ((x.p.dir ?? 0) * Math.PI) / 180, d: Pt = [Math.cos(a) * L / 2, Math.sin(a) * L / 2];
  return [[r1(x.pos[0] - d[0]), r1(x.pos[1] - d[1])], [r1(x.pos[0] + d[0]), r1(x.pos[1] + d[1])]];
}
/** Spot positions along a track (evenly spaced, half a gap from each end). */
export function spotsOf(x: RPoint): Pt[] {
  const n = x.p.spots ?? FIXTURE_DEFAULT.spots, [a, b] = linearEnds(x);
  return Array.from({ length: n }, (_, i) => { const t = (i + 0.5) / n; return [r1(a[0] + (b[0] - a[0]) * t), r1(a[1] + (b[1] - a[1]) * t)] as Pt; });
}
/** Display name of a point's kind (fixture-aware). */
export const kindName = (p: Point, l: 'pl' | 'en' = 'en') => (p.kind === 'light' && p.fixture ? FIXTURE_LABEL[p.fixture][l] : KIND_LABEL[p.kind][l]);

const LUX_TARGET: [RegExp, number][] = [[/kuch|kitchen/i, 300], [/łazien|bath|wc/i, 200], [/sypial|bed/i, 150], [/salon|dzien|living/i, 150], [/hol|korytarz|hall/i, 100], [/gabinet|biur|office/i, 500]];
const luxTarget = (name: string) => LUX_TARGET.find(([r]) => r.test(name))?.[1] ?? 200;

/** Requests from Furniture/Kitchen this component handles (electrical kinds by default). */
export function readRequests(inputs: ResolvedInputs | undefined, kinds: string[]): RequestLoose[] {
  return (inputs?.requests ?? []).flatMap(x => ((x.payload as { points?: RequestLoose[] })?.points ?? [])).filter(r => r && kinds.includes(r.kind) && r.status !== 'measured' && r.status !== 'ordered');
}

export function analyze(part: LightingPart, inputs: ResolvedInputs | undefined): Analysis {
  const ctx = readRooms(inputs);
  const points = part.points.map(p => resolvePoint(p, ctx));
  const requests: Req[] = readRequests(inputs, ['socket', 'data']).map(r => {
    const room = roomById(ctx, lastSeg(r.room));
    const wid = r.surface ? lastSeg(r.surface).split('.').pop() : undefined;
    const wall = wallOf(room, wid);
    const by = part.points.find(p => p.resolves === r.urn)?.id;
    return { r, ...(room ? { room } : {}), ...(wall ? { wall } : {}), ...(by ? { resolvedBy: by } : {}), ...(wall && r.u_mm !== undefined ? { host: { wall: wall.id, u: r.u_mm, from: 'start' as const } } : {}) };
  });
  const circuits = part.circuits.map(c => {
    const ps = points.filter(x => x.p.circuit === c.id);
    const watts = r1(ps.reduce((s, x) => s + wattsOf(x, inputs) * (x.p.kind === 'socket' ? (x.p.count ?? 1) : 1), 0));
    return { c, points: ps, watts, capacity: Math.round((c.breaker_A ?? (c.kind === 'lighting' ? 10 : 16)) * 230) };
  });
  const findings: Finding[] = [];
  for (const x of points) {
    const name = `${KIND_LABEL[x.p.kind].pl} ${x.p.id}`, nameEn = `${KIND_LABEL[x.p.kind].en} ${x.p.id}`;
    if (!x.p.room) findings.push({ code: 'scheme-only', severity: 'info', item: x.p.id, message: { pl: `${name}: tylko na schemacie`, en: `${nameEn}: on the scheme only` } });
    else if (!x.placed) findings.push({ code: 'unplaced', severity: 'info', item: x.p.id, message: { pl: `${name}: brak pomieszczenia/ściany na wejściu`, en: `${nameEn}: room/wall not in the inputs` } });
    if ((x.p.kind === 'light' || x.p.kind === 'wall_light') && !points.some(s => s.p.kind === 'switch' && s.p.controls?.includes(x.p.id)))
      findings.push({ code: 'not-switched', severity: 'warning', item: x.p.id, message: { pl: `${name} nie ma łącznika`, en: `${nameEn} has no switch` } });
    if (x.p.kind === 'switch' && !x.p.controls?.length) findings.push({ code: 'switch-idle', severity: 'info', item: x.p.id, message: { pl: `${name} niczego nie łączy – przeciągnij go na oprawę`, en: `${nameEn} switches nothing – drag it onto a light` } });
    if (x.placed && x.room && x.height > x.room.clearHeight + 0.5) findings.push({ code: 'above-ceiling', severity: 'error', item: x.p.id, message: { pl: `${name} na ${Math.round(x.height)} mm – powyżej sufitu ${Math.round(x.room.clearHeight)} mm`, en: `${nameEn} at ${Math.round(x.height)} mm – above the ceiling ${Math.round(x.room.clearHeight)} mm` } });
  }
  for (const cl of circuits) if (cl.watts > cl.capacity) findings.push({ code: 'overload', severity: 'warning', item: cl.c.id, message: { pl: `Obwód ${cl.c.id}: ${cl.watts} W > ${cl.capacity} W`, en: `Circuit ${cl.c.id}: ${cl.watts} W > ${cl.capacity} W` } });
  for (const q of requests.filter(q => !q.resolvedBy)) findings.push({ code: 'request-open', severity: 'warning', item: lastSeg(q.r.urn), message: { pl: `Nierozwiązane zapotrzebowanie: ${q.r.label ?? q.r.kind} (h ${Math.round(q.r.height_mm)} mm)`, en: `Open request: ${q.r.label ?? q.r.kind} (h ${Math.round(q.r.height_mm)} mm)` } });
  const lux = ctx.rooms.map(room => {
    const watts = points.filter(x => x.room?.id === room.id && (x.p.kind === 'light' || x.p.kind === 'wall_light')).reduce((s, x) => s + wattsOf(x, inputs), 0);
    const area = Math.abs(polygonArea(room.polygon)) / 1e6;
    return { room, watts, lux: area > 0 ? Math.round((watts * 90 * 0.5) / area) : 0, target: luxTarget(room.name) };   // LED ≈ 90 lm/W, utilisation 0.5
  });
  return { ctx, points, requests, circuits, findings, lux };
}

const urnOf = (ctx: ComputeContext, id: string) => `${ctx.workspace}/${ctx.componentId}#${id}`;
const KIND_OUT: Record<PointKind, 'light' | 'socket' | 'switch' | 'data'> = { light: 'light', wall_light: 'light', socket: 'socket', switch: 'switch', data: 'data', tv: 'data' };
const part = (parts: Parts) => readPart<LightingPart>(parts, PART);
const DEPS = { parts: [PART], inputs: ['rooms', 'level', 'surfaces', 'levelDefs', 'requests', 'products', 'placements'] };

export function symbolFor(x: RPoint): Shape[] {
  if (x.p.kind === 'light' && isLinear(x.p)) {
    const L = x.p.length ?? FIXTURE_DEFAULT.length, out: Shape[] = [{ k: 'line', a: [-L / 2, -25], b: [L / 2, -25] }, { k: 'line', a: [-L / 2, 25], b: [L / 2, 25] }, { k: 'line', a: [-L / 2, -25], b: [-L / 2, 25] }, { k: 'line', a: [L / 2, -25], b: [L / 2, 25] }];
    if (x.p.fixture === 'track') { const n = x.p.spots ?? FIXTURE_DEFAULT.spots; for (let i = 0; i < n; i++) out.push({ k: 'circle', c: [-L / 2 + (L * (i + 0.5)) / n, 0], r: 55, fill: true }); }
    else for (let v = -L / 2 + 100; v < L / 2; v += 200) out.push({ k: 'line', a: [v, -25], b: [Math.min(v + 100, L / 2), 25] });   // strip: hatched band
    return placeShapes(out, x.pos, x.p.dir ?? 0);
  }
  if (x.p.kind === 'light' && x.p.fixture === 'pendant') return placeShapes([...symbolShapes('light'), { k: 'circle', c: [0, 0], r: 35, fill: true }], x.pos, 0);
  return placeShapes(symbolShapes(x.p.kind, { count: x.p.count, ...(x.p.letter ? { letter: x.p.letter } : {}), ...(x.p.ip ? { ip: x.p.ip } : {}) }), x.pos, x.wall ? x.rot : 0);
}

export function electricalPlan(ctx: ComputeContext, a: Analysis, locale: 'pl' | 'en' = 'pl') {
  const d = new D2([{ id: 'rooms', name: 'Pomieszczenia' }, { id: 'furniture', name: 'Wyposażenie' }, { id: 'symbols', name: 'Osprzęt' }, { id: 'switching', name: 'Łączenia' }, { id: 'labels', name: 'Opisy' }, { id: 'requests', name: 'Zapotrzebowanie' }, { id: 'legend', name: 'Legenda' }]);
  d.rooms(a.ctx);
  const draw = (shapes: Shape[], layer: string, pick?: string) => {
    for (const s of shapes) {
      if (s.k === 'circle') d.add(layer, 'circle', [s.c, [s.c[0] + s.r, s.c[1]]], { style: { stroke: '#111827', width_mm: 0.25, ...(s.fill ? { fill: '#111827' } : {}) }, ...(pick ? { pick } : {}) });
      else if (s.k === 'line') d.add(layer, 'line', [s.a, s.b], { style: { stroke: '#111827', width_mm: 0.25 }, ...(pick ? { pick } : {}) });
      else if (s.k === 'arc') { const p = (deg: number): Pt => [s.c[0] + s.r * Math.cos((deg * Math.PI) / 180), s.c[1] + s.r * Math.sin((deg * Math.PI) / 180)]; d.add(layer, 'arc', [s.c, p(s.a0), p(s.a1)], { style: { stroke: '#111827', width_mm: 0.25 } }); }
      else d.add(layer, 'text', [s.at], { text: s.t });
    }
  };
  for (const x of a.points.filter(p => p.placed)) {
    draw(symbolFor(x), 'symbols', urnOf(ctx, x.p.id));
    if (x.wall) d.add('labels', 'text', [onWall(x.wall, x.u!, 330)], { text: `${x.p.id}${x.p.kind === 'light' ? '' : ` h${Math.round(x.height)}`}` });
    else d.add('labels', 'text', [[x.pos[0] + 150, x.pos[1] - 150]], { text: x.p.fixture === 'pendant' ? `${x.p.id} h${Math.round(x.height)}` : isLinear(x.p) ? `${x.p.id} ${((x.p.length ?? FIXTURE_DEFAULT.length) / 1000).toFixed(2)} m` : x.p.id });
  }
  for (const s of a.points.filter(p => p.p.kind === 'switch' && p.placed)) for (const lid of s.p.controls ?? []) {
    const l = a.points.find(p => p.p.id === lid && p.placed); if (!l) continue;
    const m: Pt = [(s.pos[0] + l.pos[0]) / 2 + (l.pos[1] - s.pos[1]) * 0.15, (s.pos[1] + l.pos[1]) / 2 - (l.pos[0] - s.pos[0]) * 0.15];
    d.add('switching', 'polyline', [s.pos, m, l.pos], { style: { stroke: '#374151', width_mm: 0.18, dash: [2, 1.5] } });
  }
  for (const q of a.requests.filter(q => !q.resolvedBy)) {
    const pos = q.wall && q.host ? onWall(q.wall, q.host.u) : q.r.position;
    draw(placeShapes(symbolShapes('request'), pos, q.wall ? wallRot(q.wall) : 0), 'requests');
  }
  // legend (generated from the symbols in use), right of the plan
  const b = bbox(a.ctx.rooms.flatMap(r => r.polygon));
  const used = [...new Set(a.points.map(p => p.p.kind))] as (PointKind | 'request')[];
  if (a.requests.some(q => !q.resolvedBy)) used.push('request');
  let y = b[1];
  d.add('legend', 'text', [[b[2] + 600, y]], { text: locale === 'pl' ? 'LEGENDA' : 'LEGEND' });
  for (const k of used) { y += 450; draw(placeShapes(symbolShapes(k, k === 'switch' ? { count: 1 } : {}), [b[2] + 700, y - 150], 0), 'legend'); d.add('legend', 'text', [[b[2] + 1000, y]], { text: LEGEND[k][locale] }); }
  return d.payload('project');
}

export const outputs: Record<string, OutputDef> = {
  points: {
    dependsOn: DEPS,
    compute(ctx, parts, inputs) {
      const a = analyze(part(parts), inputs);
      // a scheme-only point (no room yet) is on the electrical scheme, not in a room: it is not a service point
      const points = a.points.filter(x => x.p.room).map(x => ({
        urn: urnOf(ctx, x.p.id), kind: KIND_OUT[x.p.kind], room: x.room?.urn ?? x.p.room!, ...(x.wall ? { surface: x.wall.surface } : {}),
        position: x.pos, height_mm: r1(x.height), ...(x.p.circuit ? { circuit: x.p.circuit } : {}), status: x.placed ? x.p.status : 'to_verify' as const,
        // additive (requested ServicePointSet 1.1, D-R2-03)
        id: x.p.id, subtype: x.p.kind === 'light' && x.p.fixture ? x.p.fixture : x.p.kind, label: x.p.label ?? kindName(x.p), ...(x.u !== undefined ? { u_mm: x.u, corner: x.corner } : {}),
        ...(x.p.resolves ? { resolves: x.p.resolves } : {}), ...(x.p.controls ? { controls: x.p.controls.map(c => urnOf(ctx, c)) } : {}), ...(x.p.count ? { count: x.p.count } : {}),
      }));
      return { points, status: points.some(p => p.status === 'to_verify') ? 'to_verify' : 'project' };
    },
  },
  circuits: {
    dependsOn: DEPS,
    compute(_ctx, parts, inputs) {
      const a = analyze(part(parts), inputs);
      return {
        title: { pl: 'Obwody', en: 'Circuits' },
        columns: [
          { id: 'circuit', label: { pl: 'Obwód', en: 'Circuit' }, type: 'string' }, { id: 'name', label: { pl: 'Nazwa', en: 'Name' }, type: 'string' },
          { id: 'kind', label: { pl: 'Rodzaj', en: 'Kind' }, type: 'string' }, { id: 'points', label: { pl: 'Punkty', en: 'Points' }, type: 'number', digits: 0 },
          { id: 'load_W', label: { pl: 'Moc', en: 'Load' }, type: 'number', unit: 'W', digits: 0 }, { id: 'breaker_A', label: { pl: 'Zabezpieczenie', en: 'Breaker' }, type: 'number', unit: 'A', digits: 0 },
        ],
        rows: a.circuits.map(cl => ({ id: cl.c.id, cells: { circuit: cl.c.id, name: cl.c.name, kind: cl.c.kind, points: cl.points.length, load_W: cl.watts, breaker_A: cl.c.breaker_A ?? null }, status: 'project' as const })),
        totals: { points: a.circuits.reduce((s, c) => s + c.points.length, 0), load_W: r1(a.circuits.reduce((s, c) => s + c.watts, 0)) },
        status: 'project',
      };
    },
  },
  quantities: {
    dependsOn: { parts: [PART] },
    compute(ctx, parts) {
      const p = part(parts); const by = new Map<string, Point[]>();
      const linear = p.points.filter(x => x.kind === 'light' && isLinear(x));
      for (const x of p.points) { if (linear.includes(x)) continue; const k = `${x.kind}${x.kind === 'light' && x.fixture ? `-${x.fixture}` : ''}${x.count && x.count > 1 ? `x${x.count}` : ''}${x.product ? `:${x.product}` : ''}`; by.set(k, [...(by.get(k) ?? []), x]); }
      const lines: { id: string; item: string; product?: string; unit: 'pcs' | 'm'; qty: number; scope: string[]; status: 'project'; derivation: string }[] = [...by.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, xs]) => ({
        id: `el.${k.replace(/[^A-Za-z0-9]+/g, '-')}`, item: `${kindName(xs[0], 'pl')}${xs[0].count && xs[0].count > 1 ? ` ${xs[0].count}-krotne` : ''}`, ...(xs[0].product ? { product: xs[0].product } : {}),
        unit: 'pcs' as const, qty: xs.length, scope: xs.map(x => urnOf(ctx, x.id)), status: 'project' as const, derivation: `${xs.length} szt.`,
      }));
      // tracks and strips: metres per fixture kind (and product), plus the spots of the tracks
      const lin = new Map<string, Point[]>();
      for (const x of linear) { const k = `${x.fixture}${x.product ? `:${x.product}` : ''}`; lin.set(k, [...(lin.get(k) ?? []), x]); }
      for (const [k, xs] of [...lin.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        const len = xs.map(x => (x.length ?? FIXTURE_DEFAULT.length) / 1000), scope = xs.map(x => urnOf(ctx, x.id));
        lines.push({ id: `el.${k.replace(/[^A-Za-z0-9]+/g, '-')}`, item: FIXTURE_LABEL[xs[0].fixture!].pl, ...(xs[0].product ? { product: xs[0].product } : {}), unit: 'm', qty: r1(len.reduce((a, b) => a + b, 0) * 100) / 100, scope, status: 'project', derivation: len.map(v => `${v.toFixed(2)} m`).join(' + ') });
        if (xs[0].fixture === 'track') { const sp = xs.map(x => x.spots ?? FIXTURE_DEFAULT.spots); lines.push({ id: `el.spots.${k.replace(/[^A-Za-z0-9]+/g, '-')}`, item: 'Reflektory na szynoprzewód', unit: 'pcs', qty: sp.reduce((a, b) => a + b, 0), scope, status: 'project', derivation: sp.map(v => `${v} szt.`).join(' + ') }); }
      }
      return { lines, status: 'project' };
    },
  },
  plan: { dependsOn: DEPS, compute: (ctx, parts, inputs) => electricalPlan(ctx, analyze(part(parts), inputs)) },
  scene: {
    dependsOn: DEPS,
    compute(ctx, parts, inputs) {
      const a = analyze(part(parts), inputs); const m = (v: number) => Math.round(v) / 1000;
      const ext = (x: RPoint, id: string, outline: Pt[], z0: number, z1: number) => ({ id, name: `${x.p.id} ${kindName(x.p, 'pl')}`, layer: 'electrical', geometry: { kind: 'extrusion' as const, outline: outline.map(p => [m(p[0]), m(p[1])] as [number, number]), z0: m(z0), z1: m(z1) }, material: 'el-light', pick: urnOf(ctx, x.p.id), element: urnOf(ctx, x.p.id), owner: ctx.componentId, level: x.room?.level, kind: 'other' as const, status: x.p.status });
      const sq = (c: Pt, h: number): Pt[] => [[c[0] - h, c[1] - h], [c[0] + h, c[1] - h], [c[0] + h, c[1] + h], [c[0] - h, c[1] + h]];
      const fixtureNodes = a.points.filter(x => x.placed && x.p.kind === 'light' && x.p.fixture).flatMap(x => {
        const el = x.room?.elevation ?? 0, ceil = el + (x.room?.clearHeight ?? a.ctx.ceiling ?? 2600);
        if (x.p.fixture === 'pendant') {
          const z0 = Math.min(el + x.height, ceil), shadeTop = Math.min(ceil, z0 + 200);
          return [...(shadeTop < ceil - 1 ? [ext(x, `el-${x.p.id}~cord`, sq(x.pos, 5), shadeTop, ceil)] : []), ...(shadeTop - z0 > 1 ? [ext(x, `el-${x.p.id}~shade`, sq(x.pos, 150), z0, shadeTop)] : [])];
        }
        const [p0, p1] = linearEnds(x), L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1, n: Pt = [-(p1[1] - p0[1]) / L, (p1[0] - p0[0]) / L], w = x.p.fixture === 'track' ? 20 : 8;
        const band: Pt[] = [[p0[0] + n[0] * w, p0[1] + n[1] * w], [p1[0] + n[0] * w, p1[1] + n[1] * w], [p1[0] - n[0] * w, p1[1] - n[1] * w], [p0[0] - n[0] * w, p0[1] - n[1] * w]];
        return [ext(x, `el-${x.p.id}~line`, band, ceil - (x.p.fixture === 'track' ? 40 : 10), ceil), ...(x.p.fixture === 'track' ? spotsOf(x).map((c, i) => ext(x, `el-${x.p.id}~spot${i + 1}`, sq(c, 40), ceil - 160, ceil - 40)) : [])];
      });
      const nodes = [...fixtureNodes, ...a.points.filter(x => x.placed && !(x.p.kind === 'light' && x.p.fixture)).map(x => {
        const z = (x.room?.elevation ?? 0) + x.height, s = x.p.kind === 'light' ? 60 : 40;
        const off: Pt = x.wall ? [x.wall.n[0] * 10, x.wall.n[1] * 10] : [0, 0];
        return { id: `el-${x.p.id}`, name: `${x.p.id} ${KIND_LABEL[x.p.kind].pl}`, layer: 'electrical', geometry: { kind: 'box' as const, min: [m(x.pos[0] + off[0] - s), m(x.pos[1] + off[1] - s), m(z - (x.p.kind === 'light' ? 20 : s))] as [number, number, number], max: [m(x.pos[0] + off[0] + s), m(x.pos[1] + off[1] + s), m(z + (x.p.kind === 'light' ? 0 : s))] as [number, number, number] }, material: `el-${KIND_OUT[x.p.kind]}`, pick: urnOf(ctx, x.p.id), element: urnOf(ctx, x.p.id), owner: ctx.componentId, level: x.room?.level, kind: 'other' as const, status: x.p.status };
      })];
      return { units: 'm', nodes, materials: [{ id: 'el-light', color: '#FDE68A' }, { id: 'el-socket', color: '#F9FAFB' }, { id: 'el-switch', color: '#E5E7EB' }, { id: 'el-data', color: '#BFDBFE' }], status: 'project' };
    },
  },
  checks: {
    dependsOn: DEPS,
    compute(_ctx, parts, inputs) {
      const a = analyze(part(parts), inputs);
      return {
        title: { pl: 'Kontrole instalacji elektrycznej', en: 'Electrical checks' },
        columns: [{ id: 'code', label: { pl: 'Kod', en: 'Code' }, type: 'string' }, { id: 'severity', label: { pl: 'Waga', en: 'Severity' }, type: 'string' }, { id: 'item', label: { pl: 'Element', en: 'Item' }, type: 'string' }, { id: 'message_pl', label: { pl: 'Opis', en: 'Description (PL)' }, type: 'string' }, { id: 'message_en', label: { pl: 'Opis (EN)', en: 'Description' }, type: 'string' }],
        rows: a.findings.map((f, i) => ({ id: `${f.code}:${f.item}:${i}`, cells: { code: f.code, severity: f.severity, item: f.item, message_pl: f.message.pl, message_en: f.message.en } })),
        status: 'derived',
      };
    },
  },
};

const PRACTICE = { kind: 'practice' as const, label: 'Good practice, not a regulation' };
const RULES: Record<string, { why: string; basis?: { kind: 'practice'; label: string } }> = {
  'above-ceiling': { why: 'Lower the point or check the clear height of the room.' },
  'not-switched': { why: 'Link it to a switch: drop a switch onto it, or tick it in the switch’s Properties.', basis: PRACTICE },
  overload: { why: 'Estimated load above the breaker – split the points over two circuits (an estimate, not a design calculation).', basis: PRACTICE },
  'request-open': { why: 'A piece of furniture asks for an outlet here – select the request in the List to place one.', basis: PRACTICE },
};

export const checks: CheckDef[] = [{
  id: 'lighting.findings',
  run(ctx, _parts, outs): Problem[] {
    const t = outs.checks as { rows?: { cells: Record<string, string> }[] } | undefined;
    return (t?.rows ?? []).filter(r => r.cells.severity !== 'info').map(r => {
      const code = r.cells.code === 'opening' && /window/.test(r.cells.message_en) ? 'opening-window' : r.cells.code, rule = RULES[code];
      return {
        id: `${r.cells.code}/${r.cells.item}`, severity: r.cells.severity as Problem['severity'], component: ctx.componentId, urn: `${ctx.workspace}/${ctx.componentId}#${r.cells.item}`,
        message: r.cells.message_en, text: { en: `${r.cells.message_en.replace(/^\[[^\]]+\]\s*/, '')}${rule ? '\n' + rule.why : ''}` }, ...(rule?.basis ? { basis: rule.basis } : {}),
      };
    });
  },
}];

export const measures = [{ id: 'openRequests', label: { pl: 'Otwarte zapotrzebowania', en: 'Open requests' }, unit: 'pcs', port: 'checks', evaluate: (p: unknown) => ((p as { rows?: { cells: { code: string } }[] })?.rows ?? []).filter(r => r.cells.code === 'request-open').length }];
