// The measure language (E11-F05-S02): a small typed expression language over the semantic tables – not DAX, not SQL.
//
//   measure   := expr
//   expr      := term (('+' | '-') term)*            term := factor (('*' | '/') factor)*
//   factor    := '-' factor | number | 'string' | '(' expr ')' | aggregate | fn '(' expr [',' number] ')' | path
//   aggregate := (sum | avg | min | max) '(' path [where cond] [by path (',' path)*] ')'
//              | count '(' path [where cond] [by path (',' path)*] ')'
//   cond      := cond or cond | cond and cond | not cond | '(' cond ')'
//              | expr (= | != | <> | < | <= | > | >=) expr | expr [not] in '(' literal (',' literal)* ')' | expr contains expr
//   path      := Table('.'Navigation)*['.'column]  |  (inside where/by) column | Navigation('.'Navigation)*'.'column
//
// Examples: "sum(Surfaces.netArea_m2 where kind = 'wall' and Room.id = 'R07')",
//           "sum(Rooms.Openings.area_m2 where kind = 'window') / sum(Rooms.area_m2) * 100",
//           "count(Rooms where count(Openings where kind = 'window') = 0)", "sum(Walls.netArea_m2 by level)".
// Parsed once (cached), type-checked against a schema (tables, typed columns, relationships), evaluated without eval.
// String equality also matches the element part of a URN: room = 'R07' matches 'ws/plan-l0#R07'.

export type ColType = 'number' | 'string' | 'list' | 'status';
export interface LangRelationship { name: string; from: string; to: string; fromColumn: string; toColumn: string; many: boolean }
export interface LangSchema { tables: Record<string, { columns: Record<string, ColType> }>; relationships: LangRelationship[] }
export interface LangError { en: string; pl: string; at: number }
export class MeasureError extends Error {
  constructor(readonly error: LangError) { super(`${error.en} (at ${error.at})`); }
}
const fail = (at: number, en: string, pl: string): never => { throw new MeasureError({ en, pl, at }); };

// ───────────── lexer ─────────────
type TokT = 'num' | 'str' | 'id' | 'op' | 'eof';
interface Tok { t: TokT; v: string; at: number }
const KEYWORDS = new Set(['where', 'by', 'and', 'or', 'not', 'in', 'contains']);
const ID0 = /[A-Za-z_À-ɏ]/, ID = /[A-Za-z0-9_À-ɏ]/;

export function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    const at = i;
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      let j = i; while (j < src.length && /[0-9]/.test(src[j])) j++;
      if (src[j] === '.' && /[0-9]/.test(src[j + 1] ?? '')) { j++; while (j < src.length && /[0-9]/.test(src[j])) j++; }
      if (/[eE]/.test(src[j] ?? '') && /[-+0-9]/.test(src[j + 1] ?? '')) { j++; if (/[-+]/.test(src[j])) j++; while (j < src.length && /[0-9]/.test(src[j])) j++; }
      out.push({ t: 'num', v: src.slice(i, j), at }); i = j; continue;
    }
    if (ch === "'" || ch === '"') {
      let j = i + 1, s = '';
      for (;;) {
        if (j >= src.length) fail(at, 'Unterminated text – close it with ' + ch, 'Niezamknięty tekst – zamknij go znakiem ' + ch);
        if (src[j] === ch) { if (src[j + 1] === ch) { s += ch; j += 2; continue; } break; }
        s += src[j++];
      }
      out.push({ t: 'str', v: s, at }); i = j + 1; continue;
    }
    if (ID0.test(ch)) {
      let j = i; while (j < src.length && ID.test(src[j])) j++;
      out.push({ t: 'id', v: src.slice(i, j), at }); i = j; continue;
    }
    const two = src.slice(i, i + 2);
    if (['!=', '<>', '<=', '>='].includes(two)) { out.push({ t: 'op', v: two === '<>' ? '!=' : two, at }); i += 2; continue; }
    if ('()+-*/,.=<>'.includes(ch)) { out.push({ t: 'op', v: ch, at }); i++; continue; }
    fail(at, `Unexpected character "${ch}"`, `Nieoczekiwany znak „${ch}”`);
  }
  out.push({ t: 'eof', v: '', at: src.length });
  return out;
}

