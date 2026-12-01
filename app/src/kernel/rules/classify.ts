// Room use for the building rules. Explicit and editable: an authored classification entry
// { system: 'myhouse.use', code: 'habitable' } (several uses comma-separated, e.g. 'habitable,kitchen') wins;
// otherwise the use is read from the room name (Polish and English words). A room whose use cannot be told is
// skipped by the rules and reported once as "nadaj nazwę/funkcję".

export type RoomUse = 'habitable' | 'kitchen' | 'bathroom' | 'wc' | 'garage' | 'technical' | 'circulation' | 'other';
export const ROOM_USES: RoomUse[] = ['habitable', 'kitchen', 'bathroom', 'wc', 'garage', 'technical', 'circulation', 'other'];
/** Classification system holding the authored room use (rooms carry `classification: {system, code}[]`). */
export const ROOM_USE_SYSTEM = 'myhouse.use';

export const ROOM_USE_LABEL: Record<RoomUse, { pl: string; en: string }> = {
  habitable: { pl: 'pokój (na pobyt ludzi)', en: 'habitable room' },
  kitchen: { pl: 'kuchnia', en: 'kitchen' },
  bathroom: { pl: 'łazienka', en: 'bathroom' },
  wc: { pl: 'WC', en: 'WC' },
  garage: { pl: 'garaż', en: 'garage' },
  technical: { pl: 'pomieszczenie techniczne/gospodarcze', en: 'technical/utility room' },
  circulation: { pl: 'komunikacja', en: 'circulation' },
  other: { pl: 'inne', en: 'other' },
};

// Order matters only for readability; a name may match several uses ("Salon z aneksem kuchennym" = habitable + kitchen).
const NAME_RULES: [RoomUse, RegExp][] = [
  ['habitable', /pok[oó]j(?!.*(gosp|tech|kąpiel))|sypialni|salon|gabinet|jadalni|biblioteka|living|bedroom|dining|study|\boffice\b/i],
  ['kitchen', /kuchni|kuchen|aneks|kitchen/i],
  ['bathroom', /łazien|lazien|łaz\.|laz\.|natrysk|prysznic|bathroom|shower/i],
  ['wc', /\bwc\b|toalet|ubikacj|\btoilet\b/i],
  ['garage', /gara[żz]|garage/i],
  ['technical', /kotłown|kotlown|techniczn|gospodarcz|pralni|spiżar|spizar|schowek|magazyn|garderob|\bpom\.? ?gosp|boiler|utility|laundry|storage|pantry/i],
  ['circulation', /\bhol\b|hall|korytarz|komunikacj|wiatrołap|wiatrolap|przedsion|klatk|schod|corridor|lobby|vestibule|stair/i],
];

export interface RoomUseResult { uses: RoomUse[]; source: 'classification' | 'name' | 'none' }

export function classifyRoom(name: string, classification?: readonly { system: string; code: string }[]): RoomUseResult {
  const authored = classification?.find(c => c.system === ROOM_USE_SYSTEM);
  if (authored) {
    const uses = authored.code.split(/[,+\s]+/).filter((u): u is RoomUse => (ROOM_USES as string[]).includes(u));
    if (uses.length) return { uses, source: 'classification' };
  }
  const uses = NAME_RULES.filter(([, re]) => re.test(name)).map(([u]) => u);
  // "Pokój gospodarczy" / "pom. techniczne" are not habitable even though they say "pokój"
  const clean = uses.includes('technical') ? uses.filter(u => u !== 'habitable') : uses;
  return clean.length ? { uses: clean, source: 'name' } : { uses: [], source: 'none' };
}

/** A marker that the room has ventilation (gravity duct, extract fan, MVHR): in the name, the use classification
 *  ('…,vent') or a label of one of its openings ("kratka wentylacyjna", "went."). */
export const VENT_MARKER = /wentyl|went\.|\bwent\b|wywiew|kratk|rekuperac|anemostat|\bvent\b|ventilat|extract|\bmvhr\b/i;
