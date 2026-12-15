// Sheet planning (pure): the planned list (ids, titles, sizes) is cheap and used by compute (boot chunk). Page
// rendering (render.ts) is imported by the sheet editor only.
import type { ResolvedInputs } from '../../sdk';
import type { SurfaceFinish } from '../../contracts/r2';
import { productsOf } from '../../contracts/r2b';
import { TITLE_H, TITLE_W, finishSchedule, frameOf, numberCuts, paperSize, tableMetrics, paginateMeasured, textWidth, type Drawing, type DItem, type P, type TableCol, type TableRow } from '../../sdk/drawing';

import { englishLibraryName } from '../../kernel';
import { type FinishLayoutIn, type ProductIn, type SheetPart, type SheetSetPart, type SurfaceSetIn, type TableIn } from './model';

export type Locale = 'pl' | 'en';
export const T = (l: Locale, pl: string, en: string) => (l === 'en' ? en : pl);

// ---------- sources ----------
export interface Sources {
  views: Map<string, Drawing>;
  tables: Map<string, TableIn>;
  finishes: { connector: string; f: SurfaceFinish }[];
  options: { id: string; name: string; active: boolean }[];
  products: Map<string, ProductIn['product']>;
  surfaces: Map<string, SurfaceSetIn['surfaces'][number]>;
  /** room URN (and its id) → "R07 Bathroom", from SurfaceSet@1.4 `roomCode` and @1.3 `roomName` (OUT-SHEET-016). */
  roomTitles: Map<string, string>;
  /** cladding Quantities lines (order quantities per option/product: '<opt>:<product>:pcs|pack|adhesive|grout'). */
  qty: Map<string, number>;
}
export const frag = (urn: string) => urn.split('#').pop() ?? urn;
export const surfaceLabel = (urn: string) => { const f = frag(urn); const i = f.indexOf('.'); return i < 0 ? f : f.slice(i + 1); };
export const roomLabel = (urn: string) => frag(urn).split('.')[0];
/** The room as people see it on tiler sheets ("R07 Bathroom", as on room sheets); a SurfaceSet before 1.3 (no room
 *  code or name) falls back to the id in the URN. Sheet ids keep the id, so they stay stable when a room is renumbered. */
export const roomTitleOf = (s: Pick<Sources, 'roomTitles'>, urn: string) => s.roomTitles.get(urn) ?? s.roomTitles.get(frag(urn).split('.')[0]) ?? roomLabel(urn);

export function sourcesOf(inputs: ResolvedInputs): Sources {
  const s: Sources = { views: new Map(), tables: new Map(), finishes: [], options: [], products: new Map(), surfaces: new Map(), roomTitles: new Map(), qty: new Map() };
  for (const x of inputs.view ?? []) if (x.payload) s.views.set(x.connectorId, normalizeDrawing(x.payload as Drawing));
  for (const x of inputs.table ?? []) if (x.payload) s.tables.set(x.connectorId, x.payload as TableIn);
  for (const x of inputs.finishes ?? []) {
    const fl = x.payload as FinishLayoutIn | undefined;
    if (!fl) continue;
    for (const o of fl.options ?? []) if (!s.options.some(q => q.id === o.id)) s.options.push(o);
    for (const f of fl.finishes ?? []) s.finishes.push({ connector: x.connectorId, f });
  }
  for (const x of inputs.products ?? []) for (const p of productsOf(x.payload as ProductIn | undefined) as ProductIn['product'][]) {
    s.products.set(p.urn, p); s.products.set(frag(p.urn), p); if (p.id) s.products.set(p.id, p);
  }
  for (const x of inputs.quantities ?? []) for (const ln of (x.payload as { lines?: { id: string; item: string; product?: string; qty: number }[] } | undefined)?.lines ?? []) {
    s.qty.set(ln.id, ln.qty);
    // local cladding products have no ProductRef: take the name from the quantity line ('Płytka 30×60 – sztuki')
    if (ln.product && !s.products.has(ln.product) && !/^(Klej|Fuga|Adhesive|Grout)/.test(ln.item)) s.products.set(ln.product, { urn: ln.product, name: ln.item.split(' – ')[0] });
  }
  for (const x of inputs.surfaces ?? []) for (const f of (x.payload as SurfaceSetIn | undefined)?.surfaces ?? []) {
    s.surfaces.set(f.urn, f); s.surfaces.set(frag(f.urn), f);
    const code = f.roomCode?.trim(), name = f.roomName?.trim();
    const title = [code, name && name !== code ? name : ''].filter(Boolean).join(' ');
    if (title && f.room) { s.roomTitles.set(f.room, title); s.roomTitles.set(frag(f.room), title); }
  }
  return s;
}

