// Kernel entry points of the measure language: checkMeasure / evaluateMeasure / standardMeasures, plus the
// compiled-expression cache (parse + type-check once per distinct expression text).
import type { MeasureDef, MeasureResult, SemanticTables } from '../api';
import { RELATIONSHIPS, TABLES } from '../semantic/schema';
import { Evaluator, elementPart, statusOf, textEq, type RootFilter, type RowV, type Tables, type Val } from './eval';
import { Checker, MeasureError, parseCond, parseExpr, type Cond, type Expr, type ExprType, type LangError, type LangSchema } from './lang';
import { STANDARD_MEASURES } from './standard';

/** The semantic model schema as the language sees it. */
export const SEMANTIC_SCHEMA: LangSchema = {
  tables: Object.fromEntries(Object.entries(TABLES).map(([k, t]) => [k, { columns: t.columns }])),
  relationships: RELATIONSHIPS,
};

export interface Compiled { ast: Expr; type: ExprType }
const cache = new Map<string, Compiled | { error: LangError }>();
const CACHE_MAX = 500;

export function compile(expr: string, schema: LangSchema = SEMANTIC_SCHEMA): Compiled {
  const hit = schema === SEMANTIC_SCHEMA ? cache.get(expr) : undefined;
  if (hit) { if ('error' in hit) throw new MeasureError(hit.error); return hit; }
  let out: Compiled | { error: LangError };
  try {
    const ast = parseExpr(expr);
    const type = new Checker(schema).expr(ast, null);
    if (type !== 'number' && type !== 'table') throw new MeasureError({ en: 'A measure must give a number – aggregate with sum/count/min/max/avg', pl: 'Miara musi dawać liczbę – użyj sum/count/min/max/avg', at: 0 });
    out = { ast, type };
  } catch (e) {
    if (!(e instanceof MeasureError)) throw e;
    out = { error: e.error };
  }
  if (schema === SEMANTIC_SCHEMA) { if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string); cache.set(expr, out); }
  if ('error' in out) throw new MeasureError(out.error);
  return out;
}

export function checkMeasure(expr: string): { ok: true; resultType: 'number' | 'table' } | { ok: false; error: { en: string; pl: string; at: number } } {
  try { const c = compile(expr); return { ok: true, resultType: c.type as 'number' | 'table' }; }
  catch (e) { if (e instanceof MeasureError) return { ok: false, error: e.error }; throw e; }
}

const keyMatch = (value: unknown, key: string) => typeof value === 'string' && textEq(value, key);
/** Does a row of `table` belong to room / level `key`? (grain filter on the root table of each aggregate) */
export function belongs(by: 'level' | 'room', key: string): RootFilter {
  return (table, row) => {
    const g = (k: string) => (Object.prototype.hasOwnProperty.call(row, k) ? row[k] : undefined);
    if (by === 'level') return table === 'Levels' ? keyMatch(g('id'), key) : keyMatch(g('level'), key);
    switch (table) {
      case 'Rooms': return keyMatch(g('urn'), key) || g('id') === key || String(g('number')) === key;
      case 'Surfaces': return keyMatch(g('room'), key);
      case 'Openings': { const rs = g('rooms'); return Array.isArray(rs) && rs.some(r => keyMatch(r, key)); }
      default: return false;
    }
  };
}

const UNIT_BY_SUFFIX: [RegExp, MeasureDef['unit']][] = [[/_m2$/, 'm2'], [/_m3$/, 'm3'], [/_mm$/, 'mm'], [/_m$/, 'm']];
function inferUnit(ast: Expr): MeasureDef['unit'] {
  const walk = (e: Expr): MeasureDef['unit'] | undefined => {
    switch (e.t) {
      case 'agg': return e.fn === 'count' ? 'pcs' : UNIT_BY_SUFFIX.find(([r]) => r.test(e.res?.column ?? ''))?.[1] ?? 'pcs';
      case 'bin': return walk(e.l) ?? walk(e.r);
      case 'neg': return walk(e.e);
      case 'call': return walk(e.args[0]);
      default: return undefined;
    }
  };
  return walk(ast) ?? 'pcs';
}

function result(v: Val, unit: MeasureDef['unit'], d = 6): MeasureResult {
  const r = (x: number) => { const f = 10 ** d, y = Math.round(x * f) / f; return Object.is(y, -0) ? 0 : y; };
  if (v.kind === 'num') return { value: r(v.v), status: statusOf(v.st), unit };
  const rows = [...v.rows].map(([key, x]) => ({ key, value: r(x.v), status: statusOf(x.st) }));
  return { value: r(rows.reduce((s, x) => s + x.value, 0)), status: statusOf(rows.flatMap(x => [x.status])), unit, rows };
}

