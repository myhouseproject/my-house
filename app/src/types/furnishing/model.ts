// Furniture & fixtures – part schema, built-in generic catalogue and the private shapes of consumed contracts.
import { z } from 'zod';
import type { ResolvedInputs } from '../../sdk';
import { productsOf } from '../../contracts/r2b';

export const PART = 'furnishing.yaml';
export const TYPE_ID = 'myhouse.furnishing';
export const ICON = 'M4 14h16v4H4zM6 14V9h12v5M6 18v2M18 18v2';

export const SERVICE_KINDS = ['socket', 'data', 'water_cold', 'water_hot', 'waste'] as const;
export type ServiceKind = typeof SERVICE_KINDS[number];
export const CATEGORIES = ['sanitary', 'kitchen', 'storage', 'bed', 'seating', 'table', 'appliance', 'decor', 'other'] as const;
export type Category = typeof CATEGORIES[number];
export const SYMBOLS = ['wc', 'basin', 'bath', 'shower', 'bed', 'sofa', 'table', 'cabinet', 'appliance', 'art', 'tv', 'mirror', 'box'] as const;

const mm = z.number().finite();
const pos = z.number().finite().positive();
const nonneg = z.number().finite().nonnegative();
export const Size = z.object({ w: pos, d: pos, h: pos });
export type Size = z.infer<typeof Size>;
export const Clearance = z.object({ front: nonneg, side: nonneg });
export const ServiceNeed = z.object({ kind: z.enum(SERVICE_KINDS), h: nonneg, dx: mm });
export type ServiceNeed = z.infer<typeof ServiceNeed>;
export const Status = z.enum(['measured', 'ordered', 'project', 'assumed', 'derived']);

/** Built-in joinery (wardrobe, bookcase, TV wall, pantry shelving, slat panel): the item's width is split into
 *  sections side by side, each with doors, drawers, open shelves, an open niche or slats. Widths left out share
 *  what remains equally. `toCeiling`: the height follows the room's clear height. */
export const SECTION_KINDS = ['doors', 'drawers', 'shelves', 'niche', 'slats'] as const;
export type SectionKind = typeof SECTION_KINDS[number];
export const Section = z.object({ kind: z.enum(SECTION_KINDS), w: z.number().finite().positive().optional() });
export type Section = z.infer<typeof Section>;
export const Builtin = z.object({
  sections: z.array(Section).min(1).max(24),
  fronts: z.string().max(60).optional(),          // fronts material / colour ('Black matt')
  carcass: z.string().max(60).optional(),         // carcass and shelves material ('Oak')
  plinth: z.number().finite().nonnegative().max(300).optional(), // mm, plinth under the fronts
  toCeiling: z.boolean().optional(),
});
export type Builtin = z.infer<typeof Builtin>;
/** Stretchable along the wall (feature 8, auto-fit): the width may be set anywhere from `min` to `max`, in `step`s.
 *  Built-ins are stretchable without it (see compute `stretch`). */
export const Fit = z.object({ min: z.number().finite().positive(), max: z.number().finite().positive(), step: z.number().finite().positive().optional() });
export type Fit = z.infer<typeof Fit>;

export const CatalogItem = z.object({
  key: z.string().min(1),
  name: z.object({ pl: z.string(), en: z.string() }),
  category: z.enum(CATEGORIES),
  supplier: z.string().optional(),
  price: nonneg.optional(),                       // PLN per piece
  size: Size,
  mount: z.enum(['floor', 'wall']),
  z: nonneg.default(0),                           // default mounting height of the bottom (mm from FFL)
  clearance: Clearance.default({ front: 0, side: 0 }),
  services: z.array(ServiceNeed).default([]),
  symbol: z.enum(SYMBOLS).default('box'),
  builtin: Builtin.optional(),                    // built-in joinery: the default section layout
  fit: Fit.optional(),                            // stretchable along the wall (auto-fit)
});
export type CatalogItem = z.infer<typeof CatalogItem>;

/** Generic shape options (level 2 of an interior object: the grey low-poly look of its type). Cabinets: doors or
 *  drawers across the front; sofas: seats. Left out = a default from the width (compute/shapes.ts). */