// ---------- richer drawings (floor plan 'Rzut – rysunek' etc.) ----------
const KNOWN_KINDS = new Set(['line', 'polyline', 'polygon', 'circle', 'arc', 'text', 'dimension', 'hatch']);
type LooseItem = DItem & { kind: string; texts?: string[]; lines?: string[]; label?: string };
/** Items of kinds this sheet does not know (a producer's 'dimChain', 'tag', …) are drawn generically, as given:
 *  a chain of points → one dimension per segment (its `texts[i]` or the length in mm), a tag → its text lines
 *  (plus its outline when it has one), anything else → polygon (3+ points with a fill or hatch), polyline or text.
 *  Known kinds pass through untouched, so a Drawing2D@1/1.1 payload is returned as is. */
export function normalizeDrawing(d: Drawing): Drawing {
  if (!d?.items || d.items.every(i => KNOWN_KINDS.has(i.kind))) return d;
  const items: DItem[] = [];
  for (const raw of d.items as LooseItem[]) {
    if (KNOWN_KINDS.has(raw.kind)) { items.push(raw); continue; }
    const base = { layer: raw.layer, ...(raw.pick ? { pick: raw.pick } : {}), ...(raw.cat ? { cat: raw.cat } : {}), ...(raw.pen ? { pen: raw.pen } : {}), ...(raw.style ? { style: raw.style } : {}) };
    const pts = raw.points ?? [];
    const k = raw.kind.toLowerCase();
    if (/dim|chain|wymiar/.test(k) && pts.length >= 2) {
      for (let i = 0; i + 1 < pts.length; i++) items.push({ ...base, id: `${raw.id}~${i}`, kind: 'dimension', points: [pts[i], pts[i + 1]], text: raw.texts?.[i] ?? String(Math.round(Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]))), ...(raw.offset !== undefined ? { offset: raw.offset } : {}), ...(raw.size ? { size: raw.size } : {}) });
      continue;
    }
    const text = raw.text ?? raw.label ?? raw.lines?.join(' · ');
    if (pts.length >= 3) items.push({ ...base, id: `${raw.id}~g`, kind: raw.style?.fill || raw.hatch ? 'polygon' : 'polyline', points: raw.style?.fill || raw.hatch ? pts : [...pts, pts[0]], ...(raw.hatch ? { hatch: raw.hatch } : {}), ...(raw.holes ? { holes: raw.holes } : {}) });
    else if (pts.length === 2 && !text) items.push({ ...base, id: `${raw.id}~g`, kind: 'line', points: pts });
    if (text && pts.length) {
      const at: P = pts.length >= 3 ? [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length] : pts[0];
      items.push({ ...base, id: `${raw.id}~t`, kind: 'text', points: [at], text, size: raw.size ?? 2.5, ...(raw.bold ? { bold: true } : {}), anchor: raw.anchor ?? 'middle', baseline: raw.baseline ?? 'middle', ...(raw.rot ? { rot: raw.rot } : {}) });
    }
  }
  return { ...d, items };
}

/** Option shown on tiler sheets: the part's choice, else the active option, else the first. */
export function tilerOption(part: SheetSetPart, s: Sources): string {
  return part.tiler.option ?? s.options.find(o => o.active)?.id ?? s.options[0]?.id ?? 'A';
}

