// Sheet planning and page rendering (pure): the planned list (ids, titles, sizes) is cheap and used by compute; the
// rendered Pages (paper mm) feed the on-screen preview (SVG) and the vector PDF – the same primitives.
import type { ResolvedInputs } from '../../sdk';
import type { SurfaceFinish } from '../../contracts/r2';
import { productsOf } from '../../contracts/r2b';
import {
  P_, TITLE_H, TITLE_W, bbox, declutterTexts, finishKind, finishLegend, finishSchedule, composeView, fitScale, fmtArea, fmtLen, framePrims, frameOf, legendPrims, numberCuts, paginateRows, paperSize,
  placeItems, scaleBarPrims, startPiece, surfaceDrawing, tableMetrics, paginateMeasured, tablePrims, templateOf, textWidth, titleBlockPrims, wrapText,
  type Drawing, type DItem, type P, type Page, type Prim, type SurfaceInput, type TableCol, type TableRow,
} from '../../sdk/drawing';
import { viewportFrame } from './layout';
import { englishLibraryName } from '../../kernel';
import { STAGE_LABEL, sheetNo, stageOf, type FinishLayoutIn, type ProductIn, type SheetPart, type SheetSetPart, type Stage, type SurfaceSetIn, type TableIn } from './model';

export type Locale = 'pl' | 'en';
const T = (l: Locale, pl: string, en: string) => (l === 'en' ? en : pl);

// ---------- sources ----------
export interface Sources {
  views: Map<string, Drawing>;
  tables: Map<string, TableIn>;
  finishes: { connector: string; f: SurfaceFinish }[];
  options: { id: string; name: string; active: boolean }[];
  products: Map<string, ProductIn['product']>;
  surfaces: Map<string, SurfaceSetIn['surfaces'][number]>;
  /** cladding Quantities lines (order quantities per option/product: '<opt>:<product>:pcs|pack|adhesive|grout'). */
  qty: Map<string, number>;
}
const frag = (urn: string) => urn.split('#').pop() ?? urn;
export const surfaceLabel = (urn: string) => { const f = frag(urn); const i = f.indexOf('.'); return i < 0 ? f : f.slice(i + 1); };
export const roomLabel = (urn: string) => frag(urn).split('.')[0];

export function sourcesOf(inputs: ResolvedInputs): Sources {
  const s: Sources = { views: new Map(), tables: new Map(), finishes: [], options: [], products: new Map(), surfaces: new Map(), qty: new Map() };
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
  for (const x of inputs.surfaces ?? []) for (const f of (x.payload as SurfaceSetIn | undefined)?.surfaces ?? []) { s.surfaces.set(f.urn, f); s.surfaces.set(frag(f.urn), f); }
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
export interface PlannedSheet { rows?: [number, number]; tableCont?: { table: string; from: number; to: number }; id: string; title: string; kind: PlannedKind; size: 'A4' | 'A3' | 'A2'; orientation: 'landscape' | 'portrait'; room?: string; surface?: string; cutPage?: number; cutPages?: number; sheet?: SheetPart }

const SURF_ORDER = (label: string) => { const m = label.match(/^S(\d+)/); if (m) return Number(m[1]); if (label === 'F') return 1000; if (label === 'C') return 1001; return 2000; };
const roomFinishes = (s: Sources, option: string) => {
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
const surfaceNoun = (label: string, l: Locale) => (/^S\d/.test(label) ? T(l, 'ściana', 'wall') : label === 'F' ? T(l, 'podłoga', 'floor') : label === 'C' ? T(l, 'sufit', 'ceiling') : T(l, 'powierzchnia', 'surface'));
// surface page layout constants (A3 landscape)
const PANEL_W = TITLE_W, CUT_ROW = 4.2;
function cutCapacity(h: number, first: boolean): number { return Math.max(4, Math.floor((h - 10 - TITLE_H - (first ? 70 : 20) - 13) / CUT_ROW)); }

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
    const R = roomLabel(room);
    const tiled = list.filter(f => f.pieces.length || f.bands.some(b => b.kind === 'tiles'));
    if (!tiled.length) continue;
    if (part.tiler.overview) out.push({ id: `T-${R}-overview`, title: `${R} – ${T(l, 'rozwinięcie okładzin', 'finish unfolding')} (${T(l, 'opcja', 'option')} ${option})`, kind: 'tiler-overview', size: part.size, orientation: 'landscape', room });
    for (const f of tiled) {
      const [, H] = paperSize(part.size, 'landscape');
      const n = numberCuts(f).length;
      const first = cutCapacity(H, true), next = cutCapacity(H, false);
      const pages = n <= first ? 1 : 1 + Math.ceil((n - first) / next);
      for (let i = 0; i < pages; i++) {
        out.push({ id: `T-${R}-${surfaceLabel(f.surface)}${i ? `-${i + 1}` : ''}`, title: `${R} – ${surfaceNoun(surfaceLabel(f.surface), l)} ${surfaceLabel(f.surface)}${i ? ` – ${T(l, 'docinki (cd.)', 'cuts (cont.)')}` : ''}`, kind: 'tiler-surface', size: part.size, orientation: 'landscape', room, surface: f.surface, cutPage: i, cutPages: pages });
      }
    }
    if (part.tiler.quantities) out.push({ id: `T-${R}-quantities`, title: `${R} – ${T(l, 'zestawienie materiałów', 'material quantities')}`, kind: 'tiler-quantities', size: part.size, orientation: 'landscape', room });
  }
  return out;
}

