// Dimension expressions (§5.3 / §7.1): '2650', '265cm', '2,65m', '75+100+90cm', '+52,6', '-5cm'.
// Returns the value in mm and whether it is a relative change. The expression is kept in the claim (lineage).
export interface ParsedLength { value: number; relative: boolean; expression: string }

const UNIT: Record<string, number> = { mm: 1, cm: 10, m: 1000, '': 1 };

export function parseLength(input: string): ParsedLength | null {
  const expression = input.trim();
  const s = expression.replace(/\s+/g, '').replace(/,/g, '.').toLowerCase();
  if (!s) return null;
  const relative = /^[+-]/.test(s);
  const tail = s.match(/(mm|cm|m)$/)?.[1] ?? '';   // a trailing unit applies to every term without its own unit
  const terms = s.match(/[+-]?[^+-]+/g);
  if (!terms) return null;
  let total = 0;
  for (const term of terms) {
    const m = term.match(/^([+-]?)(\d+(?:\.\d+)?)(mm|cm|m)?$/);
    if (!m) return null;
    total += (m[1] === '-' ? -1 : 1) * Number(m[2]) * UNIT[m[3] ?? tail];
  }
  if (!Number.isFinite(total)) return null;
  return { value: Math.round(total * 10) / 10, relative, expression };
}

// English is the default (ux-v2 S0/S1a); callers pass the user's locale explicitly.
export const fmtNum = (v: number, locale: 'pl' | 'en' = 'en', digits = 1) =>
  v.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { maximumFractionDigits: digits });
export const fmtMm = (v: number, locale: 'pl' | 'en' = 'en') => fmtNum(v, locale) + ' mm';
export const fmtFixed = (v: number, digits = 2, locale: 'pl' | 'en' = 'en') =>
  v.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });
