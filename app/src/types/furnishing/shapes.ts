// One interior object, three looks (space block → generic shape → real product). The block (type + size + place) is
// the fact; this module only says how it is DRAWN. `shapeParts` describes the grey low-poly shape of a type as a few
// boxes in the item's own frame, and the plan symbol, the wall elevation and the 3D scene are all drawn from it, so
// the three views always agree. Kept to a handful of boxes per item: light enough to move and resize fluidly.
import type { CatalogItem, Look, Shape } from './model';

/** A box in the item's own frame: x from the left edge along the width (as seen from the front), y from the back
 *  towards the front, z from the bottom of the item (mm). `kind` picks the grey tone. */
export interface Part { id: string; x0: number; x1: number; y0: number; y1: number; z0: number; z1: number; kind: 'body' | 'front' | 'soft' | 'leg' }

const r1 = (v: number) => Math.round(v * 10) / 10;
const clampInt = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));

/** The effective shape options of an item: what is stored, else defaults from the type and the width. */
export function shapeOf(cat: Pick<CatalogItem, 'symbol' | 'category' | 'size'>, s?: Shape): Required<Shape> {
  const w = cat.size.w;
  const doors = s?.doors ?? (cat.symbol === 'cabinet' && !s?.drawers ? clampInt(w / 500, 1, 6) : 0);
  const drawers = s?.drawers ?? (s?.doors === undefined && cat.symbol === 'box' && cat.category === 'storage' && cat.size.h >= 300 && cat.size.h < 900 && cat.size.d > 150 ? 2 : 0);
  const seats = s?.seats ?? clampInt((w - 400) / 600, 1, 6);
  return { doors, drawers, seats };
}

/** Which shape options the type offers (the Properties pane shows only these). */
export function shapeOptions(cat: Pick<CatalogItem, 'symbol' | 'category' | 'builtin' | 'mount' | 'size'>): { fronts: boolean; seats: boolean } {
  if (cat.builtin) return { fronts: false, seats: false };
  return { fronts: cat.symbol === 'cabinet' || (cat.symbol === 'box' && cat.category === 'storage' && cat.size.d > 150 && cat.size.h >= 300), seats: cat.symbol === 'sofa' };
}

/** The generic shape of a type in its own frame. Built-ins are drawn from their sections elsewhere (compute). */
export function shapeParts(cat: Pick<CatalogItem, 'symbol' | 'category' | 'size' | 'mount'>, s?: Shape): Part[] {
  const { w, d, h } = cat.size, o = shapeOf(cat, s);
  const P = (id: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, kind: Part['kind']): Part =>
    ({ id, x0: r1(x0), x1: r1(x1), y0: r1(y0), y1: r1(y1), z0: r1(z0), z1: r1(z1), kind });
  const whole = [P('body', 0, w, 0, d, 0, h, 'body')];
  switch (cat.symbol) {
    case 'sofa': {
      const arm = Math.min(220, w * 0.1), back = Math.min(260, d * 0.3), seatZ = h * 0.5, n = o.seats;
      const out = [P('base', 0, w, 0, d, 0, h * 0.38, 'soft'), P('back', 0, w, 0, back, h * 0.38, h, 'soft'),
        P('arm-l', 0, arm, back, d, h * 0.38, h * 0.72, 'soft'), P('arm-r', w - arm, w, back, d, h * 0.38, h * 0.72, 'soft')];
      const cw = (w - 2 * arm) / n;
      for (let i = 0; i < n; i++) out.push(P(`seat-${i + 1}`, arm + i * cw + 8, arm + (i + 1) * cw - 8, back, d - 10, h * 0.38, seatZ, 'soft'));
      return out;
    }
    case 'bed': {
      const head = Math.min(90, d * 0.05), frame = h * 0.55;
      const out = [P('frame', 0, w, 0, d, 0, frame, 'body'), P('head', 0, w, 0, head, 0, h, 'body'), P('mattress', 30, w - 30, head + 20, d - 30, frame, h, 'soft')];
      const pillows = w >= 1200 ? 2 : 1, pw = (w - 60) / pillows;
      for (let i = 0; i < pillows; i++) out.push(P(`pillow-${i + 1}`, 30 + i * pw + 40, 30 + (i + 1) * pw - 40, head + 60, head + 60 + Math.min(450, d * 0.22), h - 1, h, 'soft'));
      return out;
    }
    case 'table': {
      const top = Math.min(40, h * 0.1), leg = Math.min(70, w * 0.08, d * 0.08), inset = Math.min(60, w * 0.05);
      return [P('top', 0, w, 0, d, h - top, h, 'body'),
        P('leg-1', inset, inset + leg, inset, inset + leg, 0, h - top, 'leg'), P('leg-2', w - inset - leg, w - inset, inset, inset + leg, 0, h - top, 'leg'),
        P('leg-3', inset, inset + leg, d - inset - leg, d - inset, 0, h - top, 'leg'), P('leg-4', w - inset - leg, w - inset, d - inset - leg, d - inset, 0, h - top, 'leg')];
    }
    case 'cabinet': case 'box': {
      if (!shapeOptions({ ...cat, builtin: undefined }).fronts) return whole;
      const plinth = cat.mount === 'floor' && h > 300 ? Math.min(100, h * 0.1) : 0, fd = Math.min(20, d * 0.1), g = 3;
      const out = [P('carcass', 0, w, 0, d - fd, 0, h, 'body')];
      if (plinth) out.push(P('plinth', 0, w, 0, d - fd - 40, 0, plinth, 'leg'));
      if (o.drawers > 0) {
        const dh = (h - plinth) / o.drawers;
        for (let i = 0; i < o.drawers; i++) out.push(P(`drawer-${i + 1}`, g, w - g, d - fd, d, plinth + i * dh + g, plinth + (i + 1) * dh - g, 'front'));
      } else if (o.doors > 0) {
        const dw = w / o.doors;
        for (let i = 0; i < o.doors; i++) out.push(P(`door-${i + 1}`, i * dw + g, (i + 1) * dw - g, d - fd, d, plinth + g, h - g, 'front'));
      }
      return out;
    }
    case 'appliance': {
      const fd = Math.min(20, d * 0.1);
      return [P('body', 0, w, 0, d - fd, 0, h, 'body'), P('front', 3, w - 3, d - fd, d, 3, h - 3, 'front')];
    }
    default: return whole;
  }
}

/** Real product inside its block: the product's own size, centred on the block's width and depth, standing on the
 *  block's bottom. `over` (mm per axis) > 0 where the product is larger than the space. */
export function productBox(block: { w: number; d: number; h: number }, product: { w: number; d: number; h: number }): { x0: number; x1: number; y0: number; y1: number; h: number; over: { w: number; d: number; h: number }; fits: boolean } {
  const over = { w: r1(Math.max(0, product.w - block.w)), d: r1(Math.max(0, product.d - block.d)), h: r1(Math.max(0, product.h - block.h)) };
  // a wall-standing product keeps its back to the wall: the depth is measured from the back
  return { x0: r1((block.w - product.w) / 2), x1: r1((block.w + product.w) / 2), y0: 0, y1: r1(product.d), h: product.h, over, fits: over.w < 0.5 && over.d < 0.5 && over.h < 0.5 };
}

export const LOOK_LABEL: Record<Look, string> = { block: 'Blocks', shape: 'Shapes', product: 'Products' };
