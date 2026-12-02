import { z } from 'zod';
import { DatumSchema, ReadingStatusSchema, defineCommand, readPart, withPart, type ApplyContext, type Parts } from '../../sdk';
import { MethodSchema, Pin, READINGS, TargetHint, type Reading, type ReadingsPart } from './model';

const part = (parts: Readonly<Parts>) => readPart<ReadingsPart>(parts, READINGS);
const put = (parts: Readonly<Parts>, p: ReadingsPart) => withPart(parts, READINGS, p);
const must = (p: ReadingsPart, key: string) => { const r = p.readings.find(x => x.key === key); if (!r) throw new Error(`No reading ${key}`); return r; };
const update = (p: ReadingsPart, key: string, fn: (r: Reading) => Reading): ReadingsPart => { must(p, key); return { ...p, readings: p.readings.map(r => (r.key === key ? fn(r) : r)) }; };
const drop = <T extends object, K extends keyof T>(o: T, k: K): Omit<T, K> => { const { [k]: _x, ...rest } = o; return rest; };
const r1 = (v: number) => Math.round(v * 10) / 10;

/** Deterministic key for a new reading: 'm<n>' with the first free n. */
export function nextKey(p: ReadingsPart): string {
  const used = new Set(p.readings.map(r => r.key));
  let n = p.readings.length + 1;
  while (used.has('m' + n)) n++;
  return 'm' + n;
}

const first = (parts: Readonly<Parts>) => part(parts).readings.slice(0, 1);

/** E13-F01-S03: a reading may be 'measured' only when we know how it was measured. */
export function assertMethod(r: Pick<Reading, 'status' | 'method' | 'key'>): void {
  if (r.status === 'measured' && !r.method) throw new Error(`Reading ${r.key}: status measured requires a method (laser/tape/drawing/lidar)`);
}

const Meta = {
  method: MethodSchema.optional(), by: z.string().optional(), at: z.string().optional(), device: z.string().optional(),
  room: z.string().regex(/^[A-Za-z0-9_.-]+$/).optional(), target: TargetHint.optional(), segmentOf: z.string().optional(),
};
type MetaFields = Partial<Pick<Reading, 'method' | 'by' | 'at' | 'device' | 'room' | 'target' | 'segmentOf'>>;
const META_KEYS = ['method', 'by', 'at', 'device', 'room', 'target', 'segmentOf'] as const;
const pickMeta = (a: MetaFields): MetaFields => Object.fromEntries(META_KEYS.filter(k => a[k] !== undefined && a[k] !== '').map(k => [k, a[k]]));

export type AddReading = { key?: string; label: string; value_mm: number; expression?: string; status?: Reading['status']; datum?: Reading['datum']; note?: string; photo?: string } & MetaFields;
const AddSchema = z.object({
  key: z.string().regex(/^[A-Za-z0-9_.-]+$/).optional(), label: z.string().min(1), value_mm: z.number().finite(), expression: z.string().optional(),
  status: ReadingStatusSchema.optional(), datum: DatumSchema.optional(), note: z.string().optional(), photo: z.string().min(1).optional(), ...Meta,
});

/** New reading from an add payload. Defaults: status to_verify; who/when from the command envelope when a method is given. */
function newReading(ctx: ApplyContext, p: ReadingsPart, a: AddReading): Reading {
  const key = a.key ?? nextKey(p);
  if (p.readings.some(r => r.key === key)) throw new Error(`Reading ${key} already exists`);
  const meta = pickMeta(a);
  const r: Reading = {
    key, label: a.label.trim(), value_mm: r1(a.value_mm), status: a.status ?? 'to_verify',
    ...(a.datum ? { datum: a.datum } : {}), ...(a.expression ? { expression: a.expression } : {}), ...(a.note ? { note: a.note } : {}), ...(a.photo ? { photo: a.photo } : {}),
    ...meta,
    ...(meta.method && !meta.by ? { by: ctx.author } : {}), ...(meta.method && !meta.at ? { at: ctx.at } : {}),
  };
  assertMethod(r);
  return r;
}