export const Shape = z.object({
  doors: z.number().int().min(0).max(8).optional(),
  drawers: z.number().int().min(0).max(8).optional(),
  seats: z.number().int().min(1).max(8).optional(),
});
export type Shape = z.infer<typeof Shape>;
/** How the objects are drawn (one object, three looks): the reserved space as a plain box, the grey generic shape of
 *  its type, or the real product that fills it. Display only – the block (type + size) stays the fact. */
export const LOOKS = ['block', 'shape', 'product'] as const;
export type Look = typeof LOOKS[number];

export const Host = z.object({
  wall: z.string().min(1),                        // wall surface id in the room ('S2')
  u: nonneg,                                      // distance of the item axis from the corner (mm)
  from: z.enum(['start', 'end']),                 // measured from the surface start corner (N_i) or its end corner
  gap: nonneg,                                    // back of the item to the finished wall face (mm)
  onWall: z.string().min(1).optional(),           // the floor plan wall ('Z03'): the stable reference, `wall` is its label
});
export type Host = z.infer<typeof Host>;

export const Item = z.object({
  id: z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]*$/),
  product: z.string().min(1),                     // catalogue key ('generic:wc') or a Library product URN
  label: z.string().optional(),
  room: z.string().min(1),                        // room id ('R07')
  host: Host.optional(),                          // back-to-wall placement, stored in the surface frame
  at: z.tuple([mm, mm]).optional(),               // free placement: plan centre (mm)
  rot: mm.default(0),                             // deg; hosted: extra rotation (0 = back to wall), free: plan rotation
  mirror: z.boolean().optional(),                 // mirrored (left/right hand): service offsets flip (1.1, additive)
  z: nonneg.optional(),                           // mounting height of the bottom (mm from FFL); default from catalogue
  size: Size.optional(),
  clearance: Clearance.optional(),
  services: z.array(ServiceNeed).optional(),
  status: Status.default('project'),
  source: z.string().optional(),                  // e.g. 'legacy:bathroom' for imported items
  builtin: Builtin.optional(),                    // built-in joinery: sections and materials (overrides the catalogue's)
  fit: z.literal('wall').optional(),              // kept fitted to the free run of its wall (a remark when that run changes)
  // Space block → real product (1.2, additive): `product` is the TYPE of the reserved space (its size the block's
  // size); `fill` the real product assigned into it. Price, shopping list and quantities use `fill` when set.
  fill: z.string().min(1).optional(),
  shape: Shape.optional(),                        // generic shape options (doors, drawers, seats)
});
export type Item = z.infer<typeof Item>;

export const Settings = z.object({
  /** Depth of the zone in front of a door opening that wall-mounted items must keep clear (D-ART-*). */
  doorZone_mm: nonneg.default(200),
  /** Clearance in front of fixtures checks against door swings too. */
  swingChecks: z.boolean().default(true),
  /** A stretchable item dropped against a wall fills the free run of the wall at once (feature 8). */
  autoFit: z.boolean().default(true),
  /** Interior style (feature 3, kernel/interiors/styles.ts): 3D colours, built-in materials, generic price level. */
  style: z.string().max(40).optional(),
  /** How objects are drawn in the plan, the wall elevation and 3D (block · shape · product). Default 'shape'. */
  look: z.enum(LOOKS).optional(),
});

export const FurnishingPart = z.object({
  items: z.array(Item).default([]),
  products: z.array(CatalogItem).default([]),     // project-specific products (legacy import, custom)
  settings: Settings.default({}),
}).superRefine((p, ctx) => {
  const ids = new Set<string>();
  p.items.forEach((it, i) => { if (ids.has(it.id)) ctx.addIssue({ code: 'custom', message: `duplicate item id ${it.id}`, path: ['items', i, 'id'] }); ids.add(it.id); });
});
export type FurnishingPart = z.infer<typeof FurnishingPart>;
export const emptyPart = (): FurnishingPart => ({ items: [], products: [], settings: { doorZone_mm: 200, swingChecks: true, autoFit: true } });

const C = (key: string, pl: string, en: string, category: Category, size: Size, mount: 'floor' | 'wall', z: number, front: number, services: ServiceNeed[], symbol: CatalogItem['symbol'], price?: number): CatalogItem =>
  ({ key: `generic:${key}`, name: { pl, en }, category, supplier: 'typowe', ...(price !== undefined ? { price } : {}), size, mount, z, clearance: { front, side: 0 }, services, symbol });
