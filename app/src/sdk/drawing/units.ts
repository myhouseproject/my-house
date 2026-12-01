// Length formatting for drawings. Contractor sheets use centimetres (Polish practice: '240', '37,5'), permit
// drawings may use cm or m, workshop details mm. Storage stays mm (0.1 mm quantum).
export type DrawUnit = 'mm' | 'cm' | 'm';

const DIV: Record<DrawUnit, number> = { mm: 1, cm: 10, m: 1000 };

/** Dimension text: cm with at most one decimal and a decimal comma ('240', '37,5'); mm integers; m with 2 decimals. */
export function fmtLen(mm: number, unit: DrawUnit = 'cm'): string {
  const v = mm / DIV[unit];
  const digits = unit === 'mm' ? 0 : unit === 'cm' ? 1 : 2;
  const r = Math.round(v * 10 ** digits) / 10 ** digits;
  const s = (Object.is(r, -0) ? 0 : r).toFixed(digits);
  const trimmed = unit === 'm' ? s : s.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
  return trimmed.replace('.', ',');
}

export const unitLabel = (u: DrawUnit) => u;

/** Area in m² with two decimals and a decimal comma. */
export const fmtArea = (m2: number, digits = 2) => (Math.round(m2 * 10 ** digits) / 10 ** digits).toFixed(digits).replace('.', ',');

/** Height mark text (Polish: '+1,20' metres relative to FFL ±0,00). */
export function fmtLevel(mm: number): string {
  if (Math.abs(mm) < 0.5) return '±0,00';
  return `${mm > 0 ? '+' : '−'}${(Math.abs(mm) / 1000).toFixed(2).replace('.', ',')}`;
}
