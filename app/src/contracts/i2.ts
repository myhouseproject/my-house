// Interior 2 (wall elevations show what is on the wall): PlacementSet@1.3.0 – additive.
//   placements[].sections  built-in joinery split into sections, left to right as seen from the front:
//                          { kind: 'doors' | 'drawers' | 'shelves' | 'niche' | 'slats' | string, x0_mm, w_mm }
//                          (x0 from the item's left edge along its local x axis). Room sheet wall unfoldings draw them.
// Every 1.2 payload is a valid 1.3 payload.
import { z } from 'zod';
import { defineContract, keyBy, statusOfCollection } from './common';
import { PlacementSetSchemaV1_2 } from './r2c';

type Obj = z.AnyZodObject;
const el = (a: z.ZodTypeAny) => (a as z.ZodArray<Obj>).element;

export const PlacementSectionSchema = z.object({ kind: z.string(), x0_mm: z.number().finite(), w_mm: z.number().finite().nonnegative() });

// ---------- PlacementSet@1.3.0 ----------
export const PlacementSetSchemaV1_3 = PlacementSetSchemaV1_2.extend({
  placements: z.array(el(PlacementSetSchemaV1_2.shape.placements).extend({ sections: z.array(PlacementSectionSchema).optional() })),
});
export const PlacementSetV1_3 = defineContract({
  id: 'PlacementSet', version: '1.3.0', schema: PlacementSetSchemaV1_3, collection: 'placements', key: keyBy('urn'), statusOf: statusOfCollection('placements'),
  description: 'Placed products with transform, size, footprint, host offset, services, classification and built-in sections.',
});

// ---------- PlacementSet@1.4.0 (space block → real product) ----------
//   placements[].type     the space type (generic catalogue key) when a real product fills the space; `product` is
//                         then the real product and `size_mm` stays the size of the reserved space (the fact)
//   placements[].fill_mm  the real product's own size { w, d, h }
const Size3 = z.object({ w: z.number().finite().positive(), d: z.number().finite().positive(), h: z.number().finite().positive() });
export const PlacementSetSchemaV1_4 = PlacementSetSchemaV1_3.extend({
  placements: z.array(el(PlacementSetSchemaV1_3.shape.placements).extend({ type: z.string().optional(), fill_mm: Size3.optional() })),
});
export const PlacementSetV1_4 = defineContract({
  id: 'PlacementSet', version: '1.4.0', schema: PlacementSetSchemaV1_4, collection: 'placements', key: keyBy('urn'), statusOf: statusOfCollection('placements'),
  description: 'Placed products with transform, size, footprint, host offset, services, classification, built-in sections and the space type a real product fills.',
});

export const I2_CHANGELOG: Record<string, { version: string; note: string }> = {
  PlacementSet: { version: '1.3.0', note: "Additive (Interior 2, furnishing owner): optional `sections` [{ kind, x0_mm, w_mm }] on built-in joinery placements (left to right as seen from the front), drawn in room sheet wall unfoldings." },
};
export const BLOCKS_CHANGELOG: Record<string, { version: string; note: string }> = {
  PlacementSet: { version: '1.4.0', note: 'Additive (space block → real product, furnishing owner): optional `type` (the space type a real product fills; `product` is then the real product, `size_mm` the reserved space) and `fill_mm` (the product\'s own size).' },
};