const S = (kind: ServiceKind, h: number, dx = 0): ServiceNeed => ({ kind, h, dx });

function B(key: string, pl: string, en: string, size: Size, front: number, kinds: SectionKind[], plinth: number, price?: number): CatalogItem {
  return { ...C(key, pl, en, 'storage', size, 'floor', 0, front, [], 'cabinet', price), builtin: { sections: kinds.map(kind => ({ kind })), ...(plinth ? { plinth } : {}) } };
}

/** Generic type defaults (synthetic, rounded – real products come from the Library input). */
export const BUILTIN: CatalogItem[] = [
  C('wc', 'Miska WC podwieszana', 'Wall-hung WC', 'sanitary', { w: 360, d: 540, h: 400 }, 'wall', 0, 600, [S('waste', 220), S('water_cold', 1000, 150)], 'wc', 900),
  C('wc-floor', 'WC kompakt', 'Close-coupled WC', 'sanitary', { w: 370, d: 650, h: 780 }, 'floor', 0, 600, [S('waste', 180), S('water_cold', 150, 150)], 'wc', 700),
  C('basin', 'Umywalka 60', 'Washbasin 60', 'sanitary', { w: 600, d: 450, h: 180 }, 'wall', 670, 700, [S('water_cold', 550, -80), S('water_hot', 550, 80), S('waste', 500)], 'basin', 600),
  C('vanity', 'Szafka z umywalką 80', 'Vanity unit 80', 'sanitary', { w: 800, d: 460, h: 520 }, 'wall', 330, 700, [S('water_cold', 550, -80), S('water_hot', 550, 80), S('waste', 500)], 'basin', 1800),
  C('bath', 'Wanna 170', 'Bathtub 170', 'sanitary', { w: 1700, d: 750, h: 560 }, 'floor', 0, 700, [S('waste', 50, -600), S('water_cold', 700, -60), S('water_hot', 700, 60)], 'bath', 1500),
  C('shower', 'Brodzik 90×90', 'Shower tray 90×90', 'sanitary', { w: 900, d: 900, h: 40 }, 'floor', 0, 700, [S('waste', 0), S('water_cold', 1100, -80), S('water_hot', 1100, 80)], 'shower', 900),
  C('mirror', 'Lustro 80', 'Mirror 80', 'decor', { w: 800, d: 30, h: 1000 }, 'wall', 1000, 0, [], 'mirror', 400),
  C('towel-rail', 'Grzejnik łazienkowy', 'Towel radiator', 'sanitary', { w: 500, d: 100, h: 1200 }, 'wall', 200, 0, [S('socket', 300)], 'box', 700),
  C('washer', 'Pralka', 'Washing machine', 'appliance', { w: 600, d: 600, h: 850 }, 'floor', 0, 900, [S('socket', 1100), S('water_cold', 1100, 150), S('waste', 600, -150)], 'appliance', 1800),
  C('dryer', 'Suszarka', 'Tumble dryer', 'appliance', { w: 600, d: 600, h: 850 }, 'floor', 0, 900, [S('socket', 1100)], 'appliance', 2000),
  C('fridge', 'Lodówka', 'Fridge', 'kitchen', { w: 600, d: 650, h: 2000 }, 'floor', 0, 900, [S('socket', 2100)], 'appliance', 2500),
  C('base-600', 'Szafka dolna 60', 'Base unit 60', 'kitchen', { w: 600, d: 600, h: 870 }, 'floor', 0, 900, [], 'cabinet', 600),
  C('wall-600', 'Szafka górna 60', 'Wall unit 60', 'kitchen', { w: 600, d: 350, h: 720 }, 'wall', 1450, 0, [], 'cabinet', 450),
  { ...C('tall-unit', 'Zabudowa wysoka', 'Tall built-in unit', 'storage', { w: 1000, d: 600, h: 2400 }, 'floor', 0, 800, [], 'cabinet', 3000), fit: { min: 400, max: 6000, step: 10 } },
  C('wardrobe', 'Szafa 200', 'Wardrobe 200', 'storage', { w: 2000, d: 600, h: 2400 }, 'floor', 0, 800, [], 'cabinet', 4000),
  C('bed-160', 'Łóżko 160×200', 'Bed 160×200', 'bed', { w: 1600, d: 2100, h: 450 }, 'floor', 0, 600, [S('socket', 300, -950), S('socket', 300, 950)], 'bed', 2500),
  C('bed-90', 'Łóżko 90×200', 'Single bed 90×200', 'bed', { w: 900, d: 2050, h: 450 }, 'floor', 0, 600, [S('socket', 300, -550)], 'bed', 1200),
  C('bedside', 'Szafka nocna', 'Bedside table', 'storage', { w: 450, d: 400, h: 500 }, 'floor', 0, 0, [], 'box', 300),
  C('sofa', 'Sofa 3-os.', 'Sofa 3-seat', 'seating', { w: 2200, d: 900, h: 850 }, 'floor', 0, 600, [], 'sofa', 3000),
  C('table', 'Stół 160', 'Dining table 160', 'table', { w: 1600, d: 900, h: 750 }, 'floor', 0, 0, [], 'table', 1500),
  C('desk', 'Biurko 120', 'Desk 120', 'table', { w: 1200, d: 600, h: 750 }, 'floor', 0, 700, [S('socket', 300), S('data', 300, 200)], 'table', 800),
  C('tv', 'Telewizor 65″', 'TV 65″', 'appliance', { w: 1450, d: 60, h: 830 }, 'wall', 900, 0, [S('socket', 1100), S('data', 1100, 200)], 'tv', 3500),
  C('picture', 'Obraz', 'Picture', 'decor', { w: 1000, d: 40, h: 700 }, 'wall', 1300, 0, [], 'art', 500),
  { ...C('panel', 'Panel ścienny', 'Wall panel', 'decor', { w: 1200, d: 25, h: 2400 }, 'wall', 0, 0, [], 'art', 900), fit: { min: 300, max: 12000, step: 10 } },
  { ...C('shelf', 'Półka ścienna', 'Wall shelf', 'storage', { w: 1200, d: 250, h: 40 }, 'wall', 1500, 0, [], 'box', 250), fit: { min: 300, max: 6000, step: 10 } },
  // built-in joinery: fitted to the wall, split into sections (Builtin)
  B('builtin-wardrobe', 'Szafa wnękowa', 'Built-in wardrobe', { w: 2400, d: 600, h: 2600 }, 800, ['doors', 'doors', 'doors', 'doors'], 80, 7000),
  B('builtin-bookcase', 'Regał w zabudowie', 'Built-in bookcase', { w: 2000, d: 350, h: 2400 }, 600, ['shelves', 'shelves', 'shelves'], 80, 4000),
  B('builtin-tv-wall', 'Ściana TV', 'TV wall', { w: 3000, d: 400, h: 2400 }, 600, ['doors', 'niche', 'doors'], 80, 6000),
  B('builtin-pantry', 'Regały spiżarni', 'Pantry shelving', { w: 1800, d: 400, h: 2400 }, 700, ['shelves', 'shelves', 'drawers'], 0, 2500),
  B('builtin-hall', 'Zabudowa wiatrołapu', 'Hall wardrobe', { w: 1600, d: 600, h: 2600 }, 800, ['doors', 'shelves', 'doors'], 80, 4500),
  C('block', 'Blok przestrzeni', 'Space block', 'other', { w: 1000, d: 600, h: 900 }, 'floor', 0, 0, [], 'box'),
  { ...B('slat-panel', 'Lamele ścienne', 'Slat wall panel', { w: 1200, d: 30, h: 2600 }, 0, ['slats'], 0, 900), mount: 'wall' as const, category: 'decor' as const, symbol: 'art' as const },
];
/** A small set of SAMPLE products (synthetic names, sizes and prices – not real offers) to try "fill a space with a
 *  real product" before the catalogue sources are connected. Real products come from the Library input. */
