// Units checking for calculated fields (E26-F01-S04). A unit is a dimension vector (length L, currency C) plus the
// decimal scale of the stored number relative to metres (mm: L1 s−3, m²: L2 s0, mm²: L2 s−6). Column units come
// from the column name suffix (_mm, _m, _m2, _m3, _pct, _PLN) or an explicit map. Rules:
//   + −   same dimension and scale (a bare number adopts the other side): "m² + m" and "mm + m" are errors;
//   × ÷   dimensions add/subtract; × or ÷ by a power of ten rescales (width_mm / 1000 → m), other numbers keep the unit;
//   sum/min/max/avg keep the column unit, count() is a pure number; round/abs keep the unit.
// The result is compared with the column's declared unit ('m²', 'mm', 'zł', '%', 'szt.'…). Errors carry the
// position (character index) so the editor shows them inline.
import { MeasureError, parseExpr, type Expr } from '../../kernel/measure/lang';

export interface Unit { L: number; C: number; s: number }
type U = Unit | 'any' | { lit: number };
export interface UnitError { en: string; pl: string; at: number }

export const DIMLESS: Unit = { L: 0, C: 0, s: 0 };
const SUFFIX: [RegExp, Unit][] = [[/_mm$/, { L: 1, C: 0, s: -3 }], [/_cm$/, { L: 1, C: 0, s: -2 }], [/_m$/, { L: 1, C: 0, s: 0 }], [/_m2$/, { L: 2, C: 0, s: 0 }],
  [/_m3$/, { L: 3, C: 0, s: 0 }], [/(_pct|Pct)$/, DIMLESS], [/_PLN$/, { L: 0, C: 1, s: 0 }], [/_PLNm2$/, { L: -2, C: 1, s: 0 }]];

export function unitOfColumn(name: string, explicit?: Record<string, Unit>): Unit | undefined {
  if (explicit?.[name]) return explicit[name];
  return SUFFIX.find(([r]) => r.test(name))?.[1];
}

/** Parse a declared display unit ('m²', 'm2', 'mm', 'zł/m²', '%', 'szt.'); undefined when not a physical unit we know. */
export function parseUnit(text: string | undefined): Unit | undefined {
  if (text === undefined) return undefined;
  const t = text.trim().toLowerCase().replace('²', '2').replace('³', '3').replace(/\s/g, '');
  const table: Record<string, Unit> = {
    '': DIMLESS, '%': DIMLESS, 'szt.': DIMLESS, szt: DIMLESS, pcs: DIMLESS, '-': DIMLESS,
    mm: { L: 1, C: 0, s: -3 }, cm: { L: 1, C: 0, s: -2 }, m: { L: 1, C: 0, s: 0 }, mm2: { L: 2, C: 0, s: -6 }, cm2: { L: 2, C: 0, s: -4 }, m2: { L: 2, C: 0, s: 0 }, m3: { L: 3, C: 0, s: 0 },
    'zł': { L: 0, C: 1, s: 0 }, pln: { L: 0, C: 1, s: 0 }, 'zł/m2': { L: -2, C: 1, s: 0 }, 'pln/m2': { L: -2, C: 1, s: 0 }, 'zł/m': { L: -1, C: 1, s: 0 },
  };
  return table[t];
}

export function formatUnit(u: Unit, locale: 'pl' | 'en' = 'pl'): string {
  const cur = locale === 'pl' ? 'zł' : 'PLN';
  const len = (L: number, s: number) => {
    if (!L) return '';
    const per = s / L;
    const base = per === -3 ? 'mm' : per === -2 ? 'cm' : per === 0 ? 'm' : `10^${s}·m`;
    return Math.abs(L) === 1 ? base : `${base}${Math.abs(L) === 2 ? '²' : Math.abs(L) === 3 ? '³' : `^${Math.abs(L)}`}`;
  };
  if (!u.L && !u.C) return locale === 'pl' ? 'liczba' : 'number';
  if (u.C && u.L < 0) return `${u.C === 1 ? cur : `${cur}^${u.C}`}/${len(-u.L, -u.s)}`;
  return [u.C ? (u.C === 1 ? cur : `${cur}^${u.C}`) : '', u.L > 0 ? len(u.L, u.s) : ''].filter(Boolean).join('·');
}

