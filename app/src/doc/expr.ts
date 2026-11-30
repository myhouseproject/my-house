// Pole wymiaru (§5.3): „2650”, „265cm”, „2,65m”, „75+100+90cm”, „+52,6”, „-5cm”.
// Zwraca wartość w mm i informację, czy to zmiana względna. Wyrażenie trafia do twierdzenia (lineage).
export interface Parsed { value: number; relative: boolean; expression: string }

const UNIT: Record<string, number> = { mm: 1, cm: 10, m: 1000, '': 1 };

export function parseLength(input: string): Parsed | null {
  const expression = input.trim();
  let s = expression.replace(/\s+/g, '').replace(/,/g, '.').toLowerCase();
  if (!s) return null;
  const relative = /^[+-]/.test(s);
  // jednostka na końcu całego wyrażenia dotyczy wszystkich składników bez własnej jednostki
  const tail = s.match(/(mm|cm|m)$/)?.[1] ?? '';
  const terms = s.match(/[+-]?[^+-]+/g);
  if (!terms) return null;
  let total = 0;
  for (const term of terms) {
    const m = term.match(/^([+-]?)(\d+(?:\.\d+)?)(mm|cm|m)?$/);
    if (!m) return null;
    const unit = m[3] ?? tail;
    total += (m[1] === '-' ? -1 : 1) * Number(m[2]) * UNIT[unit];
  }
  if (!Number.isFinite(total)) return null;
  s = '';
  return { value: Math.round(total * 10) / 10, relative, expression };
}

export const fmtMm = (v: number) => v.toLocaleString('pl-PL', { maximumFractionDigits: 1 }) + ' mm';
