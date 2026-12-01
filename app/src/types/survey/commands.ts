import { z } from 'zod';
import { DatumSchema, ReadingStatusSchema, defineCommand, readPart, withPart, type Parts } from '../../sdk';
import { Pin, READINGS, type Reading, type ReadingsPart } from './model';

const part = (parts: Readonly<Parts>) => readPart<ReadingsPart>(parts, READINGS);
const put = (parts: Readonly<Parts>, p: ReadingsPart) => withPart(parts, READINGS, p);
const must = (p: ReadingsPart, key: string) => { const r = p.readings.find(x => x.key === key); if (!r) throw new Error(`No reading ${key}`); return r; };
const update = (p: ReadingsPart, key: string, fn: (r: Reading) => Reading): ReadingsPart => { must(p, key); return { ...p, readings: p.readings.map(r => (r.key === key ? fn(r) : r)) }; };
const drop = <T extends object, K extends keyof T>(o: T, k: K): Omit<T, K> => { const { [k]: _x, ...rest } = o; return rest; };

/** Deterministic key for a new reading: 'm<n>' with the first free n. */
export function nextKey(p: ReadingsPart): string {
  const used = new Set(p.readings.map(r => r.key));
  let n = p.readings.length + 1;
  while (used.has('m' + n)) n++;
  return 'm' + n;
}

const first = (parts: Readonly<Parts>) => part(parts).readings.slice(0, 1);

type Add = { key?: string; label: string; value_mm: number; expression?: string; status?: Reading['status']; datum?: Reading['datum']; note?: string };
export const addReading = defineCommand<Add>({
  type: 'survey.addReading',
  schema: z.object({ key: z.string().regex(/^[A-Za-z0-9_.-]+$/).optional(), label: z.string().min(1), value_mm: z.number(), expression: z.string().optional(), status: ReadingStatusSchema.optional(), datum: DatumSchema.optional(), note: z.string().optional() }),
  update: (_ctx, parts, a) => {
    const p = part(parts), key = a.key ?? nextKey(p);
    if (p.readings.some(r => r.key === key)) throw new Error(`Reading ${key} already exists`);
    const r: Reading = { key, label: a.label.trim(), value_mm: Math.round(a.value_mm * 10) / 10, status: a.status ?? 'to_verify',
      ...(a.datum ? { datum: a.datum } : {}), ...(a.expression ? { expression: a.expression } : {}), ...(a.note ? { note: a.note } : {}) };
    return put(parts, { ...p, readings: [...p.readings, r] });
  },
  describe: (a, l) => (l === 'pl' ? `Nowy odczyt „${a.label}”` : `New reading “${a.label}”`),
  examples: () => [{ label: 'Ściana S3 na gotowo', value_mm: 2650, expression: '75+100+90cm' }],
});

type Upd = { key: string; label?: string; value_mm?: number; expression?: string; status?: Reading['status']; datum?: Reading['datum']; note?: string };
export const updateReading = defineCommand<Upd>({
  type: 'survey.updateReading',
  schema: z.object({ key: z.string(), label: z.string().min(1).optional(), value_mm: z.number().optional(), expression: z.string().optional(), status: ReadingStatusSchema.optional(), datum: DatumSchema.optional(), note: z.string().optional() }),
  update: (_ctx, parts, u) => put(parts, update(part(parts), u.key, r => {
    const valueChanged = u.value_mm !== undefined && u.value_mm !== r.value_mm;
    let next: Reading = { ...r, ...(u.label ? { label: u.label } : {}), ...(u.datum ? { datum: u.datum } : {}), ...(u.note !== undefined ? { note: u.note } : {}) };
    if (u.value_mm !== undefined) {
      next = { ...next, value_mm: Math.round(u.value_mm * 10) / 10 };
      next = u.expression ? { ...next, expression: u.expression } : drop(next, 'expression');
    }
    // a corrected value must be verified again unless the caller says otherwise (§5.6)
    next.status = u.status ?? (valueChanged ? 'to_verify' : r.status);
    if (next.note === '') next = drop(next, 'note');
    return next;
  })),
  describe: (u, l) => (l === 'pl' ? `Popraw odczyt ${u.key}` : `Correct reading ${u.key}`),
  examples: parts => first(parts).map(r => ({ key: r.key, value_mm: r.value_mm + 5, expression: '+5' })),
});

export const removeReading = defineCommand<{ key: string }>({
  type: 'survey.removeReading',
  schema: z.object({ key: z.string() }),
  update: (_ctx, parts, { key }) => { const p = part(parts); must(p, key); return put(parts, { ...p, readings: p.readings.filter(r => r.key !== key) }); },
  describe: (u, l) => (l === 'pl' ? `Usuń odczyt ${u.key}` : `Remove reading ${u.key}`),
  examples: parts => first(parts).map(r => ({ key: r.key })),
});

export const setEvidence = defineCommand<{ blob: string | null }>({
  type: 'survey.setEvidence',
  schema: z.object({ blob: z.string().min(1).nullable() }),
  update: (_ctx, parts, { blob }) => { const p = part(parts); return put(parts, blob ? { ...p, evidence: blob } : drop(p, 'evidence')); },
  describe: (u, l) => (u.blob ? (l === 'pl' ? 'Zdjęcie dowodu: ' : 'Evidence photo: ') + u.blob.split('/').pop() : l === 'pl' ? 'Usuń zdjęcie dowodu' : 'Remove evidence photo'),
  examples: () => [{ blob: 'blobs/demo/szkic.jpg' }, { blob: null }],
});

export const setPin = defineCommand<{ key: string; pin: [number, number] | null }>({
  type: 'survey.setPin',
  schema: z.object({ key: z.string(), pin: Pin.nullable() }),
  update: (_ctx, parts, { key, pin }) => put(parts, update(part(parts), key, r => (pin ? { ...r, pin: [Math.round(pin[0] * 10) / 10, Math.round(pin[1] * 10) / 10] } : drop(r, 'pin')))),
  describe: (u, l) => (l === 'pl' ? `Pinezka odczytu ${u.key}` : `Pin for reading ${u.key}`),
  examples: parts => first(parts).map(r => ({ key: r.key, pin: [42.5, 61.2] as [number, number] })),
});

export const approve = defineCommand<{ key: string }>({
  type: 'survey.approve',
  schema: z.object({ key: z.string() }),
  update: (_ctx, parts, { key }) => put(parts, update(part(parts), key, r => ({ ...r, status: 'measured' }))),
  describe: (u, l) => (l === 'pl' ? `Zatwierdź odczyt ${u.key}` : `Approve reading ${u.key}`),
  examples: parts => first(parts).map(r => ({ key: r.key })),
});

export const commands = [addReading, updateReading, removeReading, setEvidence, setPin, approve];
