// Connector narrowing (E04-F02-S05): a pure function the engine applies to a source payload before it reaches the
// consumer – by element filter (URNs, validated against the payload) or by a query in the measure language's
// condition grammar ("room = 'R07' and kind in ('wall', 'floor')"), type-checked against the contract's collection
// record schema (derived from its zod schema). The payload keeps its shape; only the collection is filtered and the
// top-level status summary is recomputed from the kept records.
import { z } from 'zod';
import type { DataContract } from '../../contracts/types';
import { weakest } from '../../contracts/common';
import { Evaluator, elementPart } from './eval';
import { Checker, MeasureError, parseCond, type ColType, type Cond, type LangError } from './lang';

export type ConnectorFilter = { kind: 'elements'; urns: string[] } | { kind: 'query'; expr: string };
export interface NarrowProblem { severity: 'error' | 'warning' | 'info'; code: 'filter-unknown-urn' | 'filter-empty' | 'filter-query' | 'filter-no-collection'; message: { en: string; pl: string }; at?: number; urns?: string[] }
export interface NarrowResult { payload: unknown; matched: number; total: number; problems: NarrowProblem[] }

function unwrap(t: z.ZodTypeAny): z.ZodTypeAny {
  for (let i = 0; i < 20; i++) {
    if (t instanceof z.ZodOptional || t instanceof z.ZodNullable) t = t.unwrap();
    else if (t instanceof z.ZodDefault) t = t.removeDefault();
    else if (t instanceof z.ZodEffects) t = t.innerType();
    else if (t instanceof z.ZodLazy) t = t.schema;
    else break;
  }
  return t;
}
function colType(t: z.ZodTypeAny): ColType | undefined {
  const u = unwrap(t);
  if (u instanceof z.ZodNumber) return 'number';
  if (u instanceof z.ZodString || u instanceof z.ZodEnum || (u instanceof z.ZodLiteral && typeof u.value === 'string')) return 'string';
  if (u instanceof z.ZodUnion && (u.options as z.ZodTypeAny[]).every(o => colType(o) === 'string')) return 'string';
  if (u instanceof z.ZodArray) { const e = colType(u.element); return e === 'string' || e === 'number' ? 'list' : undefined; }
  return undefined;
}

/** Typed columns of the records in a contract's collection (scalar strings/numbers and lists of them). */
export function collectionColumns(contract: DataContract): Record<string, ColType> | undefined {
  if (!contract.collection) return undefined;
  let t = unwrap(contract.schema as z.ZodTypeAny);
  for (const seg of contract.collection.split('.')) {
    if (!(t instanceof z.ZodObject)) return undefined;
    const next = (t.shape as Record<string, z.ZodTypeAny>)[seg];
    if (!next) return undefined;
    t = unwrap(next);
  }
  if (!(t instanceof z.ZodArray)) return undefined;
  const rec = unwrap(t.element);
  if (!(rec instanceof z.ZodObject)) return undefined;
  const out: Record<string, ColType> = {};
  for (const [k, v] of Object.entries(rec.shape as Record<string, z.ZodTypeAny>)) { const c = colType(v); if (c) out[k] = c; }
  return out;
}

const TABLE = 'Records';
/** Parse + type-check a query against a contract's collection; returns the checked condition or a positioned error. */
export function checkQuery(expr: string, contract: DataContract): { ok: true; cond: Cond } | { ok: false; error: LangError } {
  const columns = collectionColumns(contract);
  if (!columns) return { ok: false, error: { en: `${contract.id} has no record collection to filter`, pl: `${contract.id} nie ma kolekcji rekordów do filtrowania`, at: 0 } };
  try {
    const cond = parseCond(expr);
    new Checker({ tables: { [TABLE]: { columns } }, relationships: [] }).cond(cond, TABLE);
    return { ok: true, cond };
  } catch (e) {
    if (e instanceof MeasureError) return { ok: false, error: e.error };
    throw e;
  }
}

function getPath(v: unknown, path: string): unknown {
  let cur = v;
  for (const s of path.split('.')) { if (!cur || typeof cur !== 'object') return undefined; cur = (cur as Record<string, unknown>)[s]; }
  return cur;
}
function withPath(v: unknown, path: string, value: unknown): unknown {
  const [h, ...rest] = path.split('.');
  const base = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return { ...base, [h]: rest.length ? withPath(base[h], rest.join('.'), value) : value };
}

export function narrow(payload: unknown, contract: DataContract, filter: ConnectorFilter | undefined): NarrowResult {
  const problems: NarrowProblem[] = [];
  const recs = contract.collection ? getPath(payload, contract.collection) : undefined;
  if (!filter) return { payload, matched: Array.isArray(recs) ? recs.length : 0, total: Array.isArray(recs) ? recs.length : 0, problems };
  if (!contract.collection || !Array.isArray(recs)) {
    problems.push({ severity: 'warning', code: 'filter-no-collection', message: { en: `${contract.id} has no record collection – the filter is ignored`, pl: `${contract.id} nie ma kolekcji rekordów – filtr pominięto` } });
    return { payload, matched: 0, total: 0, problems };
  }
  let kept: unknown[];
  if (filter.kind === 'elements') {
    const key = contract.key ?? ((r: unknown) => String((r as { urn?: unknown })?.urn ?? ''));
    const have = new Set(recs.map(r => elementPart(key(r))));
    const want = new Set(filter.urns.map(elementPart));
    const unknown = filter.urns.filter(u => !have.has(elementPart(u)));
    if (unknown.length) problems.push({ severity: 'warning', code: 'filter-unknown-urn', urns: unknown, message: { en: `Not in the source: ${unknown.join(', ')}`, pl: `Brak w źródle: ${unknown.join(', ')}` } });
    kept = recs.filter(r => want.has(elementPart(key(r))));
  } else {
    const c = checkQuery(filter.expr, contract);
    if (!c.ok) {
      problems.push({ severity: 'error', code: 'filter-query', at: c.error.at, message: { en: c.error.en, pl: c.error.pl } });
      return { payload: withPath(payload, contract.collection, []), matched: 0, total: recs.length, problems };
    }
    const ev = new Evaluator({});
    kept = recs.filter(r => r && typeof r === 'object' && ev.test(c.cond, r as Record<string, unknown>));
  }
  if (!kept.length) problems.push({ severity: 'warning', code: 'filter-empty', message: { en: 'The filter matches no records', pl: 'Filtr nie pasuje do żadnego rekordu' } });
  let out = withPath(payload, contract.collection, kept);
  const hasStatus = kept.some(r => r && typeof r === 'object' && 'status' in (r as object));
  if (hasStatus && out && typeof out === 'object' && 'status' in (payload as object)) {
    const s = weakest(kept.map(r => (r as { status?: never }).status));
    out = { ...(out as object), ...(s ? { status: s } : {}) };
  }
  return { payload: out, matched: kept.length, total: recs.length, problems };
}
