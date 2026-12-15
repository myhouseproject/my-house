// Usability round 4 (first-time testers): additive minor versions.
// RoomSet@1.3.0 – each room names its storey (`levelName`, `levelElevation_mm`), so a room table fed by several
//   floor plans groups by storey name ("Ground floor", "First floor") instead of a bare "L0".
// SurfaceSet@1.3.0 (round 10, INT-FIN-008) – each surface carries its room's name (`roomName`), so finishes read
//   "Kitchen · Wall S1" instead of "Room 1 · Wall S1".
// Quantities@1.1.0 – optional `unitPrice` per line (PLN), so the Shopping list prices kitchen units with the same
//   rates the kitchen shows ("About 9 520 zł") instead of 0.00.
import { z } from 'zod';
import { defineContract, keyBy, statusOfCollection } from './common';
import { QuantitiesSchema } from './money';
import { RoomSetSchemaV1_2, SurfaceSetSchemaV1_2 } from './r2c';

const el = <T extends z.ZodTypeAny>(a: T) => (a as unknown as z.ZodArray<z.AnyZodObject>).element;

export const RoomSetSchemaV1_3 = RoomSetSchemaV1_2.extend({
  rooms: z.array(el(RoomSetSchemaV1_2.shape.rooms).extend({ levelName: z.string().optional(), levelElevation_mm: z.number().optional() })),
});
export const RoomSetV1_3 = defineContract({
  id: 'RoomSet', version: '1.3.0', schema: RoomSetSchemaV1_3, collection: 'rooms', key: keyBy('urn'), statusOf: statusOfCollection('rooms'),
  description: 'Rooms with polygon, areas, clear height, openings, classification and the name and elevation of their storey.',
});

export const SurfaceSetSchemaV1_3 = SurfaceSetSchemaV1_2.innerType().extend({
  surfaces: z.array(el(SurfaceSetSchemaV1_2.innerType().shape.surfaces).extend({ roomName: z.string().optional() })),
}).superRefine((s, ctx) => {
  s.surfaces.forEach((f, i) => {
    if (f.openings && f.openings.length !== f.holes.length)
      ctx.addIssue({ code: 'custom', message: `${f.urn}: openings (${f.openings.length}) must match holes (${f.holes.length})`, path: ['surfaces', i, 'openings'] });
  });
});
export const SurfaceSetV1_3 = defineContract({
  id: 'SurfaceSet', version: '1.3.0', schema: SurfaceSetSchemaV1_3, collection: 'surfaces', key: keyBy('urn'), statusOf: statusOfCollection('surfaces'),
  description: 'Finishable surfaces with outline, holes (with the cutting opening), net area, classification and the name of their room.',
});

export const QuantitiesSchemaV1_1 = QuantitiesSchema.extend({
  lines: z.array(el(QuantitiesSchema.shape.lines).extend({ unitPrice: z.object({ amount: z.number().nonnegative(), currency: z.literal('PLN'), source: z.string().optional() }).optional() })),
});
export const QuantitiesV1_1 = defineContract({
  id: 'Quantities', version: '1.1.0', schema: QuantitiesSchemaV1_1, collection: 'lines', key: keyBy('id'), statusOf: statusOfCollection('lines'),
  description: 'Bill of quantities lines with scope URNs, status, derivation and an optional unit price.',
});

export const U4_CHANGELOG: Record<string, { version: string; note: string }> = {
  RoomSet: { version: '1.3.0', note: 'Additive (usability round 4): optional room `levelName` and `levelElevation_mm` – the storey the room is on, for schedules over several floor plans.' },
  SurfaceSet: { version: '1.3.0', note: 'Additive (usability round 10, INT-FIN-008): optional surface `roomName` – the name the user gave the room, so finishes label surfaces "Kitchen · Wall S1".' },
  Quantities: { version: '1.1.0', note: 'Additive (usability round 4): optional line `unitPrice` { amount, currency PLN, source? } – a producer estimate the Shopping list uses when no product price is known.' },
};
