// Automatic placement of drawings on sheets (pure): the usable paper area of a sheet (inside the frame, above the
// title block), the paper size of a drawing at a scale, the first free slot in reading order, the scale to use when
// the preferred one does not fit, and "Arrange automatically" (one drawing per sheet, or a grid over as few sheets
// as needed). Paper millimetres, origin top-left; a viewport is stored by its centre (ViewportSchema).
import { drawingExtents, frameOf, paperSize, type Drawing } from '../../sdk/drawing';
import { FIT_SCALES, SIZES, isStandardScale, type SheetPart, type SheetSetPart, type ViewportPart } from './model';
import { nextId } from './commands';

export interface Rect { x0: number; y0: number; x1: number; y1: number }
/** Gap kept around a drawing inside its viewport, between viewports, and the strip for the title under a view. */
export const PAD = 6, GAP = 4, LABEL = 8;

/** Paper area free for drawings: the frame's inner rectangle above the title block, with a small margin. */
export function usableArea(size: SheetSetPart['size'], orientation: SheetSetPart['orientation']): Rect {
  const f = frameOf(...paperSize(size, orientation));
  return { x0: f.inner[0] + GAP, y0: f.inner[1] + GAP, x1: f.inner[2] - GAP, y1: f.titleTop - GAP };
}
export const sheetArea = (part: SheetSetPart, sh: SheetPart) => usableArea(sh.size ?? part.size, sh.orientation ?? part.orientation);

/** Viewport size on paper (mm) for a drawing at 1:scale (its full extents – geometry, level marks, titles, dimension
 *  chains – plus PAD on each side). */
export function viewSize(d: Drawing | undefined, scale: number): { w: number; h: number } {
  if (!d) return { w: 160, h: 110 };
  const b = drawingExtents(d, scale);
  return { w: Math.max(40, Math.ceil((b[2] - b[0]) / scale + 2 * PAD)), h: Math.max(30, Math.ceil((b[3] - b[1]) / scale + 2 * PAD)) };
}

/** Paper size a viewport is drawn at: its stored size, grown to the drawing's full extents at its scale when it shows
 *  the whole drawing (no crop) – a view placed before its drawing grew annotations is never cut. */
export function viewportFrame(v: Pick<ViewportPart, 'w' | 'h' | 'scale' | 'crop'>, d: Drawing | undefined): { w: number; h: number } {
  if (!d || v.crop) return { w: v.w, h: v.h };
  const z = viewSize(d, v.scale);
  return { w: Math.max(v.w, z.w), h: Math.max(v.h, z.h) };
}

const fits = (s: { w: number; h: number }, a: Rect) => s.w <= a.x1 - a.x0 + 1e-6 && s.h + LABEL <= a.y1 - a.y0 + 1e-6;

/** The preferred scale when the drawing fits an empty sheet at it, else the largest standard scale that fits. */
export function chooseScale(d: Drawing | undefined, area: Rect, preferred?: number): number {
  if (preferred && fits(viewSize(d, preferred), area)) return preferred;
  for (const s of FIT_SCALES) if (fits(viewSize(d, s), area)) return s;
  return FIT_SCALES[FIT_SCALES.length - 1];
}

/** Paper size and scale for a drawing on a sheet of its own (architect finding D2/M2): the preferred standard scale
 *  on the set's paper size, else the same scale on a larger sheet (A3 → A2), else the largest standard scale that
 *  fits the set's size. Elevations of a permit set stay at 1:100 on A2 instead of shrinking to 1:150 on A3. */
export function fitPaper(d: Drawing | undefined, size: SheetSetPart['size'], orientation: SheetSetPart['orientation'], preferred: number): { size: SheetSetPart['size']; scale: number } {
  const pref = isStandardScale(preferred) ? preferred : 100;
  for (let i = Math.max(0, SIZES.indexOf(size)); i < SIZES.length; i++) if (fits(viewSize(d, pref), usableArea(SIZES[i], orientation))) return { size: SIZES[i], scale: pref };
  return { size, scale: chooseScale(d, usableArea(size, orientation), pref) };
}

/** Does a viewport (at its scale, with its title strip) lie inside the sheet's usable paper area? */
export function viewportFits(v: Pick<ViewportPart, 'x' | 'y' | 'w' | 'h' | 'scale' | 'crop'>, d: Drawing | undefined, area: Rect): boolean {
  const f = viewportFrame(v, d), r = occupied({ x: v.x, y: v.y, w: f.w, h: f.h }), tol = 0.5;
  return r.x0 >= area.x0 - GAP - tol && r.y0 >= area.y0 - GAP - tol && r.x1 <= area.x1 + GAP + tol && r.y1 <= area.y1 + GAP + tol;
}

/** Paper rectangle a viewport occupies (with its title strip below). */
export const occupied = (v: Pick<ViewportPart, 'x' | 'y' | 'w' | 'h'>): Rect => ({ x0: v.x - v.w / 2, y0: v.y - v.h / 2, x1: v.x + v.w / 2, y1: v.y + v.h / 2 + LABEL });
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

export interface Placement { sheet?: string; newSheet?: string; size?: SheetSetPart['size']; x: number; y: number; w: number; h: number; scale: number }

/** Where "Add drawing" puts a drawing: the first free slot on the target sheet at the preferred standard scale (the
 *  scale is never reduced to squeeze it in), else a new sheet of its own sized by fitPaper. */
export function placeOn(part: SheetSetPart, target: SheetPart | undefined, d: Drawing | undefined, preferred: number): Placement {
  const pref = isStandardScale(preferred) ? preferred : 100;
  if (target) {
    const area = sheetArea(part, target), { w, h } = viewSize(d, pref);
    const slot = findSlot(takenOn(target), area, w, h);
    if (slot) return { sheet: target.id, ...slot, w, h, scale: pref };
  }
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