// ---------- planning ----------
export type PlannedKind = 'views' | 'tiler-overview' | 'tiler-surface' | 'tiler-quantities' | 'finishes';
export interface PlannedSheet { rows?: [number, number]; tableCont?: { table: string; from: number; to: number }; id: string; title: string; kind: PlannedKind; size: 'A4' | 'A3' | 'A2'; orientation: 'landscape' | 'portrait'; room?: string; /** "R07 Bathroom" (roomTitleOf) */ roomTitle?: string; surface?: string; cutPage?: number; cutPages?: number; sheet?: SheetPart }

const SURF_ORDER = (label: string) => { const m = label.match(/^S(\d+)/); if (m) return Number(m[1]); if (label === 'F') return 1000; if (label === 'C') return 1001; return 2000; };
export const roomFinishes = (s: Sources, option: string) => {
  const byRoom = new Map<string, SurfaceFinish[]>();
  for (const { f } of s.finishes) {
    if ((f.option ?? 'A') !== option) continue;
    if (!byRoom.has(f.room)) byRoom.set(f.room, []);
    byRoom.get(f.room)!.push(f);
  }
  for (const list of byRoom.values()) list.sort((a, b) => SURF_ORDER(surfaceLabel(a.surface)) - SURF_ORDER(surfaceLabel(b.surface)) || a.surface.localeCompare(b.surface));
  return [...byRoom.entries()].sort((a, b) => a[0].localeCompare(b[0]));
};

/** Row ranges [from, to) of a placed schedule per page: the first on its own sheet below the placement, the rest on
 *  continuation sheets from the top of the frame. Rows = tableFromContract (what is printed), heights measured. */
export function tablePages(t: TableIn, tp: { y: number; w: number }, fr: { titleTop: number; inner: number[] }, l: Locale): [number, number][] {
  const tb = tableFromContract(t, tp.w, l);
  const m = tableMetrics(tb.cols, tb.rows, tb.title, tb.rowH, tb.size);
  return paginateMeasured(m, fr.titleTop - tp.y - 2, fr.titleTop - (fr.inner[1] + 6) - 2);
}
export const surfaceNoun = (label: string, l: Locale) => (/^S\d/.test(label) ? T(l, 'ściana', 'wall') : label === 'F' ? T(l, 'podłoga', 'floor') : label === 'C' ? T(l, 'sufit', 'ceiling') : T(l, 'powierzchnia', 'surface'));
// surface page layout constants (A3 landscape)
export const PANEL_W = TITLE_W, CUT_ROW = 4.2;
export function cutCapacity(h: number, first: boolean): number { return Math.max(4, Math.floor((h - 10 - TITLE_H - (first ? 70 : 20) - 13) / CUT_ROW)); }

