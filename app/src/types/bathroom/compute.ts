// Bathroom façade – read-only views over the member components' outputs (it owns no data): a checklist table and
// a combined room plan (Drawing2D) with fixtures, outlets, light points and open requests.
import type { CheckDef, ComputeContext, OutputDef, Parts, Problem, ResolvedInputs } from '../../sdk';
import { problemFix, readPart } from '../../sdk';
import { D2, type Pt, type RoomContext, type RoomGeo, add, convexOverlap, doorSwing, dot, lastSeg, mul, polygonInside, polygonsTouch, r1, readRooms, rectPoly, rot, roomById, wallOf } from './kit';
import { pushInside, wallPenetration } from '../../kernel/interiors/fit';
import { roomForPurpose } from './rooms';
import { type BathroomPart, type FinishLayoutLoose, type FinishLoose, PART, activeFinishes, type PlacementLoose, type PointLoose } from './model';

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
const roomName = (r: View['room']) => (r ? [r.number ? String(r.number) : '', r.name].filter(Boolean).join(' ') || r.id : '');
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
      const d = new D2([{ id: 'rooms', name: 'Pomieszczenie' }, { id: 'furniture', name: 'Wyposażenie' }, { id: 'points', name: 'Punkty' }, { id: 'requests', name: 'Zapotrzebowanie' }]);
      d.rooms({ ...v.ctx, rooms: v.room ? [v.room] : [] });
      for (const p of v.placements) if (p.footprint) d.add('furniture', 'polygon', p.footprint, { style: { stroke: '#0F766E', width_mm: 0.35 }, pick: p.urn });
      for (const p of v.points) { d.add('points', 'circle', [p.position, [p.position[0] + 60, p.position[1]]], { style: { stroke: p.kind === 'water_hot' ? '#B91C1C' : p.kind === 'water_cold' ? '#1D4ED8' : '#111827', width_mm: 0.3 }, pick: p.urn }); d.add('points', 'text', [[p.position[0] + 80, p.position[1] - 80]], { text: `${lastSeg(p.urn)} h${Math.round(p.height_mm)}` }); }
      for (const r of v.openRequests) { d.add('requests', 'circle', [r.position, [r.position[0] + 100, r.position[1]]], { style: { stroke: '#6D28D9', width_mm: 0.25, dash: [2, 1.5] } }); d.add('requests', 'text', [r.position], { text: '?' }); }
      return d.payload('derived');
    },
  },
};

// ───────── checks (ux-v2 S6a): clearances in front of the fixtures and fixtures reaching into a wall ─────────
// Good practice, not a regulation (WT 2002/2026 set no free space in front of fixtures of a single-family house):
// the free space comes from the fixture's catalogue entry (WC 600 mm, basin / bath / shower 700 mm, washer 900 mm).
export interface BathFinding { code: 'clearance-wall' | 'clearance-blocked' | 'clearance-door' | 'in-wall'; item: string; urn: string; other?: string; title: string; why: string; fix?: { label: string; component: string; type: string; payload: Record<string, unknown> } }
const PRACTICE = { kind: 'practice' as const, label: 'Good practice (free space in front of a fixture), not a regulation' };
const nameOfP = (p: PlacementLoose) => `${p.label ?? 'Fixture'} ${lastSeg(p.urn)}`;

/** The free-space zone in front of a placed fixture (plan), when it needs one. */
export function zoneOf(p: PlacementLoose): Pt[] | undefined {
  const c = (p as PlacementLoose & { clearance_mm?: number }).clearance_mm;
  if (!c || !p.size_mm) return undefined;
  const front = rot([0, 1], p.transform.rotDeg), at: Pt = [p.transform.x_mm, p.transform.y_mm];
  return rectPoly(add(at, mul(front, p.size_mm.d / 2 + c / 2)), p.size_mm.w, c, p.transform.rotDeg);
}

export function bathroomFindings(v: View): BathFinding[] {
  const room = v.room; if (!room) return [];
  const out: BathFinding[] = [];
  for (const p of v.placements) {
    if (!p.footprint) continue;
    const comp = p.urn.split('#')[0].split('/').pop() ?? '', id = lastSeg(p.urn), c = (p as PlacementLoose & { clearance_mm?: number }).clearance_mm ?? 0;
    if (!polygonInside(p.footprint, room.polygon, 2)) {
      const depth = wallPenetration(room, p.footprint), t = pushInside(room, p.footprint);
      let fix: BathFinding['fix'];
      if (t && p.host) {
        const w = wallOf(room, lastSeg(p.host.surface).split('.').pop());
        if (w) fix = { label: 'Move inside', component: comp, type: 'furnishing.setOffset', payload: { id, u: r1(Math.max(0, p.host.u_mm + dot(t, w.dir) * (p.host.from === 'end' ? -1 : 1))) } };
      } else if (t) fix = { label: 'Move inside', component: comp, type: 'furnishing.move', payload: { id, at: [r1(p.transform.x_mm + t[0]), r1(p.transform.y_mm + t[1])], rot: p.transform.rotDeg } };
      out.push({ code: 'in-wall', item: id, urn: p.urn, title: `${nameOfP(p)} reaches ${Math.round(depth)} mm into a wall`, why: 'Fixtures stand inside the room, against the finished wall face.', ...(fix ? { fix } : {}) });
    }
    const zone = zoneOf(p); if (!zone) continue;
    if (!polygonInside(zone, room.polygon, 2)) out.push({ code: 'clearance-wall', item: id, urn: p.urn, title: `Free space in front of ${nameOfP(p)} is cut by a wall`, why: `Keep ${Math.round(c)} mm free in front of it – turn it to face the room or move it.` });
    for (const q of v.placements) {
      if (q === p || !q.footprint || q.urn === p.urn) continue;
      if (convexOverlap(zone, q.footprint) > 0) out.push({ code: 'clearance-blocked', item: id, urn: p.urn, other: lastSeg(q.urn), title: `Free space in front of ${nameOfP(p)} is blocked by ${nameOfP(q)}`, why: `Keep ${Math.round(c)} mm free in front of it.` });
    }
    for (const o of room.openings) {
      const sw = doorSwing(room, o);
      if (sw && polygonsTouch(sw, zone)) out.push({ code: 'clearance-door', item: id, urn: p.urn, other: o.id, title: `Free space in front of ${nameOfP(p)} overlaps the swing of door ${o.label}`, why: 'The door opens into the space you need in front of the fixture – consider an outward or sliding door.' });
    }
  }
  return out;
}

export const checks: CheckDef[] = [{
  id: 'bathroom.clearances',
  run(ctx, parts, outs): Problem[] {
    const t = outs.checks as { rows?: { cells: Record<string, string | null> }[] } | undefined;
    void parts;
    return (t?.rows ?? []).map(r => {
      const f = JSON.parse(String(r.cells.data)) as BathFinding;
      return {
        id: `${f.code}/${f.item}${f.other ? '/' + f.other : ''}`, severity: 'warning' as const, component: ctx.componentId, urn: f.urn,
        message: f.title, text: { en: `${f.title}\n${f.why}` }, basis: f.code === 'in-wall' ? { kind: 'practice' as const, label: 'Good practice, not a regulation' } : PRACTICE,
        ...(f.fix ? { fix: problemFix(f.fix.label, ctx.workspace, f.fix.component, f.fix.type, f.fix.payload as never) } : {}),
      };
    });
  },
}];
