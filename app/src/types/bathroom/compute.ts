// Bathroom façade – read-only views over the member components' outputs (it owns no data): a checklist table and
// a combined room plan (Drawing2D) with fixtures, outlets, light points and open requests.
import type { CheckDef, ComputeContext, OutputDef, Parts, Problem, ResolvedInputs } from '../../sdk';
import { readPart } from '../../sdk';
import { D2, type Pt, type RoomContext, type RoomGeo, add, convexOverlap, doorSwing, dot, lastSeg, mul, r1, readRooms, rectPoly, rot, roomById } from './kit';
import { roomForPurpose } from './rooms';
import { type BathroomPart, type FinishLayoutLoose, type FinishLoose, PART, activeFinishes, type PlacementLoose, type PointLoose } from './model';
import { roomCode } from '../../sdk/roomCode';

export interface View { ctx: RoomContext; room?: RoomGeo; /** room picked by name (or the only one) – not chosen by the user */ guessed?: boolean; placements: PlacementLoose[]; points: PointLoose[]; requests: PointLoose[]; openRequests: PointLoose[]; layout?: FinishLayoutLoose; /** finished surfaces of the active option in this room */ finishes: FinishLoose[] }

const list = <T>(inputs: ResolvedInputs | undefined, port: string, key: string): T[] => (inputs?.[port] ?? []).flatMap(x => ((x.payload as Record<string, T[]> | undefined)?.[key] ?? []));

export function view(part: BathroomPart, inputs: ResolvedInputs | undefined): View {
  const ctx = readRooms(inputs);
  // the chosen room; else the only room / the one named łazienka, WC…; never silently the first room of the set
  const chosen = part.room ? roomById(ctx, part.room) : undefined;
  const room = chosen ?? (part.room ? undefined : roomForPurpose(ctx.rooms, 'bathroom'));
  const guessed = !!room && !chosen;
  const inRoom = (u: string) => !room || lastSeg(u) === room.id || u === room.urn;
  const placements = list<PlacementLoose>(inputs, 'placements', 'placements').filter(p => inRoom(p.room));
  const all = list<PointLoose>(inputs, 'points', 'points').filter(p => inRoom(p.room));
  const reqs = [...list<PointLoose>(inputs, 'requests', 'points'), ...all.filter(p => p.request)].filter(p => inRoom(p.room));
  const points = all.filter(p => !p.request);
  const resolved = new Set(points.map(p => p.resolves).filter(Boolean));
  const requests = [...new Map(reqs.map(r => [r.urn, r])).values()];
  const layout = (inputs?.layout ?? [])[0]?.payload as FinishLayoutLoose | undefined;
  const finishes = activeFinishes(layout).filter(f => !room || !f.room || inRoom(f.room) || lastSeg(f.surface).split('.')[0] === room.id);
  return { finishes, ctx, ...(room ? { room } : {}), ...(guessed ? { guessed } : {}), placements, points, requests, openRequests: requests.filter(r => !resolved.has(r.urn)), ...(layout ? { layout } : {}) };
}

/** Number and name of the room as a person reads it (the id only when it has neither). */
const roomName = (r: View['room']) => (r ? [roomCode(r) ?? (r.number ? String(r.number) : ''), r.name].filter(Boolean).join(' · ') || r.id : '');
const part = (parts: Parts) => readPart<BathroomPart>(parts, PART);
const DEPS = { parts: [PART], inputs: ['rooms', 'level', 'surfaces', 'placements', 'points', 'requests', 'layout'] };

