// "Furnish this room" (Interior 5): one proposal of a standard set of furniture for a room's function, placed on the
// free walls – away from doors, door swings and windows (for tall items), not over other items, with each item's
// free space in front kept inside the room. One proposal only; the person moves things after. Pure: the editor
// turns the result into furnishing.place commands (one undo step). Editor-only module (not in the boot chunk).
import { type Analysis, type Resolved, resolveItem } from './compute';
import { type Pt, type RoomGeo, type WallGeo, convexOverlap, doorSwing, openingZone, pointInPolygon, polygonInside, rectPoly } from './kit';
import type { CatalogItem, Item } from './model';
import type { PlacePayload } from './commands';
import type { InteriorStyle } from '../../kernel/interiors/styles';

export const FUNCTIONS = ['bedroom', 'living', 'dining', 'office', 'kids', 'hall'] as const;
export type RoomFunction = (typeof FUNCTIONS)[number];
export const FUNCTION_LABEL: Record<RoomFunction, string> = { bedroom: 'Bedroom', living: 'Living room', dining: 'Dining room', office: 'Office', kids: "Kids' room", hall: 'Hall' };

const NAME_RULES: [RoomFunction, RegExp][] = [
  ['kids', /dziec|dzieci|kid|child|nursery/i],
  ['bedroom', /sypial|bedroom|pok[oó]j\s*(go[sś]cinny|rodzic)|guest/i],
  ['office', /gabinet|biur|office|study|pracowni/i],
  ['dining', /jadal|dining/i],
  ['living', /salon|dzienny|living|lounge/i],
  ['hall', /hol|korytarz|przedpok|wiatro|hall|entrance|corridor/i],
];
/** The room's function from its name ('Sypialnia', 'Salon z aneksem'…); undefined when the name says nothing. */
export const guessFunction = (name: string): RoomFunction | undefined => NAME_RULES.find(([, re]) => re.test(name))?.[0];

/** centre: symmetric pieces (double bed, sofa, TV) sit in the middle of the wall; the rest go into a corner first. */
type Want = { key: string; wall?: 'longest' | 'opposite' | 'other'; centre?: true; beside?: string; free?: true };
/** The standard set per function, in placing order (the first items get the best walls). */
const SETS: Record<RoomFunction, Want[]> = {
  bedroom: [{ key: 'generic:bed-160', wall: 'longest', centre: true }, { key: 'generic:bedside', beside: 'generic:bed-160' }, { key: 'generic:wardrobe', wall: 'other' }],
  living: [{ key: 'generic:sofa', wall: 'longest', centre: true }, { key: 'generic:tv', wall: 'opposite', centre: true }],
  dining: [{ key: 'generic:table', free: true }],
  office: [{ key: 'generic:desk', wall: 'longest' }, { key: 'generic:builtin-bookcase', wall: 'other' }],
  kids: [{ key: 'generic:bed-90', wall: 'longest' }, { key: 'generic:desk', wall: 'other' }, { key: 'generic:wardrobe', wall: 'other' }],
  hall: [{ key: 'generic:builtin-hall', wall: 'longest' }],
};

export interface FurnishResult { places: PlacePayload[]; skipped: string[]; openingsUnknown: boolean }
const MARGIN = 50;                                     // kept from corners' neighbours and door jambs (mm)

