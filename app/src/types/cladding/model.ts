// Cladding component parts (E19-F01-S02):
//   cladding.yaml – catalogue and settings shared by all options: local products, free-form surfaces (when no room is
//                   connected), custom patterns, the minimum-cut rule, the room filter and the accepted surface snapshot;
//   finishes.yaml – the ACTIVE option's finish bands per surface (the optioned part of sdk/options `withOptions`);
//   options.yaml  – sdk/options: the option list A/B/C; inactive options keep their own finishes.yaml copy;
//                   the active option id is the component setting `option` (E08-F03-S01, R2-F-01).
// Lengths in mm (0.1 mm), surface frame u right / v up from the surface's start corner.
import { z } from 'zod';

export const CLADDING = 'cladding.yaml';
export const FINISHES = 'finishes.yaml';
export const OPTIONS = 'options.yaml';
export const ICON = 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z';

const Pt = z.tuple([z.number(), z.number()]);
const Ring = z.array(Pt).min(3);

export const ProductKind = z.enum([
  'tile', 'board', 'panel', 'paint', 'plaster', 'skirting',
  // full finishes (owner priority): floors, walls, ceilings, trims and build-up layers
  'laminate', 'vinyl', 'carpet', 'stone', 'veneer', 'slat', 'wallpaper', 'resin', 'plasterboard', 'ceiling', 'acoustic',
  'cornice', 'profile', 'primer', 'layer',
]);
export type ProductKind = z.infer<typeof ProductKind>;
export const LocalProduct = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(160),
  kind: ProductKind,
  length_mm: z.number().positive().max(10000).optional(),
  width_mm: z.number().positive().max(10000).optional(),
  thickness_mm: z.number().positive().max(100).optional(),
  pack: z.object({ pcs: z.number().int().positive().optional(), m2: z.number().positive().optional(), l: z.number().positive().optional(), kg: z.number().positive().optional() }).optional(),
  color: z.string().max(20).optional(),
  /** paint / primer: m²/l per coat; plaster, resin: kg/m² per layer. */
  coverage: z.number().positive().max(100).optional(),
  /** wallpaper / carpet roll. */
  roll: z.object({ width_mm: z.number().positive().max(10000), length_mm: z.number().positive().max(100000) }).optional(),
  /** wallpaper pattern repeat. */
  repeat_mm: z.number().nonnegative().max(2000).optional(),
  price: z.object({ amount: z.number().nonnegative(), unit: z.enum(['pcs', 'm2', 'pack', 'l', 'kg', 'm']) }).optional(),
});
export type LocalProduct = z.infer<typeof LocalProduct>;

export const FreeSurface = z.object({
  id: z.string().min(1).max(40),
  name: z.string().min(1).max(120),
  kind: z.enum(['floor', 'wall', 'ceiling']),
  outline: Ring,
  holes: z.array(Ring).default([]),
});
export type FreeSurface = z.infer<typeof FreeSurface>;

const LenExpr = z.union([z.number(), z.tuple([z.number(), z.number()])]);
export const CustomPattern = z.object({
  id: z.string().min(1).max(40),
  name: z.object({ pl: z.string(), en: z.string() }),
  kind: z.enum(['grid', 'brick', 'herringbone', 'chevron', 'custom']),
  offset: z.number().min(0).max(1).optional(),
  angleDeg: z.number().min(10).max(80).optional(),
  unit: z.object({ a: z.tuple([LenExpr, LenExpr]), b: z.tuple([LenExpr, LenExpr]), tiles: z.array(z.object({ at: z.tuple([LenExpr, LenExpr]), rot: z.union([z.literal(0), z.literal(90)]) })).min(1).max(64) }).optional(),
  wastePct: z.number().min(0).max(100).optional(),
});
export type CustomPattern = z.infer<typeof CustomPattern>;

/** Snapshot of an accepted surface (outline + holes) – the layout consequence of a review update is shown against it. */
export const AcceptedSurface = z.object({ urn: z.string(), hash: z.string(), outline: Ring, holes: z.array(Ring).default([]) });
export type AcceptedSurface = z.infer<typeof AcceptedSurface>;

export const CladdingPart = z.object({
  room: z.string().optional(),
  minCut: z.object({ fraction: z.number().min(0).max(1).optional(), mm: z.number().min(0).max(2000).optional() }).default({ fraction: 1 / 3, mm: 200 }),
  kerf_mm: z.number().min(0).max(20).default(3),
  products: z.array(LocalProduct).default([]),
  surfaces: z.array(FreeSurface).default([]),
  patterns: z.array(CustomPattern).default([]),
  accepted: z.array(AcceptedSurface).default([]),
});
export type CladdingPart = z.infer<typeof CladdingPart>;