export const outputs: Record<string, OutputDef> = {
  summary: {
    dependsOn: DEPS,
    compute(_ctx: ComputeContext, parts, inputs) {
      const v = view(part(parts), inputs);
      const cnt = (k: string[]) => v.points.filter(p => k.includes(p.kind)).length;
      const rows = [
        { id: 'fixtures', what: { pl: 'Wyposażenie i armatura', en: 'Fixtures' }, n: v.placements.length },
        { id: 'water', what: { pl: 'Wyjścia wody (ZW/CWU)', en: 'Water outlets' }, n: cnt(['water_cold', 'water_hot']) },
        { id: 'waste', what: { pl: 'Odpływy', en: 'Drains' }, n: cnt(['waste']) },
        { id: 'electric', what: { pl: 'Punkty elektryczne', en: 'Electrical points' }, n: cnt(['socket', 'switch', 'light', 'data']) },
        { id: 'requests', what: { pl: 'Otwarte zapotrzebowania', en: 'Open requests' }, n: v.openRequests.length },
        { id: 'finishes', what: { pl: 'Powierzchnie z okładziną', en: 'Surfaces with finish' }, n: v.finishes.length },
      ];
      return {
        title: { pl: `Łazienka ${roomName(v.room)} – stan`.replace('  ', ' '), en: `Bathroom ${roomName(v.room)} – status`.replace('  ', ' ') },
        columns: [{ id: 'item', label: { pl: 'Pozycja', en: 'Item' }, type: 'string' }, { id: 'item_en', label: { pl: 'Pozycja (EN)', en: 'Item (EN)' }, type: 'string' }, { id: 'count', label: { pl: 'Liczba', en: 'Count' }, type: 'number', digits: 0 }],
        rows: rows.map(r => ({ id: r.id, cells: { item: r.what.pl, item_en: r.what.en, count: r.n } })),
        status: 'derived',
      };
    },
  },
  checks: {
    dependsOn: DEPS,
    compute(_ctx, parts, inputs) {
      const f = bathroomFindings(view(part(parts), inputs));
      return {
        title: { pl: 'Kontrole łazienki', en: 'Bathroom checks' },
        columns: [{ id: 'code', label: { pl: 'Kod', en: 'Code' }, type: 'string' }, { id: 'item', label: { pl: 'Element', en: 'Element' }, type: 'string' }, { id: 'text', label: { pl: 'Opis', en: 'Description' }, type: 'string' }, { id: 'data', label: { pl: 'Dane', en: 'Data' }, type: 'string' }],
        rows: f.map((x, i) => ({ id: `${x.code}:${x.item}:${i}`, cells: { code: x.code, item: x.item, text: x.title, data: JSON.stringify(x) } })),
        status: 'derived',
      };
    },
  },
  view: {
    dependsOn: DEPS,
    compute(_ctx, parts, inputs) {
      const v = view(part(parts), inputs);
      const d = new D2([{ id: 'rooms', name: 'Room' }, { id: 'furniture', name: 'Fixtures' }, { id: 'points', name: 'Service points' }, { id: 'requests', name: 'Requests' }]);
      d.rooms({ ...v.ctx, rooms: v.room ? [v.room] : [] });
      // fixtures are drawn on print too (acceptance-5 D): their footprint, else the box from position, size and turn
      for (const p of v.placements) {
        const fp = p.footprint ?? (p.size_mm ? rectPoly([p.transform.x_mm, p.transform.y_mm], p.size_mm.w, p.size_mm.d, p.transform.rotDeg) : undefined);
        if (!fp) continue;
        d.add('furniture', 'polygon', fp, { style: { stroke: '#0F766E', width_mm: 0.35 }, pick: p.urn });
        if (p.label) d.add('furniture', 'text', [[p.transform.x_mm, p.transform.y_mm]], { text: p.label });
      }
      for (const p of v.points) { d.add('points', 'circle', [p.position, [p.position[0] + 60, p.position[1]]], { style: { stroke: p.kind === 'water_hot' ? '#B91C1C' : p.kind === 'water_cold' ? '#1D4ED8' : '#111827', width_mm: 0.3 }, pick: p.urn }); d.add('points', 'text', [[p.position[0] + 80, p.position[1] - 80]], { text: `${serviceTag(p)} h${Math.round(p.height_mm)}` }); }
      if (v.points.length && v.room) { const xs = v.room.polygon.map(q => q[0]), ys = v.room.polygon.map(q => q[1]); d.add('points', 'text', [[Math.min(...xs), Math.max(...ys) + 350]], { text: SERVICE_LEGEND }); }
      for (const r of v.openRequests) { d.add('requests', 'circle', [r.position, [r.position[0] + 100, r.position[1]]], { style: { stroke: '#6D28D9', width_mm: 0.25, dash: [2, 1.5] } }); d.add('requests', 'text', [r.position], { text: '?' }); }
      return d.payload('derived');
    },
  },
};

