// TypeLibrary@1.2.0 (owner rule "nothing is duplicated", 2026-12-12): one owner of the wall types shared by every
// storey. The ground floor plan publishes its wall types and the storeys above read them, so a wall type exists
// once. `priority` (which layer wins where walls meet) travels with the type, so a reading plan joins walls the
// same way as the plan that owns the type.
import { z } from 'zod';
import { defineContract, keyBy, statusOfPayload } from './common';
import { TypeLibrarySchemaV1_1 } from './r2b';

const el = (a: z.ZodTypeAny) => (a as z.ZodArray<z.ZodObject<z.ZodRawShape>>).element;
export const TypeLibrarySchemaV1_2 = TypeLibrarySchemaV1_1.extend({
  wallTypes: z.array(el(TypeLibrarySchemaV1_1.shape.wallTypes).extend({ priority: z.number().finite().optional() })),
});
export const TypeLibraryV1_2 = defineContract({
  id: 'TypeLibrary', version: '1.2.0', schema: TypeLibrarySchemaV1_2, collection: 'wallTypes', key: keyBy('id'), statusOf: statusOfPayload,
  description: 'Wall/slab layer assemblies (with the join priority of a wall type) and door/window types (nominal and structural sizes).',
});
export const WALLTYPES_CHANGELOG: Record<string, { version: string; note: string }> = {
  TypeLibrary: { version: '1.2.0', note: 'Additive (one owner of wall types, floorplan owner): optional wallTypes[].priority; a floor plan publishes its wall types (`types`) for the storeys above.' },
};
