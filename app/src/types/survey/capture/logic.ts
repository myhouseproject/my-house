// Phone Capture – pure logic (keypad grammar, suggestions, drafts, labels). The React flow is in ./index.tsx.
import { parseLength } from '../../../sdk';
import type { AddReading } from '../commands';
import { type Method, type Quantity, type Reading, type TargetHint } from '../model';
import { DATUM_LABEL, QUANTITY_LABEL } from '../labels';
import type { RoomGeom } from '../plan';

// ───────── keypad ─────────
export type Unit = 'mm' | 'cm' | 'm';
export type Key = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | ',' | '+' | '-' | 'back' | 'clear';

/** Apply one keypad key to the typed expression (no unit inside; the unit chip applies to every term). */
export function pressKey(expr: string, key: Key): string {
  if (key === 'clear') return '';
  if (key === 'back') return expr.slice(0, -1);
  const last = expr.at(-1) ?? '';
  if (key === '+' || key === '-') {
    if (!expr) return key === '-' ? '' : '';                       // a reading is a length: no leading sign
    if (last === '+' || last === '-' || last === ',') return expr.slice(0, -1) + key;
    return expr + key;
  }
  if (key === ',') {
    const term = expr.split(/[+-]/).at(-1) ?? '';
    if (term.includes(',')) return expr;
    return expr + (term === '' ? '0,' : ',');
  }
  const term = expr.split(/[+-]/).at(-1) ?? '';
  if (term.replace(',', '').length >= 7) return expr;              // 7 digits per term is plenty
  if (term === '0') return expr.slice(0, -1) + key;             // no leading zeros
  return expr + key;
}

/** '75+100+90' with unit cm → { value: 2650, expression: '75+100+90cm' }. Null while incomplete or ≤ 0. */
export function evaluate(expr: string, unit: Unit): { value: number; expression: string } | null {
  const e = expr.replace(/[+\-,]$/, '');
  if (!e) return null;
  const p = parseLength(e + unit);
  if (!p || p.relative || !(p.value > 0)) return null;
  return { value: p.value, expression: e.replace(/\./g, ',') + unit };
}

/** Show keypad input with thin spaces in long numbers is left to CSS; here only the unit suffix. */
export const display = (expr: string, unit: Unit) => (expr ? `${expr} ${unit}` : '');

// ───────── what can be measured in a room ─────────
export interface Slot {
  id: string;                                    // 'R01.S1|length'
  target: TargetHint;
  label: { pl: string; en: string };
  plan?: number;                                 // current plan value (mm)
  datum: Reading['datum'];
  group: 'side' | 'height' | 'diagonal' | 'opening' | 'wall';
}

export const slotId = (t: TargetHint) => `${t.element}|${t.quantity}|${t.from ?? ''}|${t.to ?? ''}`;

/** Every measurable thing of a room, in the order the app suggests (sides clockwise, height, diagonals, openings, walls). */
export function roomSlots(room: RoomGeom, wallThickness: (wall: string) => number | undefined = () => undefined): Slot[] {
  const out: Slot[] = [];
  const add = (target: TargetHint, group: Slot['group'], label: Slot['label'], plan: number | undefined, datum: Reading['datum']) =>
    out.push({ id: slotId(target), target, group, label, ...(plan !== undefined ? { plan } : {}), datum });
  for (const s of room.sides) add({ element: s.element, quantity: 'length' }, 'side', { pl: `${room.id} ${s.name} na gotowo`, en: `${room.id} ${s.name} finished` }, s.length, 'finished');
  add({ element: room.id, quantity: 'height' }, 'height', { pl: `${room.id} wysokość w świetle`, en: `${room.id} clear height` }, room.clearHeight_mm, 'floor');
  if (room.corners.length === 4) {
    const [n1, , n3] = room.corners, n2 = room.corners[1], n4 = room.corners[3];
    const d = (a: { at: [number, number] }, b: { at: [number, number] }) => Math.round(Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]) * 10) / 10;
    add({ element: room.id, quantity: 'diagonal', from: n1.element, to: n3.element }, 'diagonal', { pl: `${room.id} przekątna ${n1.name}–${n3.name}`, en: `${room.id} diagonal ${n1.name}–${n3.name}` }, d(n1, n3), 'finished');
    add({ element: room.id, quantity: 'diagonal', from: n2.element, to: n4.element }, 'diagonal', { pl: `${room.id} przekątna ${n2.name}–${n4.name}`, en: `${room.id} diagonal ${n2.name}–${n4.name}` }, d(n2, n4), 'finished');
  }
  const seenOpenings = new Set<string>();
  room.sides.forEach((s, i) => {
    for (const o of s.openings) {
      if (seenOpenings.has(o.id)) continue;
      seenOpenings.add(o.id);
      const corner = room.corners[i];
      add({ element: o.id, quantity: 'width' }, 'opening', { pl: `${o.id} szerokość`, en: `${o.id} width` }, o.width, 'finished');
      add({ element: o.id, quantity: 'offset', from: corner.element }, 'opening', { pl: `${o.id} od narożnika ${corner.name}`, en: `${o.id} from corner ${corner.name}` }, o.from, 'finished');
    }
  });
  const walls = [...new Set(room.sides.flatMap(s => (s.wall ? [s.wall.id] : [])))];
  for (const w of walls) add({ element: w, quantity: 'thickness' }, 'wall', { pl: `Ściana ${w} grubość (rdzeń)`, en: `Wall ${w} thickness (core)` }, wallThickness(w), 'core');
  return out;
}

