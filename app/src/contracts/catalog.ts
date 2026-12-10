// S6e (catalog owner, prepared for E35 External sources): ProductRef@1.2.0 – additive.
//   product.source  where the product comes from: { kind: 'local' | 'library' | 'external', provider?, ref?, url?,
//                   fetchedAt? } – local = entered by hand in the project (also when absent), library = copied from a
//                   catalog (the basic catalog, an imported catalog file, a shared catalog project), external = fetched
//                   from a manufacturer's or shop's feed / price service with its product ref and fetch date.
// Every 1.1 payload is a valid 1.2 payload; consumers that ignore `source` keep working.
import { z } from 'zod';
import { defineContract, keyBy, weakest } from './common';
import { ProductRefSchemaV1_1, ProductV1_1 } from './r2b';

export const ProductSourceSchema = z.object({
  kind: z.enum(['local', 'library', 'external']),
  provider: z.string().optional(),
  ref: z.string().optional(),
  url: z.string().optional(),
  fetchedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'date YYYY-MM-DD').optional(),
});
export type ProductSource = z.infer<typeof ProductSourceSchema>;

// ---------- ProductRef@1.2.0 ----------
export const ProductV1_2 = ProductV1_1.extend({ source: ProductSourceSchema.optional() });
export type ProductV1_2 = z.infer<typeof ProductV1_2>;
export const ProductRefSchemaV1_2 = ProductRefSchemaV1_1.extend({ product: ProductV1_2, products: z.array(ProductV1_2).optional() });
export type ProductRefV1_2 = z.infer<typeof ProductRefSchemaV1_2>;
export const ProductRefV1_2 = defineContract({
  id: 'ProductRef', version: '1.2.0', schema: ProductRefSchemaV1_2, collection: 'products', key: keyBy('urn'),
  statusOf: p => weakest([p.status, ...(p.products ?? [p.product]).map(x => x.status)]),
  description: 'Products (tiles, fittings, furniture…) with real dimensions, packs, dated prices, textures, geometry and where each comes from (local, a catalog, an external provider with fetch date).',
});

// ---------- ProductRef@1.3.0 ---------- (catalogue sources: six channels, licence, generic shape)
//   source.channel  how the entry came in: generic (our own grey shapes), open (CC0 libraries, open-access museums),
//                   link (a pasted shop / producer page), bim (a producer BIM portal, per product), upload (a file
//                   the user brought: product sheet, 3D model, tile photo), drawn (the user's own shape and sizes).
//   source.licence  what the app may do with the entry's files: store them in the project, share them (export,
//                   a shared catalogue); with the licence id, name, link and the attribution to show.
//   source.image    a remote picture that is shown but never copied into the project (e.g. a shop photo).
//   shape           the generic shape that draws the product before (or instead of) a real 3D model: kind = the
//                   furnishing symbol, options = doors / drawers / seats.
export const SHAPE_KINDS = ['wc', 'basin', 'bath', 'shower', 'bed', 'sofa', 'table', 'cabinet', 'appliance', 'art', 'tv', 'mirror', 'box'] as const;
export const SOURCE_CHANNELS = ['generic', 'open', 'link', 'bim', 'upload', 'drawn'] as const;
export const LicenceSchema = z.object({
  id: z.string().min(1).max(60), name: z.string().max(200).optional(), url: z.string().max(500).optional(),
  attribution: z.string().max(500).optional(), store: z.boolean(), share: z.boolean(),
});
export const ShapeSchema = z.object({
  kind: z.enum(SHAPE_KINDS),
  options: z.object({ doors: z.number().int().min(0).max(8).optional(), drawers: z.number().int().min(0).max(8).optional(), seats: z.number().int().min(1).max(8).optional() }).default({}),
});
export const ProductSourceSchemaV1_3 = ProductSourceSchema.extend({
  channel: z.enum(SOURCE_CHANNELS).optional(), licence: LicenceSchema.optional(), image: z.string().max(1000).optional(),
});
export const ProductV1_3 = ProductV1_1.extend({ source: ProductSourceSchemaV1_3.optional(), shape: ShapeSchema.optional() });
export type ProductV1_3 = z.infer<typeof ProductV1_3>;
export const ProductRefSchemaV1_3 = ProductRefSchemaV1_1.extend({ product: ProductV1_3, products: z.array(ProductV1_3).optional() });
export type ProductRefV1_3 = z.infer<typeof ProductRefSchemaV1_3>;
export const ProductRefV1_3 = defineContract({
  id: 'ProductRef', version: '1.3.0', schema: ProductRefSchemaV1_3, collection: 'products', key: keyBy('urn'),
  statusOf: p => weakest([p.status, ...(p.products ?? [p.product]).map(x => x.status)]),
  description: 'Products with real dimensions, packs, dated prices, textures, geometry, where each comes from (channel, provider, fetch date), its licence and the generic shape that stands in for it.',
});

export const CATALOG_CHANGELOG: Record<string, { version: string; note: string }> = {
  ProductRef: { version: '1.3.0', note: "Additive (catalogue sources): product `source.channel` (generic | open | link | bim | upload | drawn), `source.licence` { id, name?, url?, attribution?, store, share }, `source.image` (remote picture, never copied) and `shape` { kind: furnishing symbol, options: { doors?, drawers?, seats? } }." },
};
export const CATALOG_1_2_CHANGELOG: Record<string, { version: string; note: string }> = {
  ProductRef: { version: '1.2.0', note: "Additive (S6e, catalog owner; prepared for E35 External sources): optional product `source` { kind: 'local' | 'library' | 'external', provider?, ref?, url?, fetchedAt? } – absent = local." },
};
