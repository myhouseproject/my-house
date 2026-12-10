// Plumbing – resolution of points, requests (water/drain from Furniture), outputs incl. the plumber's sheet
// (Drawing2D: plan + one elevation per wall with outlets, dimensioned from the named corner on the finished face
// and from the finished floor) and the point list (Table).
import type { CheckDef, ComputeContext, OutputDef, Parts, Problem, ResolvedInputs } from '../../sdk';
import { readPart } from '../../sdk';
import { D2, type Pt, type RoomContext, type RoomGeo, type WallGeo, bbox, lastSeg, onWall, r1, readRooms, roomById, wallOf, hostWall } from './kit';
import { CONTRACT_KIND, DEFAULTS, KIND_LABEL, PART, TAG_LEGEND, tagOf, type PlumbingPart, type Point, type PointKind, type RequestLoose } from './model';

export interface RPoint { p: Point; room?: RoomGeo; wall?: WallGeo; pos: Pt; height: number; placed: boolean; u?: number; corner?: string }
export interface Req { r: RequestLoose; room?: RoomGeo; wall?: WallGeo; resolvedBy?: string; host?: { wall: string; u: number; from: 'start' }; kind: PointKind }
export interface Finding { code: string; severity: 'error' | 'warning' | 'info'; item: string; message: { pl: string; en: string } }
export interface Analysis { ctx: RoomContext; points: RPoint[]; requests: Req[]; findings: Finding[] }

export const PLUMBING_KINDS = ['water_cold', 'water_hot', 'waste'];
export const COLORS: Record<PointKind, string> = { cold: '#1D4ED8', hot: '#B91C1C', drain: '#4B5563', wc: '#4B5563', shower: '#4B5563', riser: '#6D28D9' };

export function resolvePoint(p: Point, ctx: RoomContext): RPoint {
  const room = roomById(ctx, p.room);
  const height = p.height ?? DEFAULTS[p.kind].h;
  if (p.host) {
    const wall = hostWall(room, p.host.wall, p.host.onWall);
    if (wall) { const u = p.host.from === 'end' ? wall.length - p.host.u : p.host.u; return { p, room, wall, pos: onWall(wall, u), height, placed: true, u: r1(u), corner: p.host.from === 'end' ? wall.corners[1] : wall.corners[0] }; }
    return { p, ...(room ? { room } : {}), pos: room?.polygon[0] ?? [0, 0], height, placed: false };
  }
  return { p, ...(room ? { room } : {}), pos: p.at ?? [0, 0], height, placed: !!room };
}

export const requestKind = (r: RequestLoose): PointKind => (r.kind === 'water_cold' ? 'cold' : r.kind === 'water_hot' ? 'hot' : /wc/i.test(r.label ?? '') ? 'wc' : /prysznic|brodzik|shower/i.test(r.label ?? '') ? 'shower' : 'drain');

export function analyze(part: PlumbingPart, inputs: ResolvedInputs | undefined): Analysis {
  const ctx = readRooms(inputs);
  const points = part.points.map(p => resolvePoint(p, ctx));
  const raw = (inputs?.requests ?? []).flatMap(x => ((x.payload as { points?: RequestLoose[] })?.points ?? [])).filter(r => r && PLUMBING_KINDS.includes(r.kind));
  const requests: Req[] = raw.map(r => {
    const room = roomById(ctx, lastSeg(r.room)); const wall = wallOf(room, r.surface ? lastSeg(r.surface).split('.').pop() : undefined);
    const by = part.points.find(p => p.resolves === r.urn)?.id;
    return { r, kind: requestKind(r), ...(room ? { room } : {}), ...(wall ? { wall } : {}), ...(by ? { resolvedBy: by } : {}), ...(wall && r.u_mm !== undefined ? { host: { wall: wall.id, u: r.u_mm, from: 'start' as const } } : {}) };
  });
  const findings: Finding[] = [];
  for (const x of points) {
    const nm = { pl: `${KIND_LABEL[x.p.kind].pl} ${x.p.id}`, en: `${KIND_LABEL[x.p.kind].en} ${x.p.id}` };
    if (!x.placed) findings.push({ code: 'unplaced', severity: 'info', item: x.p.id, message: { pl: `${nm.pl}: brak pomieszczenia/ściany na wejściu`, en: `${nm.en}: room/wall not in the inputs` } });
    if (x.placed && x.room && x.height > x.room.clearHeight) findings.push({ code: 'above-ceiling', severity: 'error', item: x.p.id, message: { pl: `${nm.pl} powyżej sufitu`, en: `${nm.en} above the ceiling` } });
    if (x.p.kind === 'hot' && x.wall && !points.some(c => c.p.kind === 'cold' && c.wall?.surface === x.wall!.surface && Math.abs((c.u ?? 0) - (x.u ?? 0)) < 400))
      findings.push({ code: 'hot-without-cold', severity: 'warning', item: x.p.id, message: { pl: `${nm.pl} bez wody zimnej obok`, en: `${nm.en} without cold water next to it` } });
  }
  for (const q of requests.filter(q => !q.resolvedBy)) findings.push({ code: 'request-open', severity: 'warning', item: lastSeg(q.r.urn), message: { pl: `Nierozwiązane zapotrzebowanie: ${q.r.label ?? q.r.kind} (h ${Math.round(q.r.height_mm)} mm)`, en: `Open request: ${q.r.label ?? q.r.kind} (h ${Math.round(q.r.height_mm)} mm)` } });
  return { ctx, points, requests, findings };
}

