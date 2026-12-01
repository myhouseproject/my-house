// Dimension entry parser with the signature of Kernel.parseLength (kernel/api.ts), used by every value box.
// Grammar (system-design §5.3 / ux.md §6.3):
//   entry   := sign? sum                      a leading sign makes the entry relative ('+52,6', '-10')
//   sum     := product (('+' | '-') product)*
//   product := factor (('*' | 'x' | '/') factor)*     only the first factor of a product carries a length unit
//   factor  := number unit? | '(' sum ')' unit?
//   number  := digits ((',' | '.') digits)?   Polish decimal comma; spaces / NBSP are thousands separators
//   unit    := 'mm' | 'cm' | 'm'
// A trailing unit applies to every term without its own unit ('75+100+90cm' = 2650 mm). Result in mm, 0.1 mm.
export type ParseLengthResult =
  | { ok: true; mm: number; relative: boolean; expression: string }
  | { ok: false; error: { en: string; pl: string } };

const UNIT: Record<string, number> = { mm: 1, cm: 10, m: 1000 };

type Tok = { t: 'num'; v: number } | { t: 'unit'; u: string } | { t: 'op'; o: string } | { t: '('} | { t: ')' };

function tokenize(s: string): Tok[] | string {
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\d/.test(c) || ((c === ',' || c === '.') && /\d/.test(s[i + 1] ?? ''))) {
      let j = i, seenSep = false;
      while (j < s.length && (/\d/.test(s[j]) || (!seenSep && (s[j] === ',' || s[j] === '.') && /\d/.test(s[j + 1] ?? '')))) { if (s[j] === ',' || s[j] === '.') seenSep = true; j++; }
      out.push({ t: 'num', v: Number(s.slice(i, j).replace(',', '.')) }); i = j; continue;
    }
    if (s.startsWith('mm', i)) { out.push({ t: 'unit', u: 'mm' }); i += 2; continue; }
    if (s.startsWith('cm', i)) { out.push({ t: 'unit', u: 'cm' }); i += 2; continue; }
    if (c === 'm') { out.push({ t: 'unit', u: 'm' }); i++; continue; }
    if ('+-*/x×'.includes(c)) { out.push({ t: 'op', o: c === '×' || c === 'x' ? '*' : c }); i++; continue; }
    if (c === '(' || c === ')') { out.push({ t: c }); i++; continue; }
    return c;
  }
  return out;
}

interface Term { value: number; unit: string | null }

/** Parse '75+100+90cm', '2,65 m', '2650', '+52,6', '2680-12', '3*900' → mm. */
export function parseLength(input: string): ParseLengthResult {
  const expression = input.trim();
  const bad = (pl: string, en: string): ParseLengthResult => ({ ok: false, error: { pl, en } });
  const s = expression.toLowerCase().replace(/[\s  ]+/g, '').replace(/−/g, '-');
  if (!s) return bad('Wpisz wartość, np. 2650, 265cm, +52,6', 'Enter a value, e.g. 2650, 265cm, +52.6');
  const tk = tokenize(s);
  if (typeof tk === 'string') return bad(`Nieznany znak „${tk}”`, `Unknown character "${tk}"`);
  const toks: Tok[] = tk;
  let i = 0;
  const peek = () => toks[i];
  let relative = false;
  let lead = 1;
  if (peek()?.t === 'op' && ((peek() as { o: string }).o === '+' || (peek() as { o: string }).o === '-')) { relative = true; lead = (peek() as { o: string }).o === '-' ? -1 : 1; i++; }

  const factor = (): Term | string => {
    const t = toks[i];
    if (!t) return 'end';
    let term: Term;
    if (t.t === 'num') { i++; term = { value: t.v, unit: null }; }
    else if (t.t === '(') {
      i++;
      const inner = sum();
      if (typeof inner === 'string') return inner;
      if (toks[i]?.t !== ')') return 'paren';
      i++;
      term = inner;
    } else return 'factor';
    const u = toks[i];
    if (u?.t === 'unit') { i++; term = { value: term.unit ? term.value * UNIT[term.unit] / UNIT[u.u] : term.value, unit: u.u }; }
    return term;
  };
  const product = (): Term | string => {
    const first = factor();
    if (typeof first === 'string') return first;
    let { value } = first;
    const unit = first.unit;
    while (toks[i]?.t === 'op' && ((toks[i] as { o: string }).o === '*' || (toks[i] as { o: string }).o === '/')) {
      const op = (toks[i] as { o: string }).o; i++;
      const f = factor();
      if (typeof f === 'string') return f;
      const k = f.unit ? f.value * UNIT[f.unit] : f.value;
      if (op === '/' && k === 0) return 'div0';
      value = op === '*' ? value * k : value / k;
    }
    return { value, unit };
  };
  function sum(): Term | string {
    const terms: { sign: number; t: Term }[] = [];
    const first = product();
    if (typeof first === 'string') return first;
    terms.push({ sign: 1, t: first });
    while (toks[i]?.t === 'op' && ((toks[i] as { o: string }).o === '+' || (toks[i] as { o: string }).o === '-')) {
      const sign = (toks[i] as { o: string }).o === '-' ? -1 : 1; i++;
      const p = product();
      if (typeof p === 'string') return p;
      terms.push({ sign, t: p });
    }
    const tail = terms[terms.length - 1].t.unit;
    if (terms.length === 1) return terms[0].t;
    const mm = terms.reduce((acc, { sign, t }) => acc + sign * t.value * UNIT[t.unit ?? tail ?? 'mm'], 0);
    return { value: mm, unit: 'mm' };
  }
  const res = sum();
  if (typeof res === 'string' || i < toks.length) {
    if (res === 'div0') return bad('Dzielenie przez zero', 'Division by zero');
    return bad('Nie rozumiem wartości – przykłady: 2650, +52,6, 265cm, 2,65 m, 75+100+90cm', 'Cannot read the value – examples: 2650, +52.6, 265cm, 2.65 m, 75+100+90cm');
  }
  const mm = lead * res.value * UNIT[res.unit ?? 'mm'];
  if (!Number.isFinite(mm)) return bad('Wartość poza zakresem', 'Value out of range');
  return { ok: true, mm: Math.round(mm * 10) / 10, relative, expression };
}

/** Plain number entry (angles, counts): '90', '-45', '12,5'. */
export function parseNumber(input: string): number | null {
  const s = input.trim().replace(/[\s ]+/g, '').replace(',', '.').replace(/°$/, '');
  if (!/^[+-]?\d*(\.\d+)?$/.test(s) || s === '' || s === '+' || s === '-') return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}
