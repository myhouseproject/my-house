// Sheet furniture in paper space (E28-F01-S01): drawing frame, title block (tabelka) auto-filled from the
// workspace/room/revision, tables that paginate, scale bar, legend, 'provisional' stamp. Paper sizes, the frame and
// table metrics (pagination) live here; the primitives themselves are in sheetPrims.ts (drawn only when rendering).
import { fitText, wrapText } from './metrics';
import { PAPER, type PaperSize } from './types';

export interface TitleBlock {
  /** investor / client (round 7: the site manager could not find where to enter it); shown when there is no room. */
  client?: string;
  project: string;            // workspace name
  title: string;              // drawing title
  room?: string;
  scale?: string;             // '1:20' or 'jak pokazano'
  revision?: string;          // 'A', 'B' or 'robocza'
  date?: string;              // 'YYYY-MM-DD'
  status?: string;            // 'DO WYKONANIA', 'WSTĘPNY'
  author?: string;
  sheet?: string;             // '3 / 8'
  units?: string;             // 'Wymiary w cm'
  stamp?: string;             // version stamp: release + output hash
  provisional?: boolean;
  /** label of the status cell (default 'Status'; drawing sheets: 'Etap'). */
  statusLabel?: string;
  /** text of the diagonal stamp (default 'WSTĘPNY – ZAWIERA WARTOŚCI ZAŁOŻONE'). */
  stampText?: string;
}

export interface SheetFrame { w: number; h: number; inner: [number, number, number, number]; titleTop: number }

/** Paper size in mm for orientation. */
export function paperSize(size: PaperSize, orientation: 'landscape' | 'portrait'): [number, number] {
  const [a, b] = PAPER[size];
  return orientation === 'landscape' ? [b, a] : [a, b];
}

/** Frame with a 20 mm binding margin on the left, 10 mm elsewhere (A4: 7 mm). */
export function frameOf(w: number, h: number): SheetFrame {
  const m = Math.min(w, h) <= 210 ? 7 : 10;
  const inner: [number, number, number, number] = [20, m, w - m, h - m];
  return { w, h, inner, titleTop: inner[3] - TITLE_H };
}
export const TITLE_W = 180, TITLE_H = 38;

// ---------- tables ----------
export interface TableCol { id: string; label: string; w: number; align?: 'left' | 'right' | 'center'; /** cells hold 'door' / 'window' / 'gate' / 'passage': drawn as symbols */ symbol?: boolean }
export interface TableRow { cells: Record<string, string>; bold?: boolean; tone?: 'warn' | 'start' | 'total' | 'group' }

/** Cell values drawn as symbols in a `symbol` column (sheetPrims.ts tablePrims). */
export const TABLE_SYMBOLS = new Set(['door', 'window', 'gate', 'passage']);

/** Measured layout of a table (acceptance-5 review): title, header and every row height in paper mm – the same numbers
 *  tablePrims draws with, so pagination never cuts a row (wrapped cells, group headings, subtotals, totals). */
export function tableMetrics(cols: TableCol[], rows: TableRow[], title?: string, rowH = 5, size = 2.4): { titleH: number; headH: number; rowHs: number[]; lines: { head: string[][]; rows: string[][][] } } {
  const pad = 1.2, lineH = size * 1.25, hs = size * 0.9;
  const linesOf = (c: TableCol, str: string, sz: number, bold: boolean) => (c.symbol && TABLE_SYMBOLS.has(str) ? [str] : wrapText(str, sz, c.w - 2 * pad, bold).map(l => fitText(l, sz, c.w - 2 * pad, bold)));
  const head = cols.map(c => linesOf(c, c.label, hs, true));
  const headH = Math.max(6, Math.max(...head.map(l => l.length)) * hs * 1.25 + 2.4);
  const rl = rows.map(r => { const bold = !!r.bold || r.tone === 'total' || r.tone === 'group'; return cols.map(c => linesOf(c, r.cells[c.id] ?? '', size, bold)); });
  const rowHs = rl.map(ls => Math.max(rowH, Math.max(...ls.map(l => l.length)) * lineH + (rowH - lineH)));
  return { titleH: title ? 7 : 0, headH, rowHs, lines: { head, rows: rl } };
}
/** Rows [from, to) per page: the first page has `first` mm (title + header + rows), each next one `next` mm (header
 *  repeated, a "(cont.)" title). At least one row per page. */
export function paginateMeasured(m: { titleH: number; headH: number; rowHs: number[] }, first: number, next: number): [number, number][] {
  const out: [number, number][] = [];
  let i = 0, avail = first - m.titleH - m.headH;
  while (i < m.rowHs.length) {
    const from = i;
    let used = 0;
    while (i < m.rowHs.length && (i === from || used + m.rowHs[i] <= avail)) { used += m.rowHs[i]; i++; }
    out.push([from, i]);
    avail = next - 7 - m.headH;
  }
  return out;
}