const same = (a: Unit, b: Unit) => a.L === b.L && a.C === b.C;
const isLit = (u: U): u is { lit: number } => typeof u === 'object' && 'lit' in u;
const pow10 = (v: number) => { if (v <= 0) return null; const k = Math.log10(v); return Math.abs(k - Math.round(k)) < 1e-9 ? Math.round(k) : null; };
const asUnit = (u: U): Unit | 'any' => (isLit(u) ? DIMLESS : u);

/** Infer the unit of an expression; throws UnitError on a mismatch. `column(name)` gives the unit of a column
 *  (last path segment); unknown columns are 'any'. */
export function inferUnit(e: Expr, column: (name: string) => Unit | undefined): U {
  const err = (at: number, en: string, pl: string): never => { throw Object.assign(new Error(en), { unitError: { en, pl, at } }); };
  switch (e.t) {
    case 'num': return { lit: e.v };
    case 'str': return 'any';
    case 'path': return column(e.segs[e.segs.length - 1].name) ?? 'any';
    case 'agg': return e.fn === 'count' ? DIMLESS : (column(e.src.segs[e.src.segs.length - 1].name) ?? 'any');
    case 'neg': return inferUnit(e.e, column);
    case 'call': return inferUnit(e.args[0], column);
    case 'bin': {
      const a = inferUnit(e.l, column), b = inferUnit(e.r, column);
      if (e.op === '+' || e.op === '-') {
        if (a === 'any' || isLit(a)) return isLit(a) && isLit(b) ? { lit: e.op === '+' ? a.lit + b.lit : a.lit - b.lit } : b;
        if (b === 'any' || isLit(b)) return a;
        if (!same(a, b)) err(e.at, `Cannot ${e.op === '+' ? 'add' : 'subtract'} ${formatUnit(b, 'en')} ${e.op === '+' ? 'to' : 'from'} ${formatUnit(a, 'en')}`, `Nie można ${e.op === '+' ? 'dodać' : 'odjąć'} ${formatUnit(b)} ${e.op === '+' ? 'do' : 'od'} ${formatUnit(a)}`);
        if (a.s !== b.s) err(e.at, `Different scales: ${formatUnit(a, 'en')} and ${formatUnit(b, 'en')} – convert (e.g. / 1000)`, `Różne skale: ${formatUnit(a)} i ${formatUnit(b)} – przelicz (np. / 1000)`);
        return a;
      }
      if (isLit(a) && isLit(b)) return { lit: e.op === '*' ? a.lit * b.lit : a.lit / b.lit };
      if (a === 'any' || b === 'any') return 'any';
      const k = isLit(b) ? pow10(b.lit) : null, kl = isLit(a) ? pow10(a.lit) : null;
      const ua = asUnit(a) as Unit, ub = asUnit(b) as Unit;
      if (e.op === '*') {
        const r = { L: ua.L + ub.L, C: ua.C + ub.C, s: ua.s + ub.s };
        if (isLit(b) && k !== null && ua.L) r.s -= k;           // m × 1000 → mm
        if (isLit(a) && kl !== null && ub.L) r.s -= kl;
        return r;
      }
      const r = { L: ua.L - ub.L, C: ua.C - ub.C, s: ua.s - ub.s };
      if (isLit(b) && k !== null && ua.L) r.s += k;             // mm ÷ 1000 → m
      return r;
    }
  }
}

/** Check an expression against a declared unit. Returns the inferred unit or an error with position. */
export function checkUnits(expr: string, column: (name: string) => Unit | undefined, declared?: string): { ok: true; unit?: Unit } | { ok: false; error: UnitError } {
  let ast: Expr;
  try { ast = parseExpr(expr); } catch (e) { if (e instanceof MeasureError) return { ok: false, error: e.error }; throw e; }
  let u: U;
  try { u = inferUnit(ast, column); } catch (e) { const ue = (e as { unitError?: UnitError }).unitError; if (ue) return { ok: false, error: ue }; throw e; }
  const unit = isLit(u) ? DIMLESS : u === 'any' ? undefined : u;
  const want = parseUnit(declared);
  if (unit && want && (!same(unit, want) || (unit.L !== 0 && unit.s !== want.s)))
    return { ok: false, error: { en: `The expression gives ${formatUnit(unit, 'en')}, the column is in ${declared}`, pl: `Wyrażenie daje ${formatUnit(unit)}, a kolumna ma jednostkę ${declared}`, at: 0 } };
  return { ok: true, ...(unit ? { unit } : {}) };
}