/** English service-point tags on drawings (acceptance-5 language): CW cold water, HW hot water, W waste, G gas… + number. */
const SERVICE_ABBR: Record<string, string> = { water_cold: 'CW', water_hot: 'HW', waste: 'W', gas: 'G', socket: 'S', switch: 'SW', light: 'L', data: 'D', heating: 'H', other: 'P' };
export const serviceTag = (p: { urn: string; kind: string }) => `${SERVICE_ABBR[p.kind] ?? 'P'}${lastSeg(p.urn).match(/(\d+)$/)?.[1] ?? ''}`;
export const SERVICE_LEGEND = 'CW cold water · HW hot water · W waste · G gas';

// ───────── checks (ux-v2 S6a): what only the bathroom sees ─────────
// The furniture part already reports a fixture reaching into a wall ("outside") and a blocked / cut free space in
// front of it ("clearance") – the bathroom does not repeat them. It adds what needs the bathroom's view of its set:
//   wc-side         the WC axis closer than 400 mm to a side wall or to a fixture beside it (good practice);
//   clearance-door  the free space in front of a fixture overlaps the swing of a door (info – To consider).
// Good practice, not a regulation (WT 2002/2026 set neither for a single-family house).
export interface BathFinding { code: 'wc-side' | 'clearance-door'; severity: 'warning' | 'info'; item: string; urn: string; other?: string; title: string; why: string; value_mm?: number }
const PRACTICE = { kind: 'practice' as const, label: 'Good practice (space at a fixture), not a regulation' };
export const WC_SIDE_MM = 400;
const nameOfP = (p: PlacementLoose) => `${p.label ?? 'Fixture'} ${lastSeg(p.urn)}`;
const isWc = (p: PlacementLoose) => /(^|[:\s-])wc($|[\s-])/i.test(p.product) || /\bwc\b/i.test(p.label ?? '');
const z0 = (p: PlacementLoose) => p.transform.z_mm, z1 = (p: PlacementLoose) => p.transform.z_mm + (p.size_mm?.h ?? 0);

/** The free-space zone in front of a placed fixture (plan), when it needs one. */
export function zoneOf(p: PlacementLoose): Pt[] | undefined {
  const c = p.clearance_mm;
  if (!c || !p.size_mm) return undefined;
  const front = rot([0, 1], p.transform.rotDeg), at: Pt = [p.transform.x_mm, p.transform.y_mm];
  return rectPoly(add(at, mul(front, p.size_mm.d / 2 + c / 2)), p.size_mm.w, c, p.transform.rotDeg);
}

/** Distance from `o` along unit `dir` to the room outline (ray cast), Infinity when it misses. */
function rayToOutline(o: Pt, dir: Pt, poly: Pt[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], e: Pt = [b[0] - a[0], b[1] - a[1]];
    const den = dir[0] * e[1] - dir[1] * e[0]; if (Math.abs(den) < 1e-9) continue;
    const t = ((a[0] - o[0]) * e[1] - (a[1] - o[1]) * e[0]) / den, u = ((a[0] - o[0]) * dir[1] - (a[1] - o[1]) * dir[0]) / den;
    if (t > 0.5 && u >= -1e-6 && u <= 1 + 1e-6) best = Math.min(best, t);
  }
  return best;
}