export const addReading = defineCommand<AddReading>({
  type: 'survey.addReading',
  schema: AddSchema,
  update: (ctx, parts, a) => { const p = part(parts); return put(parts, { ...p, readings: [...p.readings, newReading(ctx, p, a)] }); },
  describe: (a, l) => (l === 'pl' ? `Nowy odczyt „${a.label}”` : `New reading “${a.label}”`),
  examples: () => [{ label: 'Ściana S3 na gotowo', value_mm: 2650, expression: '75+100+90cm' }, { label: 'S1 na gotowo', value_mm: 2480, status: 'measured', method: 'laser', room: 'R01', target: { element: 'R01.S1', quantity: 'length' } }],
});

/** Phone Capture: all readings of one session as ONE change (E13-F02-S01/S02). */
export const captureBatch = defineCommand<{ readings: AddReading[]; label?: string }>({
  type: 'survey.captureBatch',
  schema: z.object({ readings: z.array(AddSchema).min(1).max(500), label: z.string().optional() }),
  update: (ctx, parts, { readings }) => {
    let p = part(parts);
    for (const a of readings) p = { ...p, readings: [...p.readings, newReading(ctx, p, a)] };
    return put(parts, p);
  },
  describe: (a, l) => a.label ?? (l === 'pl' ? `Pomiary z telefonu: ${a.readings.length}` : `Phone capture: ${a.readings.length} readings`),
  examples: () => [{ readings: [
    { label: 'R01 S1 na gotowo', value_mm: 2480, expression: '70+100+78cm', status: 'measured', datum: 'finished', method: 'laser', room: 'R01', target: { element: 'R01.S1', quantity: 'length' } },
    { label: 'R01 S2 na gotowo', value_mm: 3950, status: 'measured', datum: 'finished', method: 'tape', room: 'R01', target: { element: 'R01.S2', quantity: 'length' } },
  ] }],
});

export type UpdateReading = { key: string; label?: string; value_mm?: number; expression?: string; status?: Reading['status']; datum?: Reading['datum']; note?: string } & MetaFields;
export const updateReading = defineCommand<UpdateReading>({
  type: 'survey.updateReading',
  schema: z.object({ key: z.string(), label: z.string().min(1).optional(), value_mm: z.number().finite().optional(), expression: z.string().optional(), status: ReadingStatusSchema.optional(), datum: DatumSchema.optional(), note: z.string().optional(), ...Meta }),
  update: (_ctx, parts, u) => put(parts, update(part(parts), u.key, r => {
    const valueChanged = u.value_mm !== undefined && u.value_mm !== r.value_mm;
    let next: Reading = { ...r, ...(u.label ? { label: u.label } : {}), ...(u.datum ? { datum: u.datum } : {}), ...(u.note !== undefined ? { note: u.note } : {}), ...pickMeta(u) };
    if (u.value_mm !== undefined) {
      next = { ...next, value_mm: r1(u.value_mm) };
      next = u.expression ? { ...next, expression: u.expression } : drop(next, 'expression');
    }
    // a corrected value must be verified again unless the caller says otherwise (§5.6)
    next.status = u.status ?? (valueChanged ? 'to_verify' : r.status);
    if (next.note === '') next = drop(next, 'note');
    if (u.status === 'measured') assertMethod(next);
    return next;
  })),
  describe: (u, l) => (l === 'pl' ? `Popraw odczyt ${u.key}` : `Correct reading ${u.key}`),
  examples: parts => first(parts).map(r => ({ key: r.key, value_mm: r.value_mm + 5, expression: '+5' })),
});

