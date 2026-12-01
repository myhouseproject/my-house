// Which room a bathroom / kitchen is about when the user has not chosen one (kept out of kit.ts, which is a verbatim
// copy shared by the interiors types).
/** Room names that identify a room's purpose (Polish and English, diacritics optional). */
export const ROOM_PURPOSE: Record<'bathroom' | 'kitchen', RegExp[]> = {
  bathroom: [/[łl]azienk|bathroom/i, /\bwc\b|toalet|toilet|ubikacj/i],
  kitchen: [/kuchni|kitchen/i, /aneks/i],
};
/** The room a bathroom/kitchen is about when the user has not chosen one: the only room of the input, else the first
 *  whose name matches the purpose (stronger patterns first). Never silently the first room of the set. */
export function roomForPurpose<R extends { name: string }>(rooms: R[], purpose: 'bathroom' | 'kitchen'): R | undefined {
  if (rooms.length === 1) return rooms[0];
  for (const re of ROOM_PURPOSE[purpose]) { const hit = rooms.find(r => re.test(r.name)); if (hit) return hit; }
  return undefined;
}
/** Rooms ordered for a chooser: name matches first, then the rest in their order. */
export function roomsByPurpose<R extends { name: string }>(rooms: R[], purpose: 'bathroom' | 'kitchen'): R[] {
  const score = (r: R) => { const i = ROOM_PURPOSE[purpose].findIndex(re => re.test(r.name)); return i < 0 ? 99 : i; };
  return rooms.map((r, i) => ({ r, i })).sort((a, b) => score(a.r) - score(b.r) || a.i - b.i).map(x => x.r);
}
