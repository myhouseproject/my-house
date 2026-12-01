// Bathroom façade – read-only views over the member components' outputs (it owns no data): a checklist table and
// a combined room plan (Drawing2D) with fixtures, outlets, light points and open requests.
import type { ComputeContext, OutputDef, Parts, ResolvedInputs } from '../../sdk';
import { readPart } from '../../sdk';
import { D2, type RoomContext, type RoomGeo, lastSeg, readRooms, roomById } from './kit';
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