// ───────────── AST ─────────────
export interface Seg { name: string; at: number }
export type AggFn = 'sum' | 'avg' | 'min' | 'max' | 'count';
export type Expr =
  | { t: 'num'; v: number; at: number }
  | { t: 'str'; v: string; at: number }
  | { t: 'path'; segs: Seg[]; at: number; res?: PathRes }
  | { t: 'bin'; op: '+' | '-' | '*' | '/'; l: Expr; r: Expr; at: number }
  | { t: 'neg'; e: Expr; at: number }
  | { t: 'agg'; fn: AggFn; src: Extract<Expr, { t: 'path' }>; where?: Cond; by?: Extract<Expr, { t: 'path' }>[]; at: number; res?: AggRes }
  | { t: 'call'; fn: 'round' | 'abs'; args: Expr[]; at: number };
export type Cond =
  | { t: 'and' | 'or'; l: Cond; r: Cond; at: number }
  | { t: 'not'; e: Cond; at: number }
  | { t: 'cmp'; op: '=' | '!=' | '<' | '<=' | '>' | '>='; l: Expr; r: Expr; at: number }
  | { t: 'in'; e: Expr; list: Expr[]; negate: boolean; at: number }
  | { t: 'contains'; l: Expr; r: Expr; at: number };
/** Resolved column path relative to a row: n:1 navigations then a column. */
export interface PathRes { navs: LangRelationship[]; column: string; type: ColType }
/** Resolved aggregate source: global table or correlated navigation from the current row; final table + column. */
export interface AggRes { root: string | null; navs: LangRelationship[]; table: string; column?: string }

const AGGS = new Set(['sum', 'avg', 'min', 'max', 'count']);
const FNS = new Set(['round', 'abs']);
const MAX_LEN = 4000, MAX_DEPTH = 64;

