// Length formatting for drawings. Contractor sheets use centimetres ('240', '37.5'), permit
// drawings may use cm or m, workshop details mm. Storage stays mm (0.1 mm quantum).
export type DrawUnit = 'mm' | 'cm' | 'm';

const DIV: Record<DrawUnit, number> = { mm: 1, cm: 10, m: 1000 };

/** Number locale of drawing texts (acceptance-5 minor 7: the same format as the editors – English by default: decimal
 *  point, thousands with a comma; 'pl' gives the Polish decimal comma for a Polish sheet). */
export type DrawLocale = 'en' | 'pl';
const fmt = (v: number, digits: number, locale: DrawLocale, fixed: boolean, group = true) =>
  (Object.is(v, -0) ? 0 : v).toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { minimumFractionDigits: fixed ? digits : 0, maximumFractionDigits: digits, useGrouping: group });

/** Dimension text: cm with at most one decimal ('240', '37.5'); mm integers ('3494'); m with 2 decimals ('3.49').
 *  Dimension texts carry no thousands separator (drawing practice; a comma there reads as a decimal comma). */
export function fmtLen(mm: number, unit: DrawUnit = 'cm', locale: DrawLocale = 'en'): string {
  const v = mm / DIV[unit];
  const digits = unit === 'mm' ? 0 : unit === 'cm' ? 1 : 2;
  const r = Math.round(v * 10 ** digits) / 10 ** digits;
  return fmt(r, digits, locale, unit === 'm', false);
}

export const unitLabel = (u: DrawUnit) => u;

/** Area in m² with two decimals ('12.78'). */
export const fmtArea = (m2: number, digits = 2, locale: DrawLocale = 'en') => fmt(Math.round(m2 * 10 ** digits) / 10 ** digits, digits, locale, true);

/** Height mark text, metres relative to the floor level ±0.00 ('+1.20', '−0.45'; Polish sheet: '+1,20'). */
export function fmtLevel(mm: number, locale: DrawLocale = 'en'): string {
  if (Math.abs(mm) < 0.5) return locale === 'pl' ? '±0,00' : '±0.00';
  return `${mm > 0 ? '+' : '−'}${fmt(Math.abs(mm) / 1000, 2, locale, true, false)}`;
}