/** Evaluate a measure over the semantic tables, optionally restricted to (or broken down by) a room or level.
 *  Throws MeasureError (with pl/en message and position) for an invalid expression – call checkMeasure first. */
export function evaluateMeasure(expr: string, tables: SemanticTables, filter?: { by?: 'level' | 'room'; key?: string }): MeasureResult {
  const { ast } = compile(expr);
  const unit = STANDARD_MEASURES.find(m => m.expr === expr)?.unit ?? inferUnit(ast);
  const data = tables as unknown as Tables;
  if (filter?.by && filter.key !== undefined) return result(new Evaluator(data, belongs(filter.by, filter.key)).value(ast, null), unit);
  const total = result(new Evaluator(data).value(ast, null), unit);
  if (!filter?.by) return total;
  const keys = filter.by === 'level'
    ? (data.Levels ?? []).map(r => String((r as RowV).id))
    : (data.Rooms ?? []).map(r => String((r as RowV).urn));
  const rows = keys.map(key => { const x = result(new Evaluator(data, belongs(filter.by!, key)).value(ast, null), unit); return { key, value: x.value, status: x.status }; });
  return { ...total, rows };
}

export const standardMeasures = (): MeasureDef[] => STANDARD_MEASURES.map(m => ({ ...m, label: { ...m.label }, grain: [...m.grain], ...(m.description ? { description: { ...m.description } } : {}) }));

export { MeasureError, elementPart };

// ───────────── row context (calculated columns, filters) ─────────────
const rowCache = new Map<string, Compiled | { error: LangError }>();
/** Parse + check an expression in the context of one row of `table` (column refs, n:1 navigations, correlated
 *  aggregates such as sum(Surfaces.netArea_m2 where kind = 'wall') on a Rooms row). */
export function compileRow(expr: string, table: string): Compiled {
  const k = `${table}\u0000${expr}`, hit = rowCache.get(k);
  if (hit) { if ('error' in hit) throw new MeasureError(hit.error); return hit; }
  let out: Compiled | { error: LangError };
  try {
    if (!SEMANTIC_SCHEMA.tables[table]) throw new MeasureError({ en: `Unknown table ${table}`, pl: `Nieznana tabela ${table}`, at: 0 });
    const ast = parseExpr(expr);
    const type = new Checker(SEMANTIC_SCHEMA).expr(ast, table);
    out = { ast, type };
  } catch (e) { if (!(e instanceof MeasureError)) throw e; out = { error: e.error }; }
  if (rowCache.size >= CACHE_MAX) rowCache.delete(rowCache.keys().next().value as string);
  rowCache.set(k, out);
  if ('error' in out) throw new MeasureError(out.error);
  return out;
}
export function checkRow(expr: string, table: string): { ok: true; type: ExprType } | { ok: false; error: LangError } {
  try { return { ok: true, type: compileRow(expr, table).type }; } catch (e) { if (e instanceof MeasureError) return { ok: false, error: e.error }; throw e; }
}
/** Row filter (condition) for `table`. */
export function compileFilter(cond: string, table: string): Cond {
  const c = parseCond(cond);
  new Checker(SEMANTIC_SCHEMA).cond(c, table);
  return c;
}
export function checkFilter(cond: string, table: string): { ok: true } | { ok: false; error: LangError } {
  try { compileFilter(cond, table); return { ok: true }; } catch (e) { if (e instanceof MeasureError) return { ok: false, error: e.error }; throw e; }
}
/** An evaluator over semantic tables (reuse it for all rows of one table – it caches relationship indexes). */
export const rowEvaluator = (tables: SemanticTables | Record<string, unknown>) => new Evaluator(tables as unknown as Tables);
/** Value of a compiled row expression: number, string or list (null when absent); status of what it aggregated. */
export function evalRow(ev: Evaluator, c: Compiled, row: RowV): { value: number | string | string[] | null; status?: string } {
  if (c.type === 'number' && c.ast.t !== 'path' && c.ast.t !== 'num') { const v = ev.value(c.ast, row); return v.kind === 'num' ? { value: v.v, ...(v.st.length ? { status: statusOf(v.st) } : {}) } : { value: null }; }
  return { value: ev.scalar(c.ast, row) };
}
