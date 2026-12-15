// Kitchen – run layout along the wall surface, worktop generation, checks (ceiling, openings, run length,
// clearance) and outputs: placements, front elevation (Drawing2D), quantities, service requests, scene.
import type { CheckDef, ComputeContext, OutputDef, Parts, Problem, ResolvedInputs } from '../../sdk';
import { readPart } from '../../sdk';
import { D2, type Pt, type RoomContext, type RoomGeo, type WallGeo, onWall, dot, sub, polygonInside, r1, readRooms, roomById, hostWall } from './kit';
import { priced, rateOf } from './price';
import { type KitchenPart, PART, type Run, type Settings, UNIT_LABEL, UNIT_SERVICES, type Unit, isTall } from './model';

export interface LUnit { run: Run; unit: Unit; row: 'base' | 'upper'; u0: number; u1: number; z0: number; z1: number; depth: number; footprint: Pt[] }
export interface LRun { run: Run; room?: RoomGeo; wall?: WallGeo; units: LUnit[]; worktops: { u0: number; u1: number; footprint: Pt[] }[]; end: number; placed: boolean; zone?: Pt[] }
export interface Finding { code: string; severity: 'error' | 'warning' | 'info'; item: string; value_mm?: number; message: { pl: string; en: string } }
export const solid = (x: LUnit) => priced(x);
export interface Analysis { ctx: RoomContext; runs: LRun[]; findings: Finding[]; s: Settings }

const fp = (w: WallGeo, u0: number, u1: number, d: number): Pt[] => [onWall(w, u0), onWall(w, u1), onWall(w, u1, d), onWall(w, u0, d)];

export function layoutRun(run: Run, ctx: RoomContext, s: Settings): LRun {
  const room = roomById(ctx, run.room), wall = hostWall(room, run.wall, run.onWall);
  const units: LUnit[] = []; let u = run.start;
  for (const unit of run.base) {
    const tall = isTall(unit.type);
    const h = unit.height ?? (tall ? s.tallHeight : s.body);
    const d = unit.depth ?? (unit.type === 'filler' ? 20 : s.baseDepth);
    units.push({ run, unit, row: 'base', u0: r1(u), u1: r1(u + unit.width), z0: s.plinth, z1: r1(s.plinth + h), depth: d, footprint: wall ? fp(wall, u, u + unit.width, d) : [] });
    u += unit.width;
  }
  const end = u; u = run.start;
  for (const unit of run.upper) {
    const h = unit.height ?? (unit.type === 'hood' ? 500 : s.body);
    const d = unit.depth ?? (unit.type === 'filler' ? 20 : s.upperDepth);
    const z0 = unit.type === 'hood' ? s.upperBottom + 150 : s.upperBottom;
    units.push({ run, unit, row: 'upper', u0: r1(u), u1: r1(u + unit.width), z0, z1: r1(z0 + h), depth: d, footprint: wall ? fp(wall, u, u + unit.width, d) : [] });
    u += unit.width;
  }
  const worktops: LRun['worktops'] = [];
  let cur: { u0: number; u1: number } | undefined;
  for (const x of units.filter(x => x.row === 'base')) {
    const onTop = !isTall(x.unit.type) && x.unit.type !== 'filler';
    if (onTop) { if (cur && Math.abs(cur.u1 - x.u0) < 0.5) cur.u1 = x.u1; else { if (cur) worktops.push({ ...cur, footprint: [] }); cur = { u0: x.u0, u1: x.u1 }; } }
    else if (cur) { worktops.push({ ...cur, footprint: [] }); cur = undefined; }
  }
  if (cur) worktops.push({ ...cur, footprint: [] });
  const wd = s.baseDepth + s.frontGap + 19 + s.worktopOverhang;   // carcass + gap + 19 mm front + overhang
  for (const w of worktops) w.footprint = wall ? fp(wall, w.u0, w.u1, wd) : [];
  const zone = wall && run.base.length ? fp(wall, run.start, end, wd + s.clearanceFront).map((p, i) => (i < 2 ? onWall(wall, i === 0 ? run.start : end, wd) : p)) : undefined;
  return { run, ...(room ? { room } : {}), ...(wall ? { wall } : {}), units, worktops, end: r1(end), placed: !!wall, ...(zone ? { zone } : {}) };
}

