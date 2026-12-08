// Placement geometry of drawings on sheets (pure): the usable paper area of a sheet (inside the frame, above the
// title block), the paper size of a drawing at a scale and the scale to use when the preferred one does not fit.
// Paper millimetres, origin top-left; a viewport is stored by its centre (ViewportSchema). Slot finding and
// "Arrange automatically" (editor only) are in arrange.ts.
import { drawingExtents, frameOf, paperSize, type Drawing } from '../../sdk/drawing';
import { FIT_SCALES, type SheetPart, type SheetSetPart, type ViewportPart } from './model';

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

export const fits = (s: { w: number; h: number }, a: Rect) => s.w <= a.x1 - a.x0 + 1e-6 && s.h + LABEL <= a.y1 - a.y0 + 1e-6;

/** The preferred scale when the drawing fits an empty sheet at it, else the largest standard scale that fits. */
export function chooseScale(d: Drawing | undefined, area: Rect, preferred?: number): number {
  if (preferred && fits(viewSize(d, preferred), area)) return preferred;
  for (const s of FIT_SCALES) if (fits(viewSize(d, s), area)) return s;
  return FIT_SCALES[FIT_SCALES.length - 1];
}

/** Does a viewport (at its scale, with its title strip) lie inside the sheet's usable paper area? */
export function viewportFits(v: Pick<ViewportPart, 'x' | 'y' | 'w' | 'h' | 'scale' | 'crop'>, d: Drawing | undefined, area: Rect): boolean {
  const f = viewportFrame(v, d), r = occupied({ x: v.x, y: v.y, w: f.w, h: f.h }), tol = 0.5;
  return r.x0 >= area.x0 - GAP - tol && r.y0 >= area.y0 - GAP - tol && r.x1 <= area.x1 + GAP + tol && r.y1 <= area.y1 + GAP + tol;
}

/** Paper rectangle a viewport occupies (with its title strip below). */
export const occupied = (v: Pick<ViewportPart, 'x' | 'y' | 'w' | 'h'>): Rect => ({ x0: v.x - v.w / 2, y0: v.y - v.h / 2, x1: v.x + v.w / 2, y1: v.y + v.h / 2 + LABEL });
