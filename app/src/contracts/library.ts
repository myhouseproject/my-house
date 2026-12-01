// Library contracts: product reference, type library (assemblies), tile patterns.
import { z } from 'zod';
import { PayloadStatus, Urn, defineContract, keyBy, statusOfPayload } from './common';

// ---------- ProductRef@1 ----------
export const ProductRefSchema = z.object({
  product: z.object({
    urn: Urn,
    sku: z.string().optional(),
    name: z.string(),
    nominal: z.string().optional(),                  // '60×120'
    actual_mm: z.object({ w: z.number().positive(), h: z.number().positive() }).optional(),
    thickness_mm: z.number().positive().optional(),
    pack: z.object({ pcs: z.number().int().positive(), m2: z.number().positive().optional() }).optional(),
    prices: z.array(z.object({ amount: z.number().nonnegative(), currency: z.literal('PLN'), unit: z.enum(['pcs', 'm2', 'pack', 'm']), source: z.string().optional(), date: z.string().optional() })).default([]),
    assets: z.array(z.object({ kind: z.enum(['image', 'texture', 'datasheet', 'model']), blob: z.string() })).default([]),
  }),
  status: PayloadStatus,
});
export type ProductRef = z.infer<typeof ProductRefSchema>;
export const ProductRef = defineContract({
  id: 'ProductRef', version: '1.0.0', schema: ProductRefSchema, statusOf: statusOfPayload,
  description: 'One product (tile, fitting…) with real dimensions, pack and prices.',
});

// ---------- TypeLibrary@1 ----------
const Layer = z.object({ material: z.string(), thickness_mm: z.number().positive(), function: z.enum(['structure', 'insulation', 'finish', 'membrane', 'other']).optional() });
export const TypeLibrarySchema = z.object({
  wallTypes: z.array(z.object({ id: z.string(), name: z.string(), layers: z.array(Layer).min(1) })),
  slabTypes: z.array(z.object({ id: z.string(), name: z.string(), layers: z.array(Layer).min(1) })),
  openingTypes: z.array(z.object({ id: z.string(), kind: z.enum(['door', 'window']), width_mm: z.number().positive(), height_mm: z.number().positive(), product: Urn.optional() })),
  status: PayloadStatus,
});
export type TypeLibrary = z.infer<typeof TypeLibrarySchema>;
export const TypeLibrary = defineContract({
  id: 'TypeLibrary', version: '1.0.0', schema: TypeLibrarySchema, collection: 'wallTypes', key: keyBy('id'), statusOf: statusOfPayload,
  description: 'Wall/slab layer assemblies and door/window types.',
});

// ---------- PatternLibrary@1 ----------
export const PatternLibrarySchema = z.object({
  patterns: z.array(z.object({
    id: z.string(), name: z.string(),
    kind: z.enum(['grid', 'brick', 'herringbone', 'chevron', 'custom']),
    offset: z.number().min(0).max(1).optional(),      // brick ½ → 0.5, ⅓ → 0.333
    angleDeg: z.number().optional(),
    joint_mm: z.number().nonnegative().optional(),
  })),
  status: PayloadStatus,
});
export type PatternLibrary = z.infer<typeof PatternLibrarySchema>;
export const PatternLibrary = defineContract({
  id: 'PatternLibrary', version: '1.0.0', schema: PatternLibrarySchema, collection: 'patterns', key: keyBy('id'), statusOf: statusOfPayload,
  description: 'Tile laying patterns (grid, brick, herringbone, chevron, custom).',
});