const nm = (x: LUnit, l: 'pl' | 'en') => `${x.unit.label ?? UNIT_LABEL[x.unit.type][l]} ${x.unit.id} (${Math.round(x.unit.width)})`;

export function analyze(part: KitchenPart, inputs: ResolvedInputs | undefined): Analysis {
  const ctx = readRooms(inputs); const s = part.settings;
  const runs = part.runs.map(r => layoutRun(r, ctx, s));
  const findings: Finding[] = [];
  for (const lr of runs) {
    if (!lr.placed) { findings.push({ code: 'unplaced', severity: 'info', item: lr.run.id, message: { pl: `Ciąg ${lr.run.id}: brak ściany ${lr.run.room}.${lr.run.wall} na wejściu`, en: `Run ${lr.run.id}: wall ${lr.run.room}.${lr.run.wall} not in the inputs` } }); continue; }
    const room = lr.room!, wall = lr.wall!;
    const upperEnd = Math.max(lr.run.start, ...lr.units.filter(x => x.row === 'upper').map(x => x.u1));
    const runEnd = Math.max(lr.end, upperEnd);
    if (runEnd > wall.length + 0.5) findings.push({ code: 'run-too-long', severity: 'error', item: lr.run.id, value_mm: r1(runEnd - wall.length), message: { pl: `Ciąg ${lr.run.id} dłuższy od ściany ${wall.id} o ${Math.round(runEnd - wall.length)} mm`, en: `Run ${lr.run.id} is ${Math.round(runEnd - wall.length)} mm longer than wall ${wall.id}` } });
    for (const x of lr.units) {
      if (x.z1 > room.clearHeight + 0.5) findings.push({ code: 'D-CEILING', severity: 'error', item: x.unit.id, value_mm: r1(x.z1 - room.clearHeight), message: {
        pl: `[D-CEILING] ${nm(x, 'pl')}: góra ${Math.round(x.z1)} mm > sufit ${Math.round(room.clearHeight)} mm${room.clearHeightKnown ? '' : ' (przyjęty)'}`,
        en: `[D-CEILING] ${nm(x, 'en')}: top ${Math.round(x.z1)} mm > ceiling ${Math.round(room.clearHeight)} mm${room.clearHeightKnown ? '' : ' (assumed)'}` } });
      for (const o of room.openings.filter(o => o.wall === wall.id)) {
        const du = Math.min(x.u1, o.u1) - Math.max(x.u0, o.u0), dz = Math.min(x.z1, o.head) - Math.max(x.z0, o.sill);
        // round 10: a base unit (sink, hob…) under a window is normal – only tall and wall units block a window
        if (du > 0.5 && dz > 0.5 && x.unit.type !== 'filler' && !(o.kind === 'window' && x.row === 'base' && !isTall(x.unit.type))) findings.push({ code: 'opening', severity: o.kind === 'window' ? 'warning' : 'error', item: x.unit.id, value_mm: r1(du), message: { pl: `${nm(x, 'pl')} zasłania ${o.kind === 'window' ? 'okno' : 'otwór'} ${o.label} (${Math.round(du)} mm)`, en: `${nm(x, 'en')} blocks ${o.kind} ${o.label} (${Math.round(du)} mm)` } });
      }
    }
    if (lr.zone && !polygonInside(lr.zone, room.polygon, 2)) findings.push({ code: 'clearance', severity: 'warning', item: lr.run.id, value_mm: part.settings.clearanceFront, message: { pl: `Przed ciągiem ${lr.run.id} brak ${part.settings.clearanceFront} mm wolnej przestrzeni`, en: `Less than ${part.settings.clearanceFront} mm free in front of run ${lr.run.id}` } });
  }
  // usability round 4: a base unit whose front is blocked by the leg on the next wall (blind corner) – testers got
  // "No remarks" for a corner door that could not open
  const placed = runs.filter(r => r.placed), pairs = new Set<string>();
  for (const lr of placed) for (const x of lr.units.filter(u => u.row === 'base' && u.unit.type !== 'filler')) {
    const w = lr.wall!;
    for (const other of placed) {
      if (other === lr || other.room?.id !== lr.room?.id) continue;
      for (const y of other.units.filter(u => u.row === 'base' && u.unit.type !== 'filler')) {
        const us = y.footprint.map(q => [dot(sub(q, w.a), w.dir), dot(sub(q, w.a), w.n)] as const);
        const uo = Math.min(Math.max(...us.map(q => q[0])), x.u1) - Math.max(Math.min(...us.map(q => q[0])), x.u0);
        const d0 = Math.min(...us.map(q => q[1])), d1 = Math.max(...us.map(q => q[1]));
        if (uo <= 50) continue;
        const key = [x.unit.id, y.unit.id].sort().join('|');
        if (d0 < x.depth - 2 && d1 > 2) {
          if (!pairs.has(key)) { pairs.add(key); findings.push({ code: 'units-overlap', severity: 'error', item: x.unit.id, message: {
            pl: `${nm(x, 'pl')} i ${nm(y, 'pl')} zachodzą na siebie w narożniku – przesuń jeden z ciągów`,
            en: `${nm(x, 'en')} and ${nm(y, 'en')} overlap in the corner – move one of the runs` } }); }
        } else if (d0 < x.depth + 300 && d1 > x.depth + 2 && !pairs.has(key) && !pairs.has(`${x.unit.id}>`)) {
          pairs.add(`${x.unit.id}>`);
          findings.push({ code: 'corner-blocked', severity: 'warning', item: x.unit.id, message: {
            pl: `${nm(x, 'pl')} stoi w narożniku za ${nm(y, 'pl')}: drzwi się nie otworzą – zostaw ją pustą (narożnik ślepy) albo przesuń ciąg`,
            en: `${nm(x, 'en')} sits in the corner behind ${nm(y, 'en')}: its door can't open – keep it as a blind corner or move the run` } });
        }
      }
    }
  }
  return { ctx, runs, findings, s };
}

