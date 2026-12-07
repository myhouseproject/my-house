// Library (Biblioteka) – part schema: products, materials, assemblies (wall/slab types), opening types, symbols,
// templates and tile patterns. Publishes ProductRef (1.1 superset: the whole catalogue), TypeLibrary and
// PatternLibrary. Product ids never change, so a product URN '<ws>/<library>#<id>' is stable across renames.
import { z } from 'zod';
import { ReadingStatusSchema } from '../../sdk';
import { FinishSpecs } from '../../contracts/r2b';

export const LIBRARY = 'library.yaml';
export const ICON = 'M5 4h4v16H5zM11 4h4v16h-4zM17 5l3 1-3 14-3-1z';

export const Id = z.string().min(1).max(64).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, 'id: letters, digits, . _ -');
const Pt = z.tuple([z.number().finite(), z.number().finite()]);
const V3 = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);

export const CATEGORIES = ['tile', 'stone', 'board', 'panel', 'paint', 'plaster', 'wallpaper', 'carpet', 'ceiling', 'trim', 'material', 'fixture', 'furniture', 'lighting', 'appliance', 'door', 'window', 'other'] as const;
/** Interior finish kinds and the spec group each one needs (FinishSpecs). */
export const FINISH_SPEC: Partial<Record<Category, keyof FinishSpecs>> = { paint: 'paint', plaster: 'plaster', wallpaper: 'wallpaper', panel: 'panel', board: 'board', carpet: 'carpet', stone: 'stone', ceiling: 'ceiling', trim: 'trim' };
export type Category = typeof CATEGORIES[number];
export const CATEGORY_LABEL: Record<Category, { pl: string; en: string }> = {
  tile: { pl: 'Płytki', en: 'Tiles' }, board: { pl: 'Deski, panele podłogowe, LVT', en: 'Wood, laminate, LVT' }, paint: { pl: 'Farby', en: 'Paints' },
  stone: { pl: 'Kamień', en: 'Stone' }, panel: { pl: 'Panele ścienne, lamele', en: 'Wall panels, slats' }, plaster: { pl: 'Tynki dekoracyjne, mikrocement', en: 'Decorative plaster, microcement' },
  wallpaper: { pl: 'Tapety', en: 'Wallpaper' }, carpet: { pl: 'Wykładziny', en: 'Carpet' }, ceiling: { pl: 'Sufity', en: 'Ceilings' }, trim: { pl: 'Listwy i profile', en: 'Trims and profiles' },
  material: { pl: 'Materiały', en: 'Materials' }, fixture: { pl: 'Armatura i ceramika', en: 'Fittings' }, furniture: { pl: 'Meble', en: 'Furniture' },
  lighting: { pl: 'Oświetlenie', en: 'Lighting' }, appliance: { pl: 'AGD', en: 'Appliances' }, door: { pl: 'Drzwi', en: 'Doors' },
  window: { pl: 'Okna', en: 'Windows' }, other: { pl: 'Inne', en: 'Other' },
};

export const Price = z.object({
  amount: z.number().finite().nonnegative(),
  currency: z.literal('PLN').default('PLN'),
  unit: z.enum(['pcs', 'm2', 'pack', 'm', 'l', 'kg']),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date YYYY-MM-DD'),
  source: z.string().min(1).max(500),               // shop page, offer number, invoice
  supplier: z.string().max(200).optional(),
  vat: z.boolean().optional(),
  status: ReadingStatusSchema.optional(),
});
export type Price = z.infer<typeof Price>;

export const Asset = z.object({ kind: z.enum(['image', 'texture', 'datasheet', 'model']), blob: z.string().min(1), name: z.string().optional() });
export type Asset = z.infer<typeof Asset>;

export const Geometry = z.object({
  blob: z.string().min(1), format: z.enum(['glb', 'gltf']),
  bbox_m: z.object({ min: V3, max: V3 }),
  footprint_mm: z.array(Pt).min(3).optional(),
  triangles: z.number().int().nonnegative().optional(),
  lods: z.array(z.object({ triangles: z.number().int().nonnegative(), blob: z.string().optional() })).optional(),
  sourceUnit: z.enum(['m', 'cm', 'mm', 'in']).optional(),
  sourceUp: z.enum(['y', 'z']).optional(),
});
export type Geometry = z.infer<typeof Geometry>;

