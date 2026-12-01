// Field mapping on connectors whose contracts are compatible but not identical (E04-F02-S07): e.g. a Table
// (CSV columns) feeding a Quantities input. The mapping lives in `Connector.mapping` (consumer-owned):
//
//   { item: 'Nazwa', qty: 'Ilość', unit: 'Jm', waste: '=0.1' }
//      target field ─┘     source column ─┘          └─ '=' prefix: a constant
//
// Target fields are the fields of the target contract's collection record (Quantities → lines[]); source fields are
// Table column ids (or record keys of any other collection contract). Unmapped target fields are auto-matched by
// name/label (case- and accent-insensitive); a few have safe defaults (id ← row id, arrays ← [], status ← row status
// or 'assumed', derivation ← "column … of …"). Any other unmapped REQUIRED field blocks compute with a clear message.
// Pure TS + zod introspection; used by the engine (resolveConn), commands/core (canConnect) and the mapping dialog.
import type { z } from 'zod';
import type { DataContract } from '../contracts/types';

export interface FieldInfo {
  name: string;
  kind: 'string' | 'number' | 'boolean' | 'enum' | 'array' | 'object' | 'other';
  required: boolean;
  options?: string[];                               // enum values
}
export interface SourceField { id: string; label: string }

export interface FieldMapResult {
  ok: boolean;
  payload?: unknown;
  /** Required target fields with neither a mapping, an auto-match nor a default. */
  missing: string[];
  /** Per-row coercion problems and target schema violations (first few). */
  errors: string[];
  /** Effective mapping (explicit + auto-matched) – what the dialog pre-fills. */
  effective: Record<string, string>;
  rows: number;
}

// ---------------------------------------------------------------- zod introspection

type AnyZ = z.ZodTypeAny & { _def: Record<string, unknown> & { typeName?: string } };

function unwrap(s: AnyZ): { schema: AnyZ; optional: boolean } {
  let cur = s, optional = false;
  for (let guard = 0; guard < 20; guard++) {
    const tn = cur._def.typeName;
    if (tn === 'ZodOptional' || tn === 'ZodNullable') { optional = true; cur = cur._def.innerType as AnyZ; continue; }
    if (tn === 'ZodDefault') { optional = true; cur = cur._def.innerType as AnyZ; continue; }
    if (tn === 'ZodEffects') { cur = cur._def.schema as AnyZ; continue; }
    if (tn === 'ZodBranded' || tn === 'ZodReadonly' || tn === 'ZodCatch') { cur = (cur._def.type ?? cur._def.innerType) as AnyZ; continue; }
    if (tn === 'ZodLazy') { cur = (cur._def.getter as () => AnyZ)(); continue; }
    break;
  }
  return { schema: cur, optional };
}

function shapeOf(s: AnyZ): Record<string, AnyZ> | undefined {
  const u = unwrap(s).schema;
  if (u._def.typeName !== 'ZodObject') return undefined;
  const shape = u._def.shape as (() => Record<string, AnyZ>) | Record<string, AnyZ>;
  return typeof shape === 'function' ? shape() : shape;
}

function infoOf(name: string, s: AnyZ): FieldInfo {
  const { schema: u, optional } = unwrap(s);
  const tn = u._def.typeName;
  const kind: FieldInfo['kind'] = tn === 'ZodString' ? 'string' : tn === 'ZodNumber' ? 'number' : tn === 'ZodBoolean' ? 'boolean'
    : tn === 'ZodEnum' || tn === 'ZodLiteral' ? 'enum' : tn === 'ZodArray' ? 'array' : tn === 'ZodObject' || tn === 'ZodRecord' ? 'object' : 'other';
  const options = tn === 'ZodEnum' ? (u._def.values as string[]) : tn === 'ZodLiteral' ? [String(u._def.value)] : undefined;
  return { name, kind, required: !optional, ...(options ? { options } : {}) };
}

/** The record schema of a contract's collection (Quantities → lines[] element). */
function recordSchema(contract: DataContract): AnyZ | undefined {
  if (!contract.collection) return undefined;
  const shape = shapeOf(contract.schema as AnyZ);
  const arr = shape?.[contract.collection];
  if (!arr) return undefined;
  const u = unwrap(arr).schema;
  return u._def.typeName === 'ZodArray' ? (u._def.type as AnyZ) : undefined;
}

/** Fields of the target collection record, required first. */
export function targetFields(contract: DataContract): FieldInfo[] {
  const rec = recordSchema(contract);
  const shape = rec ? shapeOf(rec) : undefined;
  if (!shape) return [];
  const all = Object.entries(shape).map(([k, v]) => infoOf(k, v));
  return [...all.filter(f => f.required), ...all.filter(f => !f.required)];
}

// ---------------------------------------------------------------- source side

const isTable = (contract: DataContract | undefined): boolean => contract?.id === 'Table';

const labelText = (l: unknown): string => (typeof l === 'string' ? l : l && typeof l === 'object' ? String((l as { pl?: string; en?: string }).pl ?? (l as { en?: string }).en ?? '') : '');

