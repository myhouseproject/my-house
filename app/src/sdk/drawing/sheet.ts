// Sheet furniture in paper space (E28-F01-S01): drawing frame, title block (tabelka) auto-filled from the
// workspace/room/revision, tables that paginate, scale bar, legend, 'provisional' stamp.
import { P_ } from './compose';
import { HATCHES, hatchPrims } from './hatch';
import { fitText, textWidth, wrapText } from './metrics';
import type { HatchId, Prim, PenStyle } from './types';
import { PENS, PAPER, type PaperSize } from './types';

export interface TitleBlock {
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

const thin: PenStyle = PENS.thin, mid: PenStyle = { width: 0.35, color: '#000' };

/** Frame with a 20 mm binding margin on the left, 10 mm elsewhere (A4: 7 mm). */
export function frameOf(w: number, h: number): SheetFrame {
  const m = Math.min(w, h) <= 210 ? 7 : 10;
  const inner: [number, number, number, number] = [20, m, w - m, h - m];
  return { w, h, inner, titleTop: inner[3] - TITLE_H };
}
export const TITLE_W = 180, TITLE_H = 38;

export function framePrims(f: SheetFrame): Prim[] {
  const [x0, y0, x1, y1] = f.inner;
  return [P_.rect(x0, y0, x1 - x0, y1 - y0, PENS.frame)];
}

/** Title block anchored at the bottom-right of the frame. */
export function titleBlockPrims(f: SheetFrame, t: TitleBlock, locale: 'pl' | 'en' = 'pl'): Prim[] {
  const L = (pl: string, en: string) => (locale === 'en' ? en : pl);
  const x1 = f.inner[2], y1 = f.inner[3];
  const w = Math.min(TITLE_W, f.inner[2] - f.inner[0]), x0 = x1 - w, y0 = y1 - TITLE_H;
  const out: Prim[] = [P_.rect(x0, y0, w, TITLE_H, mid, '#fff')];
  // row 1: project | room ; row 2: title ; row 3: field grid (2 rows × 4 cells) ; stamp line
  const r1 = y0 + 9, r2 = y0 + 19, r3 = y0 + 26.5, r4 = y0 + 34;
  out.push(P_.line(x0, r1, x1, r1, thin), P_.line(x0, r2, x1, r2, thin), P_.line(x0, r3, x1, r3, thin), P_.line(x0, r4, x1, r4, thin));
  const split = x0 + w * 0.62;
  out.push(P_.line(split, y0, split, r1, thin));
  const lab = (x: number, y: number, s: string) => P_.text(x + 1.2, y + 2.6, s, { size: 1.8, color: '#555' });
  const val = (x: number, y: number, s: string, max: number, size = 3, bold = false) => P_.text(x + 1.2, y, fitText(s, size, max - 2.4, bold), { size, bold });
  out.push(lab(x0, y0, L('Projekt / inwestycja', 'Project')), val(x0, r1 - 1.3, t.project, split - x0, 3.2, true));
  out.push(lab(split, y0, L('Pomieszczenie', 'Room')), val(split, r1 - 1.3, t.room ?? '—', x1 - split, 3.2, true));
  out.push(lab(x0, r1, L('Rysunek', 'Drawing')), val(x0, r2 - 1.5, t.title, w, 3.8, true));
  const cells: [string, string][] = [
    [L('Skala', 'Scale'), t.scale ?? '—'], [L('Rewizja', 'Revision'), t.revision ?? '—'], [L('Data', 'Date'), t.date ?? '—'], [L('Arkusz', 'Sheet'), t.sheet ?? '—'],
  ];
  const cells2: [string, string][] = [
    [t.statusLabel ?? L('Status', 'Status'), t.status ?? '—'], [L('Autor', 'Author'), t.author ?? '—'], [L('Jednostki', 'Units'), t.units ?? L('Wymiary w cm', 'Dimensions in cm')],
  ];
  const cw = w / 4;
  cells.forEach(([k, v], i) => { const x = x0 + i * cw; if (i) out.push(P_.line(x, r2, x, r3, thin)); out.push(lab(x, r2, k), val(x, r3 - 1, v, cw, 2.8, i === 1)); });
  const cw2 = w / 3;
  cells2.forEach(([k, v], i) => { const x = x0 + i * cw2; if (i) out.push(P_.line(x, r3, x, r4, thin)); out.push(lab(x, r3, k), val(x, r4 - 1, v, cw2, 2.6, i === 0 && !!t.provisional)); });
  out.push(P_.text(x0 + 1.2, y1 - 1.2, fitText(t.stamp ?? '', 1.7, w - 2.4), { size: 1.7, color: '#555' }));
  if (t.provisional) out.push(...provisionalStamp(f, locale, t.stampText));
  return out;
}

/** Diagonal 'provisional' stamp (export anyway with assumed values, E28-F01-S06). */
export function provisionalStamp(f: SheetFrame, locale: 'pl' | 'en' = 'pl', text?: string): Prim[] {
  const s = text ?? (locale === 'en' ? 'PROVISIONAL – CONTAINS ASSUMED VALUES' : 'WSTĘPNY – ZAWIERA WARTOŚCI ZAŁOŻONE');
  const x = (f.inner[0] + f.inner[2]) / 2, y = (f.inner[1] + f.titleTop) / 2;
  return [P_.text(x, y, s, { size: Math.min(14, (f.inner[2] - f.inner[0]) / textWidth(s, 1) * 0.7), anchor: 'middle', baseline: 'middle', rot: 20, color: '#E3A19A', bold: true })];
}

// ---------- tables ----------
export interface TableCol { id: string; label: string; w: number; align?: 'left' | 'right' | 'center'; /** cells hold 'door' / 'window' / 'gate' / 'passage': drawn as symbols */ symbol?: boolean }
export interface TableRow { cells: Record<string, string>; bold?: boolean; tone?: 'warn' | 'start' | 'total' | 'group' }

/** Rows that fit into `height` for each page (header repeated). */
export function paginateRows(rows: TableRow[], height: number, rowH = 5, headH = 6, titleH = 7): TableRow[][] {
  const per = Math.max(1, Math.floor((height - headH - titleH) / rowH));
  const out: TableRow[][] = [];
  for (let i = 0; i < rows.length; i += per) out.push(rows.slice(i, i + per));
  return out.length ? out : [[]];
}

/** Table at (x, y) top-left; returns primitives and the height used. */
/** Measured layout of a table (acceptance-5 review): title, header and every row height in paper mm – the same numbers
 *  tablePrims draws with, so pagination never cuts a row (wrapped cells, group headings, subtotals, totals). */
export function tableMetrics(cols: TableCol[], rows: TableRow[], title?: string, rowH = 5, size = 2.4): { titleH: number; headH: number; rowHs: number[]; lines: { head: string[][]; rows: string[][][] } } {
  const pad = 1.2, lineH = size * 1.25, hs = size * 0.9;
  const linesOf = (c: TableCol, str: string, sz: number, bold: boolean) => (c.symbol && SYMBOLS.has(str) ? [str] : wrapText(str, sz, c.w - 2 * pad, bold).map(l => fitText(l, sz, c.w - 2 * pad, bold)));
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

export function tablePrims(x: number, y: number, cols: TableCol[], rows: TableRow[], title?: string, rowH = 5, size = 2.4): { prims: Prim[]; h: number; w: number } {
  // acceptance-5 D: nothing is cut off – header and cells wrap (the row grows), no row fills (group headings and totals
  // are bold with a rule; schedules on sheets never set a fill tone), symbol columns draw the door / window symbol instead of a word
  const out: Prim[] = [];
  const w = cols.reduce((s, c) => s + c.w, 0), pad = 1.2;
  const m = tableMetrics(cols, rows, title, rowH, size), hs = size * 0.9, headH = m.headH;
  let cy = y;
  if (title) { out.push(P_.text(x, cy + 5, title, { size: 3.2, bold: true })); cy += 7; }
  out.push(P_.rect(x, cy, w, headH, undefined, '#EEF1F2'));
  let cx = x;
  cols.forEach((c, i) => { out.push(...cellLines(cx, cy, c, m.lines.head[i], headH, hs, true)); cx += c.w; });
  out.push(P_.line(x, cy, x + w, cy, mid), P_.line(x, cy + headH, x + w, cy + headH, mid));
  cy += headH;
  rows.forEach((r, ri) => {
    const bold = !!r.bold || r.tone === 'total' || r.tone === 'group';
    const ls = m.lines.rows[ri], h = m.rowHs[ri];
    if (r.tone === 'warn' || r.tone === 'start') out.push(P_.rect(x, cy, w, h, undefined, r.tone === 'warn' ? '#FBE3E0' : '#DDF1E4'));   // tiler sheets only
    if (r.tone === 'total') out.push(P_.line(x, cy, x + w, cy, mid));
    cx = x;
    cols.forEach((c, i) => { const v = r.cells[c.id] ?? ''; out.push(...(c.symbol && SYMBOLS.has(v) ? symbolPrims(cx + pad, cy, c.w - 2 * pad, h, v) : cellLines(cx, cy, c, ls[i], h, size, bold))); cx += c.w; });
    cy += h;
    out.push(P_.line(x, cy, x + w, cy, thin));
  });
  cx = x;
  for (const c of [...cols, null]) { out.push(P_.line(cx, y + (title ? 7 : 0), cx, cy, thin)); if (c) cx += c.w; }
  out.push(P_.line(x, cy, x + w, cy, mid));
  return { prims: out, h: cy - y, w };
}
function cellLines(x: number, y: number, c: TableCol, lines: string[], h: number, size: number, bold: boolean): Prim[] {
  const pad = 1.2, lh = size * 1.25, top = y + h / 2 - ((lines.length - 1) * lh) / 2;
  const tx = c.align === 'right' ? x + c.w - pad : c.align === 'center' ? x + c.w / 2 : x + pad;
  return lines.map((l, i) => P_.text(tx, top + i * lh, l, { size, bold, anchor: c.align === 'right' ? 'end' : c.align === 'center' ? 'middle' : 'start', baseline: 'middle' }));
}
/** Drawn symbols for schedule "symbol" cells (plan symbols, not words). */
const SYMBOLS = new Set(['door', 'window', 'gate', 'passage']);
function symbolPrims(x: number, y: number, w: number, h: number, kind: string): Prim[] {
  const s = Math.min(h - 1.6, 6), x0 = x + 0.5, y1 = y + h / 2 + s / 2, y0 = y1 - s, pen = { width: 0.25, color: '#000' };
  if (kind === 'window') return [P_.rect(x0, y0 + s * 0.3, s * 1.6, s * 0.4, pen), P_.line(x0, y0 + s * 0.5, x0 + s * 1.6, y0 + s * 0.5, pen)];
  if (kind === 'passage') return [P_.line(x0, y1, x0, y0 + s * 0.5, pen), P_.line(x0 + s * 1.4, y1, x0 + s * 1.4, y0 + s * 0.5, pen)];
  // door / gate: wall stubs, the leaf and its quarter-circle swing (a gate: wider, two leaves)
  const leaf = kind === 'gate' ? s * 0.8 : s, out: Prim[] = [P_.line(x0, y1, x0 + 0.6, y1, mid)];
  const arc = (cx: number, dir: 1 | -1) => { const pts: [number, number][] = []; for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; pts.push([cx + dir * leaf * Math.cos(a), y1 - leaf * Math.sin(a)]); } return { t: 'path' as const, d: pts.map((p, i) => [i ? 'L' : 'M', p[0], p[1]] as ['M' | 'L', number, number]), stroke: { ...pen, dash: [0.6, 0.4] } } as Prim; };
  const a0 = x0 + 0.6;
  out.push(P_.line(a0, y1, a0, y1 - leaf, pen), arc(a0, 1));
  if (kind === 'gate') { const a1 = a0 + 2 * leaf; out.push(P_.line(a1, y1, a1, y1 - leaf, pen), arc(a1, -1), P_.line(a1, y1, a1 + 0.6, y1, mid)); }
  else out.push(P_.line(a0 + leaf, y1, a0 + leaf + 0.6, y1, mid));
  void w;
  return out;
}

/** Scale bar: 0 … 1 m (or 5 m) at scale 1:n, true length on paper. */
export function scaleBarPrims(x: number, y: number, scale: number, locale: 'pl' | 'en' = 'pl'): Prim[] {
  const totalMm = scale <= 25 ? 1000 : scale <= 100 ? 5000 : 10000;
  const steps = 5, seg = totalMm / steps / scale;
  const out: Prim[] = [];
  for (let i = 0; i < steps; i++) out.push(P_.rect(x + i * seg, y, seg, 1.5, thin, i % 2 ? '#fff' : '#000'));
  out.push(P_.text(x, y - 0.8, '0', { size: 2, anchor: 'middle' }), P_.text(x + steps * seg, y - 0.8, `${totalMm / 1000} m`, { size: 2, anchor: 'middle' }));
  out.push(P_.text(x + steps * seg + 4, y + 1.5, `1:${scale}`, { size: 2.5, bold: true }));
  void locale;
  return out;
}

/** Legend of hatches/symbols. */
export function legendPrims(x: number, y: number, entries: { hatch?: HatchId; fill?: string; stroke?: string; label: string }[]): { prims: Prim[]; h: number } {
  const out: Prim[] = [];
  let cy = y;
  for (const e of entries) {
    const r: [number, number][] = [[x, cy], [x + 8, cy], [x + 8, cy + 4], [x, cy + 4]];
    if (e.fill) out.push(P_.rect(x, cy, 8, 4, undefined, e.fill));
    if (e.hatch) out.push(...hatchPrims([r], e.hatch));
    out.push(P_.rect(x, cy, 8, 4, e.stroke ? { width: 0.35, color: e.stroke } : thin));
    out.push(P_.text(x + 10, cy + 2, e.label, { size: 2.2, baseline: 'middle' }));
    cy += 5.5;
  }
  return { prims: out, h: cy - y };
}
export const hatchLabel = (h: HatchId, l: 'pl' | 'en') => HATCHES[h].label[l];