/** Where a product comes from (ux-v2 S6e; prepared for E35 External sources – no connector yet):
 *  local     entered by hand in this project (the default when `source` is absent – existing data stays valid);
 *  library   copied from a catalog (the basic catalog, an imported catalog file, a shared catalog project);
 *  external  fetched from a manufacturer's or shop's feed / price service: `provider`, its product `ref`, `url` and the
 *            `fetchedAt` date (E35-F02-S01 "Products keep a link to the source and the fetch date"). */
export const ProductSource = z.object({
  kind: z.enum(['local', 'library', 'external']),
  provider: z.string().max(200).optional(),
  ref: z.string().max(200).optional(),
  url: z.string().max(500).optional(),
  fetchedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'date YYYY-MM-DD').optional(),
});
export type ProductSource = z.infer<typeof ProductSource>;
/** The source of a product, `local` when none is recorded. */
export const sourceOf = (p: { source?: ProductSource }): ProductSource => p.source ?? { kind: 'local' };

export const Product = z.object({
  id: Id,
  name: z.string().min(1).max(200),
  category: z.enum(CATEGORIES),
  sku: z.string().max(100).optional(),
  manufacturer: z.string().max(200).optional(),
  collection: z.string().max(200).optional(),
  supplier: z.string().max(200).optional(),
  finish: z.string().max(100).optional(),
  colour: z.string().max(100).optional(),
  nominal: z.string().max(40).optional(),            // '120×60'
  actual_mm: z.object({ w: z.number().positive(), h: z.number().positive() }).optional(),
  thickness_mm: z.number().positive().optional(),
  pack: z.object({ pcs: z.number().int().positive(), m2: z.number().positive().optional() }).optional(),
  size_mm: z.object({ w: z.number().positive(), d: z.number().positive(), h: z.number().positive() }).optional(),
  prices: z.array(Price).default([]),
  assets: z.array(Asset).default([]),
  texture: z.object({ blob: z.string().min(1), size_mm: z.tuple([z.number().positive(), z.number().positive()]), variants: z.number().int().positive().optional() }).optional(),
  geometry: Geometry.optional(),
  tags: z.array(z.string().min(1).max(40)).default([]),
  status: ReadingStatusSchema.default('project'),
  note: z.string().max(2000).optional(),
  url: z.string().max(500).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),          // display colour when there is no texture
  source: ProductSource.optional(),                                  // S6e / E35: local (default), library, external
}).merge(FinishSpecs);
export type Product = z.infer<typeof Product>;

export const Layer = z.object({ material: z.string().min(1), thickness_mm: z.number().positive(), function: z.enum(['structure', 'insulation', 'finish', 'membrane', 'other']).optional() });
export const Material = z.object({
  id: Id, name: z.string().min(1).max(200),
  kind: z.enum(['masonry', 'concrete', 'insulation', 'board', 'finish', 'membrane', 'timber', 'metal', 'other']),
  lambda: z.number().positive().optional(),          // W/(m·K)
  density: z.number().positive().optional(),         // kg/m³
  product: Id.optional(),
  colour: z.string().max(20).optional(),             // '#d9d4c7' for drawings
});
export type Material = z.infer<typeof Material>;
export const Assembly = z.object({ id: Id, kind: z.enum(['wall', 'slab']), name: z.string().min(1).max(200), layers: z.array(Layer).min(1) });
export type Assembly = z.infer<typeof Assembly>;
const Size = z.object({ width_mm: z.number().positive(), height_mm: z.number().positive() });
export const OpeningType = z.object({ id: Id, kind: z.enum(['door', 'window']), name: z.string().min(1).max(200), nominal: Size, structural: Size.optional(), product: Id.optional() });
export type OpeningType = z.infer<typeof OpeningType>;
export const SymbolDef = z.object({ id: Id, name: z.string().min(1).max(200), footprint_mm: z.array(Pt).min(3), product: Id.optional() });
export type SymbolDef = z.infer<typeof SymbolDef>;
export const Template = z.object({
  id: Id, name: z.string().min(1).max(200), kind: z.enum(['room', 'finish', 'schedule', 'other']),
  description: z.string().max(2000).optional(), products: z.array(Id).default([]),
});
export type Template = z.infer<typeof Template>;
export const Pattern = z.object({
  id: z.string().min(1).max(40), name: z.string().min(1).max(100),
  kind: z.enum(['grid', 'brick', 'herringbone', 'chevron', 'custom']),
  offset: z.number().min(0).max(1).optional(), angleDeg: z.number().optional(), joint_mm: z.number().nonnegative().optional(),
});
export type Pattern = z.infer<typeof Pattern>;

