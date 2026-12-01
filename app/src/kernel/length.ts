// Dimension entry grammar (E11-F01-S03): '75+100+90cm', '2,65 m', '2650', '+52,6' (relative), '-10',
// '(75+100+90)cm', '3*90cm', '2650/2', "8'6\"". Polish decimal comma. Result in mm, quantised to 0.1 mm.
//
//   expr   := ws sign? sum
//   sum    := prod (('+' | '-') prod)*
//   prod   := factor (('*' | 'x' | '×' | '/') factor)*
//   factor := (number | '(' sum ')') unit? | imperial
//   unit   := 'mm' | 'cm' | 'dm' | 'm' | "'" | '"'
// A unit written after the last term applies to every term written without a unit ('75+100+90cm' = 265 cm).
// A product may carry at most one length unit (others are scalars); no unit anywhere means millimetres.
import { qmm } from './tolerance';

export type ParseLengthResult = { ok: true; mm: number; relative: boolean; expression: string } | { ok: false; error: { en: string; pl: string } };

const UNITS: Record<string, number> = { mm: 1, cm: 10, dm: 100, m: 1000, "'": 304.8, '"': 25.4, '′': 304.8, '″': 25.4 };
const MAX_MM = 1e7;

interface Q { v: number; unit?: number }   // unit = mm per unit when the quantity carries a length unit

class Parser {
  i = 0;
  constructor(readonly s: string) {}
  peek(): string { return this.s[this.i] ?? ''; }
  fail(en: string, pl: string): never { throw Object.assign(new Error(en), { pl, at: this.i }); }
  number(): number {
    const m = /^(\d+(?:[.,]\d*)?|[.,]\d+)/.exec(this.s.slice(this.i));
    if (!m) this.fail(`number expected at position ${this.i + 1}`, `oczekiwano liczby na pozycji ${this.i + 1}`);
    this.i += m[0].length;
    return Number(m[0].replace(',', '.'));
  }
  unit(): number | undefined {
    const m = /^(mm|cm|dm|m|'|"|′|″)/.exec(this.s.slice(this.i));
    if (!m) return undefined;
    this.i += m[0].length;
    return UNITS[m[0]];
  }
  factor(): Q {
    let q: Q;
    if (this.peek() === '(') {
      this.i++;
      const inner = this.sum();
      if (this.peek() !== ')') this.fail(`')' expected at position ${this.i + 1}`, `oczekiwano ')' na pozycji ${this.i + 1}`);
      this.i++;
      q = inner.unitless ? { v: inner.raw } : { v: inner.mm, unit: 1 };
      if (inner.unitless) { const u = this.unit(); if (u !== undefined) q = { v: inner.raw * u, unit: 1 }; }
      else if (/^(mm|cm|dm|m)/.test(this.s.slice(this.i))) this.fail('unit after a group that already has units', 'jednostka po nawiasie, który ma już jednostki');
      return q;
    }
    const v = this.number();
    const u = this.unit();
    q = u === undefined ? { v } : { v: v * u, unit: 1 };
    // imperial: 8'6" = 8 ft + 6 in
    if (u === UNITS["'"] && /^\d/.test(this.s.slice(this.i))) {
      const save = this.i, inch = this.number(), u2 = this.unit();
      if (u2 === UNITS['"']) q = { v: q.v + inch * u2, unit: 1 }; else this.i = save;
    }
    return q;
  }
  prod(): Q {
    let q = this.factor();
    for (;;) {
      const c = this.peek();
      if (c !== '*' && c !== 'x' && c !== '×' && c !== '/') return q;
      this.i++;
      const r = this.factor();
      if (c === '/') {
        if (r.unit !== undefined) this.fail('cannot divide by a length', 'nie można dzielić przez długość');
        if (r.v === 0) this.fail('division by zero', 'dzielenie przez zero');
        q = { ...q, v: q.v / r.v };
      } else {
        if (q.unit !== undefined && r.unit !== undefined) this.fail('two lengths multiplied give an area, not a length', 'iloczyn dwóch długości to pole, nie długość');
        q = { v: q.v * r.v, ...(q.unit !== undefined || r.unit !== undefined ? { unit: 1 } : {}) };
      }
    }
  }
  /** Sum: returns mm (unitless terms in mm unless a trailing unit says otherwise). */
  sum(): { mm: number; raw: number; unitless: boolean } {
    const terms: { sign: number; q: Q; end: number }[] = [];
    let sign = 1;
    if (this.peek() === '+' || this.peek() === '-') { sign = this.peek() === '-' ? -1 : 1; this.i++; }
    terms.push({ sign, q: this.prod(), end: this.i });
    while (this.peek() === '+' || this.peek() === '-') {
      const s = this.peek() === '-' ? -1 : 1; this.i++;
      terms.push({ sign: s, q: this.prod(), end: this.i });
    }
    const last = terms[terms.length - 1];
    // trailing unit of the last term (written directly at its end) applies to unitless terms
    const tail = last.q.unit !== undefined ? this.trailingUnit(last.end) : undefined;
    const unitless = terms.every(t => t.q.unit === undefined);
    let mm = 0, raw = 0;
    for (const t of terms) {
      raw += t.sign * t.q.v;
      mm += t.sign * (t.q.unit !== undefined ? t.q.v : t.q.v * (tail ?? 1));
    }
    return { mm, raw, unitless };
  }
  trailingUnit(end: number): number | undefined {
    const m = /(mm|cm|dm|m|'|"|′|″)$/.exec(this.s.slice(0, end));
    return m ? UNITS[m[1]] : undefined;
  }
}

/** Parse a dimension entry into millimetres (quantised to 0.1 mm). Never throws. */
export function parseLength(input: string): ParseLengthResult {
  const expression = String(input ?? '').trim();
  const s = expression.replace(/\s+/g, '').toLowerCase().replace(/−/g, '-');
  if (!s) return { ok: false, error: { en: 'empty value', pl: 'pusta wartość' } };
  if (/^[+-]?$/.test(s)) return { ok: false, error: { en: 'number expected', pl: 'oczekiwano liczby' } };
  const relative = /^[+-]/.test(s);
  try {
    const p = new Parser(s);
    const r = p.sum();
    if (p.i < s.length) p.fail(`unexpected '${s[p.i]}' at position ${p.i + 1}`, `nieoczekiwany znak '${s[p.i]}' na pozycji ${p.i + 1}`);
    if (!Number.isFinite(r.mm)) return { ok: false, error: { en: 'not a finite number', pl: 'wartość nie jest liczbą skończoną' } };
    if (Math.abs(r.mm) > MAX_MM) return { ok: false, error: { en: 'value out of range (over 10 km)', pl: 'wartość poza zakresem (ponad 10 km)' } };
    return { ok: true, mm: qmm(r.mm), relative, expression };
  } catch (e) {
    const err = e as Error & { pl?: string };
    return { ok: false, error: { en: err.message, pl: err.pl ?? err.message } };
  }
}