const urnOf = (ctx: ComputeContext, id: string) => `${ctx.workspace}/${ctx.componentId}#${id}`;
const part = (parts: Parts) => readPart<PlumbingPart>(parts, PART);
const DEPS = { parts: [PART], inputs: ['rooms', 'level', 'surfaces', 'levelDefs', 'requests', 'placements'] };

/** Plumber's sheet: plan (top) and wall elevations (below), all dimensioned from finished faces / floor. */
export function plumberSheet(ctx: ComputeContext, a: Analysis) {
  const d = new D2([{ id: 'rooms', name: 'Pomieszczenia' }, { id: 'points', name: 'Punkty' }, { id: 'dims', name: 'Wymiary' }, { id: 'labels', name: 'Opisy' }, { id: 'elev', name: 'Rozwinięcia ścian' }, { id: 'requests', name: 'Zapotrzebowanie' }]);
  d.rooms(a.ctx);
  const sym = (x: RPoint, at: Pt, layer: string) => {
    const s = { stroke: COLORS[x.p.kind], width_mm: 0.35 };
    if (x.p.kind === 'riser') { d.add(layer, 'circle', [at, [at[0] + 90, at[1]]], { style: s, pick: urnOf(ctx, x.p.id) }); d.add(layer, 'circle', [at, [at[0] + 50, at[1]]], { style: s }); }
    else if (x.p.kind === 'shower' || x.p.kind === 'wc') { d.add(layer, 'polygon', [[at[0] - 70, at[1] - 70], [at[0] + 70, at[1] - 70], [at[0] + 70, at[1] + 70], [at[0] - 70, at[1] + 70]], { style: s, pick: urnOf(ctx, x.p.id) }); d.add(layer, 'line', [[at[0] - 70, at[1] - 70], [at[0] + 70, at[1] + 70]], { style: s }); }
    else d.add(layer, 'circle', [at, [at[0] + 60, at[1]]], { style: { ...s, ...(x.p.kind === 'drain' ? { fill: COLORS.drain } : {}) }, pick: urnOf(ctx, x.p.id) });
  };
  for (const x of a.points.filter(p => p.placed)) {
    sym(x, x.pos, 'points');
    const lp: Pt = x.wall ? onWall(x.wall, x.u!, 260) : [x.pos[0] + 150, x.pos[1] - 150];
    d.add('labels', 'text', [lp], { text: `${tagOf(x.p)} h${Math.round(x.height)}` });
    if (x.wall) {   // plan dimension from the named corner along the finished face
      const c0 = x.p.host!.from === 'end' ? x.wall.length : 0;
      d.add('dims', 'dimension', [onWall(x.wall, c0, -120), onWall(x.wall, x.u!, -120)], { text: `${Math.round(x.p.host!.u)} from ${x.corner}` });
    }
  }
  for (const q of a.requests.filter(q => !q.resolvedBy)) { const at = q.wall && q.host ? onWall(q.wall, q.host.u, 120) : q.r.position; d.add('requests', 'circle', [at, [at[0] + 110, at[1]]], { style: { stroke: '#6D28D9', width_mm: 0.25, dash: [2, 1.5] } }); d.add('requests', 'text', [at], { text: '?' }); }
  // elevations
  const b = bbox(a.ctx.rooms.flatMap(r => r.polygon));
  if (a.points.length) d.add('labels', 'text', [[b[0], b[1] - 400]], { text: TAG_LEGEND });
  let y0 = b[3] + 1200;
  for (const room of a.ctx.rooms) {
    const walls = room.walls.filter(w => a.points.some(x => x.wall?.surface === w.surface));
    let x0 = b[0];
    for (const w of walls) {
      const H = room.clearHeight;
      if (x0 + w.length > b[0] + Math.max(b[2] - b[0], 6000)) { x0 = b[0]; y0 += H + 1400; }
      const T = y0, B = y0 + H;
      d.add('elev', 'polygon', [[x0, T], [x0 + w.length, T], [x0 + w.length, B], [x0, B]], { style: { stroke: '#111827', width_mm: 0.5 } });
      d.add('elev', 'text', [[x0, T - 120]], { text: `${room.id}.${w.id}  ${w.corners[0]} → ${w.corners[1]}  (${Math.round(w.length)} × ${Math.round(H)})` });
      d.add('elev', 'text', [[x0, B + 120]], { text: w.corners[0] });
      d.add('elev', 'text', [[x0 + w.length, B + 120]], { text: w.corners[1] });
      for (const o of room.openings.filter(o => o.wall === w.id)) d.add('elev', 'polygon', [[x0 + o.u0, B - o.head], [x0 + o.u1, B - o.head], [x0 + o.u1, B - o.sill], [x0 + o.u0, B - o.sill]], { style: { stroke: '#9CA3AF', width_mm: 0.25, dash: [3, 2] } });
      const pts = a.points.filter(x => x.wall?.surface === w.surface).sort((p, q) => (p.u ?? 0) - (q.u ?? 0));
      pts.forEach((x, i) => {
        const at: Pt = [x0 + x.u!, B - x.height];
        sym(x, at, 'elev');
        d.add('labels', 'text', [[at[0] + 90, at[1] - 90]], { text: tagOf(x.p) });
        const fromEnd = x.p.host!.from === 'end';
        d.add('dims', 'dimension', [[fromEnd ? x0 + w.length : x0, B + 250 + i * 160], [at[0], B + 250 + i * 160]], { text: String(Math.round(x.p.host!.u)) });
        d.add('dims', 'dimension', [[at[0] + 150, B], [at[0] + 150, at[1]]], { text: String(Math.round(x.height)) });
      });
      x0 += w.length + 800;
    }
    if (walls.length) y0 += room.clearHeight + 1400 + 160 * Math.max(0, ...walls.map(w => a.points.filter(x => x.wall?.surface === w.surface).length));
  }
  return d.payload('project');
}

