// B5 (rules batch, floor plan owner): Geometry.Level@1.4.0 – additive.
//   rooms[].ventilation  'gravity' | 'mechanical' | 'none' – the room's ventilation as set in the floor plan's room
//                        inspector (absent = not stated; consumers fall back to the room name / openings).
//   northDeg             plan bearing of TRUE north: degrees clockwise from the drawing's "up" (−y), the floor plan's
//                        north arrow. One project north: the site placement and the sections/elevations read it.
// Every 1.3 payload is a valid 1.4 payload.
import { z } from 'zod';
import { defineContract, weakest } from './common';
import { GeometryLevelSchemaV1_3 } from './r2c';

type Obj = z.AnyZodObject;
const el = (a: z.ZodTypeAny) => (a as z.ZodArray<Obj>).element;

export const RoomVentilationSchema = z.enum(['gravity', 'mechanical', 'none']);
export type RoomVentilation = z.infer<typeof RoomVentilationSchema>;

// ---------- Geometry.Level@1.4.0 ----------
export const GeometryLevelSchemaV1_4 = GeometryLevelSchemaV1_3.extend({
  rooms: z.array(el(GeometryLevelSchemaV1_3.shape.rooms).extend({ ventilation: RoomVentilationSchema.optional() })),
  northDeg: z.number().finite().optional(),
});
export const GeometryLevelV1_4 = defineContract({
  id: 'Geometry.Level', version: '1.4.0', schema: GeometryLevelSchemaV1_4, collection: 'walls', key: r => String((r as { urn?: string })?.urn ?? ''),
  statusOf: p => weakest([p.status, ...[...p.walls, ...p.openings, ...p.rooms, ...p.slabs, ...(p.frozen ?? [])].map(e => (e as { status: never }).status)]),
  description: 'Resolved geometry of one storey (1.3) with the room ventilation and the plan north (bearing of true north on the plan).',
});

export const B5_CHANGELOG: Record<string, { version: string; note: string }> = {
  'Geometry.Level': { version: '1.4.0', note: "Additive (B5, floor plan owner): optional room `ventilation` ('gravity' | 'mechanical' | 'none', set in the room inspector; read by the building rules) and payload `northDeg` (plan bearing of true north, deg clockwise from plan up – the one project north read by site placement and elevations)." },
};