const P = (key: string, name: string, base: string, size: Size, price: number): CatalogItem => {
  const { fit: _f, builtin: _b, ...t } = BUILTIN.find(b => b.key === `generic:${base}`)!;
  return { ...t, key: `sample:${key}`, name: { pl: name, en: name }, supplier: 'Sample product', price, size };
};
export const SAMPLES: CatalogItem[] = [
  P('sofa-lund-3', 'Sofa Lund 3-seat (sample)', 'sofa', { w: 2140, d: 880, h: 820 }, 3900),
  P('sofa-mora-3', 'Sofa Mora 3-seat XL (sample)', 'sofa', { w: 2380, d: 960, h: 860 }, 5200),
  P('sofa-tova-2', 'Sofa Tova 2-seat (sample)', 'sofa', { w: 1720, d: 850, h: 800 }, 2600),
  P('bed-aska-160', 'Bed Aska 160×200 (sample)', 'bed-160', { w: 1680, d: 2120, h: 420 }, 3400),
  P('table-ek-160', 'Table Ek 160 oak (sample)', 'table', { w: 1600, d: 900, h: 740 }, 2900),
  P('table-ek-200', 'Table Ek 200 oak (sample)', 'table', { w: 2000, d: 950, h: 740 }, 3800),
  P('wardrobe-rio-200', 'Wardrobe Rio 200 (sample)', 'wardrobe', { w: 2000, d: 580, h: 2360 }, 3600),
  P('base-ola-60', 'Base cabinet Ola 60 (sample)', 'base-600', { w: 600, d: 580, h: 860 }, 690),
  P('desk-vik-120', 'Desk Vik 120 (sample)', 'desk', { w: 1200, d: 650, h: 740 }, 990),
  P('bedside-sol', 'Bedside table Sol (sample)', 'bedside', { w: 420, d: 380, h: 480 }, 340),
];
export const isGeneric = (key: string) => key.startsWith('generic:');
export const isBuiltin = (c: { builtin?: Builtin }) => !!c.builtin;