const urnOf = (ctx: ComputeContext, id: string) => `${ctx.workspace}/${ctx.componentId}#${id}`;
const part = (parts: Parts) => readPart<KitchenPart>(parts, PART);
const DEPS = { parts: [PART], inputs: ['rooms', 'level', 'surfaces', 'levelDefs'] };

/** Front elevation of every run, viewed from the room: x = along the wall from its start corner, y down from the
 *  ceiling. Units over the clear height are drawn red. */
export function elevation(a: Analysis) {
  const d = new D2([{ id: 'wall', name: 'Ściana' }, { id: 'units', name: 'Szafki' }, { id: 'worktop', name: 'Blat' }, { id: 'dims', name: 'Wymiary' }, { id: 'labels', name: 'Opisy' }, { id: 'warn', name: 'Kolizje' }]);
  let y = 0;
  for (const lr of a.runs.filter(r => r.placed)) {
    const w = lr.wall!, H = lr.room!.clearHeight, B = y + H;
    const bad = new Set(a.findings.filter(f => f.severity === 'error').map(f => f.item));
    d.add('wall', 'polygon', [[0, y], [w.length, y], [w.length, B], [0, B]], { style: { stroke: '#6B7280', width_mm: 0.35 } });
    d.add('labels', 'text', [[0, y - 150]], { text: `${lr.run.id}: ${lr.room!.id}.${w.id}  ${w.corners[0]} → ${w.corners[1]}  (${Math.round(w.length)} mm, sufit ${Math.round(H)} mm)` });
    for (const o of lr.room!.openings.filter(o => o.wall === w.id)) d.add('wall', 'polygon', [[o.u0, B - o.head], [o.u1, B - o.head], [o.u1, B - o.sill], [o.u0, B - o.sill]], { style: { stroke: '#9CA3AF', width_mm: 0.25, dash: [3, 2] } });
    for (const x of lr.units.filter(solid)) {
      const red = bad.has(x.unit.id);
      d.add(red ? 'warn' : 'units', 'polygon', [[x.u0, B - x.z1], [x.u1, B - x.z1], [x.u1, B - x.z0], [x.u0, B - x.z0]], { style: { stroke: red ? '#9B1C1C' : '#111827', width_mm: red ? 0.7 : 0.35, ...(red ? { fill: '#FDEEEE' } : {}) } });
      if (x.row === 'base') d.add('units', 'line', [[x.u0, B], [x.u1, B]], { style: { stroke: '#111827', width_mm: 0.18 } });
      if (x.unit.type === 'sink' || x.unit.type === 'hob') d.add('units', 'line', [[x.u0 + 50, B - x.z1 - a.s.worktop / 2], [x.u1 - 50, B - x.z1 - a.s.worktop / 2]], { style: { stroke: '#6B7280', width_mm: 0.18, dash: [2, 1] } });
      d.add('labels', 'text', [[(x.u0 + x.u1) / 2 - 60, B - (x.z0 + x.z1) / 2]], { text: `${x.unit.id} ${Math.round(x.unit.width)}` });
    }
    for (const wt of lr.worktops) { const top = a.s.plinth + a.s.body; d.add('worktop', 'polygon', [[wt.u0, B - top - a.s.worktop], [wt.u1, B - top - a.s.worktop], [wt.u1, B - top], [wt.u0, B - top]], { style: { stroke: '#92400E', width_mm: 0.5, fill: '#F5E6C8' } }); }
    // dimension chains: base row widths, overall run, start offset, heights
    const base = lr.units.filter(x => x.row === 'base');
    if (lr.run.start > 0) d.add('dims', 'dimension', [[0, B + 250], [lr.run.start, B + 250]], { text: String(Math.round(lr.run.start)) });
    for (const x of base) d.add('dims', 'dimension', [[x.u0, B + 250], [x.u1, B + 250]], { text: String(Math.round(x.unit.width)) });
    if (base.length) d.add('dims', 'dimension', [[lr.run.start, B + 500], [lr.end, B + 500]], { text: String(Math.round(lr.end - lr.run.start)) });
    for (const x of lr.units.filter(x => x.row === 'upper')) d.add('dims', 'dimension', [[x.u0, y - 60], [x.u1, y - 60]], { text: String(Math.round(x.unit.width)) });
    const hx = w.length + 250, top = a.s.plinth + a.s.body + a.s.worktop;
    if (base.length) d.add('dims', 'dimension', [[hx, B], [hx, B - top]], { text: String(Math.round(top)) });
    if (lr.units.some(x => x.row === 'upper')) d.add('dims', 'dimension', [[hx + 250, B], [hx + 250, B - a.s.upperBottom]], { text: String(Math.round(a.s.upperBottom)) });
    const tallTop = Math.max(0, ...lr.units.map(x => x.z1));
    if (tallTop) d.add('dims', 'dimension', [[hx + 500, B], [hx + 500, B - tallTop]], { text: String(Math.round(tallTop)) });
    d.add('dims', 'dimension', [[hx + 750, B], [hx + 750, y]], { text: String(Math.round(H)) });
    y = B + 1400;
  }
  return d.payload('project');
}