export function bathroomFindings(v: View): BathFinding[] {
  const room = v.room; if (!room) return [];
  const out: BathFinding[] = [];
  for (const p of v.placements) {
    if (!p.footprint || !p.size_mm) continue;
    const id = lastSeg(p.urn), at: Pt = [p.transform.x_mm, p.transform.y_mm];
    if (isWc(p)) {
      const side = rot([1, 0], p.transform.rotDeg), front = rot([0, 1], p.transform.rotDeg), hd = p.size_mm.d / 2;
      let gap = Math.min(rayToOutline(at, side, room.polygon), rayToOutline(at, [-side[0], -side[1]], room.polygon)), by = 'a side wall';
      for (const q of v.placements) {
        if (q.urn === p.urn || !q.footprint || !(z0(q) < Math.max(z1(p), 1200))) continue;
        const f = q.footprint.map(x => dot([x[0] - at[0], x[1] - at[1]], front)), sd = q.footprint.map(x => dot([x[0] - at[0], x[1] - at[1]], side));
        if (Math.min(...f) >= hd - 0.5 || Math.max(...f) <= -hd + 0.5) continue;      // not beside it (front / back)
        const lo = Math.min(...sd), hi = Math.max(...sd);
        const g = lo > 0 ? lo : hi < 0 ? -hi : 0;
        if (g < gap) { gap = g; by = nameOfP(q); }
      }
      if (gap < WC_SIDE_MM - 0.5) out.push({ code: 'wc-side', severity: 'warning', item: id, urn: p.urn, ...(by !== 'a side wall' ? { other: lastSeg(v.placements.find(q => nameOfP(q) === by)!.urn) } : {}), value_mm: r1(gap),
        title: `Too little space beside ${nameOfP(p)}: ${Math.round(gap)} mm to ${by}`, why: `Keep the WC axis at least ${WC_SIDE_MM} mm from a side wall or the fixture next to it.` });
    }
    const zone = zoneOf(p); if (!zone) continue;
    for (const o of room.openings) {
      const sw = doorSwing(room, o);
      if (sw && convexOverlap(sw, zone) > 0.5) out.push({ code: 'clearance-door', severity: 'info', item: id, urn: p.urn, other: o.id, title: `Free space in front of ${nameOfP(p)} overlaps the swing of door ${o.label}`, why: 'The door opens into the space you need in front of the fixture – consider an outward or sliding door.' });
    }
  }
  return out;
}

export const checks: CheckDef[] = [{
  id: 'bathroom.clearances',
  run(ctx, _parts, outs): Problem[] {
    const t = outs.checks as { rows?: { cells: Record<string, string | null> }[] } | undefined;
    return (t?.rows ?? []).map(r => {
      const f = JSON.parse(String(r.cells.data)) as BathFinding;
      return { id: `${f.code}/${f.item}${f.other ? '/' + f.other : ''}`, severity: f.severity, component: ctx.componentId, urn: f.urn, message: f.title, text: { en: `${f.title}\n${f.why}` }, basis: PRACTICE } as Problem;
    }).concat(openRequestsProblem(ctx.componentId, outs.summary));
  },
}];

/** Acceptance-5 minor 10: open requests (points other parts need in this room) are a remark in Check too, so Check
 *  and the status bar ("N open requests") say the same thing. */
export function openRequestsProblem(component: string, summary: unknown): Problem[] {
  const n = Number((summary as { rows?: { id: string; cells: Record<string, unknown> }[] } | undefined)?.rows?.find(r => r.id === 'requests')?.cells.count) || 0;
  if (!n) return [];
  const title = n === 1 ? '1 open request' : `${n} open requests`;
  return [{ id: 'bathroom.requests', severity: 'info', component, message: title,
    text: { en: `${title}\nOther parts need a point in this room (a water outlet, a drain, a light…). Each "?" on the drawing is one: select it, or pick it in the List, to place the point.` },
    basis: { kind: 'practice', label: 'Coordination between the parts of the project, not a regulation' } }];
}
