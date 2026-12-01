// Evaluation of checked measure expressions over in-memory tables. No eval, no prototype access (columns are
// read with hasOwnProperty), bounded work (indexes per relationship are built once per evaluation).
import type { Status } from '../api';
import { weakestStatus } from '../building/cells';
import type { AggRes, Cond, Expr, LangRelationship, PathRes } from './lang';

export type RowV = Record<string, unknown>;
export type Tables = Record<string, RowV[] | undefined>;
type Scalar = number | string | string[] | null;
export interface NumV { kind: 'num'; v: number; st: Status[] }
export interface TabV { kind: 'tab'; rows: Map<string, { v: number; st: Status[] }> }
export type Val = NumV | TabV;

const own = (r: RowV, k: string): unknown => (Object.prototype.hasOwnProperty.call(r, k) ? r[k] : undefined);
const asList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v === undefined || v === null || v === '' ? [] : [String(v)]);
/** URN element part: 'ws/plan#R07.S2' → 'R07.S2'. */
export const elementPart = (s: string): string => { const i = s.lastIndexOf('#'); return i >= 0 ? s.slice(i + 1) : s; };
/** Text equality that also matches the element part of a URN. */
export const textEq = (a: string, b: string): boolean => a === b || (a.includes('#') && !b.includes('#') && elementPart(a) === b) || (b.includes('#') && !a.includes('#') && elementPart(b) === a);

/** Restricts root tables to one room / level (measure grain). */
export type RootFilter = (table: string, row: RowV) => boolean;

export class Evaluator {
  private index = new Map<LangRelationship, Map<string, RowV[]>>();
  constructor(readonly tables: Tables, readonly rootFilter?: RootFilter) {}
  rows(table: string): RowV[] { const t = this.tables[table]; return Array.isArray(t) ? t : []; }

  /** Rows of `rel.to` related to `row`. */
  follow(rel: LangRelationship, row: RowV): RowV[] {
    let idx = this.index.get(rel);
    if (!idx) {
      idx = new Map();
      for (const r of this.rows(rel.to)) for (const k of asList(own(r, rel.toColumn))) (idx.get(k) ?? idx.set(k, []).get(k)!).push(r);
      this.index.set(rel, idx);
    }
    const out: RowV[] = [], seen = new Set<RowV>();
    for (const k of asList(own(row, rel.fromColumn))) for (const r of idx.get(k) ?? []) if (!seen.has(r)) { seen.add(r); out.push(r); }
    return out;
  }

