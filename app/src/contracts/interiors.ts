// Interior / services contracts: placements and service points.
import { z } from 'zod';
import { PayloadStatus, Pt2, ReadingStatusSchema, Urn, defineContract, keyBy, statusOfCollection } from './common';

// ---------- PlacementSet@1 ----------
export const PlacementSetSchema = z.object({
  placements: z.array(z.object({
    urn: Urn, product: Urn, room: Urn,
    transform: z.object({ x_mm: z.number(), y_mm: z.number(), z_mm: z.number().default(0), rotDeg: z.number().default(0) }),
    clearance_mm: z.number().nonnegative().optional(),
    status: ReadingStatusSchema,
  })),
  status: PayloadStatus,
});
export type PlacementSet = z.infer<typeof PlacementSetSchema>;
export const PlacementSet = defineContract({
  id: 'PlacementSet', version: '1.0.0', schema: PlacementSetSchema, collection: 'placements', key: keyBy('urn'),
  statusOf: statusOfCollection('placements'),
  description: 'Placed products (furniture, fixtures) in rooms with transform and clearance.',
});

// ---------- ServicePointSet@1 ----------
export const ServicePointSetSchema = z.object({
  points: z.array(z.object({
    urn: Urn,
    kind: z.enum(['socket', 'switch', 'light', 'data', 'water_cold', 'water_hot', 'waste', 'gas', 'heating', 'other']),
    room: Urn, surface: Urn.optional(),
    position: Pt2,                                    // plan position, mm
    height_mm: z.number(),
    circuit: z.string().optional(),
    status: ReadingStatusSchema,
  })),
  status: PayloadStatus,
});
export type ServicePointSet = z.infer<typeof ServicePointSetSchema>;
export const ServicePointSet = defineContract({
  id: 'ServicePointSet', version: '1.0.0', schema: ServicePointSetSchema, collection: 'points', key: keyBy('urn'),
  statusOf: statusOfCollection('points'),
  description: 'Sockets, switches, light points, water/waste outlets with heights.',
});