export const BandKind = z.enum(['tiles', 'boards', 'paint', 'plaster', 'panel', 'none', 'wallpaper', 'slats', 'carpet', 'resin', 'ceiling', 'veneer']);
export type BandKind = z.infer<typeof BandKind>;
export const BandDesign = z.object({
  id: z.string().min(1).max(12),
  kind: BandKind,
  product: z.string().optional(),
  from_mm: z.number().min(-100000).max(100000),
  to_mm: z.number().min(-100000).max(100000),
  pattern: z.string().max(40).default('grid'),
  origin: Pt.default([0, 0]),
  /** Named corner the origin is measured from ('start' = the surface frame origin, the start corner N1). */
  anchor: z.string().max(12).default('start'),
  /** Who placed the start point (1.1, additive): 'auto' = an optimiser, 'hand' = the person (drag, keys, typed,
   *  centre / corner). Missing = never set (the surface corner). "Optimise all surfaces" keeps only 'hand'. */
  originSet: z.enum(['auto', 'hand']).optional(),
  rotationDeg: z.number().min(-360).max(360).default(0),
  orientation: z.enum(['horizontal', 'vertical']).default('horizontal'),
  joint: z.object({ width_mm: z.number().min(0).max(30), color: z.string().max(20).default('#B8B2A7') }).default({ width_mm: 2, color: '#B8B2A7' }),
  /** boards: laying direction along u or v (sets the rotation). */
  direction: z.enum(['u', 'v']).optional(),
  coats: z.number().int().min(1).max(5).optional(),
  wastePct: z.number().min(0).max(100).optional(),
  // full finishes (all optional, additive)
  finish: z.string().max(40).optional(),                                  // laminate, vinyl, engineered, microcement, epoxy, boazeria…
  colour: z.object({ system: z.enum(['NCS', 'RAL', 'manufacturer', 'hex']), code: z.string().min(1).max(40), hex: z.string().max(9).optional() }).optional(),
  primer: z.boolean().optional(),
  module: z.object({ width_mm: z.number().positive().max(5000), gap_mm: z.number().min(0).max(500).optional(), length_mm: z.number().positive().max(10000).optional(),
    repeat_mm: z.number().min(0).max(2000).optional(), match: z.enum(['straight', 'offset', 'random']).optional(), battens_mm: z.number().positive().max(2000).optional() }).optional(),
  ceiling: z.object({ system: z.enum(['plasterboard', 'suspended', 'stretch', 'slats', 'acoustic']), drop_mm: z.number().min(0).max(2000).optional(), levels: z.number().int().min(1).max(5).optional(),
    cove: z.object({ width_mm: z.number().positive().max(1000), led: z.boolean() }).optional(), hatches: z.number().int().min(0).max(50).optional() }).optional(),
  layers: z.array(z.object({ material: z.string().min(1).max(60), thickness_mm: z.number().min(0).max(500), product: z.string().optional() })).max(12).optional(),
});
export type BandDesign = z.infer<typeof BandDesign>;

export const SurfaceDesign = z.object({
  surface: z.string(),
  bands: z.array(BandDesign).max(12),
  skirting: z.object({ product: z.string(), height_mm: z.number().positive().max(300).default(60), profile: z.string().max(40).optional() }).optional(),
  /** Other trims: cornice (ceiling perimeter), corner beads (opening edges), transitions (doors), edge profiles. */
  trims: z.array(z.object({ kind: z.enum(['cornice', 'edge', 'corner_bead', 'transition']), product: z.string(), height_mm: z.number().positive().max(500).optional(), profile: z.string().max(40).optional() })).max(8).optional(),
  expansionGap_mm: z.number().min(0).max(50).optional(),
});
export type SurfaceDesign = z.infer<typeof SurfaceDesign>;

/** The optioned part: finish bands of the active option. */
export const FinishesPart = z.object({ finishes: z.array(SurfaceDesign).default([]) });
export type FinishesPart = z.infer<typeof FinishesPart>;

/** One option as the engine sees it (materialised from sdk/options views). */
export interface OptionDef { id: string; name: string; note?: string; finishes: SurfaceDesign[] }
export interface OptionsView { active: string; options: OptionDef[] }

/** Pre-R2-F-01 cladding options part (options.yaml/1 written by r2/tiles before adopting sdk/options). */
const LegacyOptionsPart = z.object({
  active: z.string(),
  options: z.array(z.object({ id: z.string(), name: z.string(), note: z.string().optional(), finishes: z.array(z.unknown()).default([]) })).min(1),
});
/** options.yaml 1 → 2: the old cladding layout becomes the sdk/options list (active option first, so it is active by
 *  fallback without the setting); every option keeps its finishes in `parts['finishes.yaml']` – the active one too,
 *  because a part migration cannot fill finishes.yaml; `finishesOf()` reads it from there while finishes.yaml is the
 *  untouched default. A payload already in the sdk/options shape passes through. */
export function migrateOptionsPart(old: unknown): unknown {
  const r = LegacyOptionsPart.safeParse(old);
  if (!r.success) return old;
  const ordered = [...r.data.options].sort((a, b) => (a.id === r.data.active ? -1 : b.id === r.data.active ? 1 : 0));
  return { list: ordered.map(o => ({ id: o.id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 16) || 'A', name: o.name.slice(0, 60), ...(o.note ? { note: o.note.slice(0, 500) } : {}), parts: { [FINISHES]: { finishes: o.finishes } } })) };
}

export const emptyCladding = (): CladdingPart => ({ minCut: { fraction: 1 / 3, mm: 200 }, kerf_mm: 3, products: [], surfaces: [], patterns: [], accepted: [] });
export const emptyFinishes = (): FinishesPart => ({ finishes: [] });

/** Free-form surfaces get URNs in their own namespace so they never collide with SurfaceSet records. */
export const FREE_PREFIX = 'free:';
export const freeUrn = (id: string) => `${FREE_PREFIX}${id}`;

/** Plain sized products made by "Tile size" (`tile-600x300`, `board-1200x190`…): the only products whose size the
 *  Properties fields change. Library products and named local products are never resized or replaced silently. */
export const GENERIC_PREFIX: Record<string, 'tile' | 'board' | 'panel' | 'veneer'> = { tiles: 'tile', boards: 'board', panel: 'panel', veneer: 'veneer' };
export const isGenericSized = (id: string | undefined) => !!id && /^(tile|board|panel|veneer)-\d+x\d+$/.test(id);