// ---------- consumed contract shapes (private) ----------
/** ProductRef@1 payload, plus the optional furniture fields requested from the Library (INTERFACE_REQUESTS D-R2-01). */
export interface ProductRefLoose {
  product: {
    urn: string; sku?: string; name: string; nominal?: string;
    actual_mm?: { w: number; h: number }; thickness_mm?: number;
    prices?: { amount: number; currency: string; unit: string; source?: string; date?: string }[];
    category?: string; supplier?: string;
    dims_mm?: { w: number; d: number; h: number };
    size_mm?: { w: number; d: number; h: number };           // ProductRef 1.1 (library, B-10)
    mount?: 'floor' | 'wall'; mountHeight_mm?: number;
    clearance_mm?: { front: number; side?: number };
    services?: { kind: string; h: number; dx?: number }[];
    shape?: { kind?: string; options?: Record<string, unknown> };   // generic shape of the product (Library, planned)
  };
}

const guessCategory = (name: string): Category => {
  const n = name.toLowerCase();
  if (/wc|miska|umywal|wann|brodzik|prysznic|basin|bath|shower|toilet|bidet/.test(n)) return 'sanitary';
  if (/pralk|susz|lodów|zmyw|piekar|płyt|okap|washer|dryer|fridge|oven|hob/.test(n)) return 'appliance';
  if (/szaf|komod|regał|wardrobe|cabinet/.test(n)) return 'storage';
  if (/łóż|bed/.test(n)) return 'bed';
  if (/sofa|fotel|krzes|chair/.test(n)) return 'seating';
  if (/stół|biurk|table|desk/.test(n)) return 'table';
  if (/obraz|lustr|panel|picture|mirror/.test(n)) return 'decor';
  return 'other';
};
const symbolFor = (c: Category, name: string): CatalogItem['symbol'] => {
  const n = name.toLowerCase();
  if (/wc|miska|toilet/.test(n)) return 'wc'; if (/umywal|basin/.test(n)) return 'basin'; if (/wann|bath/.test(n)) return 'bath';
  if (/brodzik|shower/.test(n)) return 'shower'; if (/lustr|mirror/.test(n)) return 'mirror'; if (/obraz|panel|picture/.test(n)) return 'art';
  return c === 'bed' ? 'bed' : c === 'seating' ? 'sofa' : c === 'table' ? 'table' : c === 'storage' ? 'cabinet' : c === 'appliance' ? 'appliance' : 'box';
};

/** Library product → catalogue entry (dimensions from `dims_mm`, else `actual_mm` w × h with a type default depth). */
/** Library categories that are not furniture/fittings (tiles, paints… belong to Cladding; lights to Lighting). */
const NOT_FURNITURE = new Set(['tile', 'board', 'paint', 'material', 'door', 'window', 'lighting', 'plaster', 'wallpaper', 'panel', 'carpet', 'stone', 'ceiling', 'trim']);
const LIB_CATEGORY: Record<string, Category | undefined> = { fixture: 'sanitary', appliance: 'appliance' };

