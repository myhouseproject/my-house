// Survey commands – bodies (update/apply) of every command in commands.ts (the catalogue: schema, describe, examples).
// A lazy chunk (boot budget): the editor and phone capture import it statically, the runtime loads it right after a
// workspace opens.
import { body, type ApplyContext } from '../../sdk';
import type { Reading, ReadingsPart } from './model';
import { bodies, part, put, drop, nextKey, assertMethod, META_KEYS, type AddReading, type MetaFields } from './commands';
import type * as C from './commands';

/** The payload type of a catalogue entry. */
type P<K extends keyof typeof C> = (typeof C)[K] extends { apply: (c: never, p: never, payload: infer X) => unknown } ? X : never;

const must = (p: ReadingsPart, key: string) => { const r = p.readings.find(x => x.key === key); if (!r) throw new Error(`No reading ${key}`); return r; };
const update = (p: ReadingsPart, key: string, fn: (r: Reading) => Reading): ReadingsPart => { must(p, key); return { ...p, readings: p.readings.map(r => (r.key === key ? fn(r) : r)) }; };
const r1 = (v: number) => Math.round(v * 10) / 10;
const pickMeta = (a: MetaFields): MetaFields => Object.fromEntries(META_KEYS.filter(k => a[k] !== undefined && a[k] !== '').map(k => [k, a[k]]));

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

const impl = {
  'survey.addReading': body<P<'addReading'>>({ update: (ctx, parts, a) => { const p = part(parts); return put(parts, { ...p, readings: [...p.readings, newReading(ctx, p, a)] }); } }),
  'survey.captureBatch': body<P<'captureBatch'>>({ update: (ctx, parts, { readings }) => {
    let p = part(parts);
    for (const a of readings) p = { ...p, readings: [...p.readings, newReading(ctx, p, a)] };
    return put(parts, p);
  } }),
  'survey.updateReading': body<P<'updateReading'>>({ update: (_ctx, parts, u) => put(parts, update(part(parts), u.key, r => {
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
  })) }),
  'survey.clearMeta': body<P<'clearMeta'>>({ update: (_ctx, parts, { key, fields }) => put(parts, update(part(parts), key, r => {
    let next = r as Record<string, unknown>;
    for (const f of fields) { if (f === 'method' && r.status === 'measured') throw new Error(`Reading ${key}: a measured reading keeps its method`); next = drop(next, f); }
    return next as Reading;
  })) }),
  'survey.removeReading': body<P<'removeReading'>>({ update: (_ctx, parts, { key }) => {
    const p = part(parts); must(p, key);
    // segments of a removed overall reading become standalone
    return put(parts, { ...p, readings: p.readings.filter(r => r.key !== key).map(r => (r.segmentOf === key ? drop(r, 'segmentOf') as Reading : r)) });
  } }),
  'survey.setEvidence': body<P<'setEvidence'>>({ update: (_ctx, parts, { blob }) => { const p = part(parts); return put(parts, blob ? { ...p, evidence: blob } : drop(p, 'evidence')); } }),
  'survey.setPin': body<P<'setPin'>>({ update: (_ctx, parts, { key, pin }) => put(parts, update(part(parts), key, r => (pin ? { ...r, pin: [r1(pin[0]), r1(pin[1])] } : drop(r, 'pin')))) }),
  'survey.setSketch': body<P<'setSketch'>>({ update: (_ctx, parts, { key, line }) => put(parts, update(part(parts), key, r => (line ? { ...r, sketch: [[r1(line[0][0]), r1(line[0][1])], [r1(line[1][0]), r1(line[1][1])]] } : drop(r, 'sketch') as Reading))) }),
  'survey.approve': body<P<'approve'>>({ update: (ctx, parts, { key, method }) => put(parts, update(part(parts), key, r => {
    const next: Reading = { ...r, status: 'measured', ...(method ? { method } : {}), ...(method && !r.by ? { by: ctx.author } : {}), ...(method && !r.at ? { at: ctx.at } : {}) };
    assertMethod(next);
    return next;
  })) }),
  'survey.setNote': body<P<'setNote'>>({ update: (_ctx, parts, { note }) => { const p = part(parts); return put(parts, note.trim() ? { ...p, note } : drop(p, 'note') as ReadingsPart); } }),
};

bodies.install(impl);
