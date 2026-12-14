// "Arrange automatically" and placing a new view (pure): the first free slot in reading order, a sheet of its own when
// the view does not fit, one drawing per sheet or a grid over as few sheets as needed. Only the sheet editor places
// views, so this stays out of layout.ts, which compute (boot chunk) imports for scales and frames.
import type { Drawing } from '../../sdk/drawing';
import { FIT_SCALES, SIZES, isStandardScale, type SheetPart, type SheetSetPart, type ViewportPart } from './model';
import { nextId } from './commands';
import { GAP, LABEL, chooseScale, fits, occupied, sheetArea, usableArea, viewSize, type Rect } from './layout';

/** Paper size and scale for a drawing on a sheet of its own (architect finding D2/M2): the preferred standard scale
 *  on the set's paper size, else the same scale on a larger sheet (A3 → A2), else the largest standard scale that
 *  fits the set's size. Elevations of a permit set stay at 1:100 on A2 instead of shrinking to 1:150 on A3. */
export function fitPaper(d: Drawing | undefined, size: SheetSetPart['size'], orientation: SheetSetPart['orientation'], preferred: number): { size: SheetSetPart['size']; scale: number } {
  const pref = isStandardScale(preferred) ? preferred : 100;
  for (let i = Math.max(0, SIZES.indexOf(size)); i < SIZES.length; i++) if (fits(viewSize(d, pref), usableArea(SIZES[i], orientation))) return { size: SIZES[i], scale: pref };
  return { size, scale: chooseScale(d, usableArea(size, orientation), pref) };
}

const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 + GAP && b.x0 < a.x1 + GAP && a.y0 < b.y1 + GAP && b.y0 < a.y1 + GAP;

/** First free position (viewport centre) for a w×h view in reading order (top-left first), or null when full. */
export function findSlot(taken: Rect[], area: Rect, w: number, h: number, step = 5): { x: number; y: number } | null {
  if (!fits({ w, h }, area)) return null;
  for (let y = area.y0; y + h + LABEL <= area.y1 + 1e-6; y += step) {
    for (let x = area.x0; x + w <= area.x1 + 1e-6; x += step) {
      const r = { x0: x, y0: y, x1: x + w, y1: y + h + LABEL };
      if (!taken.some(t => overlaps(r, t))) return { x: Math.round(x + w / 2), y: Math.round(y + h / 2) };
    }
  }
  return null;
}

/** Paper rectangles already used on a sheet (viewports; tables by their placement and an estimated height). */
export function takenOn(sh: SheetPart, tableHeight: (connector: string) => number = () => 60): Rect[] {
  return [...sh.viewports.map(occupied), ...sh.tables.map(t => ({ x0: t.x, y0: t.y, x1: t.x + t.w, y1: t.y + tableHeight(t.connector) }))];
}

export interface Placement { sheet?: string; newSheet?: string; size?: SheetSetPart['size']; /** the target sheet grows to this paper size to take the drawing */ resize?: SheetSetPart['size']; x: number; y: number; w: number; h: number; scale: number }

/** Where "Add drawing" puts a drawing: the first free slot on the target sheet at the preferred standard scale (the
 *  scale is not reduced to squeeze it next to other drawings), an EMPTY target sheet at the next scale that fits,
 *  else a new sheet of its own sized by fitPaper. */
export function placeOn(part: SheetSetPart, target: SheetPart | undefined, d: Drawing | undefined, preferred: number, opts: { canGrow?: boolean } = {}): Placement {
  const pref = isStandardScale(preferred) ? preferred : 100;
  if (target) {
    const area = sheetArea(part, target), { w, h } = viewSize(d, pref);
    const slot = findSlot(takenOn(target), area, w, h);
    if (slot) return { sheet: target.id, ...slot, w, h, scale: pref };
    // usability round 7: "New sheet" then "Add drawing" put the drawing on yet another sheet and left the new one
    // empty in the PDF. An empty sheet on screen takes the drawing at the next standard scale that fits it.
    if (!target.viewports.length && !target.tables.length) {
      for (const sc of FIT_SCALES.filter(x => x > pref)) {
        const z = viewSize(d, sc), at = findSlot([], area, z.w, z.h);
        if (at) return { sheet: target.id, ...at, w: z.w, h: z.h, scale: sc };
      }
    }
    // round 8: "Add" elevations to the section's sheet made a new sheet A-08. The sheet the user is on grows to the
    // next larger paper (A3 → A2) at the same scale before the drawing goes elsewhere; drawings keep their place.
    // Only the sheet on screen (canGrow) – never a sheet the user is not looking at.
    if (opts.canGrow) for (const bigger of grow(part, target)) {
      const at = findSlot(takenOn(target), usableArea(bigger, target.orientation ?? part.orientation), w, h);
      if (at) return { sheet: target.id, resize: bigger, ...at, w, h, scale: pref };
    }
  }
  return elsewhere(part, d, pref);
}

