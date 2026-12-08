// Paper-space helpers used only when a page is drawn (sheet furniture primitives, single-view pages, fitting a scale
// to paper) – kept apart from compose.ts so the boot chunk, which composes drawings for compute outputs, does not
// carry them (docs/dev/editor-contract.md "Boot budget"). Re-exported from the sdk/drawing barrel.
import type { Category, Drawing, PathPrim, PenStyle, TextPrim } from './types';
import { composeView, drawingExtents } from './compose';
import { normalizeText } from './metrics';

/** Largest standard scale at which the drawing (plus `pad` paper mm) fits the paper rect. */
export function fitScale(d: Drawing, w: number, h: number, pad = 12, scales: readonly number[] = [10, 20, 25, 50, 100, 200, 250, 500, 1000]): number {
  for (const s of scales) {
    const b = drawingExtents(d, s), bw = Math.max(1, b[2] - b[0]), bh = Math.max(1, b[3] - b[1]);
    if (bw / s + 2 * pad <= w && bh / s + 2 * pad <= h) return s;
  }
  return scales[scales.length - 1];
}

// ---------- paper-space helpers for sheet furniture (frames, title blocks, tables) ----------
export const P_ = {
  rect(x: number, y: number, w: number, h: number, stroke?: PenStyle, fill?: string): PathPrim {
    return { t: 'path', d: [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']], ...(stroke ? { stroke } : {}), ...(fill ? { fill } : {}) };
  },
  line(x0: number, y0: number, x1: number, y1: number, stroke: PenStyle): PathPrim { return { t: 'path', d: [['M', x0, y0], ['L', x1, y1]], stroke }; },
  text(x: number, y: number, str: string, o: Partial<Omit<TextPrim, 't' | 'x' | 'y' | 'str'>> = {}): TextPrim {
    return { t: 'text', x, y, str: normalizeText(str), size: o.size ?? 2.5, anchor: o.anchor ?? 'start', baseline: o.baseline ?? 'bottom', rot: o.rot ?? 0, bold: o.bold ?? false, color: o.color ?? '#000', ...(o.pick ? { pick: o.pick } : {}) };
  },
};

/** A page sized to the drawing at scale 1:n plus a margin (paper mm) – for previews and single-view exports. */
export function drawingPage(d: Drawing, scale: number, margin = 18, opts: { hiddenCats?: Category[] } = {}): import('./types').Page {
  // bounds include texts, level marks and dimension lines (paper sizes resolved at this scale)
  const b = drawingExtents(d, scale, opts);
  const w = Math.max(40, (b[2] - b[0]) / scale + 2 * margin), h = Math.max(30, (b[3] - b[1]) / scale + 2 * margin);
  return { id: 'view', w, h, prims: composeView(d, { x: 0, y: 0, w, h, scale, clip: false, crop: b }, opts), title: d.title };
}
