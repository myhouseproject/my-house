// Door and window schedule by type (E20-F01-S01, architect finding M4) and the room area classes (E20-F02-S01, m5).
// Openings of the semantic model are grouped into types – same category and size (and sill for windows) – with a
// type mark (D1, W1, G1 …), a drawn symbol (the editor draws it from `symbol`), count and the openings of the type.
// Garage gates (a door into a garage at least as wide as the rules' vehicle door) are their own category; entrance /
// exterior doors (a room on one side only) and interior doors are separate categories (acceptance-5 minor 4). Widths:
// the structural (wall) opening and, for doors, the clear width = opening − frame allowance (library convention). Hand (L/R) and Uw are not in the building model yet: shown as
// "not set" rather than guessed.
import { DERIVED, classifyRoom } from '../../kernel/rules';
import type { ReadingStatus } from '../../sdk';
import { weakest } from '../../sdk';
import type { Row } from './virtual';
import { vt } from './strings';

export type Category = 'Entrance door' | 'Interior door' | 'Window' | 'Garage gate' | 'Passage';
/** Type marks (acceptance-5 minor 4): their own series with a "T" (type) so they never collide with the opening marks
 *  of the plan (D1, O1 / W1, G1): interior door types DT1…, entrance / exterior door types ET1…, garage door types
 *  GT1…, window types WT1…, passages PT1…. The "Openings" column lists the plan marks of each type. */
const PREFIX: Record<Category, string> = { 'Entrance door': 'ET', 'Interior door': 'DT', Window: 'WT', 'Garage gate': 'GT', Passage: 'PT' };
const ORDER: Category[] = ['Entrance door', 'Interior door', 'Garage gate', 'Window', 'Passage'];
export const NOT_SET = vt('v.notSet');
/** Shown names of the categories and classes (keyed in strings.ts; the table carries the English values). */
const CAT_NAME: Record<Category, string> = { 'Entrance door': vt('v.entrance'), 'Interior door': vt('v.interior'), Window: vt('v.window'), 'Garage gate': vt('v.gate'), Passage: vt('v.passage') };

/** A room is a garage by its use (name or authored classification). */
const isGarage = (name: unknown) => classifyRoom(String(name ?? '')).uses.includes('garage');

export function categoryOf(o: Record<string, unknown>, roomNames: string[]): Category {
  const kind = String(o.kind ?? ''), w = Number(o.width_mm) || 0;
  if (kind === 'window' || kind === 'skylight') return 'Window';
  if (kind === 'passage' || kind === 'opening') return 'Passage';
  // a gate only into a garage, from the vehicle door width of the rules (the same threshold as the garage-entrance
  // rule); a wide terrace door into a living room stays a door
  if (roomNames.some(isGarage) && w + 0.5 >= DERIVED.vehicleDoorMin_mm) return 'Garage gate';
  // a door with a room on one side only stands in an outside wall: entrance / exterior door (its own category)
  return roomNames.length < 2 ? 'Entrance door' : 'Interior door';
}

const isDoor = (c: Category) => c === 'Entrance door' || c === 'Interior door';