export function planSheets(part: SheetSetPart, s: Sources, l: Locale = 'en'): PlannedSheet[] {
  const out: PlannedSheet[] = [];
  for (const sh of part.sheets) {
    const size = sh.size ?? part.size, orientation = sh.orientation ?? part.orientation;
    out.push({ id: sh.id, title: sh.title, kind: 'views', size, orientation, sheet: sh });
    // tables longer than the space below their placement continue on extra sheets (E28-F01-S02)
    const fr = frameOf(...paperSize(size, orientation));
    for (const tp of sh.tables) {
      const t = s.tables.get(tp.connector);
      if (!t) continue;
      // acceptance-5 review: the SAME row list the page prints (group headings, subtotals, total) paginated by measured heights
      tablePages(t, tp, fr, l).slice(1).forEach(([from, to], i) =>
        out.push({ id: `${sh.id}-${tp.id}-${i + 2}`, title: `${sh.title} – ${T(l, 'tabela (cd.)', 'table (cont.)')}`, kind: 'views', size, orientation, sheet: sh, tableCont: { table: tp.id, from, to } }));
    }
  }
  if (!part.tiler.enabled) return out;
  const option = tilerOption(part, s);
  // finishes schedule (all rooms, all finish kinds) – paginated
  if (part.tiler.finishes) {
    const n = finishRows(s, option).length;
    if (n) {
      const [, H] = paperSize(part.size, 'landscape');
      const per = Math.max(5, Math.floor((H - 10 - TITLE_H - 30) / 5));
      for (let i = 0, k = 1; i < n; i += per, k++) out.push({ id: `W-finishes${k > 1 ? `-${k}` : ''}`, title: `${T(l, 'Zestawienie wykończeń', 'Finishes schedule')}${k > 1 ? ` (${T(l, 'cd.', 'cont.')})` : ''} (${T(l, 'opcja', 'option')} ${option})`, kind: 'finishes', size: part.size, orientation: 'landscape', rows: [i, Math.min(n, i + per)] });
    }
  }
  for (const [room, list] of roomFinishes(s, option)) {
    const R = roomLabel(room), RT = roomTitleOf(s, room);
    const tiled = list.filter(f => f.pieces.length || f.bands.some(b => b.kind === 'tiles'));
    if (!tiled.length) continue;
    if (part.tiler.overview) out.push({ id: `T-${R}-overview`, title: `${RT} – ${T(l, 'rozwinięcie okładzin', 'finish unfolding')} (${T(l, 'opcja', 'option')} ${option})`, kind: 'tiler-overview', size: part.size, orientation: 'landscape', room, roomTitle: RT });
    for (const f of tiled) {
      const [, H] = paperSize(part.size, 'landscape');
      const n = numberCuts(f).length;
      const first = cutCapacity(H, true), next = cutCapacity(H, false);
      const pages = n <= first ? 1 : 1 + Math.ceil((n - first) / next);
      for (let i = 0; i < pages; i++) {
        out.push({ id: `T-${R}-${surfaceLabel(f.surface)}${i ? `-${i + 1}` : ''}`, title: `${RT} – ${surfaceNoun(surfaceLabel(f.surface), l)} ${surfaceLabel(f.surface)}${i ? ` – ${T(l, 'docinki (cd.)', 'cuts (cont.)')}` : ''}`, kind: 'tiler-surface', size: part.size, orientation: 'landscape', room, roomTitle: RT, surface: f.surface, cutPage: i, cutPages: pages });
      }
    }
    if (part.tiler.quantities) out.push({ id: `T-${R}-quantities`, title: `${RT} – ${T(l, 'zestawienie materiałów', 'material quantities')}`, kind: 'tiler-quantities', size: part.size, orientation: 'landscape', room, roomTitle: RT });
  }
  return out;
}

/** A schedule (Table contract) for print (acceptance-5 D): column widths from their content (headers may wrap), the
 *  font made smaller (down to 1.8 mm) only when the columns cannot fit otherwise, group headings and subtotals kept,
 *  no row fills (assumed rows carry *), door / window symbols drawn. */
