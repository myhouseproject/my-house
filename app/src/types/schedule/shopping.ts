// Shopping list (Interior 4): everything chosen for the house – furniture, built-ins, lights, finish materials – from
// the Quantities of the interior parts, one row per item and room, with the shop, a link, the quantity, the price and
// the cost. Rooms come from the placed items (PlacementSet) and the points (ServicePointSet) the lines name in their
// scope; a line in metres or square metres spread over several rooms stays one row ("several rooms").
// Quantities are amounts to buy (waste is already in them), so `waste` is not applied again. One product often has
// several lines (tile area, pieces, packs): only the line in the unit of the product's newest price is costed.
import type { ReadingStatus } from '../../sdk';
import { productLabel } from '../../sdk';
import type { ProductIn, Row } from './virtual';
import { vt } from './strings';

export interface QuantitiesIn { lines: { id: string; item: string; product?: string; unit: string; qty: number; waste?: number; scope: string[]; status: ReadingStatus; derivation: string }[] }
export interface ShopProduct extends ProductIn { supplier?: string; source?: { url?: string } }
interface Located { urn: string; room: string }

const r2 = (v: number) => Math.round(v * 100) / 100;
const short = (urn: string) => urn.split('#').pop() ?? urn;
export const SEVERAL = vt('v.several'), HOUSE = vt('v.house');

const newest = (p: ShopProduct | undefined, unit?: string) =>
  (p?.prices ?? []).filter(x => unit === undefined || x.unit === unit).sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')))[0];

/** Owner of a row for 'Edit at source': the part that owns the first scope element ('<ws>/<component>#<id>'), else the input's source. */
const ownerOf = (scope: string[]) => scope[0]?.match(/^[^/#]+\/([^/#]+)#/)?.[1];
function sourceFor(scope: string[], fallback?: string): { component: string; element: string } | undefined {
  const m = scope[0]?.match(/^[^/#]+\/([^/#]+)#/);
  return m ? { component: m[1], element: scope[0] } : fallback ? { component: fallback, element: scope[0] ?? '' } : undefined;
}

/** `sources[i]` is the component behind `quantities[i]` (for rows whose lines name no element). */
/** `rooms`: URNs of the rooms in the connected room table – a line on a room's surface ('…#R01.S2') belongs to that
 *  room, and in a one-room workspace every line does (round 8: the bathroom's tiles and fixtures said "whole house"). */
/** `excluded`: lines left out of the cost estimate ('<component>#<line id>', Budget@1.2) – left out here too (#873). */
export function shoppingRows(quantities: QuantitiesIn[], located: Located[], products: ShopProduct[], sources: (string | undefined)[] = [], rooms: string[] = [], excluded: ReadonlySet<string> = new Set()): Row[] {
  // rooms: full URN where we know one (a short 'R01' from a point is mapped to the one full URN ending in '#R01')
  const fullRooms = new Map<string, string[]>();
  for (const l of located) if (l.room.includes('#')) { const k = short(l.room), v = fullRooms.get(k) ?? []; if (!v.includes(l.room)) fullRooms.set(k, [...v, l.room]); }
  const norm = (room: string) => (room && !room.includes('#') && fullRooms.get(room)?.length === 1 ? fullRooms.get(room)![0] : room);
  const placed = new Map(located.map(l => [l.urn, norm(l.room)]));
  // a line on a whole run (worktop, plinth: '…#C1') is in the room of the placed parts of that run ('…#C1.worktop1')
  const within = (u: string) => { const rs = new Set([...placed].filter(([k]) => k.startsWith(`${u}.`)).map(([, r]) => r)); return rs.size === 1 ? [...rs][0] : undefined; };
  const roomOf = { get: (u: string) => placed.get(u) ?? within(u) ?? rooms.find(r => { const b = u.includes('#') ? r : short(r); return u === b || u.startsWith(`${b}.`); }) ?? (rooms.length === 1 ? rooms[0] : undefined) };
  const find = (id?: string) => (id ? products.find(p => p.urn === id || p.id === id || p.urn.endsWith(`#${id}`) || p.urn.endsWith(`/${id}`)) : undefined);
  const rows: Row[] = [];
  const excludedIds = new Set([...excluded].map(k => k.slice(k.indexOf('#') + 1)));
  quantities.forEach((q, qi) => {
    const left = (l: { id: string; scope: string[] }) => {
      if (ownerOf(l.scope)) return excluded.has(`${ownerOf(l.scope)}#${l.id}`);
      // no owner in the scope (free surfaces 'free:…'): the estimate keyed it by its own connector, unseen here (#953)
      return excludedIds.has(l.id) || (sources[qi] !== undefined && excluded.has(`${sources[qi]}#${l.id}`));
    };
    const lines = (q.lines ?? []).filter(l => l.qty > 0 && !left(l));
    // per product: the unit that gets costed – the newest price among the units this input has lines in
    const costUnit = new Map<string, string | undefined>();
    for (const l of lines) if (l.product && !costUnit.has(l.product)) {
      const units = new Set(lines.filter(x => x.product === l.product).map(x => x.unit)), prod = find(l.product);
      costUnit.set(l.product, (prod?.prices ?? []).filter(x => units.has(x.unit)).sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')))[0]?.unit);
    }
    for (const line of lines) {
      const prod = find(line.product);
      const price = (line.product && costUnit.get(line.product) === line.unit ? newest(prod, line.unit)?.amount : undefined)
        ?? (line as { unitPrice?: { amount: number } }).unitPrice?.amount;   // producer estimate (kitchen rates)
      const base = {
        item: line.item, product: line.product ? (prod?.name ?? productLabel(line.product)) : '', supplier: prod?.supplier ?? '', link: prod?.source?.url ?? '',
        unit: line.unit === 'm2' ? 'm²' : line.unit, price: price ?? null, status: line.status, _source: sourceFor(line.scope, sources[qi]),
      };
      const rooms = new Map<string, number>();
      for (const s of line.scope) { const r = roomOf.get(s) ?? ''; rooms.set(r, (rooms.get(r) ?? 0) + 1); }
      // pieces with one piece per scope element are split by room; anything else over several rooms stays one row
      const split = line.unit === 'pcs' && rooms.size > 1 && line.qty === line.scope.length;
      const known = [...rooms.keys()].filter(Boolean);
      // #858: elements whose room is not known (a run with nothing placed) do not make a line "several rooms"
      const parts: [string, number][] = split ? [...rooms.entries()] : [[known.length === 1 ? known[0] : known.length ? SEVERAL : '', line.qty]];
      for (const [room, n] of parts) {
        const qty = r2(n);
        rows.push({ urn: `q${qi}:${line.id}@${room || 'house'}`, room: room || HOUSE, ...base, qty, cost: price !== undefined ? r2(qty * price) : null });
      }
    }
  });
  return rows;
}
