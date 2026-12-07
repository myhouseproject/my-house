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

export const CATALOG_CHANGELOG: Record<string, { version: string; note: string }> = {
  ProductRef: { version: '1.2.0', note: "Additive (S6e, catalog owner; prepared for E35 External sources): optional product `source` { kind: 'local' | 'library' | 'external', provider?, ref?, url?, fetchedAt? } – absent = local." },
};