/** Height a table needs before it may continue on a "table (cont.)" page: title, headings and a few rows (mm). */
export const TABLE_MIN_H = 40;
export interface TablePlacement { sheet?: string; newSheet?: string; resize?: SheetSetPart['size']; x: number; y: number; w: number }
/** Where "Add schedule" puts a table (OUT-SHEET-013, usability round 10): the sheet on screen whenever a column of
 *  `w` mm is free there – the whole table when it fits, else its first rows, the rest continuing on extra pages (a
 *  table paginates, a drawing does not) – then that sheet grown to the next paper size, and only then a new sheet. */
export function placeTable(part: SheetSetPart, target: SheetPart | undefined, w: number, fullH: number, opts: { canGrow?: boolean } = {}): TablePlacement {
  const corner = (slot: { x: number; y: number }, h: number) => ({ x: Math.round(slot.x - w / 2), y: Math.round(slot.y - h / 2) });
  if (target) {
    const area = sheetArea(part, target), taken = takenOn(target);
    for (const h of [fullH, Math.min(fullH, TABLE_MIN_H)]) {
      const slot = findSlot(taken, area, w, h);
      if (slot) return { sheet: target.id, ...corner(slot, h), w };
    }
    if (opts.canGrow) for (const bigger of grow(part, target)) {
      const h = Math.min(fullH, TABLE_MIN_H), slot = findSlot(taken, usableArea(bigger, target.orientation ?? part.orientation), w, h);
      if (slot) return { sheet: target.id, resize: bigger, ...corner(slot, h), w };
    }
  }
  const area = usableArea(part.size, part.orientation);
  return { newSheet: nextId('A', part.sheets.map(s => s.id)), x: Math.round(area.x0 + 4), y: Math.round(area.y0 + 4), w };
}

const grow = (part: SheetSetPart, target: SheetPart) => SIZES.slice(SIZES.indexOf(target.size ?? part.size) + 1);

function elsewhere(part: SheetSetPart, d: Drawing | undefined, pref: number): Placement {
  const fp = fitPaper(d, part.size, part.orientation, pref);
  const fresh = usableArea(fp.size, part.orientation), z = viewSize(d, fp.scale);
  return { newSheet: nextId('A', part.sheets.map(s => s.id)), ...(fp.size !== part.size ? { size: fp.size } : {}), x: Math.round((fresh.x0 + fresh.x1) / 2), y: Math.round((fresh.y0 + fresh.y1 - LABEL) / 2), w: z.w, h: z.h, scale: fp.scale };
}

export interface ArrangeItem { connector: string; title?: string; scale?: number; /** preferred scale of a new item (room drawings 1:20/1:25) */ preferred?: number; keep?: Partial<Pick<ViewportPart, 'center' | 'crop' | 'hidden'>> }
export interface ArrangePlan { mode: 'perSheet' | 'grid'; sheets: { id: string; title?: string; size?: SheetSetPart['size']; viewports: Omit<ViewportPart, 'id'>[] }[] }
const DEFAULT_TITLE = /^(Arkusz|Sheet) [A-Z]\d+$/;

/** "Arrange automatically". Items: the drawings to lay out, in order (placed views keep their scale when it fits,
 *  new ones get `preferred`). perSheet: one drawing per sheet, centred, the sheet named after it when it still has a
 *  default name. grid: views packed in reading order, a new sheet when the current one is full. Existing view sheets
 *  are reused in their order; the ones left over end up empty (the user deletes them). */