function getPath(v: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), v);
}

/** Source columns/fields available for mapping. */
export function sourceFields(contract: DataContract | undefined, payload: unknown): SourceField[] {
  if (isTable(contract) || (payload && typeof payload === 'object' && Array.isArray((payload as { columns?: unknown }).columns))) {
    const cols = ((payload as { columns?: { id: string; label?: unknown }[] })?.columns ?? []);
    return cols.map(c => ({ id: c.id, label: labelText(c.label) || c.id }));
  }
  const recs = contract?.collection ? getPath(payload, contract.collection) : undefined;
  const keys = new Set<string>();
  if (Array.isArray(recs)) for (const r of recs.slice(0, 50)) if (r && typeof r === 'object') for (const [k, v] of Object.entries(r)) if (v === null || typeof v !== 'object') keys.add(k);
  return [...keys].map(k => ({ id: k, label: k }));
}

interface SourceRow { id: string; values: Record<string, unknown>; status?: string }

function sourceRows(contract: DataContract | undefined, payload: unknown): SourceRow[] {
  if (isTable(contract) || (payload && typeof payload === 'object' && Array.isArray((payload as { rows?: unknown }).rows) && Array.isArray((payload as { columns?: unknown }).columns))) {
    const rows = (payload as { rows?: { id: string; cells: Record<string, unknown>; status?: string }[] })?.rows ?? [];
    return rows.map(r => ({ id: r.id, values: r.cells ?? {}, ...(r.status ? { status: r.status } : {}) }));
  }
  const recs = contract?.collection ? getPath(payload, contract.collection) : undefined;
  if (!Array.isArray(recs)) return [];
  return recs.map((r, i) => {
    const o = (r ?? {}) as Record<string, unknown>;
    const id = contract?.key ? (() => { try { return contract.key!(r); } catch { return String(i + 1); } })() : String(o.id ?? i + 1);
    return { id, values: o, ...(typeof o.status === 'string' ? { status: o.status } : {}) };
  });
}

// ---------------------------------------------------------------- matching & coercion

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'l').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Polish/English synonyms used by the auto-match (target field → candidate source names). */
const SYNONYMS: Record<string, string[]> = {
  item: ['nazwa', 'pozycja', 'opis', 'name', 'description', 'material', 'element'],
  qty: ['ilosc', 'ilość', 'quantity', 'liczba', 'count', 'amount'],
  unit: ['jm', 'j.m.', 'jednostka', 'units', 'uom'],
  waste: ['zapas', 'odpad', 'naddatek'],
  product: ['produkt', 'sku', 'kod', 'code', 'indeks'],
  scope: ['zakres', 'pomieszczenie', 'room', 'rooms'],
  derivation: ['wyprowadzenie', 'formula', 'wzor', 'wzór', 'uwagi', 'notes'],
  id: ['lp', 'nr', 'no', 'number', 'key'],
};

export function autoMatch(fields: FieldInfo[], source: SourceField[], explicit: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = { ...explicit };
  const used = new Set(Object.values(explicit));
  for (const f of fields) {
    if (out[f.name] !== undefined) continue;
    const cands = [f.name, ...(SYNONYMS[f.name] ?? [])].map(norm);
    const hit = source.find(s => !used.has(s.id) && (cands.includes(norm(s.id)) || cands.includes(norm(s.label))));
    if (hit) { out[f.name] = hit.id; used.add(hit.id); }
  }
  return out;
}

const UNIT_ALIASES: Record<string, string> = { m2: 'm2', 'm²': 'm2', mkw: 'm2', szt: 'pcs', sztuk: 'pcs', pcs: 'pcs', pc: 'pcs', kpl: 'pcs', mb: 'm', m: 'm', m3: 'm3', 'm³': 'm3', kg: 'kg', opak: 'pack', op: 'pack', pack: 'pack', l: 'l', litr: 'l' };

function coerce(v: unknown, f: FieldInfo): { ok: true; value: unknown } | { ok: false; why: string } {
  if (v === undefined || v === null || v === '') return f.kind === 'array' ? { ok: true, value: [] } : { ok: false, why: 'empty' };
  switch (f.kind) {
    case 'number': {
      if (typeof v === 'number') return Number.isFinite(v) ? { ok: true, value: v } : { ok: false, why: 'not a number' };
      const s = String(v).replace(/\s| /g, '').replace(/[^0-9,.\-eE%]/g, '');
      const pct = s.endsWith('%');
      const n = Number(s.replace('%', '').replace(/,(?=\d{1,2}$)/, '.').replace(/,/g, ''));
      return Number.isFinite(n) ? { ok: true, value: pct ? n / 100 : n } : { ok: false, why: `"${String(v)}" is not a number` };
    }
    case 'boolean': return { ok: true, value: typeof v === 'boolean' ? v : /^(1|true|tak|yes|t|y|x)$/i.test(String(v).trim()) };
    case 'enum': {
      const s = String(v).trim();
      const opts = f.options ?? [];
      const direct = opts.find(o => o.toLowerCase() === s.toLowerCase());
      if (direct) return { ok: true, value: direct };
      const alias = UNIT_ALIASES[s.toLowerCase().replace(/\.$/, '')];
      if (alias && opts.includes(alias)) return { ok: true, value: alias };
      const n = opts.find(o => norm(o) === norm(s));
      return n ? { ok: true, value: n } : { ok: false, why: `"${s}" is not one of ${opts.join(', ')}` };
    }
    case 'array': return { ok: true, value: Array.isArray(v) ? v : String(v).split(/[;|,]/).map(x => x.trim()).filter(Boolean) };
    case 'string': return { ok: true, value: String(v) };
    default: return { ok: true, value: v };
  }
}

