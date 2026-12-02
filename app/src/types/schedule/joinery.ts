// Door and window schedule by type (E20-F01-S01, architect finding M4) and the room area classes (E20-F02-S01, m5).
// Openings of the semantic model are grouped into types – same category and size (and sill for windows) – with a
// type mark (D1, W1, G1 …), a drawn symbol (the editor draws it from `symbol`), count and the openings of the type.
// Garage gates are their own category, never doors. Hand (L/R) and Uw are not in the building model yet: shown as
// "not set" rather than guessed.
import { classifyRoom } from '../../kernel/rules';
import type { ReadingStatus } from '../../sdk';
import { weakest } from '../../sdk';
import type { Row } from './virtual';

export type Category = 'Door' | 'Window' | 'Garage gate' | 'Passage';
const PREFIX: Record<Category, string> = { Door: 'D', Window: 'W', 'Garage gate': 'G', Passage: 'P' };
const ORDER: Category[] = ['Door', 'Garage gate', 'Window', 'Passage'];
export const NOT_SET = 'not set';

/** A room is a garage by its use (name or authored classification). */
const isGarage = (name: unknown) => classifyRoom(String(name ?? '')).uses.includes('garage');

export function categoryOf(o: Record<string, unknown>, roomNames: string[]): Category {
  const kind = String(o.kind ?? ''), w = Number(o.width_mm) || 0;
  if (kind === 'window' || kind === 'skylight') return 'Window';
  if (kind === 'passage' || kind === 'opening') return 'Passage';
  // a wide door in a garage wall, or any door from 2.2 m up, is a gate
  if (w >= 2200 || (w >= 1800 && roomNames.some(isGarage))) return 'Garage gate';
  return 'Door';
}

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
    a.marks.push(String(o.label || o.id || String(o.urn ?? '').split('#').pop()));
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
      category: a.cat, width_mm: a.w, height_mm: a.h, sill_mm: a.cat === 'Window' ? a.sill : null, hand: a.cat === 'Door' ? NOT_SET : '–', uw: a.cat === 'Passage' ? '–' : NOT_SET,
      count: a.marks.length, marks: a.marks.sort((x, y) => x.localeCompare(y, 'en', { numeric: true })).join(', '), levels: [...a.levels].filter(Boolean).join(', '),
      status: weakest(a.st),
    } as Row;
  });
}

// ---------- rooms: PN-ISO 9836 area classes ----------
export type AreaClass = 'Usable' | 'Service' | 'Circulation';
/** Service area: garage, boiler / plant / technical rooms (not usable floor area – architect finding m5). */
const SERVICE = /kotłown|kotlown|techniczn|instalac|boiler|plant room|technical|gara[żz]|garage/i;
export function areaClass(name: unknown): AreaClass {
  const n = String(name ?? '');
  if (SERVICE.test(n) || classifyRoom(n).uses.includes('garage')) return 'Service';
  if (classifyRoom(n).uses.includes('circulation')) return 'Circulation';
  return 'Usable';
}
/** Usable area of a room: only the usable class counts, with the headroom rule (≥ 2.20 m full, 1.40–2.20 m half). */
export function usableArea(room: Record<string, unknown>): number {
  if (areaClass(room.name) !== 'Usable') return 0;
  const full = Number(room.area_h220_m2), half = Number(room.area_h140_220_m2);
  if (Number.isFinite(full) || Number.isFinite(half)) return (Number.isFinite(full) ? full : 0) + 0.5 * (Number.isFinite(half) ? half : 0);
  return Number(room.area_m2) || 0;
}
