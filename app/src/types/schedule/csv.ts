// CSV export of a schedule (editor only – kept out of compute.ts, which the boot chunk imports).
import type { Cell, Table } from './model';

const fmt = (v: number, digits: number, locale: 'pl' | 'en') => v.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false });

/** CSV for spreadsheets (Polish Excel: ';' separator, decimal comma, BOM added by the caller). */
export function toCsv(t: Table, locale: 'pl' | 'en' = 'pl'): string {
  const sep = locale === 'pl' ? ';' : ',';
  const esc = (s: string) => (/[;,"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const head = t.columns.map(c => esc(c.label[locale] + (c.unit ? ` [${c.unit}]` : ''))).join(sep);
  const line = (cells: Record<string, Cell>) => t.columns.map(c => { const v = cells[c.id]; return typeof v === 'number' ? fmt(v, c.digits ?? 2, locale) : esc(String(v ?? '')); }).join(sep);
  return [head, ...t.rows.map(r => line(r.cells))].join('\n');
}