function defaultFor(f: FieldInfo, row: SourceRow, ctx: { sourceName: string; mapping: Record<string, string> }): { has: boolean; value?: unknown } {
  if (f.name === 'id') return { has: true, value: row.id };
  if (f.kind === 'array') return { has: true, value: [] };
  if (f.name === 'status' && f.kind === 'enum') {
    const st = row.status && f.options?.includes(row.status) ? row.status : f.options?.includes('assumed') ? 'assumed' : undefined;
    return st ? { has: true, value: st } : { has: false };
  }
  if (f.name === 'derivation' && f.kind === 'string') {
    const cols = Object.entries(ctx.mapping).filter(([, v]) => !v.startsWith('=')).map(([k, v]) => `${k}←${v}`).join(', ');
    return { has: true, value: `${ctx.sourceName} wiersz ${row.id}${cols ? ` (${cols})` : ''}` };
  }
  return { has: false };
}

/** Is a field mapping possible from `src` to `dst`? Table → any collection contract always; other collections only with an explicit mapping. */
export function isMappable(src: DataContract | undefined, dst: DataContract | undefined, hasExplicitMapping = false): boolean {
  if (!src || !dst || src.id === dst.id || !dst.collection || !recordSchema(dst)) return false;
  return isTable(src) || (hasExplicitMapping && !!src.collection);
}

/** Map a source payload to the target contract. Pure and deterministic. */
export function applyFieldMapping(src: DataContract | undefined, dst: DataContract, payload: unknown, mapping: Record<string, string> | undefined,
  opts: { sourceName?: string; limit?: number } = {}): FieldMapResult {
  const fields = targetFields(dst);
  const effective = autoMatch(fields, sourceFields(src, payload), Object.fromEntries(Object.entries(mapping ?? {}).filter(([, v]) => v !== '')));
  const rows = sourceRows(src, payload);
  const take = opts.limit ? rows.slice(0, opts.limit) : rows;
  const ctx = { sourceName: opts.sourceName ?? src?.id ?? 'źródło', mapping: effective };
  const probe: SourceRow = rows[0] ?? { id: '1', values: {} };
  const missing = fields.filter(f => f.required && effective[f.name] === undefined && !defaultFor(f, probe, ctx).has).map(f => f.name);
  const errors: string[] = [];
  if (missing.length) return { ok: false, missing, errors, effective, rows: rows.length };
  const records = take.map(row => {
    const rec: Record<string, unknown> = {};
    for (const f of fields) {
      const m = effective[f.name];
      if (m === undefined) { const d = defaultFor(f, row, ctx); if (d.has) rec[f.name] = d.value; continue; }
      const raw = m.startsWith('=') ? m.slice(1) : row.values[m];
      const c = coerce(raw, f);
      if (c.ok) rec[f.name] = c.value;
      else if (f.required) { const d = defaultFor(f, row, ctx); if (d.has) rec[f.name] = d.value; else if (errors.length < 5) errors.push(`wiersz ${row.id}: ${f.name} ← ${m}: ${c.why}`); }
    }
    return rec;
  });
  const top: Record<string, unknown> = { [dst.collection!]: records };
  const srcStatus = (payload as { status?: unknown })?.status;
  if (typeof srcStatus === 'string') top.status = srcStatus;
  const v = dst.schema.safeParse(top);
  if (!v.success) {
    for (const i of v.error.issues.slice(0, 5 - Math.min(errors.length, 5))) errors.push(`${i.path.join('.') || '(root)'}: ${i.message}`);
    return { ok: false, missing, errors, effective, rows: rows.length, payload: top };
  }
  return errors.length ? { ok: false, missing, errors, effective, rows: rows.length, payload: v.data } : { ok: true, missing, errors, effective, rows: rows.length, payload: v.data };
}

/** Human message for a failed mapping (Polish UI copy). */
export function fieldMapMessage(r: FieldMapResult, port: string): string {
  if (r.missing.length) return `Mapowanie pól wejścia „${port}”: brak przypisania dla wymaganych pól: ${r.missing.join(', ')}. Otwórz „Edytuj mapowanie…”.`;
  return `Mapowanie pól wejścia „${port}”: ${r.errors.join('; ')}`;
}