/** One proposal for `room`. `ids` makes new item ids (the editor passes nextId over the part's items + earlier ones). */
/** `style` (feature 3): built-ins get the style's fronts and carcass materials. */
export function furnishRoom(a: Analysis, room: RoomGeo, fn: RoomFunction, ids: () => string, doorZone = 200, style?: InteriorStyle): FurnishResult {
  const places: PlacePayload[] = [], skipped: string[] = [];
  // obstacles: the room's existing items (footprints), door swings; planned items join as they are placed
  const here = a.resolved.filter(r => r.placed && r.room?.id === room.id);
  const taken: Pt[][] = here.map(r => r.footprint);
  const zones: Pt[][] = here.flatMap(r => (r.zone ? [r.zone] : []));            // free space in front of other items
  // door swings, and the approach to every door and passage (on any wall, whichever way the door opens)
  const swings = room.openings.map(o => doorSwing(room, o)).filter((s): s is Pt[] => !!s);
  const approach = room.openings.filter(o => o.kind === 'door' || o.kind === 'passage').map(o => openingZone(room, o, Math.max(doorZone, 600))).filter((z): z is Pt[] => !!z);
  const planned = new Map<string, Resolved>();
  const usedWalls: WallGeo[] = [];

  const fits = (r: Resolved) => {
    if (!polygonInside(r.footprint, room.polygon, 2)) return false;
    if ([...taken, ...zones, ...swings, ...approach].some(t => convexOverlap(t, r.footprint) > 0)) return false;
    if (r.zone && ([...taken, ...approach].some(t => convexOverlap(t, r.zone!) > 0) || !r.zone.every(p => pointInPolygon(p, room.polygon) || polygonInside([p], room.polygon, 2)))) return false;
    // openings on the host wall: doors / passages always; windows when the item rises above the sill
    if (r.wall && r.uCenter !== undefined) {
      const half = r.cat.size.w / 2;
      for (const o of room.openings) if (o.wall === r.wall.id && (o.kind === 'door' || o.kind === 'passage' || r.z1 > o.sill) && r.uCenter + half > o.u0 - MARGIN && r.uCenter - half < o.u1 + MARGIN) return false;
    }
    return true;
  };
  const tryAt = (cat: CatalogItem, item: Omit<Item, 'id' | 'product' | 'room' | 'status'>) => {
    const r = resolveItem({ id: '~', product: cat.key, room: room.id, status: 'project', ...item } as Item, cat, a.ctx);
    return r.placed && fits(r) ? r : undefined;
  };
  // candidate axes along a wall: centred then sliding out in 100 mm steps, or from the start corner on
  const onWallTry = (cat: CatalogItem, w: WallGeo, centre: boolean) => {
    const half = cat.size.w / 2; if (w.length < cat.size.w + 2 * MARGIN) return undefined;
    const lo = half + MARGIN, hi = w.length - half - MARGIN, n = Math.ceil(w.length / 100);
    const us = centre ? Array.from({ length: n + 1 }, (_, k) => k).flatMap(k => (k ? [w.length / 2 + k * 100, w.length / 2 - k * 100] : [w.length / 2]))
      : [...Array.from({ length: n + 1 }, (_, k) => lo + k * 100), hi];
    for (const u of us) {
      if (u < lo - 0.5 || u > hi + 0.5) continue;
      const r = tryAt(cat, { host: { wall: w.id, u: Math.round(u), from: 'start', gap: 0 }, rot: 0 });
      if (r) return r;
    }
    return undefined;
  };
  const byLength = [...room.walls].sort((x, y) => y.length - x.length);

  for (const want of SETS[fn]) {
    const cat = a.catalog.find(c => c.key === want.key); if (!cat) { skipped.push(want.key); continue; }
    const out: Resolved[] = [];
    if (want.beside) {
      const host = planned.get(want.beside);
      if (host?.wall && host.uCenter !== undefined) for (const s of [-1, 1]) {
        const u = host.uCenter + s * (host.cat.size.w / 2 + cat.size.w / 2 + 20);
        const r = tryAt(cat, { host: { wall: host.wall.id, u: Math.round(u), from: 'start', gap: 0 }, rot: 0 });
        if (r) { out.push(r); taken.push(r.footprint); if (r.zone) zones.push(r.zone); }
      }
    } else if (want.free) {
      // free-standing near the middle, long side along the room's longer direction, with room to sit all round (750 mm)
      const xs = room.polygon.map(p => p[0]), ys = room.polygon.map(p => p[1]);
      const c: Pt = [Math.round((Math.min(...xs) + Math.max(...xs)) / 2), Math.round((Math.min(...ys) + Math.max(...ys)) / 2)];
      const rotDeg = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys) ? 0 : 90;
      // from the centre outwards in 100 mm steps (up to 600 mm), so a door approach can push it aside
      const offs = [0, 100, -100, 200, -200, 300, -300, 400, -400, 500, -500, 600, -600];
      search: for (const dx of offs) for (const dy of offs) {
        const at: Pt = [c[0] + dx, c[1] + dy], r = tryAt(cat, { at, rot: rotDeg });
        const seats = rectPoly(at, cat.size.w + 1500, cat.size.d + 1500, rotDeg);
        if (r && polygonInside(seats, room.polygon, 2) && ![...taken, ...zones, ...swings, ...approach].some(t => convexOverlap(t, seats) > 0)) { out.push(r); taken.push(r.footprint); zones.push(seats); break search; }
      }
    } else {
      const first = usedWalls[0];
      const order = want.wall === 'opposite' && first
        ? [...room.walls].sort((x, y) => (x.n[0] * first.n[0] + x.n[1] * first.n[1]) - (y.n[0] * first.n[0] + y.n[1] * first.n[1]))
        : want.wall === 'other' ? [...byLength.filter(w => !usedWalls.includes(w)), ...byLength.filter(w => usedWalls.includes(w))] : byLength;
      for (const w of order) { const r = onWallTry(cat, w, !!want.centre); if (r) { out.push(r); taken.push(r.footprint); if (r.zone) zones.push(r.zone); usedWalls.push(w); break; } }
    }
    if (!out.length) { skipped.push(cat.name.en); continue; }
    for (const r of out) {
      planned.set(want.key, r);
      places.push({ id: ids(), product: cat.key, room: room.id, ...(r.item.host ? { host: r.item.host } : { at: r.item.at }), rot: r.item.rot, status: 'project', ...(style && cat.builtin ? { builtin: { ...cat.builtin, fronts: style.materials.fronts, carcass: style.materials.carcass } } : {}) });
    }
  }
  return { places, skipped, openingsUnknown: room.source !== 'solution' };
}