class Parser {
  i = 0; depth = 0;
  constructor(readonly toks: Tok[]) {}
  peek(o = 0) { return this.toks[Math.min(this.i + o, this.toks.length - 1)]; }
  next() { return this.toks[this.i++]; }
  isKw(v: string, o = 0) { const t = this.peek(o); return t.t === 'id' && t.v.toLowerCase() === v; }
  isOp(v: string) { const t = this.peek(); return t.t === 'op' && t.v === v; }
  expectOp(v: string) {
    const t = this.peek();
    if (t.t !== 'op' || t.v !== v) fail(t.at, `Expected "${v}"${t.t === 'eof' ? ' before the end' : `, found "${t.v}"`}`, `Oczekiwano „${v}”${t.t === 'eof' ? ' przed końcem' : `, jest „${t.v}”`}`);
    return this.next();
  }
  enter(at: number) { if (++this.depth > MAX_DEPTH) fail(at, 'Expression nested too deeply', 'Wyrażenie jest zbyt głęboko zagnieżdżone'); }
  expr(): Expr {
    let l = this.term();
    while (this.isOp('+') || this.isOp('-')) { const op = this.next(); l = { t: 'bin', op: op.v as '+' | '-', l, r: this.term(), at: op.at }; }
    return l;
  }
  term(): Expr {
    let l = this.factor();
    while (this.isOp('*') || this.isOp('/')) { const op = this.next(); l = { t: 'bin', op: op.v as '*' | '/', l, r: this.factor(), at: op.at }; }
    return l;
  }
  factor(): Expr {
    const tk = this.peek();
    this.enter(tk.at);
    try {
      if (tk.t === 'op' && tk.v === '-') { this.next(); return { t: 'neg', e: this.factor(), at: tk.at }; }
      if (tk.t === 'num') { this.next(); return { t: 'num', v: Number(tk.v), at: tk.at }; }
      if (tk.t === 'str') { this.next(); return { t: 'str', v: tk.v, at: tk.at }; }
      if (tk.t === 'op' && tk.v === '(') { this.next(); const e = this.expr(); this.expectOp(')'); return e; }
      if (tk.t === 'id' && !KEYWORDS.has(tk.v.toLowerCase())) {
        const name = tk.v.toLowerCase();
        if (this.peek(1).t === 'op' && this.peek(1).v === '(') {
          if (AGGS.has(name)) return this.aggregate();
          if (FNS.has(name)) {
            this.next(); this.next();
            const args = [this.expr()];
            while (this.isOp(',')) { this.next(); args.push(this.expr()); }
            this.expectOp(')');
            return { t: 'call', fn: name as 'round' | 'abs', args, at: tk.at };
          }
          fail(tk.at, `Unknown function "${tk.v}" (use sum, count, min, max, avg, round, abs)`, `Nieznana funkcja „${tk.v}” (dostępne: sum, count, min, max, avg, round, abs)`);
        }
        return this.path();
      }
      return fail(tk.at, tk.t === 'eof' ? 'Unexpected end of the expression' : `Unexpected "${tk.v}"`, tk.t === 'eof' ? 'Nieoczekiwany koniec wyrażenia' : `Nieoczekiwane „${tk.v}”`);
    } finally { this.depth--; }
  }
  path(): Extract<Expr, { t: 'path' }> {
    const first = this.next();
    if (first.t !== 'id') fail(first.at, 'Expected a table or column name', 'Oczekiwano nazwy tabeli lub kolumny');
    const segs: Seg[] = [{ name: first.v, at: first.at }];
    while (this.isOp('.')) {
      this.next();
      const s = this.next();
      if (s.t !== 'id') fail(s.at, 'Expected a name after "."', 'Oczekiwano nazwy po „.”');
      segs.push({ name: s.v, at: s.at });
    }
    return { t: 'path', segs, at: first.at };
  }
  aggregate(): Expr {
    const fnTok = this.next(); this.next();
    const src = this.path();
    let where: Cond | undefined, by: Extract<Expr, { t: 'path' }>[] | undefined;
    if (this.isKw('where')) { this.next(); where = this.cond(); }
    if (this.isKw('by')) {
      this.next();
      by = [this.path()];
      while (this.isOp(',')) { this.next(); by.push(this.path()); }
    }
    this.expectOp(')');
    return { t: 'agg', fn: fnTok.v.toLowerCase() as AggFn, src, ...(where ? { where } : {}), ...(by ? { by } : {}), at: fnTok.at };
  }
  cond(): Cond {
    let l = this.condAnd();
    while (this.isKw('or')) { const tk = this.next(); l = { t: 'or', l, r: this.condAnd(), at: tk.at }; }
    return l;
  }
  condAnd(): Cond {
    let l = this.condNot();
    while (this.isKw('and')) { const tk = this.next(); l = { t: 'and', l, r: this.condNot(), at: tk.at }; }
    return l;
  }
  condNot(): Cond {
    if (this.isKw('not')) { const tk = this.next(); this.enter(tk.at); try { return { t: 'not', e: this.condNot(), at: tk.at }; } finally { this.depth--; } }
    if (this.isOp('(')) {
      const save = this.i, depth = this.depth;
      try { this.next(); this.enter(this.peek().at); const c = this.cond(); this.depth--; this.expectOp(')'); return c; }
      catch { this.i = save; this.depth = depth; }
    }
    return this.comparison();
  }
  comparison(): Cond {
    const l = this.expr(), tk = this.peek();
    if (tk.t === 'op' && ['=', '!=', '<', '<=', '>', '>='].includes(tk.v)) { this.next(); return { t: 'cmp', op: tk.v as '=', l, r: this.expr(), at: tk.at }; }
    const negate = this.isKw('not') && this.isKw('in', 1);
    if (negate) this.next();
    if (this.isKw('in')) {
      const at = this.next().at;
      this.expectOp('(');
      const list = [this.expr()];
      while (this.isOp(',')) { this.next(); list.push(this.expr()); }
      this.expectOp(')');
      return { t: 'in', e: l, list, negate, at };
    }
    if (this.isKw('contains')) { const at = this.next().at; return { t: 'contains', l, r: this.expr(), at }; }
    return fail(tk.at, `Expected a comparison (=, !=, <, <=, >, >=, in, contains)${tk.t === 'eof' ? '' : `, found "${tk.v}"`}`, `Oczekiwano porównania (=, !=, <, <=, >, >=, in, contains)${tk.t === 'eof' ? '' : `, jest „${tk.v}”`}`);
  }
}