// ---------- rendering ----------
export interface RenderCtx {
  locale: Locale;
  project: string;
  revision: string;
  date: string;
  /** stamp the sheets 'WSTĘPNY' (survey with assumed values, or the user marked the issue preliminary). */
  provisional: boolean;
  /** the stamp names the assumed values (Inwentaryzacja with assumed / unverified values). */
  assumed?: boolean;
  stamp?: string;
  /** design stage of the project: the title block uses it while the set has no stage of its own. */
  projectStage?: Stage;
}

function furniture(p: PlannedSheet, part: SheetSetPart, ctx: RenderCtx, index: number, total: number, scale: string): { prims: Prim[]; f: ReturnType<typeof frameOf>; w: number; h: number } {
  const [w, h] = paperSize(p.size, p.orientation);
  const f = frameOf(w, h);
  const room = p.room ? roomLabel(p.room) : part.room;
  const l = ctx.locale;
  const stage = STAGE_LABEL[part.stage ?? ctx.projectStage ?? stageOf(part)].block[l];
  const draft = ctx.revision === T(l, 'robocza', 'draft');
  const status = `${stage}${ctx.provisional ? ` · ${T(l, 'WSTĘPNY', 'PROVISIONAL')}` : draft ? ` · ${T(l, 'ROBOCZY', 'DRAFT')}` : ''}`;
  const no = p.kind === 'views' && p.sheet && !p.tableCont ? `${sheetNo(p.sheet.id)}  (${index + 1}/${total})` : `${index + 1} / ${total}`;
  const prims = [...framePrims(f), ...titleBlockPrims(f, {
    project: part.project || ctx.project, title: p.title, room: room || '—', scale, revision: ctx.revision, date: ctx.date,
    status, statusLabel: T(l, 'Etap', 'Stage'),
    author: part.author || '—', sheet: no, units: part.units === 'mm' ? T(l, 'Wymiary w mm', 'Dimensions in mm') : T(l, 'Wymiary w cm', 'Dimensions in cm'),
    stamp: ctx.stamp, provisional: ctx.provisional, ...(ctx.provisional && !ctx.assumed ? { stampText: T(l, 'WSTĘPNY', 'PROVISIONAL') } : {}),
  }, l)];
  return { prims, f, w, h };
}

/** A product id without a catalogue entry is printed readable ("lib#tile-750x600" → "Tile 750x600"), never as a slug. */
export const readableId = (id: string) => { const t = frag(id).split(':').pop()!.replace(/[-_]+/g, ' ').trim(); return t ? t[0].toUpperCase() + t.slice(1) : id; };
const productName = (s: Sources) => (id: string) => { const p = s.products.get(id); return p ? `${p.name}${p.nominal ? ` ${p.nominal}` : ''}` : readableId(id); };

/** SurfaceInput for a finish record (+ SurfaceSet labels for the holes when connected). */
export function surfaceInputOf(f: SurfaceFinish, s: Sources): SurfaceInput {
  const ss = s.surfaces.get(f.surface) ?? s.surfaces.get(frag(f.surface));
  const label = surfaceLabel(f.surface);
  const holes = (f.holes ?? []).map((h, i) => {
    const op = ss?.openings?.[i];
    return { outline: h as P[], ...(op ? { urn: op.urn, label: frag(op.urn) } : {}) };
  });
  let corners: [string, string] | undefined;
  const m = label.match(/^S(\d+)$/);
  if (m) {
    const walls = [...s.surfaces.values()].filter(x => x.room === ss?.room && x.kind === 'wall' && /^S\d+$/.test(surfaceLabel(x.urn)));
    const n = new Set(walls.map(x => x.urn)).size;
    const k = Number(m[1]);
    // kernel convention: Sk runs from Nk to Nk+1 (the producer's startCorner is used only when it names a different datum)
    const start = f.startCorner && f.startCorner !== 'N1' ? f.startCorner : `N${k}`;
    corners = [start, n ? `N${(k % n) + 1}` : '…'];
  }
  return { urn: f.surface, label, kind: m ? 'wall' : label === 'F' ? 'floor' : label === 'C' ? 'ceiling' : 'wall', outline: f.outline as P[], holes, ...(corners ? { corners } : {}), status: f.status, datum: 'finished' };
}