export const LibraryPart = z.object({
  revision: z.number().int().nonnegative().default(0),
  products: z.array(Product).default([]),
  materials: z.array(Material).default([]),
  assemblies: z.array(Assembly).default([]),
  openingTypes: z.array(OpeningType).default([]),
  symbols: z.array(SymbolDef).default([]),
  templates: z.array(Template).default([]),
  patterns: z.array(Pattern).default([]),
}).superRefine((p, ctx) => {
  for (const key of ['products', 'materials', 'assemblies', 'openingTypes', 'symbols', 'templates', 'patterns'] as const) {
    const seen = new Set<string>();
    for (const x of p[key]) { if (seen.has(x.id)) ctx.addIssue({ code: 'custom', path: [key], message: `duplicate ${key} id ${x.id}` }); seen.add(x.id); }
  }
});
export type LibraryPart = z.infer<typeof LibraryPart>;
export type Collection = 'products' | 'materials' | 'assemblies' | 'openingTypes' | 'symbols' | 'templates' | 'patterns';

/** Default laying patterns (ids as used by FinishLayout bands). */
export const DEFAULT_PATTERNS: Pattern[] = [
  { id: 'grid', name: 'Prosto (siatka)', kind: 'grid' },
  { id: 'brick-1/2', name: 'Cegiełka ½', kind: 'brick', offset: 0.5 },
  { id: 'brick-1/3', name: 'Cegiełka ⅓', kind: 'brick', offset: 0.333 },
  { id: 'herringbone', name: 'Jodełka', kind: 'herringbone', angleDeg: 45 },
  { id: 'chevron', name: 'Jodełka francuska', kind: 'chevron', angleDeg: 45 },
];

export const emptyLibrary = (): LibraryPart => ({ revision: 0, products: [], materials: [], assemblies: [], openingTypes: [], symbols: [], templates: [], patterns: DEFAULT_PATTERNS.map(p => ({ ...p })) });

/** Latest price observation (by date, then order). */
export function latestPrice(p: Pick<Product, 'prices'>): Price | undefined {
  let best: Price | undefined;
  for (const x of p.prices) if (!best || x.date >= best.date) best = x;
  return best;
}

/** Price per m² of a tile/board when derivable (m² price, pack price with pack m², piece price with actual size). */
export function pricePerM2(p: Product): number | undefined {
  const x = latestPrice(p);
  if (!x) return undefined;
  if (x.unit === 'm2') return x.amount;
  if (x.unit === 'pack' && p.pack?.m2) return Math.round((x.amount / p.pack.m2) * 100) / 100;
  if (x.unit === 'pcs' && p.board) return Math.round((x.amount / ((p.board.length_mm * p.board.width_mm) / 1e6)) * 100) / 100;
  if (x.unit === 'pcs' && p.actual_mm) return Math.round((x.amount / ((p.actual_mm.w * p.actual_mm.h) / 1e6)) * 100) / 100;
  return undefined;
}

/** Slug for a new id from a name (deterministic; diacritics folded). */
export function slug(name: string): string {
  const s = name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 48);
  return s || 'p';
}
export function uniqueId(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base}-${i}`)) return `${base}-${i}`;
}