export const outputs: Record<string, OutputDef> = {
  placements: {
    dependsOn: DEPS,
    compute(ctx, parts, inputs) {
      const a = analyze(part(parts), inputs);
      const placements = a.runs.filter(r => r.placed).flatMap(lr => [
        ...lr.units.filter(solid).map(x => {
          const c = onWall(lr.wall!, (x.u0 + x.u1) / 2, x.depth / 2);
          return { urn: urnOf(ctx, x.unit.id), product: `kitchen:${x.unit.type}-${Math.round(x.unit.width)}`, room: lr.room!.urn, transform: { x_mm: c[0], y_mm: c[1], z_mm: x.z0, rotDeg: r1(((Math.atan2(lr.wall!.n[1], lr.wall!.n[0]) * 180) / Math.PI - 90 + 360) % 360) }, ...(x.row === 'base' ? { clearance_mm: a.s.clearanceFront } : {}), status: 'project' as const,
            id: x.unit.id, label: x.unit.label ?? UNIT_LABEL[x.unit.type].en, category: 'kitchen', mount: x.row === 'upper' ? 'wall' : 'floor', size_mm: { w: x.unit.width, d: x.depth, h: r1(x.z1 - x.z0) }, footprint: x.footprint, host: { surface: lr.wall!.surface, u_mm: r1((x.u0 + x.u1) / 2), from: 'start', gap_mm: 0 } };
        }),
        ...lr.worktops.map((wt, i) => { const c = onWall(lr.wall!, (wt.u0 + wt.u1) / 2, 300); return { urn: urnOf(ctx, `${lr.run.id}.worktop${i + 1}`), product: 'kitchen:worktop', room: lr.room!.urn, transform: { x_mm: c[0], y_mm: c[1], z_mm: a.s.plinth + a.s.body, rotDeg: 0 }, status: 'project' as const, id: `${lr.run.id}.worktop${i + 1}`, label: 'Worktop', category: 'kitchen', mount: 'floor', size_mm: { w: r1(wt.u1 - wt.u0), d: 600, h: a.s.worktop }, footprint: wt.footprint }; }),
      ]);
      return { placements, status: 'project' };
    },
  },
  elevation: { dependsOn: DEPS, compute: (_ctx, parts, inputs) => elevation(analyze(part(parts), inputs)) },
  quantities: {
    dependsOn: DEPS,
    compute(ctx, parts, inputs) {
      const a = analyze(part(parts), inputs); const by = new Map<string, LUnit[]>();
      for (const x of a.runs.flatMap(r => r.units.filter(solid))) { const k = `${x.unit.type}-${Math.round(x.unit.width)}`; by.set(k, [...(by.get(k) ?? []), x]); }
      // usability round 4: the Shopping list showed 0.00 while the kitchen said "About 9 520 zł" – lines carry the same rate
      const rate = rateOf(a), pln = (v: number) => ({ unitPrice: { amount: Math.round(v), currency: 'PLN' as const, source: 'kitchen estimate' } });
      const lines: { id: string; item: string; unit: 'pcs' | 'm'; qty: number; scope: string[]; status: 'project'; derivation: string; unitPrice?: { amount: number; currency: 'PLN'; source: string } }[] = [...by.entries()].sort((p, q) => p[0].localeCompare(q[0])).map(([k, xs]) => ({ id: `kit.${k}`, item: `${UNIT_LABEL[xs[0].unit.type].en} ${Math.round(xs[0].unit.width)}`, unit: 'pcs' as 'pcs' | 'm', qty: xs.length, scope: xs.map(x => urnOf(ctx, x.unit.id)), status: 'project' as const, derivation: `${xs.length} pcs`, ...pln((xs[0].unit.width / 1000) * rate(xs[0].unit.type)) }));
      const wt = a.runs.flatMap(r => r.worktops.map(w => w.u1 - w.u0)); const plinth = a.runs.flatMap(r => r.units.filter(x => x.row === 'base')).reduce((s, x) => s + x.unit.width, 0);
      if (wt.length) lines.push({ id: 'kit.worktop', item: `Worktop ${a.s.worktop} mm`, unit: 'm' as const, ...pln(rate('worktop')), qty: r1(wt.reduce((s, v) => s + v, 0) / 1000), scope: a.runs.filter(r => r.worktops.length).map(r => urnOf(ctx, r.run.id)), status: 'project' as const, derivation: wt.map(v => `${Math.round(v)} mm`).join(' + ') });
      if (plinth && a.s.plinth) lines.push({ id: 'kit.plinth', item: `Plinth ${a.s.plinth} mm`, unit: 'm' as const, ...pln(rate('plinth')), qty: r1(plinth / 1000), scope: a.runs.filter(r => r.units.some(x => x.row === 'base')).map(r => urnOf(ctx, r.run.id)), status: 'project' as const, derivation: `total width of base units ${Math.round(plinth)} mm` });
      return { lines, status: 'project' };
    },
  },
  requests: {
    dependsOn: DEPS,
    compute(ctx, parts, inputs) {
      const a = analyze(part(parts), inputs); const points: Record<string, unknown>[] = [];
      for (const lr of a.runs.filter(r => r.placed)) for (const x of lr.units) for (const [i, s] of (UNIT_SERVICES[x.unit.type] ?? []).entries()) {
        const u = r1((x.u0 + x.u1) / 2 + s.dx);
        points.push({ urn: urnOf(ctx, `${x.unit.id}.req.${s.kind}${i}`), kind: s.kind, room: lr.room!.urn, surface: lr.wall!.surface, position: onWall(lr.wall!, u), height_mm: s.h, status: 'to_verify', request: true, for: urnOf(ctx, x.unit.id), label: s.label, u_mm: u, corner: lr.wall!.corners[0] });
      }
      return { points, status: points.length ? 'to_verify' : 'project' };
    },
  },
  checks: {
    dependsOn: DEPS,
    compute(_ctx, parts, inputs) {
      const a = analyze(part(parts), inputs);
      return {
        title: { pl: 'Kontrole kuchni', en: 'Kitchen checks' },
        columns: [{ id: 'code', label: { pl: 'Kod', en: 'Code' }, type: 'string' }, { id: 'severity', label: { pl: 'Waga', en: 'Severity' }, type: 'string' }, { id: 'item', label: { pl: 'Element', en: 'Item' }, type: 'string' }, { id: 'value_mm', label: { pl: 'Wartość', en: 'Value' }, type: 'number', unit: 'mm', digits: 0 }, { id: 'message_pl', label: { pl: 'Opis', en: 'Description (PL)' }, type: 'string' }, { id: 'message_en', label: { pl: 'Opis (EN)', en: 'Description' }, type: 'string' }],
        rows: a.findings.map((f, i) => ({ id: `${f.code}:${f.item}:${i}`, cells: { code: f.code, severity: f.severity, item: f.item, value_mm: f.value_mm ?? null, message_pl: f.message.pl, message_en: f.message.en } })),
        status: 'derived',
      };
    },
  },
  scene: {
    dependsOn: DEPS,
    compute(ctx, parts, inputs) {
      const a = analyze(part(parts), inputs); const m = (v: number) => Math.round(v) / 1000;
      const nodes = a.runs.filter(r => r.placed).flatMap(lr => [
        ...lr.units.filter(solid).map(x => ({ id: `kit-${x.unit.id}`, name: `${x.unit.id} ${UNIT_LABEL[x.unit.type].en}`, layer: 'furniture', geometry: { kind: 'extrusion' as const, outline: x.footprint.map(p => [m(p[0]), m(p[1])] as [number, number]), z0: m(lr.room!.elevation + x.z0), z1: m(lr.room!.elevation + x.z1) }, material: x.row === 'upper' ? 'kit-upper' : 'kit-base', pick: urnOf(ctx, x.unit.id), element: urnOf(ctx, x.unit.id), owner: ctx.componentId, level: lr.room!.level, kind: 'other' as const, status: 'project' as const })),
        ...lr.worktops.map((wt, i) => ({ id: `kit-${lr.run.id}-wt${i + 1}`, name: 'Worktop', layer: 'furniture', geometry: { kind: 'extrusion' as const, outline: wt.footprint.map(p => [m(p[0]), m(p[1])] as [number, number]), z0: m(lr.room!.elevation + a.s.plinth + a.s.body), z1: m(lr.room!.elevation + a.s.plinth + a.s.body + a.s.worktop) }, material: 'kit-worktop', pick: urnOf(ctx, lr.run.id), owner: ctx.componentId, level: lr.room!.level, kind: 'other' as const })),
      ]);
      return { units: 'm', nodes, materials: [{ id: 'kit-base', color: '#E7E5E4' }, { id: 'kit-upper', color: '#F5F5F4' }, { id: 'kit-worktop', color: '#A8A29E' }], status: 'project' };
    },
  },
};

const PRACTICE = { kind: 'practice' as const, label: 'Good practice, not a regulation' };
/** Check pane wording per finding code: explanation line and basis (none = the drawing itself is inconsistent → To fix). */
const RULES: Record<string, { why: string; basis?: { kind: 'practice'; label: string } }> = {
  'run-too-long': { why: 'Shorten the run or move its start – the cabinets do not fit on the wall.' },
  'D-CEILING': { why: 'Lower the unit or check the clear height of the room.' },
  opening: { why: 'Move the unit away from the opening or change its width.' },
  'opening-window': { why: 'A wall unit or a tall unit in front of a window takes daylight – move it if you can.', basis: PRACTICE },
  clearance: { why: 'Keep about 1200 mm free in front of a kitchen run so two people can pass and doors open fully.', basis: { kind: 'practice', label: 'Good practice (free space in front of a kitchen run), not a regulation' } },
};

export const checks: CheckDef[] = [{
  id: 'kitchen.findings',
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