export function tableFromContract(t: TableIn, width: number, l: Locale): { cols: TableCol[]; rows: TableRow[]; title?: string; size: number; rowH: number } {
  const lab = (x: string | { pl: string; en: string } | undefined) => (x === undefined ? '' : typeof x === 'string' ? x : x[l]);
  const fmt = (v: unknown, digits?: number) => (typeof v === 'number' ? (digits !== undefined ? v.toFixed(digits) : String(Math.round(v * 1000) / 1000)).replace('.', ',') : v === null || v === undefined ? '' : englishLibraryName(String(v)));   // print: stored Polish default names in English
  const first = t.columns[0]?.id;
  const mark = (r: TableIn['rows'][number]) => r.status === 'assumed' || r.status === 'to_verify';
  const body = (r: TableIn['rows'][number]): TableRow => ({ cells: Object.fromEntries(t.columns.map(c => [c.id, `${fmt(r.cells[c.id], c.digits)}${c.id === first && mark(r) ? ' *' : ''}`])) });
  const total = (vals: Record<string, unknown>, label: string): TableRow => ({ cells: Object.fromEntries(t.columns.map((c, i) => [c.id, vals[c.id] !== undefined && vals[c.id] !== null && vals[c.id] !== '' ? fmt(vals[c.id], c.digits) : i === 0 ? label : ''])), tone: 'total' });
  const groups = (t as TableIn & { groups?: { key: string; label: string; depth: number; rows: string[]; totals?: Record<string, unknown> }[] }).groups ?? [];
  const rows: TableRow[] = [];
  // Table@1.3 `totalsAt: 'top'` (OUT-SCHED-010): the total under the headings, each subtotal under its group heading
  const above = t.totalsAt === 'top';
  if (above && t.totals) rows.push(total(t.totals, T(l, 'Razem', 'Total')));
  if (groups.length) {
    const top = groups.filter(g => g.depth === Math.min(...groups.map(x => x.depth)));
    const inGroup = new Set(top.flatMap(g => g.rows));
    for (const g of top) {
      rows.push({ cells: { [first]: g.label }, tone: 'group' });
      const sub = g.totals && Object.values(g.totals).some(v => v !== null && v !== undefined && v !== '') ? total(g.totals, T(l, `Razem ${g.label}`, `Subtotal ${g.label}`)) : null;
      if (above && sub) rows.push(sub);
      for (const id of g.rows) { const r = t.rows.find(x => x.id === id); if (r) rows.push(body(r)); }
      if (!above && sub) rows.push(sub);
    }
    for (const r of t.rows) if (!inGroup.has(r.id)) rows.push(body(r));
  } else rows.push(...t.rows.map(body));
  if (!above && t.totals) rows.push(total(t.totals, T(l, 'Razem', 'Total')));
  // widths from content: the longest header word and the widest cell; numbers right-aligned
  const labels = t.columns.map(c => `${lab(c.label)}${c.unit ? ` [${c.unit}]` : ''}`);
  const symbolCol = (id: string) => id === 'symbol' && t.rows.every(r => ['door', 'window', 'gate', 'passage', '', null, undefined].includes(r.cells[id] as string));
  const need = (sz: number) => t.columns.map((c, i) => {
    const head = Math.max(...labels[i].split(/\s+/).map(wd => textWidth(wd, sz * 0.9, true)));
    const cells = symbolCol(c.id) ? 8 : Math.max(0, ...rows.filter(r => r.tone !== 'group').map(r => textWidth(r.cells[c.id] ?? '', sz, r.tone === 'total')));
    return Math.max(head, cells) + 2.6;
  });
  let size = 2.4;
  while (size > 1.8 && need(size).reduce((a, b) => a + b, 0) > width) size = Math.round((size - 0.1) * 10) / 10;
  const n = need(size), sum = n.reduce((a, b) => a + b, 0), k = width / sum;
  const cols: TableCol[] = t.columns.map((c, i) => ({ id: c.id, label: labels[i], w: n[i] * k, align: c.type === 'number' ? 'right' : 'left', ...(symbolCol(c.id) ? { symbol: true } : {}) }));
  const marked = t.rows.some(mark);
  const title = t.title ? `${lab(t.title)}${marked ? T(l, '  (* wartości założone)', '  (* assumed values)') : ''}` : undefined;
  return { cols, rows, ...(title ? { title } : {}), size, rowH: Math.max(4.2, size * 2.1) };
}

// ----- finishes schedule (all kinds) -----
export function finishRows(s: Sources, option: string) {
  return finishSchedule(s.finishes.map(x => x.f), id => { const p = s.products.get(id) as (ProductIn['product'] & { colour?: string; finish?: string; thickness_mm?: number }) | undefined; return p ? { name: p.name, ...(p.colour ? { colour: p.colour } : {}), ...(p.finish ? { finish: p.finish } : {}), ...(p.thickness_mm ? { thickness_mm: p.thickness_mm } : {}) } : undefined; }, option, urn => roomTitleOf(s, urn));
}