export function renderSheet(p: PlannedSheet, index: number, total: number, part: SheetSetPart, s: Sources, ctx: RenderCtx): Page {
  switch (p.kind) {
    case 'tiler-surface': return tilerSurfacePage(p, index, total, part, s, ctx);
    case 'tiler-overview': return tilerOverviewPage(p, index, total, part, s, ctx);
    case 'tiler-quantities': return quantitiesPage(p, index, total, part, s, ctx);
    case 'finishes': return finishesPage(p, index, total, part, s, ctx);
    default: return viewsPage(p, index, total, part, s, ctx);
  }
}

export function renderAll(part: SheetSetPart, s: Sources, ctx: RenderCtx): Page[] {
  const planned = planSheets(part, s, ctx.locale);
  return planned.map((p, i) => renderSheet(p, i, planned.length, part, s, ctx));
}

// ----- manual view sheets -----
/** The drawing carries its own title(s) (a section or the four elevations: "ELEVATION NORTH" over "scale 1:100"). */
export const hasOwnTitle = (d: Drawing) => d.items.some(i => i.layer === 'title' && i.kind === 'text');
/** Opening names that would collide with other texts at the scale the view is shown at are lifted one line or left
 *  out (architect findings M3 / D2: stacked window labels). Memoised per drawing object and scale. */
const decluttered = new WeakMap<Drawing, Map<number, Drawing>>();
export function sheetDrawing(d: Drawing, scale: number): Drawing {
  if (!d.items.some(i => i.kind === 'text' && i.layer === 'openings')) return d;
  let m = decluttered.get(d);
  if (!m) { m = new Map(); decluttered.set(d, m); }
  let out = m.get(scale);
  if (!out) { try { out = declutterTexts(d, scale, i => i.layer === 'openings'); } catch { out = d; } m.set(scale, out); }
  return out;
}

/** An own-titled drawing (sections, elevations) says the scale it is SHOWN at (review S4c #1): its baked caption
 *  ("skala 1:100", Polish, the producer's template scale) is dropped and a caption with the view's real scale is put
 *  under each of its titles. Memoised per drawing object, scale and language. */
const scaled = new WeakMap<Drawing, Map<string, Drawing>>();
const mainTitle = (d: Drawing) => d.items.filter(i => i.layer === 'title' && i.kind === 'text').reduce<DItem | undefined>((m, i) => (!m || (i.size ?? 0) > (m.size ?? 0) ? i : m), undefined);
export function trueScaleCaptions(d: Drawing, scale: number, l: Locale = 'en', captions = true): Drawing {
  const key = `${scale}|${l}|${captions}`;
  let m = scaled.get(d);
  if (!m) { m = new Map(); scaled.set(d, m); }
  const hit = m.get(key);
  if (hit) return hit;
  const off = 0.8 * scale, down = d.yUp ? -1 : 1;
  const items: DItem[] = [];
  let captioned = false;
  for (const it of d.items) {
    if (it.layer === 'scale' && it.kind === 'text') continue;
    items.push(it);
    // D2: one caption per drawing (under its main, largest title) and none on a sheet with one scale – the title block says it
    if (captions && !captioned && it === mainTitle(d) && it.points[0]) {
      captioned = true;
      const [x, y] = it.points[0];
      items.push({ id: `${it.id}~scale`, layer: 'title', kind: 'text', points: [[x, y + down * off]], text: `${T(l, 'skala', 'scale')} 1:${scale}`, size: 2.5, anchor: it.anchor ?? 'middle', baseline: 'top' } as DItem);
    }
  }
  const out = { ...d, items };
  m.set(key, out);
  return out;
}