/** Next suggested slot: the first not yet measured, in suggestion order, starting after `after` (clockwise). */
export function suggestNext(slots: Slot[], measured: Set<string>, after?: string): Slot | undefined {
  const i = after ? slots.findIndex(s => s.id === after) : -1;
  const rest = [...slots.slice(i + 1), ...slots.slice(0, i + 1)];
  return rest.find(s => !measured.has(s.id));
}

/** Free label for a quantity on an arbitrary element (no plan). */
export function freeLabel(room: string, element: string, quantity: Quantity, datum: Reading['datum'], locale: 'pl' | 'en'): string {
  const q = QUANTITY_LABEL[quantity][locale], d = datum ? DATUM_LABEL[datum]?.[locale] : undefined;
  return [room && room !== element ? room : '', element, q, d].filter(Boolean).join(' ');
}

// ───────── drafts (offline outbox, per workspace + survey) ─────────
export interface Draft extends AddReading { draftId: string; plan?: number }
export interface DraftStore { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
const KEY = (ws: string, survey: string) => `myhouse.capture.v1.${ws}.${survey}`;

export function loadDrafts(store: DraftStore | undefined, ws: string, survey: string): Draft[] {
  try { const raw = store?.getItem(KEY(ws, survey)); const v = raw ? JSON.parse(raw) : []; return Array.isArray(v) ? v : []; } catch { return []; }
}
export function saveDrafts(store: DraftStore | undefined, ws: string, survey: string, drafts: Draft[]): void {
  try { if (!drafts.length) store?.removeItem(KEY(ws, survey)); else store?.setItem(KEY(ws, survey), JSON.stringify(drafts)); } catch { /* quota – drafts stay in memory */ }
}
export function makeDraft(input: { slot?: Slot; label: string; value: number; expression: string; status: Reading['status']; datum?: Reading['datum']; method?: Method; room?: string; target?: TargetHint; by: string; at: string; device?: string; seq: number; note?: string; photo?: string }): Draft {
  const target = input.slot?.target ?? input.target;
  return {
    draftId: `d${input.seq}-${input.at}`, label: input.label, value_mm: input.value, expression: input.expression, status: input.status,
    ...(input.datum ? { datum: input.datum } : {}), ...(input.method ? { method: input.method } : {}), by: input.by, at: input.at,
    ...(input.device ? { device: input.device } : {}), ...(input.room ? { room: input.room } : {}), ...(target ? { target } : {}),
    ...(input.slot?.plan !== undefined ? { plan: input.slot.plan } : {}),
    ...(input.note ? { note: input.note } : {}),
    ...(input.photo ? { photo: input.photo } : {}),
  };
}
/** Drafts → the captureBatch payload (one change). */
export function batchPayload(drafts: Draft[], label: string): { readings: AddReading[]; label: string } {
  return { label, readings: drafts.map(({ draftId: _d, plan: _p, ...r }) => r) };
}
export function batchLabel(drafts: Draft[], locale: 'pl' | 'en'): string {
  const rooms = [...new Set(drafts.map(d => d.room).filter(Boolean))];
  const n = drafts.length;
  const what = locale === 'pl' ? `${n} ${n === 1 ? 'odczyt' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'odczyty' : 'odczytów'}` : `${n} reading${n === 1 ? '' : 's'}`;
  return locale === 'pl' ? `Pomiar${rooms.length ? ' ' + rooms.join(', ') : ''}: ${what}` : `Measured${rooms.length ? ' ' + rooms.join(', ') : ''}: ${what}`;
}

/** Δ = reading − plan, rounded to 0.1 mm; `over` when beyond the tolerance (amber, not applied to the plan). */
export function delta(value: number, plan: number | undefined, tolerance: number): { d: number; over: boolean } | null {
  if (plan === undefined) return null;
  const d = Math.round((value - plan) * 10) / 10;
  return { d, over: Math.abs(d) > tolerance };
}

// ───────── guided wall-by-wall measuring (ux-v2 S6p, E26-F01-S01) ─────────
/** The walls of the guided flow: the room's sides, clockwise (what the screen calls "Wall n of m"). */
export const wallSlots = (slots: Slot[]): Slot[] => slots.filter(s => s.group === 'side');

/** The wall opposite to `i` in a four-sided room (the plausibility reference); undefined for other shapes. */
export const oppositeIndex = (i: number, n: number): number | undefined => (n === 4 ? (i + 2) % 4 : undefined);

export interface Plausibility {
  /** What the value was compared with: the measured opposite wall, else the plan. */
  ref: 'opposite' | 'plan';
  refValue: number;
  /** value − reference, mm (rounded to 0.1). */
  diff: number;
  ok: boolean;
}
/** Instant check of a wall length (E26-F01-S01): against the measured opposite wall when there is one, else against
 *  the plan; null when there is nothing to compare with. */
export function plausibility(value: number, index: number, walls: Slot[], values: Map<string, number>, tolerance: number): Plausibility | null {
  const o = oppositeIndex(index, walls.length);
  const opp = o === undefined ? undefined : values.get(walls[o].id);
  const plan = walls[index]?.plan;
  const ref = opp !== undefined ? { ref: 'opposite' as const, refValue: opp } : plan !== undefined ? { ref: 'plan' as const, refValue: plan } : null;
  if (!ref) return null;
  const diff = Math.round((value - ref.refValue) * 10) / 10;
  return { ...ref, diff, ok: Math.abs(diff) <= tolerance };
}

/** Replace the draft of the same slot (re-measuring a wall keeps one reading per wall in the outbox). */
export function upsertDraft(drafts: Draft[], d: Draft): Draft[] {
  if (!d.target) return [...drafts, d];
  const id = slotId(d.target);
  return [...drafts.filter(x => !x.target || slotId(x.target) !== id), d];
}

// ───────── the phone outbox of ONE survey (review fix: never mix two surveys' readings) ─────────
/** Drafts together with the project and survey they belong to. */
export interface Outbox { ws?: string; survey?: string; drafts: Draft[] }
export const EMPTY_OUTBOX: Outbox = { drafts: [] };
/** Load the outbox of a survey (called in the same handler that picks the survey). */
export const openOutbox = (store: DraftStore | undefined, ws: string, survey: string): Outbox => ({ ws, survey, drafts: loadDrafts(store, ws, survey) });
/** The drafts to show for the current survey: none while the loaded outbox belongs to another one. */
export const outboxDrafts = (box: Outbox, ws: string | undefined, survey: string | undefined): Draft[] => (box.ws === ws && box.survey === survey ? box.drafts : []);
/** Replace the drafts of the outbox – refused (null, storage untouched) when the outbox is not the current survey's. */
export function putOutbox(store: DraftStore | undefined, box: Outbox, ws: string | undefined, survey: string | undefined, next: Draft[]): Outbox | null {
  if (!box.ws || !box.survey || box.ws !== ws || box.survey !== survey) return null;
  saveDrafts(store, box.ws, box.survey, next);
  return { ...box, drafts: next };
}
/** Where the outbox may be sent: its own survey, only while it is the current one. */
export const outboxTarget = (box: Outbox, ws: string | undefined, survey: string | undefined): `${string}/${string}` | null =>
  box.drafts.length && box.ws && box.survey && box.ws === ws && box.survey === survey ? `${box.ws}/${box.survey}` as const : null;