function guardLength(src: string) { if (src.length > MAX_LEN) fail(MAX_LEN, `Expression longer than ${MAX_LEN} characters`, `Wyrażenie dłuższe niż ${MAX_LEN} znaków`); }

export function parseExpr(src: string): Expr {
  guardLength(src);
  const p = new Parser(lex(src));
  if (p.peek().t === 'eof') fail(0, 'Empty expression', 'Puste wyrażenie');
  const e = p.expr();
  const tk = p.peek();
  if (tk.t !== 'eof') fail(tk.at, `Unexpected "${tk.v}" after the end of the expression`, `Nieoczekiwane „${tk.v}” po końcu wyrażenia`);
  return e;
}
export function parseCond(src: string): Cond {
  guardLength(src);
  const p = new Parser(lex(src));
  if (p.peek().t === 'eof') fail(0, 'Empty query', 'Puste zapytanie');
  const c = p.cond();
  const tk = p.peek();
  if (tk.t !== 'eof') fail(tk.at, `Unexpected "${tk.v}" after the end of the query`, `Nieoczekiwane „${tk.v}” po końcu zapytania`);
  return c;
}

// ───────────── type checker ─────────────
export type ExprType = 'number' | 'string' | 'list' | 'table';

function distance(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[b.length];
}
function suggest(name: string, options: string[]): string {
  const low = name.toLowerCase();
  let best = '', score = Infinity;
  for (const o of options) { const s = distance(low, o.toLowerCase()); if (s < score) { score = s; best = o; } }
  return score <= Math.max(2, Math.floor(name.length / 3)) ? best : '';
}
const colTypeToExpr = (c: ColType): ExprType => (c === 'status' ? 'string' : c);

export class Checker {
  constructor(readonly schema: LangSchema) {}
  table(name: string) { return this.schema.tables[name]; }
  rel(from: string, name: string) { return this.schema.relationships.find(r => r.from === from && r.name === name); }

  /** Resolve a column path in the context of `table` rows (n:1 navigations only). */
  column(p: Extract<Expr, { t: 'path' }>, table: string): PathRes {
    const segs = p.segs[0].name === table && p.segs.length > 1 ? p.segs.slice(1) : p.segs;
    const navs: LangRelationship[] = [];
    let cur = table;
    for (let k = 0; k < segs.length; k++) {
      const s = segs[k], last = k === segs.length - 1, cols = this.table(cur).columns;
      if (last) {
        const type = cols[s.name];
        if (!type) {
          const r = this.rel(cur, s.name);
          if (r) fail(s.at, `"${s.name}" is a relationship of ${cur}, not a column – add ".column"${r.many ? ' or aggregate it with sum/count' : ''}`, `„${s.name}” to relacja tabeli ${cur}, nie kolumna – dodaj „.kolumna”${r.many ? ' albo użyj sum/count' : ''}`);
          const hint = suggest(s.name, Object.keys(cols));
          fail(s.at, `Unknown column "${s.name}" in ${cur}${hint ? ` – did you mean "${hint}"?` : ''}`, `Nieznana kolumna „${s.name}” w tabeli ${cur}${hint ? ` – czy chodziło o „${hint}”?` : ''}`);
        }
        p.res = { navs, column: s.name, type };
        return p.res;
      }
      const r = this.rel(cur, s.name);
      if (!r) {
        const hint = suggest(s.name, this.schema.relationships.filter(x => x.from === cur).map(x => x.name));
        fail(s.at, `${cur} has no relationship "${s.name}"${hint ? ` – did you mean "${hint}"?` : ''}`, `Tabela ${cur} nie ma relacji „${s.name}”${hint ? ` – czy chodziło o „${hint}”?` : ''}`);
      }
      if (r!.many) fail(s.at, `"${s.name}" leads to many ${r!.to} rows – use an aggregate, e.g. count(${s.name}) or sum(${s.name}.…)`, `„${s.name}” prowadzi do wielu wierszy ${r!.to} – użyj agregatu, np. count(${s.name}) lub sum(${s.name}.…)`);
      navs.push(r!); cur = r!.to;
    }
    return fail(p.at, 'Empty path', 'Pusta ścieżka');
  }