function viewsPage(p: PlannedSheet, index: number, total: number, part: SheetSetPart, s: Sources, ctx: RenderCtx): Page {
  const sh = p.sheet!;
  if (p.tableCont) {
    const F = furniture(p, part, ctx, index, total, '—');
    const tp = sh.tables.find(x => x.id === p.tableCont!.table)!, t = s.tables.get(tp.connector)!;
    const { cols, rows, title, size, rowH } = tableFromContract(t, tp.w, ctx.locale);
    return { id: p.id, w: F.w, h: F.h, title: p.title, prims: [...F.prims, ...tablePrims(tp.x, F.f.inner[1] + 6, cols, rows.slice(p.tableCont.from, p.tableCont.to), `${title ?? ''} (${T(ctx.locale, 'cd.', 'cont.')})`, rowH, size).prims] };
  }
  const tpl = templateOf(part.template);
  const scales = [...new Set(sh.viewports.map(v => v.scale))];
  const F = furniture(p, part, ctx, index, total, scales.length ? scales.sort((a, b) => a - b).map(x => `1:${x}`).join(', ') : '—');
  const prims: Prim[] = [...F.prims];
  for (const v0 of sh.viewports) {
    const d = s.views.get(v0.connector);
    const v = { ...v0, ...viewportFrame(v0, d) };
    const x = v.x - v.w / 2, y = v.y - v.h / 2;
    if (!d) {
      prims.push(P_.rect(x, y, v.w, v.h, { width: 0.18, color: '#999', dash: [2, 1] }), P_.text(v.x, v.y, T(ctx.locale, 'Brak widoku (rozłączony)', 'View missing (disconnected)'), { anchor: 'middle', baseline: 'middle', color: '#999' }));
      continue;
    }
    // one title per drawing (finding D2 "three titles per elevation sheet"): a drawing with its own titles gets no
    // extra label under the view; under each of its titles it states the scale it is shown at (never the baked one)
    const own = hasOwnTitle(d);
    const shown = own ? trueScaleCaptions(sheetDrawing(d, v.scale), v.scale, ctx.locale, scales.length > 1) : sheetDrawing(d, v.scale);
    prims.push(...composeView(shown, { x, y, w: v.w, h: v.h, scale: v.scale, ...(v.center ? { center: v.center } : {}), ...(v.crop ? { crop: v.crop } : {}), hidden: v.hidden, weight: tpl.weight }, { hiddenCats: tpl.hidden, hatches: tpl.hatches }));
    if (own) continue;
    const title = v.title ?? d.title ?? '';
    prims.push(P_.text(x, y + v.h + 5, scales.length > 1 ? `${title}${title ? '  ' : ''}1:${v.scale}` : title, { size: 3, bold: true }), P_.line(x, y + v.h + 6, x + Math.min(v.w, 60), y + v.h + 6, { width: 0.35, color: '#000' }));
  }
  for (const tp of sh.tables) {
    const t = s.tables.get(tp.connector);
    if (!t) continue;
    const { cols, rows, title, size, rowH } = tableFromContract(t, tp.w, ctx.locale);
    const [, to] = tablePages(t, tp, F.f, ctx.locale)[0] ?? [0, rows.length];
    prims.push(...tablePrims(tp.x, tp.y, cols, rows.slice(0, to), title, rowH, size).prims);
  }
  return { id: p.id, w: F.w, h: F.h, prims, title: p.title };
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
  if (groups.length) {
    const top = groups.filter(g => g.depth === Math.min(...groups.map(x => x.depth)));
    const inGroup = new Set(top.flatMap(g => g.rows));
    for (const g of top) {
      rows.push({ cells: { [first]: g.label }, tone: 'group' });
      for (const id of g.rows) { const r = t.rows.find(x => x.id === id); if (r) rows.push(body(r)); }
      if (g.totals && Object.values(g.totals).some(v => v !== null && v !== undefined && v !== '')) rows.push(total(g.totals, T(l, `Razem ${g.label}`, `Subtotal ${g.label}`)));
    }
    for (const r of t.rows) if (!inGroup.has(r.id)) rows.push(body(r));
  } else rows.push(...t.rows.map(body));
  if (t.totals) rows.push(total(t.totals, T(l, 'Razem', 'Total')));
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

// ----- tiler: one surface -----
function tilerSurfacePage(p: PlannedSheet, index: number, total: number, part: SheetSetPart, s: Sources, ctx: RenderCtx): Page {
  const l = ctx.locale, unit = part.units;
  const f = s.finishes.find(x => x.f.surface === p.surface && (x.f.option ?? 'A') === tilerOption(part, s))!.f;
  const si = surfaceInputOf(f, s);
  const d = surfaceDrawing(si, { unit, detail: 'tiler', finish: f, locale: l, productName: productName(s) });
  const [w, h] = paperSize(p.size, p.orientation);
  const fr = frameOf(w, h);
  const vx0 = fr.inner[0] + 2, vx1 = fr.inner[2] - PANEL_W - 4, vy0 = fr.inner[1] + 2, vy1 = fr.inner[3] - 2;
  const scale = p.cutPage ? 0 : fitScale(d, vx1 - vx0, vy1 - vy0, 18, [5, 10, 20, 25, 50, 100]);
  const F = furniture(p, part, ctx, index, total, scale ? `1:${scale}` : '—');
  const prims: Prim[] = [...F.prims];
  const px = fr.inner[2] - PANEL_W, cuts = numberCuts(f);
  prims.push(P_.line(px - 2, fr.inner[1], px - 2, fr.titleTop, { width: 0.35, color: '#000' }));
  let y = fr.inner[1] + 7;
  const line = (str: string, size = 2.6, bold = false, color = '#000') => {
    for (const ln of wrapText(str, size, PANEL_W - 4, bold)) { prims.push(P_.text(px + 1, y, ln, { size, bold, color })); y += size * 1.45; }
  };
  const band = f.bands.find(b => b.kind === 'tiles' || b.kind === 'boards' || b.kind === 'panel');
  const prod = band?.product ? s.products.get(band.product) : undefined;
  if (!p.cutPage) {
    prims.push(...composeView(d, { x: vx0, y: vy0, w: vx1 - vx0, h: vy1 - vy0, scale }));
    prims.push(...scaleBarPrims(vx0 + 4, vy1 - 6, scale, l));
    line(`${roomLabel(f.room)} · ${T(l, 'powierzchnia', 'surface')} ${si.label}${si.corners ? ` (${si.corners[0]}–${si.corners[1]})` : ''}`, 4, true);
    y += 1;
    line(T(l, `Wymiary w ${unit} od lica wykończenia. Punkt odniesienia: narożnik ${si.corners?.[0] ?? f.startCorner ?? 'N1'} (lewy dolny róg widoku), poziom posadzki wykończonej.`, `Dimensions in ${unit} from the finished faces. Datum: corner ${si.corners?.[0] ?? f.startCorner ?? 'N1'} (bottom-left of the view), finished floor level.`), 2.4);
    y += 1.5;
    if (band) {
      line(`${T(l, 'Produkt', 'Product')}: ${prod?.name ?? band.product ?? '—'}${prod?.sku ? `  (SKU ${prod.sku})` : ''}`, 2.6, true);
      const fmtTxt = prod?.actual_mm ? `${fmtLen(prod.actual_mm.w, unit)}×${fmtLen(prod.actual_mm.h, unit)} ${unit}` : prod?.nominal ?? '';
      line(`${T(l, 'Format', 'Format')}: ${fmtTxt || '—'}   ${T(l, 'Fuga', 'Joint')}: ${band.joint ? `${band.joint.width_mm} mm` : '—'}   ${T(l, 'Układ', 'Pattern')}: ${band.pattern ?? 'grid'}${band.rotationDeg ? ` ${band.rotationDeg}°` : ''}`, 2.4);
      const st = startPiece(f);
      if (st) line(`${T(l, 'Płytka startowa (zielona)', 'Start tile (green)')}: ${T(l, 'od narożnika', 'from corner')} ${si.corners?.[0] ?? f.startCorner ?? 'N1'} ${fmtLen(st.origin[0] - bbox(si.outline)[0], unit)} ${unit}, ${T(l, 'od dołu', 'from bottom')} ${fmtLen(st.origin[1] - bbox(si.outline)[1], unit)} ${unit}`, 2.4, false, '#0B7A3E');
      for (const b of f.bands) if (b !== band && b.kind !== 'none') line(`${b.id}: ${b.kind}${b.product ? ` ${productName(s)(b.product)}` : ''} ${fmtLen(Math.max(b.from_mm, bbox(si.outline)[1]), unit)}–${fmtLen(Math.min(b.to_mm, bbox(si.outline)[3]), unit)} ${unit}`, 2.3);
    }
    const q = f.quantities[0];
    if (q) line(`${T(l, 'Ilość', 'Quantity')}: ${fmtArea(q.area_m2)} m² · ${q.pieces} ${T(l, 'szt.', 'pcs')} (${q.fullPieces} ${T(l, 'całych', 'full')}, ${q.cutPieces} ${T(l, 'docinanych', 'cut')}${q.smallCuts ? `, ${q.smallCuts} ${T(l, 'poniżej min.', 'below min.')}` : ''})${q.boxes !== undefined ? ` · ${q.boxes} ${T(l, 'op.', 'boxes')}` : ''}`, 2.4, true);
    if (f.status === 'assumed' || f.status === 'to_verify') line(T(l, '⚠ Zawiera wartości założone / do weryfikacji – sprawdzić przed cięciem.', '⚠ Contains assumed / unverified values – check before cutting.'), 2.4, true, '#B03A2E');
    y += 1;
    const lg = legendPrims(px + 1, y, [
      { fill: '#CDEBD8', stroke: '#0B7A3E', label: T(l, 'płytka startowa', 'start tile') },
      { hatch: 'cutpiece', label: T(l, 'docinka (numer = lista obok)', 'cut piece (number = list)') },
      { hatch: 'small', label: T(l, 'docinka poniżej minimum', 'cut below minimum') },
      { fill: '#fff', label: T(l, 'otwór – bez okładziny', 'opening – no finish') },
    ]);
    prims.push(...lg.prims); y += lg.h + 2;
  } else {
    line(`${roomLabel(f.room)} · ${si.label} – ${T(l, 'lista docinek (cd.)', 'cut list (cont.)')}`, 4, true);
    y += 2;
  }
  // cut list (paginated)
  const [, H] = paperSize(p.size, p.orientation);
  const first = cutCapacity(H, true), next = cutCapacity(H, false);
  const from = p.cutPage ? first + (p.cutPage - 1) * next : 0, to = p.cutPage ? from + next : first;
  const cols: TableCol[] = [
    { id: 'no', label: T(l, 'Nr', 'No'), w: 12, align: 'right' }, { id: 'dim', label: T(l, `Wymiar [${unit}]`, `Size [${unit}]`), w: 40, align: 'center' },
    { id: 'kind', label: T(l, 'Cięcie', 'Cut'), w: 30 }, { id: 'note', label: T(l, 'Uwagi', 'Notes'), w: PANEL_W - 82 - 2 },
  ];
  const KIND: Record<string, [string, string]> = { straight: ['proste', 'straight'], L: ['L', 'L'], notch: ['wycięcie', 'notch'], diagonal: ['skos', 'diagonal'], complex: ['złożone', 'complex'] };
  const rows: TableRow[] = cuts.slice(from, to).map(c => ({
    cells: { no: String(c.no), dim: `${fmtLen(c.w, unit)} × ${fmtLen(c.h, unit)}`, kind: KIND[c.kind]?.[l === 'en' ? 1 : 0] ?? c.kind, note: [c.small ? T(l, `min. ${fmtLen(c.minDim, unit)} – poniżej minimum`, `min. ${fmtLen(c.minDim, unit)} – below minimum`) : '', c.reuseOf ? (c.part ? T(l, `część ${c.part} płytki ${c.reuseOf}`, `part ${c.part} of tile ${c.reuseOf}`) : T(l, `z odpadu ${c.reuseOf}`, `offcut of ${c.reuseOf}`)) : ''].filter(Boolean).join('; ') },
    ...(c.small ? { tone: 'warn' as const } : {}),
  }));
  if (cuts.length) prims.push(...tablePrims(px + 1, y, cols, rows, `${T(l, 'Docinki', 'Cut pieces')} ${from + 1}–${Math.min(to, cuts.length)} / ${cuts.length}`, CUT_ROW, 2.3).prims);
  else line(T(l, 'Brak docinek.', 'No cut pieces.'), 2.6);
  return { id: p.id, w: F.w, h: F.h, prims, title: p.title };
}

// ----- tiler: overview (strip of walls + floor) -----
function tilerOverviewPage(p: PlannedSheet, index: number, total: number, part: SheetSetPart, s: Sources, ctx: RenderCtx): Page {
  const l = ctx.locale, option = tilerOption(part, s);
  const list = roomFinishes(s, option).find(([r]) => r === p.room)?.[1] ?? [];
  const items: DItem[] = [];
  let x = 0, top = 0;
  const gap = 900;
  for (const f of list) {
    const si = surfaceInputOf(f, s);
    const d = surfaceDrawing(si, { unit: part.units, detail: 'overview', finish: f, locale: l, productName: productName(s) });
    const b = bbox(si.outline), dx = x - b[0];
    items.push(...placeItems(d.items, ([u, v]) => [u + dx, v], true, true, `${si.label}/`));
    x += b[2] - b[0] + gap; top = Math.max(top, b[3] - b[1]);
  }
  const d: Drawing = { units: 'mm', layers: [...new Set(items.map(i => i.layer))].map(id => ({ id, name: id, visible: true })), items, yUp: true, bounds: [-300, -700, Math.max(1, x - gap) + 300, top + 600] };
  const [w, h] = paperSize(p.size, p.orientation);
  const fr = frameOf(w, h);
  const vw = fr.inner[2] - fr.inner[0] - 6, vh = fr.titleTop - fr.inner[1] - 14;
  const scale = fitScale(d, vw, vh, 6, [20, 25, 50, 75, 100, 200]);
  const F = furniture(p, part, ctx, index, total, `1:${scale}`);
  const prims: Prim[] = [...F.prims, ...composeView(d, { x: fr.inner[0] + 3, y: fr.inner[1] + 10, w: vw, h: vh, scale })];
  prims.push(P_.text(fr.inner[0] + 4, fr.inner[1] + 7, T(l, `Rozwinięcie powierzchni ${roomLabel(p.room!)} – ściany widziane od wewnątrz, kolejno od S1; opcja ${option}. Numery docinek na kolejnych arkuszach.`, `Surfaces of ${roomLabel(p.room!)} unfolded – walls seen from inside, from S1; option ${option}. Cut numbers on the following sheets.`), { size: 2.8 }));
  prims.push(...scaleBarPrims(fr.inner[0] + 6, fr.titleTop - 4, scale, l));
  return { id: p.id, w: F.w, h: F.h, prims, title: p.title };
}

// ----- tiler: quantities -----
function quantitiesPage(p: PlannedSheet, index: number, total: number, part: SheetSetPart, s: Sources, ctx: RenderCtx): Page {
  const l = ctx.locale, option = tilerOption(part, s);
  const list = roomFinishes(s, option).find(([r]) => r === p.room)?.[1] ?? [];
  const F = furniture(p, part, ctx, index, total, '—');
  const fr = F.f;
  const prims: Prim[] = [...F.prims];
  const byProduct = new Map<string, { area: number; pieces: number; full: number; cut: number; small: number; boxes: number; hasBoxes: boolean; waste: number; adhesive: number; grout: number; n: number }>();
  const surfRows: TableRow[] = [];
  for (const f of list) {
    for (const q of f.quantities) {
      const a = byProduct.get(q.product) ?? { area: 0, pieces: 0, full: 0, cut: 0, small: 0, boxes: 0, hasBoxes: false, waste: 0, adhesive: 0, grout: 0, n: 0 };
      a.area += q.area_m2; a.pieces += q.pieces; a.full += q.fullPieces; a.cut += q.cutPieces; a.small += q.smallCuts; a.n++;
      if (q.boxes !== undefined) { a.boxes += q.boxes; a.hasBoxes = true; }
      a.waste += q.wastePct; a.adhesive += q.adhesive_kg ?? 0; a.grout += q.grout_kg ?? 0;
      byProduct.set(q.product, a);
      surfRows.push({ cells: { s: surfaceLabel(f.surface), p: productName(s)(q.product), a: fmtArea(q.area_m2), n: String(q.pieces), c: String(q.cutPieces), sm: String(q.smallCuts), b: q.boxes !== undefined ? String(q.boxes) : '—' }, ...(q.smallCuts ? { tone: 'warn' as const } : {}) });
    }
  }
  const prodRows: TableRow[] = [...byProduct.entries()].map(([id, a]) => {
    const pr = s.products.get(id);
    // boxes: from the pack when known (ceil of pieces incl. waste / pcs per pack), else the sum reported per surface
    const withWaste = Math.ceil(a.pieces * (1 + a.waste / a.n / 100));
    // the cladding's own order quantities win when its Quantities output is connected
    const q = (k: string) => s.qty.get(`${option}:${id}:${k}`);
    const order = q('pcs');
    const boxes = q('pack') ?? (pr?.pack ? Math.ceil((order ?? withWaste) / pr.pack.pcs) : a.hasBoxes ? a.boxes : undefined);
    if (q('adhesive') !== undefined) a.adhesive = q('adhesive')!;
    if (q('grout') !== undefined) a.grout = q('grout')!;
    return { cells: { p: pr?.name ?? id, sku: pr?.sku ?? '—', f: pr?.nominal ?? (pr?.actual_mm ? `${fmtLen(pr.actual_mm.w)}×${fmtLen(pr.actual_mm.h)}` : '—'), a: fmtArea(a.area), n: String(a.pieces), w: `${Math.round(a.waste / a.n)} %`, nw: String(order ?? withWaste), b: boxes !== undefined ? String(boxes) : '—', k: a.adhesive ? `${Math.round(a.adhesive * 10) / 10}`.replace('.', ',') : '—', g: a.grout ? `${Math.round(a.grout * 10) / 10}`.replace('.', ',') : '—', ...(a.pieces ? {} : { n: '—', w: '—', nw: '—' }) } };
  });
  const x0 = fr.inner[0] + 5;
  const pcols: TableCol[] = [
    { id: 'p', label: T(l, 'Produkt', 'Product'), w: 70 }, { id: 'sku', label: 'SKU', w: 30 }, { id: 'f', label: T(l, 'Format', 'Format'), w: 24 },
    { id: 'a', label: T(l, 'Pow. [m²]', 'Area [m²]'), w: 22, align: 'right' }, { id: 'n', label: T(l, 'Szt. netto', 'Pcs net'), w: 22, align: 'right' },
    { id: 'w', label: T(l, 'Zapas', 'Waste'), w: 16, align: 'right' }, { id: 'nw', label: T(l, 'Szt. z zapasem', 'Pcs incl. waste'), w: 28, align: 'right' },
    { id: 'b', label: T(l, 'Opakowania', 'Boxes'), w: 24, align: 'right' }, { id: 'k', label: T(l, 'Klej [kg]', 'Adhesive [kg]'), w: 22, align: 'right' }, { id: 'g', label: T(l, 'Fuga [kg]', 'Grout [kg]'), w: 22, align: 'right' },
  ];
  const t1 = tablePrims(x0, fr.inner[1] + 6, pcols, prodRows, T(l, `Materiały – ${roomLabel(p.room!)}, opcja ${option}`, `Materials – ${roomLabel(p.room!)}, option ${option}`));
  prims.push(...t1.prims);
  const scols: TableCol[] = [
    { id: 's', label: T(l, 'Powierzchnia', 'Surface'), w: 26 }, { id: 'p', label: T(l, 'Produkt', 'Product'), w: 80 }, { id: 'a', label: 'm²', w: 20, align: 'right' },
    { id: 'n', label: T(l, 'Szt.', 'Pcs'), w: 18, align: 'right' }, { id: 'c', label: T(l, 'Docinki', 'Cuts'), w: 20, align: 'right' }, { id: 'sm', label: T(l, 'Poniżej min.', 'Below min.'), w: 24, align: 'right' }, { id: 'b', label: T(l, 'Op.', 'Boxes'), w: 16, align: 'right' },
  ];
  const avail = fr.titleTop - (fr.inner[1] + 6 + t1.h + 10) - 4;
  const pages = paginateRows(surfRows, avail);
  prims.push(...tablePrims(x0, fr.inner[1] + 6 + t1.h + 10, scols, pages[0], T(l, 'Według powierzchni', 'By surface')).prims);
  if (pages.length > 1) prims.push(P_.text(x0, fr.titleTop - 2, T(l, `… oraz ${surfRows.length - pages[0].length} kolejnych pozycji`, `… and ${surfRows.length - pages[0].length} more rows`), { size: 2.4 }));
  prims.push(P_.text(x0, fr.titleTop - 8, T(l, 'Zapas wg ustawień okładziny; opakowania zaokrąglone w górę. Ilości obliczone z układu płytek (docinki liczone jako całe płytki, chyba że oznaczono odzysk z odpadu).', 'Waste per cladding settings; boxes rounded up. Quantities from the tile layout (cut pieces count as whole tiles unless an offcut is reused).'), { size: 2.2, color: '#444' }));
  return { id: p.id, w: F.w, h: F.h, prims, title: p.title };
}

// ----- finishes schedule (all kinds) -----
function finishRows(s: Sources, option: string) {
  return finishSchedule(s.finishes.map(x => x.f), id => { const p = s.products.get(id) as (ProductIn['product'] & { colour?: string; finish?: string; thickness_mm?: number }) | undefined; return p ? { name: p.name, ...(p.colour ? { colour: p.colour } : {}), ...(p.finish ? { finish: p.finish } : {}), ...(p.thickness_mm ? { thickness_mm: p.thickness_mm } : {}) } : undefined; }, option);
}
function finishesPage(p: PlannedSheet, index: number, total: number, part: SheetSetPart, s: Sources, ctx: RenderCtx): Page {
  const l = ctx.locale, option = tilerOption(part, s);
  const all = finishRows(s, option);
  const rows = all.slice(p.rows![0], p.rows![1]);
  const F = furniture(p, part, ctx, index, total, '—');
  const fr = F.f;
  const G = { floor: T(l, 'Podłoga', 'Floor'), walls: T(l, 'Ściany', 'Walls'), ceiling: T(l, 'Sufit', 'Ceiling') };
  const cols: TableCol[] = [
    { id: 'room', label: T(l, 'Pomieszcz.', 'Room'), w: 22 }, { id: 'group', label: T(l, 'Element', 'Element'), w: 20 }, { id: 'kind', label: T(l, 'Wykończenie', 'Finish'), w: 42 },
    { id: 'product', label: T(l, 'Produkt', 'Product'), w: 70 }, { id: 'colour', label: T(l, 'Kolor / kod', 'Colour / code'), w: 34 }, { id: 'buildUp', label: T(l, 'Układ warstw', 'Build-up'), w: 70 },
    { id: 'qty', label: T(l, 'Ilość', 'Qty'), w: 22, align: 'right' }, { id: 'surf', label: T(l, 'Powierzchnie', 'Surfaces'), w: 36 },
  ];
  let prev = '';
  const trs: TableRow[] = rows.map(r => {
    const first = r.room !== prev; prev = r.room;
    return { cells: { room: first ? r.room : '', group: G[r.group], kind: finishKind(r.kind).label[l], product: r.productName, colour: r.colour, buildUp: r.buildUp, qty: r.length_m !== undefined ? `${String(r.length_m).replace('.', ',')} m` : `${fmtArea(r.area_m2)} m²`, surf: r.surfaces.join(', ') }, ...(r.status === 'assumed' || r.status === 'to_verify' ? { tone: 'warn' as const } : {}) };
  });
  const x0 = fr.inner[0] + 5, tw = cols.reduce((a, c) => a + c.w, 0);
  const t = tablePrims(x0, fr.inner[1] + 6, cols, trs, T(l, `Zestawienie wykończeń – opcja ${option}`, `Finishes schedule – option ${option}`));
  const prims: Prim[] = [...F.prims, ...t.prims];
  const lg = legendPrims(Math.min(x0 + tw + 8, fr.inner[2] - 70), fr.inner[1] + 13, finishLegend(new Set(all.map(r => r.kind)), l));
  prims.push(P_.text(Math.min(x0 + tw + 8, fr.inner[2] - 70), fr.inner[1] + 11, T(l, 'Legenda', 'Legend'), { size: 3, bold: true }), ...lg.prims);
  prims.push(P_.text(x0, fr.titleTop - 3, T(l, 'Ilości netto z układu wykończeń (pasy × powierzchnie bez otworów); listwy w metrach bieżących. Wiersze podświetlone: wartości założone.', 'Net quantities from the finish layout (bands × surfaces minus openings); skirting/cornices in running metres. Highlighted: assumed values.'), { size: 2.2, color: '#444' }));
  return { id: p.id, w: F.w, h: F.h, prims, title: p.title };
}