  column(res: PathRes, row: RowV): Scalar {
    let cur: RowV | undefined = row;
    for (const n of res.navs) { cur = this.follow(n, cur)[0]; if (!cur) return null; }
    const v = own(cur, res.column);
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'string') return v;
    if (Array.isArray(v)) return v.map(String);
    return null;
  }

  private source(res: AggRes, row: RowV | null): RowV[] {
    let set: RowV[];
    if (res.root) set = this.rows(res.root).filter(r => !this.rootFilter || this.rootFilter(res.root!, r));
    else set = row ? [row] : [];
    for (const n of res.navs) {
      const next: RowV[] = [], seen = new Set<RowV>();
      for (const r of set) for (const x of this.follow(n, r)) if (!seen.has(x)) { seen.add(x); next.push(x); }
      set = next;
    }
    return set;
  }

  aggregate(e: Extract<Expr, { t: 'agg' }>, row: RowV | null): Val {
    const res = e.res!;
    const rows = this.source(res, row).filter(r => !e.where || this.test(e.where, r));
    const fold = (rs: RowV[]): { v: number; st: Status[] } => {
      const st = rs.map(r => own(r, 'status') as Status | undefined).filter((s): s is Status => typeof s === 'string');
      if (e.fn === 'count') return { v: rs.length, st };
      const xs = rs.map(r => own(r, res.column!)).filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
      if (!xs.length) return { v: 0, st };
      const v = e.fn === 'sum' ? xs.reduce((a, b) => a + b, 0) : e.fn === 'avg' ? xs.reduce((a, b) => a + b, 0) / xs.length : e.fn === 'min' ? Math.min(...xs) : Math.max(...xs);
      return { v, st };
    };
    if (!e.by?.length) return { kind: 'num', ...fold(rows) };
    const groups = new Map<string, RowV[]>();
    for (const r of rows) {
      const key = e.by.map(b => { const v = this.column(b.res!, r); return v === null ? '' : String(v); }).join(' · ');
      (groups.get(key) ?? groups.set(key, []).get(key)!).push(r);
    }
    return { kind: 'tab', rows: new Map([...groups.entries()].sort(([a], [b]) => a.localeCompare(b, 'pl', { numeric: true })).map(([k, rs]) => [k, fold(rs)])) };
  }

  /** Scalar value of an expression in a row context (where clauses). */
  scalar(e: Expr, row: RowV): Scalar {
    switch (e.t) {
      case 'num': return e.v;
      case 'str': return e.v;
      case 'path': return this.column(e.res!, row);
      default: { const v = this.value(e, row); return v.kind === 'num' ? v.v : null; }
    }
  }

  value(e: Expr, row: RowV | null): Val {
    switch (e.t) {
      case 'num': return { kind: 'num', v: e.v, st: [] };
      case 'str': return { kind: 'num', v: 0, st: [] };
      case 'path': { const v = row ? this.column(e.res!, row) : null; return { kind: 'num', v: typeof v === 'number' ? v : 0, st: [] }; }
      case 'agg': return this.aggregate(e, row);
      case 'neg': return map1(this.value(e.e, row), x => -x);
      case 'call': {
        const v = this.value(e.args[0], row);
        if (e.fn === 'abs') return map1(v, Math.abs);
        const d = e.args[1]?.t === 'num' ? Math.max(0, Math.min(10, Math.round(e.args[1].v))) : 0, f = 10 ** d;
        return map1(v, x => { const r = Math.round(x * f) / f; return Object.is(r, -0) ? 0 : r; });
      }
      case 'bin': {
        const op = e.op, f = (a: number, b: number) => (op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : b === 0 ? 0 : a / b);
        return map2(this.value(e.l, row), this.value(e.r, row), f);
      }
    }
  }

  test(c: Cond, row: RowV): boolean {
    switch (c.t) {
      case 'and': return this.test(c.l, row) && this.test(c.r, row);
      case 'or': return this.test(c.l, row) || this.test(c.r, row);
      case 'not': return !this.test(c.e, row);
      case 'cmp': {
        const a = this.scalar(c.l, row), b = this.scalar(c.r, row);
        if (a === null || b === null || Array.isArray(a) || Array.isArray(b)) return c.op === '!=' ? a !== b : false;
        if (typeof a === 'string' || typeof b === 'string') { const eq = textEq(String(a), String(b)); return c.op === '=' ? eq : c.op === '!=' ? !eq : false; }
        const eps = 1e-9;
        switch (c.op) { case '=': return Math.abs(a - b) <= eps; case '!=': return Math.abs(a - b) > eps; case '<': return a < b - eps; case '<=': return a <= b + eps; case '>': return a > b + eps; case '>=': return a >= b - eps; }
        return false;
      }
      case 'in': {
        const a = this.scalar(c.e, row);
        const hit = a !== null && !Array.isArray(a) && c.list.some(x => (x.t === 'num' && typeof a === 'number' ? Math.abs(a - x.v) <= 1e-9 : x.t === 'str' && typeof a === 'string' ? textEq(a, x.v) : false));
        return c.negate ? !hit : hit;
      }
      case 'contains': {
        const a = this.scalar(c.l, row), b = this.scalar(c.r, row);
        if (typeof b !== 'string') return false;
        if (Array.isArray(a)) return a.some(x => textEq(x, b));
        return typeof a === 'string' ? a.toLowerCase().includes(b.toLowerCase()) : false;
      }
    }
  }
}

function map1(v: Val, f: (x: number) => number): Val {
  return v.kind === 'num' ? { kind: 'num', v: f(v.v), st: v.st } : { kind: 'tab', rows: new Map([...v.rows].map(([k, r]) => [k, { v: f(r.v), st: r.st }])) };
}
function map2(a: Val, b: Val, f: (x: number, y: number) => number): Val {
  if (a.kind === 'num' && b.kind === 'num') return { kind: 'num', v: f(a.v, b.v), st: [...a.st, ...b.st] };
  const keys = new Set([...(a.kind === 'tab' ? a.rows.keys() : []), ...(b.kind === 'tab' ? b.rows.keys() : [])]);
  const get = (x: Val, k: string) => (x.kind === 'num' ? { v: x.v, st: x.st } : x.rows.get(k) ?? { v: 0, st: [] });
  return { kind: 'tab', rows: new Map([...keys].sort((p, q) => p.localeCompare(q, 'pl', { numeric: true })).map(k => { const x = get(a, k), y = get(b, k); return [k, { v: f(x.v, y.v), st: [...x.st, ...y.st] }]; })) };
}

export const statusOf = (st: Status[]): Status => weakestStatus(st);