  aggregate(e: Extract<Expr, { t: 'agg' }>, row: string | null): ExprType {
    const segs = e.src.segs;
    let root: string | null = null, cur: string, k = 0;
    const firstRel = row ? this.rel(row, segs[0].name) : undefined;
    if (firstRel) { cur = row!; }                                     // correlated: navigation from the current row
    else if (this.table(segs[0].name)) { root = segs[0].name; cur = root; k = 1; }
    else {
      const hint = suggest(segs[0].name, [...Object.keys(this.schema.tables), ...(row ? this.schema.relationships.filter(r => r.from === row).map(r => r.name) : [])]);
      return fail(segs[0].at, `Unknown table "${segs[0].name}"${hint ? ` – did you mean "${hint}"?` : ''}`, `Nieznana tabela „${segs[0].name}”${hint ? ` – czy chodziło o „${hint}”?` : ''}`);
    }
    const navs: LangRelationship[] = [];
    let column: string | undefined;
    for (; k < segs.length; k++) {
      const s = segs[k], r = this.rel(cur, s.name);
      if (r) { navs.push(r); cur = r.to; continue; }
      if (k === segs.length - 1 && this.table(cur).columns[s.name]) { column = s.name; break; }
      const hint = suggest(s.name, [...Object.keys(this.table(cur).columns), ...this.schema.relationships.filter(x => x.from === cur).map(x => x.name)]);
      fail(s.at, `${cur} has no column or relationship "${s.name}"${hint ? ` – did you mean "${hint}"?` : ''}`, `Tabela ${cur} nie ma kolumny ani relacji „${s.name}”${hint ? ` – czy chodziło o „${hint}”?` : ''}`);
    }
    if (e.fn === 'count') {
      if (column) fail(e.src.at, 'count() counts rows – give a table, e.g. count(Rooms where …)', 'count() liczy wiersze – podaj tabelę, np. count(Rooms where …)');
    } else {
      if (!column) fail(e.src.at, `${e.fn}() needs a number column, e.g. ${e.fn}(${cur}.${Object.entries(this.table(cur).columns).find(([, t]) => t === 'number')?.[0] ?? 'value'})`, `${e.fn}() wymaga kolumny liczbowej, np. ${e.fn}(${cur}.${Object.entries(this.table(cur).columns).find(([, t]) => t === 'number')?.[0] ?? 'wartość'})`);
      const t = this.table(cur).columns[column!];
      if (t !== 'number') fail(segs[segs.length - 1].at, `${e.fn}() needs a number column; ${cur}.${column} is ${t}`, `${e.fn}() wymaga kolumny liczbowej; ${cur}.${column} jest typu ${t}`);
    }
    e.res = { root, navs, table: cur, ...(column ? { column } : {}) };
    if (e.where) this.cond(e.where, cur);
    for (const b of e.by ?? []) {
      const r = this.column(b, cur);
      if (r.type === 'list') fail(b.at, 'Cannot group by a list column', 'Nie można grupować wg kolumny listowej');
    }
    return e.by?.length ? 'table' : 'number';
  }