export function arrangeViews(part: SheetSetPart, items: ArrangeItem[], drawings: Map<string, Drawing>, mode: 'perSheet' | 'grid', preferred: number): ArrangePlan {
  const existing = [...part.sheets];
  const taken = part.sheets.map(s => s.id);
  const out: ArrangePlan['sheets'] = [];
  let k = 0;
  const sheetAt = (i: number): { id: string; sheet?: SheetPart } => {
    if (existing[i]) return { id: existing[i].id, sheet: existing[i] };
    const id = nextId('A', taken); taken.push(id); return { id };
  };
  const vp = (it: ArrangeItem, c: { x: number; y: number }, z: { w: number; h: number }, scale: number): Omit<ViewportPart, 'id'> => ({
    connector: it.connector, x: c.x, y: c.y, w: z.w, h: z.h, scale, center: it.keep?.center ?? null, crop: it.keep?.crop ?? null, hidden: it.keep?.hidden ?? [], ...(it.title ? { title: it.title } : {}),
  });
  if (mode === 'perSheet') {
    for (const it of items) {
      const { id, sheet } = sheetAt(k++);
      const d = drawings.get(it.connector);
      const curSize = sheet?.size ?? part.size, orient = sheet?.orientation ?? part.orientation;
      const kept = it.scale && isStandardScale(it.scale) && fits(viewSize(d, it.scale), usableArea(curSize, orient)) ? it.scale : undefined;
      const fp = kept ? { size: curSize, scale: kept } : fitPaper(d, curSize, orient, it.preferred ?? preferred);
      const area = usableArea(fp.size, orient), scale = fp.scale;
      const z = viewSize(d, scale);
      const tablesBelow = sheet ? takenOn({ ...sheet, viewports: [] }) : [];
      const c = tablesBelow.length ? findSlot(tablesBelow, area, z.w, z.h) ?? { x: (area.x0 + area.x1) / 2, y: area.y0 + z.h / 2 } : { x: (area.x0 + area.x1) / 2, y: (area.y0 + area.y1 - LABEL) / 2 };
      out.push({ id, ...(!sheet || DEFAULT_TITLE.test(sheet.title) ? { title: it.title || `Sheet ${id}` } : {}), ...(fp.size !== curSize ? { size: fp.size } : {}), viewports: [vp(it, { x: Math.round(c.x), y: Math.round(c.y) }, z, scale)] });
    }
  } else {
    let cur = sheetAt(k++);
    let area = cur.sheet ? sheetArea(part, cur.sheet) : usableArea(part.size, part.orientation);
    let rects: ReturnType<typeof takenOn> = cur.sheet ? takenOn({ ...cur.sheet, viewports: [] }) : [];
    let vps: Omit<ViewportPart, 'id'>[] = [];
    for (const it of items) {
      const d = drawings.get(it.connector);
      const scale = it.scale && isStandardScale(it.scale) && fits(viewSize(d, it.scale), area) ? it.scale : chooseScale(d, area, it.preferred ?? preferred);
      const z = viewSize(d, scale);
      let c = findSlot(rects, area, z.w, z.h);
      if (!c && vps.length) {
        out.push({ id: cur.id, viewports: vps });
        cur = sheetAt(k++); area = cur.sheet ? sheetArea(part, cur.sheet) : usableArea(part.size, part.orientation);
        rects = cur.sheet ? takenOn({ ...cur.sheet, viewports: [] }) : []; vps = [];
        c = findSlot(rects, area, z.w, z.h);
      }
      const at = c ?? { x: Math.round((area.x0 + area.x1) / 2), y: Math.round(area.y0 + z.h / 2) };
      vps.push(vp(it, at, z, scale)); rects.push(occupied({ ...at, ...z }));
    }
    out.push({ id: cur.id, ...(cur.sheet ? {} : { title: `Sheet ${cur.id}` }), viewports: vps });
  }
  // sheets that end up without drawings are cleared (their tables stay)
  for (const s of existing) if (!out.some(o => o.id === s.id) && s.viewports.length) out.push({ id: s.id, viewports: [] });
  return { mode, sheets: out };
}
