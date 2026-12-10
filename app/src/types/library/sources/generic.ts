// Source 1 – our own generic library: plain grey shapes for every kind of furnishing, free and always there. Each
// entry is a Library product with `shape` (the furnishing symbol + doors / drawers / seats) and a size; the furnishing
// part draws it as a simple shape until a real product fills the space. Source 6 – "draw your own" – starts from one
// of these and changes the sizes, options, colour and name (`drawnProduct`).
import type { Product } from '../model';
import { slug, uniqueId } from '../model';
import { LICENCES } from './licence';

type Shape = NonNullable<Product['shape']>;
export interface GenericShape {
  id: string; name: string; category: Product['category']; shape: Shape;
  size: { w: number; d: number; h: number };
  /** Which options make sense for this shape (the draw-your-own form shows only these). */
  options?: ('doors' | 'drawers' | 'seats')[];
  mount?: 'wall';
}

const G = (id: string, name: string, category: Product['category'], kind: Shape['kind'], w: number, d: number, h: number, options: Shape['options'] = {}, extra: Partial<GenericShape> = {}): GenericShape =>
  ({ id: `generic-${id}`, name, category, shape: { kind, options }, size: { w, d, h }, ...extra });

/** The generic library, grouped by kind of room furniture. Sizes are common catalogue sizes (mm, w × d × h). */
export const GENERIC_SHAPES: GenericShape[] = [
  G('base-60-1d', 'Base cabinet, 1 door', 'kitchen', 'cabinet', 600, 560, 720, { doors: 1 }, { options: ['doors', 'drawers'] }),
  G('base-80-2d', 'Base cabinet, 2 doors', 'kitchen', 'cabinet', 800, 560, 720, { doors: 2 }, { options: ['doors', 'drawers'] }),
  G('base-60-3dr', 'Base cabinet, 3 drawers', 'kitchen', 'cabinet', 600, 560, 720, { drawers: 3 }, { options: ['doors', 'drawers'] }),
  G('wall-60-1d', 'Wall cabinet, 1 door', 'kitchen', 'cabinet', 600, 350, 720, { doors: 1 }, { options: ['doors'], mount: 'wall' }),
  G('tall-60', 'Tall cabinet', 'kitchen', 'cabinet', 600, 560, 2100, { doors: 2 }, { options: ['doors', 'drawers'] }),
  G('wardrobe-100', 'Wardrobe, 2 doors', 'storage', 'cabinet', 1000, 600, 2200, { doors: 2 }, { options: ['doors', 'drawers'] }),
  G('wardrobe-150', 'Wardrobe, 3 doors', 'storage', 'cabinet', 1500, 600, 2200, { doors: 3 }, { options: ['doors', 'drawers'] }),
  G('chest-80', 'Chest of drawers', 'storage', 'cabinet', 800, 450, 850, { drawers: 4 }, { options: ['doors', 'drawers'] }),
  G('sideboard-180', 'Sideboard', 'storage', 'cabinet', 1800, 450, 800, { doors: 4 }, { options: ['doors', 'drawers'] }),
  G('tv-unit-180', 'TV unit', 'storage', 'cabinet', 1800, 400, 450, { drawers: 2 }, { options: ['doors', 'drawers'] }),
  G('bookcase-80', 'Bookcase (open)', 'storage', 'box', 800, 300, 2000),
  G('shelf-80', 'Wall shelf', 'storage', 'box', 800, 250, 30, {}, { mount: 'wall' }),
  G('sofa-2', 'Sofa, 2 seats', 'seating', 'sofa', 1600, 900, 820, { seats: 2 }, { options: ['seats'] }),
  G('sofa-3', 'Sofa, 3 seats', 'seating', 'sofa', 2200, 950, 820, { seats: 3 }, { options: ['seats'] }),
  G('armchair', 'Armchair', 'seating', 'sofa', 850, 850, 800, { seats: 1 }, { options: ['seats'] }),
  G('chair', 'Chair', 'seating', 'box', 450, 520, 850),
  G('bed-90', 'Single bed 90', 'bed', 'bed', 900, 2000, 450),
  G('bed-140', 'Double bed 140', 'bed', 'bed', 1400, 2000, 450),
  G('bed-160', 'Double bed 160', 'bed', 'bed', 1600, 2000, 450),
  G('bed-180', 'Double bed 180', 'bed', 'bed', 1800, 2000, 450),
  G('dining-160', 'Dining table 160×90', 'table', 'table', 1600, 900, 750),
  G('dining-round-110', 'Round table Ø110', 'table', 'table', 1100, 1100, 750),
  G('coffee-110', 'Coffee table', 'table', 'table', 1100, 600, 400),
  G('desk-140', 'Desk', 'table', 'table', 1400, 700, 750),
  G('fridge-60', 'Fridge-freezer', 'appliance', 'appliance', 600, 650, 1850),
  G('washer-60', 'Washing machine', 'appliance', 'appliance', 600, 600, 850),
  G('tv-55', 'TV 55″', 'appliance', 'tv', 1230, 60, 710, {}, { mount: 'wall' }),
  G('wc', 'WC', 'sanitary', 'wc', 380, 560, 400),
  G('basin-60', 'Washbasin 60', 'sanitary', 'basin', 600, 460, 150, {}, { mount: 'wall' }),
  G('bath-170', 'Bath 170×75', 'sanitary', 'bath', 1700, 750, 560),
  G('shower-90', 'Shower 90×90', 'sanitary', 'shower', 900, 900, 2000),
  G('painting-70x50', 'Picture 70×50', 'decor', 'art', 700, 30, 500, {}, { mount: 'wall' }),
  G('painting-100x70', 'Picture 100×70', 'decor', 'art', 1000, 30, 700, {}, { mount: 'wall' }),
  G('mirror-60x90', 'Mirror 60×90', 'decor', 'mirror', 600, 20, 900, {}, { mount: 'wall' }),
  G('rug-200x140', 'Rug 200×140', 'decor', 'box', 2000, 1400, 10),
];