export function joineryRows(tables: Record<string, Record<string, unknown>[]>): Row[] {
  const rooms = new Map<string, string>();
  for (const r of tables.Rooms ?? []) for (const k of [r.urn, r.id]) if (k) { rooms.set(String(k), String(r.name ?? '')); rooms.set(String(k).split('#').pop()!, String(r.name ?? '')); }
  const levels = new Map<string, string>((tables.Levels ?? []).map(l => [String(l.id), String(l.name ?? l.id)]));
  type Acc = { cat: Category; w: number; h: number; sill: number; marks: string[]; levels: Set<string>; st: (ReadingStatus | undefined)[]; urns: string[] };
  const by = new Map<string, Acc>();
  for (const o of tables.Openings ?? []) {
    const names = (Array.isArray(o.rooms) ? o.rooms : []).map(r => rooms.get(String(r)) ?? rooms.get(String(r).split('#').pop()!) ?? '');
    const cat = categoryOf(o, names);
    const w = Math.round(Number(o.width_mm) || 0), h = Math.round(Number(o.height_mm) || 0), sill = cat === 'Window' ? Math.round(Number(o.sill_mm) || 0) : 0;
    const key = `${cat}|${w}|${h}|${sill}`;
    const a = by.get(key) ?? { cat, w, h, sill, marks: [], levels: new Set(), st: [], urns: [] };
    a.marks.push(String(o.id || o.label || String(o.urn ?? '').split('#').pop()));
    a.levels.add(levels.get(String(o.level)) ?? String(o.level ?? ''));
    a.st.push(o.status as ReadingStatus | undefined); a.urns.push(String(o.urn ?? ''));
    by.set(key, a);
  }
  const types = [...by.values()].sort((p, q) => ORDER.indexOf(p.cat) - ORDER.indexOf(q.cat) || q.w - p.w || q.h - p.h || p.sill - q.sill);
  const n: Partial<Record<Category, number>> = {};
  return types.map(a => {
    n[a.cat] = (n[a.cat] ?? 0) + 1;
    const mark = `${PREFIX[a.cat]}${n[a.cat]}`;
    return {
      urn: a.urns[0] || `joinery#${mark}`, type: mark, symbol: a.cat === 'Window' ? 'window' : a.cat === 'Garage gate' ? 'gate' : a.cat === 'Passage' ? 'passage' : 'door',
      category: CAT_NAME[a.cat], width_mm: a.w, clear_width_mm: isDoor(a.cat) ? Math.max(0, a.w - DERIVED.doorFrameAllowance_mm) : a.cat === 'Garage gate' ? a.w : null, height_mm: a.h, sill_mm: a.cat === 'Window' ? a.sill : null, hand: isDoor(a.cat) ? NOT_SET : '–', uw: a.cat === 'Passage' ? '–' : NOT_SET,
      count: a.marks.length, marks: a.marks.sort((x, y) => x.localeCompare(y, 'en', { numeric: true })).join(', '), levels: [...a.levels].filter(Boolean).join(', '),
      status: weakest(a.st),
    } as Row;
  });
}

// ---------- rooms: PN-ISO 9836 area classes ----------
// Reading of PN-ISO 9836 (labels say "verify"): usable area = main (habitable rooms, kitchen, bathroom, WC, other main
// rooms) + auxiliary (garage in a dwelling, storage, laundry, wardrobe, pantry); service area = boiler, plant and
// technical installation rooms; circulation = stair flights and stairwells. Service and circulation are not usable area.
// Owner decision (2026-12-08, architect run 5): halls, corridors, vestibules and lobbies inside the dwelling are usable
// (auxiliary), as in Polish single-family practice; only stairs stay circulation.
// A room named for a main use stays main whatever else its name says ("Pokój nad garażem"); only names matching no
// main use fall to auxiliary / service / circulation, in that order of the more specific word.
export type AreaClass = 'main' | 'auxiliary' | 'service' | 'circulation';
export const AREA_CLASS_NAME: Record<AreaClass, string> = { main: vt('v.main'), auxiliary: vt('v.aux'), service: vt('v.service'), circulation: vt('v.circulation') };
const STAIRS = /schod|klatk|stair/i;
const PLANT = /kotłown|kotlown|techniczn|instalac|maszynown|wymiennikown|boiler|plant room|technical|mechanical/i;
export function areaClass(name: unknown): AreaClass {
  const n = String(name ?? ''), uses = classifyRoom(n).uses;
  if (uses.some(u => u === 'habitable' || u === 'kitchen' || u === 'bathroom' || u === 'wc')) return 'main';
  if (PLANT.test(n)) return 'service';
  if (uses.includes('technical') || uses.includes('garage')) return 'auxiliary';
  if (uses.includes('circulation')) return STAIRS.test(n) ? 'circulation' : 'auxiliary';
  return 'main';
}
export const isUsable = (c: AreaClass) => c === 'main' || c === 'auxiliary';
/** Usable area of a room: main + auxiliary only, with the headroom rule (≥ 2.20 m full, 1.40–2.20 m half, below 0). */
export function usableArea(room: Record<string, unknown>): number {
  if (!isUsable(areaClass(room.name))) return 0;
  const full = Number(room.area_h220_m2), half = Number(room.area_h140_220_m2);
  if (Number.isFinite(full) || Number.isFinite(half)) return (Number.isFinite(full) ? full : 0) + 0.5 * (Number.isFinite(half) ? half : 0);
  return Number(room.area_m2) || 0;
}
/** Usable area of a level: the same rule summed over its rooms (the levels schedule agrees with the room schedule). */
export const levelUsableArea = (rooms: Record<string, unknown>[] | undefined, level: unknown) =>
  (rooms ?? []).filter(r => String(r.level) === String(level)).reduce((a, r) => a + usableArea(r), 0);
