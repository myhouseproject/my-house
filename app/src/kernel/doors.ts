// One door definition for every view (acceptance-5 C, review): what a door without a hinged leaf is, and the name an
// opening is SHOWN with. Display only – outputs keep the stored label (no output-hash churn); the floor plan, its
// printed drawing, the interiors kit, the schedule and the elevations call these at display time.
//   operation: swing 'L' / 'R' = hinged; swing 'none' = a garage (overhead) door only when a garage room is on one
//   side AND it is at least the rules' vehicle door width (DERIVED.vehicleDoorMin_mm – the same test as the schedule
//   and the garage-entrance rule); any other door without a hinged leaf is a sliding door.
//   name: a stored label that is exactly a default-library name (englishLibraryName's list) or a bare size form
//   "<words> N × M" is derived again from the kind, operation and CURRENT size; any other label is the user's own and
//   is kept ("Okno 1", "Drzwi 2", "Door 3", "Pantry door").
import { classifyRoom, DERIVED } from './rules';
import { isDefaultLibraryName } from './library';

export type DoorOperation = 'hinged' | 'sliding' | 'overhead';

export const isGarageName = (name: unknown) => classifyRoom(String(name ?? '')).uses.includes('garage');

export function doorOperation(o: { swing?: 'L' | 'R' | 'none'; width: number }, roomNames: readonly unknown[] = []): DoorOperation {
  if (o.swing !== 'none') return 'hinged';
  return roomNames.some(isGarageName) && o.width + 0.5 >= DERIVED.vehicleDoorMin_mm ? 'overhead' : 'sliding';
}

const SIZE_FORM = /^[\p{L} ]+ \d+ × \d+$/u;

/** English name an opening is shown with (see the header). Sizes in cm, width × height. */
export function displayOpeningName(o: { kind: string; swing?: 'L' | 'R' | 'none'; width: number; height: number; label?: string; id?: string }, roomNames: readonly unknown[] = []): string {
  const lbl = (o.label ?? '').trim();
  if (!lbl) return o.id ?? '';
  if (!isDefaultLibraryName(lbl) && !SIZE_FORM.test(lbl)) return lbl;
  const cm = (v: number) => String(Math.round(v / 10));
  const size = `${cm(o.width)} × ${cm(o.height)}`;
  if (o.kind === 'window') return /taras|terrace|patio/i.test(lbl) ? `Terrace door ${size}` : `Window ${size}`;
  if (o.kind !== 'door') return lbl;
  const op = doorOperation({ swing: o.swing, width: o.width }, roomNames);
  if (op === 'overhead') return `Garage door ${size}`;
  if (op === 'sliding') return `Sliding door ${size}`;
  if (/wej|entrance/i.test(lbl)) return `Entrance door ${size}`;
  if (/zewn|exterior/i.test(lbl)) return `Exterior door ${size}`;
  return `Door ${size}`;
}