const GREY = '#c9c9c9';

/** The generic shape as a Library product (channel generic, our own licence). */
export function genericProduct(g: GenericShape): Product {
  return {
    id: g.id, name: g.name, category: g.category, shape: { kind: g.shape.kind, options: { ...g.shape.options } }, size_mm: { ...g.size },
    prices: [], assets: [], tags: ['generic'], status: 'assumed', color: GREY,
    source: { kind: 'library', provider: 'Generic library', channel: 'generic', licence: { ...LICENCES.own } },
  } as Product;
}

/** All generic shapes not yet in the library (ids are fixed, so loading twice adds nothing). */
export function missingGeneric(existing: Pick<Product, 'id'>[]): Product[] {
  const have = new Set(existing.map(p => p.id));
  return GENERIC_SHAPES.filter(g => !have.has(g.id)).map(genericProduct);
}

export interface DrawnSpec {
  from: GenericShape; name: string; size: { w: number; d: number; h: number };
  options?: Shape['options']; colour?: string; material?: string;
}
/** Source 6: the user's own design, started from a generic shape. */
export function drawnProduct(s: DrawnSpec, taken: Iterable<string>): Product {
  const name = (s.name.trim() || s.from.name).slice(0, 200);
  const opts: Shape['options'] = {};
  for (const k of s.from.options ?? []) { const v = s.options?.[k]; if (v !== undefined && Number.isFinite(v)) opts[k] = Math.max(k === 'seats' ? 1 : 0, Math.min(8, Math.round(v))); }
  return {
    id: uniqueId(slug(name), taken), name, category: s.from.category, shape: { kind: s.from.shape.kind, options: opts },
    size_mm: { w: Math.max(1, Math.round(s.size.w)), d: Math.max(1, Math.round(s.size.d)), h: Math.max(1, Math.round(s.size.h)) },
    prices: [], assets: [], tags: ['own design'], status: 'project', color: /^#[0-9a-f]{6}$/i.test(s.colour ?? '') ? s.colour : GREY,
    ...(s.material?.trim() ? { finish: s.material.trim().slice(0, 100) } : {}),
    source: { kind: 'local', channel: 'drawn', licence: { ...LICENCES.user } },
  } as Product;
}