/** Clear optional metadata fields (the update command only sets them). */
export const clearMeta = defineCommand<{ key: string; fields: (typeof META_KEYS[number] | 'pin' | 'sketch' | 'datum')[] }>({
  type: 'survey.clearMeta',
  schema: z.object({ key: z.string(), fields: z.array(z.enum([...META_KEYS, 'pin', 'sketch', 'datum'])).min(1) }),
  update: (_ctx, parts, { key, fields }) => put(parts, update(part(parts), key, r => {
    let next = r as Record<string, unknown>;
    for (const f of fields) { if (f === 'method' && r.status === 'measured') throw new Error(`Reading ${key}: a measured reading keeps its method`); next = drop(next, f); }
    return next as Reading;
  })),
  describe: (u, l) => (l === 'pl' ? `Wyczyść pola odczytu ${u.key}` : `Clear fields of reading ${u.key}`),
  examples: parts => first(parts).map(r => ({ key: r.key, fields: ['room' as const] })),
});

export const removeReading = defineCommand<{ key: string }>({
  type: 'survey.removeReading',
  schema: z.object({ key: z.string() }),
  update: (_ctx, parts, { key }) => {
    const p = part(parts); must(p, key);
    // segments of a removed overall reading become standalone
    return put(parts, { ...p, readings: p.readings.filter(r => r.key !== key).map(r => (r.segmentOf === key ? drop(r, 'segmentOf') as Reading : r)) });
  },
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
  update: (_ctx, parts, { key, pin }) => put(parts, update(part(parts), key, r => (pin ? { ...r, pin: [r1(pin[0]), r1(pin[1])] } : drop(r, 'pin')))),
  describe: (u, l) => (l === 'pl' ? `Pinezka odczytu ${u.key}` : `Pin for reading ${u.key}`),
  examples: parts => first(parts).map(r => ({ key: r.key, pin: [42.5, 61.2] as [number, number] })),
});

/** Free sketch line (E13-F01-S05) in sketch millimetres; null removes it. */
export const setSketch = defineCommand<{ key: string; line: [[number, number], [number, number]] | null }>({
  type: 'survey.setSketch',
  schema: z.object({ key: z.string(), line: z.tuple([z.tuple([z.number(), z.number()]), z.tuple([z.number(), z.number()])]).nullable() }),
  update: (_ctx, parts, { key, line }) => put(parts, update(part(parts), key, r => (line ? { ...r, sketch: [[r1(line[0][0]), r1(line[0][1])], [r1(line[1][0]), r1(line[1][1])]] } : drop(r, 'sketch') as Reading))),
  describe: (u, l) => (l === 'pl' ? `Linia szkicu odczytu ${u.key}` : `Sketch line of reading ${u.key}`),
  examples: parts => first(parts).map(r => ({ key: r.key, line: [[0, 0], [r.value_mm, 0]] as [[number, number], [number, number]] })),
});

/** Approve = the value is verified as measured. Needs a method (given here or already on the reading). */
export const approve = defineCommand<{ key: string; method?: Reading['method'] }>({
  type: 'survey.approve',
  schema: z.object({ key: z.string(), method: MethodSchema.optional() }),
  update: (ctx, parts, { key, method }) => put(parts, update(part(parts), key, r => {
    const next: Reading = { ...r, status: 'measured', ...(method ? { method } : {}), ...(method && !r.by ? { by: ctx.author } : {}), ...(method && !r.at ? { at: ctx.at } : {}) };
    assertMethod(next);
    return next;
  })),
  describe: (u, l) => (l === 'pl' ? `Zatwierdź odczyt ${u.key}` : `Approve reading ${u.key}`),
  examples: parts => first(parts).map(r => ({ key: r.key, method: 'tape' as const })),
});

export const setNote = defineCommand<{ note: string }>({
  type: 'survey.setNote',
  schema: z.object({ note: z.string().max(5000) }),
  update: (_ctx, parts, { note }) => { const p = part(parts); return put(parts, note.trim() ? { ...p, note } : drop(p, 'note') as ReadingsPart); },
  describe: { pl: 'Notatka inwentaryzacji', en: 'Survey note' },
  examples: () => [{ note: 'Wymiary na gotowym tynku.' }],
});

export const commands = [addReading, captureBatch, updateReading, clearMeta, removeReading, setEvidence, setPin, setSketch, approve, setNote];