export function catalogFromProduct(p: ProductRefLoose): CatalogItem | undefined {
  return catalogFromProductRecord(p?.product);
}
export function catalogFromProductRecord(x: ProductRefLoose['product'] | undefined): CatalogItem | undefined {
  if (!x?.urn || !x.name || NOT_FURNITURE.has(x.category ?? '')) return undefined;
  const guessed = guessCategory(x.name);
  const category = (CATEGORIES as readonly string[]).includes(x.category ?? '') ? x.category as Category
    : x.category === 'furniture' ? (guessed === 'sanitary' ? 'other' : guessed) : LIB_CATEGORY[x.category ?? ''] ?? guessed;
  const box = [x.size_mm, x.dims_mm].find(b => b && b.w > 0 && b.d > 0 && b.h > 0);
  const size = box ?? { w: x.actual_mm?.w ?? 600, d: x.thickness_mm ?? 600, h: x.actual_mm?.h ?? 850 };
  const price = x.prices?.find(q => q.unit === 'pcs')?.amount;
  const services = (x.services ?? []).filter(s => (SERVICE_KINDS as readonly string[]).includes(s.kind)).map(s => ({ kind: s.kind as ServiceKind, h: s.h, dx: s.dx ?? 0 }));
  const generic = BUILTIN.find(b => b.symbol === symbolFor(category, x.name) && b.category === category);
  return {
    key: x.urn, name: { pl: x.name, en: x.name }, category, ...(x.supplier ? { supplier: x.supplier } : {}), ...(price !== undefined ? { price } : {}),
    size, mount: x.mount ?? generic?.mount ?? 'floor', z: x.mountHeight_mm ?? generic?.z ?? 0,
    clearance: x.clearance_mm ? { front: x.clearance_mm.front, side: x.clearance_mm.side ?? 0 } : generic?.clearance ?? { front: 0, side: 0 },
    services: x.services ? services : generic?.services ?? [],
    symbol: (SYMBOLS as readonly string[]).includes(x.shape?.kind ?? '') ? x.shape!.kind as CatalogItem['symbol'] : symbolFor(category, x.name),
  };
}

/** The full catalogue: Library products (input) first, then project products (part), then built-in type defaults,
 *  then the sample products. */
export function catalogue(part: FurnishingPart, inputs: ResolvedInputs | undefined): CatalogItem[] {
  const lib = (inputs?.products ?? []).flatMap(x => productsOf(x.payload as never) as unknown as ProductRefLoose['product'][]).map(catalogFromProductRecord).filter((x): x is CatalogItem => !!x);
  const seen = new Set<string>(); const out: CatalogItem[] = [];
  for (const c of [...lib, ...part.products, ...BUILTIN, ...SAMPLES]) if (!seen.has(c.key)) { seen.add(c.key); out.push(c); }
  return out;
}

export const SERVICE_LABEL: Record<ServiceKind, { pl: string; en: string }> = {
  socket: { pl: 'gniazdo', en: 'socket' }, data: { pl: 'gniazdo danych', en: 'data outlet' }, water_cold: { pl: 'woda zimna', en: 'cold water' },
  water_hot: { pl: 'woda ciepła', en: 'hot water' }, waste: { pl: 'odpływ', en: 'drain' },
};

/** The space type a real product fills when it is placed: the generic type of the same symbol and category (a
 *  sofa product → 'Sofa 3-seat'), else the plain space block. */
export function typeFor(c: CatalogItem): string {
  if (isGeneric(c.key)) return c.key;
  const same = (b: CatalogItem) => b.symbol === c.symbol && b.category === c.category && b.mount === c.mount;
  return (BUILTIN.find(b => same(b) && !b.builtin && !b.fit) ?? BUILTIN.find(same))?.key ?? 'generic:block';
}

/** Next free item id with a prefix ('F' → F1, F2…). Deterministic from the data. */
export function nextId(items: { id: string }[], prefix = 'F'): string {
  let n = 0;
  for (const it of items) { const m = it.id.match(new RegExp(`^${prefix}(\\d+)$`)); if (m) n = Math.max(n, Number(m[1])); }
  return `${prefix}${n + 1}`;
}