export const outputs: Record<string, OutputDef> = {
  points: {
    dependsOn: DEPS,
    compute(ctx, parts, inputs) {
      const a = analyze(part(parts), inputs);
      const points = a.points.map(x => ({
        urn: urnOf(ctx, x.p.id), kind: CONTRACT_KIND[x.p.kind], room: x.room?.urn ?? x.p.room, ...(x.wall ? { surface: x.wall.surface } : {}),
        position: x.pos, height_mm: r1(x.height), status: x.placed ? x.p.status : 'to_verify' as const,
        id: x.p.id, subtype: x.p.kind, label: x.p.label ?? KIND_LABEL[x.p.kind].en, ...(x.p.dn ? { dn: x.p.dn } : {}),
        ...(x.u !== undefined ? { u_mm: x.u, corner: x.corner } : {}), ...(x.p.resolves ? { resolves: x.p.resolves } : {}),
      }));
      return { points, status: points.some(p => p.status === 'to_verify') ? 'to_verify' : 'project' };
    },
  },
  table: {
    dependsOn: DEPS,
    compute(_ctx, parts, inputs) {
      const a = analyze(part(parts), inputs);
      return {
        title: { pl: 'Punkty wod-kan (wysokości od gotowej posadzki)', en: 'Plumbing points (heights from finished floor)' },
        columns: [
          { id: 'point', label: { pl: 'Punkt', en: 'Point' }, type: 'string' }, { id: 'kind', label: { pl: 'Rodzaj', en: 'Kind' }, type: 'string' },
          { id: 'room', label: { pl: 'Pomieszczenie', en: 'Room' }, type: 'string' }, { id: 'wall', label: { pl: 'Ściana', en: 'Wall' }, type: 'string' },
          { id: 'corner', label: { pl: 'Od narożnika', en: 'From corner' }, type: 'string' }, { id: 'offset_mm', label: { pl: 'Odległość', en: 'Offset' }, type: 'number', unit: 'mm', digits: 0 },
          { id: 'height_mm', label: { pl: 'Wysokość', en: 'Height' }, type: 'number', unit: 'mm', digits: 0 }, { id: 'dn', label: 'DN', type: 'number', digits: 0 },
          { id: 'label', label: { pl: 'Opis', en: 'Label' }, type: 'string' },
        ],
        rows: a.points.map(x => ({ id: x.p.id, cells: { point: tagOf(x.p), kind: KIND_LABEL[x.p.kind].en, room: x.room?.id ?? x.p.room, wall: x.wall?.id ?? null, corner: x.corner ?? null, offset_mm: x.p.host?.u ?? null, height_mm: r1(x.height), dn: x.p.dn ?? null, label: x.p.label ?? null }, status: x.placed ? x.p.status : 'to_verify' as const })),
        status: 'project',
      };
    },
  },
  quantities: {
    dependsOn: { parts: [PART] },
    compute(ctx, parts) {
      const by = new Map<string, Point[]>();
      for (const x of part(parts).points) { const k = `${x.kind}-dn${x.dn ?? DEFAULTS[x.kind].dn}`; by.set(k, [...(by.get(k) ?? []), x]); }
      return { lines: [...by.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, xs]) => ({ id: `wk.${k}`, item: `${KIND_LABEL[xs[0].kind].en} DN${xs[0].dn ?? DEFAULTS[xs[0].kind].dn}`, unit: 'pcs' as const, qty: xs.length, scope: xs.map(x => urnOf(ctx, x.id)), status: 'project' as const, derivation: `${xs.length} pcs` })), status: 'project' };
    },
  },
  sheet: { dependsOn: DEPS, compute: (ctx, parts, inputs) => plumberSheet(ctx, analyze(part(parts), inputs)) },
  scene: {
    dependsOn: DEPS,
    compute(ctx, parts, inputs) {
      const a = analyze(part(parts), inputs); const m = (v: number) => Math.round(v) / 1000;
      const nodes = a.points.filter(x => x.placed).map(x => {
        const z = (x.room?.elevation ?? 0) + x.height, s = x.p.kind === 'riser' ? 60 : 30, h = x.p.kind === 'riser' ? (x.room?.clearHeight ?? 2600) : 60;
        return { id: `wk-${x.p.id}`, name: `${tagOf(x.p)} ${KIND_LABEL[x.p.kind].en}`, layer: 'plumbing', geometry: { kind: 'box' as const, min: [m(x.pos[0] - s), m(x.pos[1] - s), m(x.p.kind === 'riser' ? (x.room?.elevation ?? 0) : z - h / 2)] as [number, number, number], max: [m(x.pos[0] + s), m(x.pos[1] + s), m(x.p.kind === 'riser' ? (x.room?.elevation ?? 0) + h : z + h / 2)] as [number, number, number] }, material: `wk-${x.p.kind}`, pick: urnOf(ctx, x.p.id), element: urnOf(ctx, x.p.id), owner: ctx.componentId, level: x.room?.level, kind: 'other' as const, status: x.p.status };
      });
      return { units: 'm', nodes, materials: (Object.keys(COLORS) as PointKind[]).map(k => ({ id: `wk-${k}`, color: COLORS[k] })), status: 'project' };
    },
  },
  checks: {
    dependsOn: DEPS,
    compute(_ctx, parts, inputs) {
      const a = analyze(part(parts), inputs);
      return {
        title: { pl: 'Kontrole wod-kan', en: 'Plumbing checks' },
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
  'hot-without-cold': { why: 'A fitting with hot water usually needs cold water next to it.', basis: PRACTICE },
  'request-open': { why: 'A fixture asks for water or a drain here – select the request in the List to place it.', basis: PRACTICE },
};

export const checks: CheckDef[] = [{
  id: 'plumbing.findings',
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