  expr(e: Expr, row: string | null): ExprType {
    switch (e.t) {
      case 'num': return 'number';
      case 'str': return 'string';
      case 'path':
        if (!row) {
          if (this.table(e.segs[0].name)) fail(e.at, `"${e.segs.map(s => s.name).join('.')}" is a column of many rows – aggregate it, e.g. sum(${e.segs.map(s => s.name).join('.')})`, `„${e.segs.map(s => s.name).join('.')}” to kolumna wielu wierszy – użyj agregatu, np. sum(${e.segs.map(s => s.name).join('.')})`);
          fail(e.at, `Unknown name "${e.segs[0].name}" – start with a table (${Object.keys(this.schema.tables).join(', ')})`, `Nieznana nazwa „${e.segs[0].name}” – zacznij od tabeli (${Object.keys(this.schema.tables).join(', ')})`);
        }
        return colTypeToExpr(this.column(e, row!).type);
      case 'neg': { const t = this.expr(e.e, row); if (t !== 'number' && t !== 'table') fail(e.at, 'Minus needs a number', 'Minus wymaga liczby'); return t; }
      case 'bin': {
        const a = this.expr(e.l, row), b = this.expr(e.r, row);
        for (const [t, n] of [[a, e.l], [b, e.r]] as const) if (t !== 'number' && t !== 'table') fail(n.at, `"${e.op}" needs numbers, got ${t}`, `„${e.op}” wymaga liczb, jest ${t === 'string' ? 'tekst' : t}`);
        return a === 'table' || b === 'table' ? 'table' : 'number';
      }
      case 'call': {
        if (e.fn === 'round' && (e.args.length < 1 || e.args.length > 2)) fail(e.at, 'round(value, digits)', 'round(wartość, miejsca)');
        if (e.fn === 'abs' && e.args.length !== 1) fail(e.at, 'abs(value)', 'abs(wartość)');
        if (e.fn === 'round' && e.args[1] && e.args[1].t !== 'num') fail(e.args[1].at, 'round(): digits must be a number literal', 'round(): liczba miejsc musi być stałą');
        const t = this.expr(e.args[0], row);
        if (t !== 'number' && t !== 'table') fail(e.args[0].at, `${e.fn}() needs a number`, `${e.fn}() wymaga liczby`);
        return t;
      }
      case 'agg': {
        const t = this.aggregate(e, row);
        if (row && t === 'table') fail(e.at, 'by is not allowed inside a row condition', 'by nie jest dozwolone w warunku wiersza');
        return t;
      }
    }
  }

  cond(c: Cond, row: string): void {
    switch (c.t) {
      case 'and': case 'or': this.cond(c.l, row); this.cond(c.r, row); return;
      case 'not': this.cond(c.e, row); return;
      case 'cmp': {
        const a = this.expr(c.l, row), b = this.expr(c.r, row);
        if (a === 'list' || b === 'list') fail(c.at, 'Compare a list with "contains"', 'Listę porównuj za pomocą „contains”');
        if (a !== b) fail(c.at, `Cannot compare ${a} with ${b}`, `Nie można porównać ${a === 'string' ? 'tekstu' : 'liczby'} z ${b === 'string' ? 'tekstem' : 'liczbą'}`);
        if (a === 'string' && !['=', '!='].includes(c.op)) fail(c.at, `Text supports only = and != (got ${c.op})`, `Tekst obsługuje tylko = i != (jest ${c.op})`);
        return;
      }
      case 'in': {
        const a = this.expr(c.e, row);
        for (const x of c.list) {
          if (x.t !== 'num' && x.t !== 'str') fail(x.at, 'in (…) takes literal values', 'in (…) przyjmuje stałe wartości');
          if ((x.t === 'num' ? 'number' : 'string') !== a) fail(x.at, `Value of a different type than ${a}`, 'Wartość innego typu niż lewa strona');
        }
        return;
      }
      case 'contains': {
        const a = this.expr(c.l, row), b = this.expr(c.r, row);
        if (a !== 'list' && a !== 'string') fail(c.l.at, 'contains needs a list or text on the left', 'contains wymaga listy lub tekstu po lewej');
        if (b !== 'string') fail(c.r.at, 'contains needs text on the right', 'contains wymaga tekstu po prawej');
        return;
      }
    }
  }
}
