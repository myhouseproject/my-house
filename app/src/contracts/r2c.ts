// R2 (tech lead addendum, platform): optional `classification` on the element records of the main contracts.
// Additive minor versions – every earlier payload is valid; producers fill the default of the element kind
// (contracts/classification.ts, generated from docs/design/standards/rules/classification.yaml).
import { z } from 'zod';
import { defineContract, keyBy, statusOfCollection, weakest } from './common';
import { GeometryLevelSchemaV1_1, RoomOpeningSchema, RoomSetSchemaV1_1, SurfaceSchemaV1_1, SurfaceSetSchema } from './building';
import { GeometryLevelSchemaV1_2 } from './r1';
import { PlacementSetSchemaV1_1, Scene3DSchemaV1_3, SceneNodeV1_3, ServicePointSetSchemaV1_1 } from './r2b';
import { ClassificationSchema } from './classification';

const C = { classification: ClassificationSchema.optional() };
type Obj = z.AnyZodObject;
const el = (a: z.ZodTypeAny) => (a as z.ZodArray<Obj>).element;

// ---------- Geometry.Level@1.3.0 ----------
const GL = GeometryLevelSchemaV1_1.shape;
export const GeometryLevelSchemaV1_3 = GeometryLevelSchemaV1_2.extend({
  walls: z.array(el(GL.walls).extend(C)),
  openings: z.array(el(GL.openings).extend(C)),
  rooms: z.array(el(GL.rooms).extend(C)),
  slabs: z.array(el((GL.slabs as unknown as z.ZodDefault<z.ZodArray<Obj>>).removeDefault()).extend(C)).default([]),
});
export const GeometryLevelV1_3 = defineContract({
  id: 'Geometry.Level', version: '1.3.0', schema: GeometryLevelSchemaV1_3, collection: 'walls', key: r => String((r as { urn?: string })?.urn ?? ''),
  statusOf: p => weakest([p.status, ...[...p.walls, ...p.openings, ...p.rooms, ...p.slabs, ...(p.frozen ?? [])].map(e => (e as { status: never }).status)]),
  description: 'Resolved geometry of one storey (1.2) with element classification (IFC 4.3 / Uniclass 2015 / Uniformat II).',
});

// ---------- RoomSet@1.2.0 ----------
const RS = RoomSetSchemaV1_1.shape;
export const RoomSetSchemaV1_2 = RoomSetSchemaV1_1.extend({
  rooms: z.array(el(RS.rooms).extend({ ...C, openings: z.array(RoomOpeningSchema.extend({ id: z.string().optional(), height_mm: z.number().nonnegative().optional(), ...C })) })),
});
export const RoomSetV1_2 = defineContract({
  id: 'RoomSet', version: '1.2.0', schema: RoomSetSchemaV1_2, collection: 'rooms', key: keyBy('urn'), statusOf: statusOfCollection('rooms'),
  description: 'Rooms with polygon, areas, clear height, openings (with clear height) and classification.',
});

// ---------- SurfaceSet@1.2.0 ----------
export const SurfaceSetSchemaV1_2 = SurfaceSetSchema.extend({ surfaces: z.array(SurfaceSchemaV1_1.extend(C)) }).superRefine((s, ctx) => {
  s.surfaces.forEach((f, i) => {
    if (f.openings && f.openings.length !== f.holes.length)
      ctx.addIssue({ code: 'custom', message: `${f.urn}: openings (${f.openings.length}) must match holes (${f.holes.length})`, path: ['surfaces', i, 'openings'] });
  });
});
export const SurfaceSetV1_2 = defineContract({
  id: 'SurfaceSet', version: '1.2.0', schema: SurfaceSetSchemaV1_2, collection: 'surfaces', key: keyBy('urn'), statusOf: statusOfCollection('surfaces'),
  description: 'Finishable surfaces with outline, holes (with the cutting opening), net area and classification.',
});

// ---------- PlacementSet@1.2.0 / ServicePointSet@1.2.0 ----------
export const PlacementSetSchemaV1_2 = PlacementSetSchemaV1_1.extend({ placements: z.array(el(PlacementSetSchemaV1_1.shape.placements).extend(C)) });
export const PlacementSetV1_2 = defineContract({
  id: 'PlacementSet', version: '1.2.0', schema: PlacementSetSchemaV1_2, collection: 'placements', key: keyBy('urn'), statusOf: statusOfCollection('placements'),
  description: 'Placed products with transform, size, footprint, host offset, services and classification.',
});
export const ServicePointSetSchemaV1_2 = ServicePointSetSchemaV1_1.extend({ points: z.array(el(ServicePointSetSchemaV1_1.shape.points).extend(C)) });
export const ServicePointSetV1_2 = defineContract({
  id: 'ServicePointSet', version: '1.2.0', schema: ServicePointSetSchemaV1_2, collection: 'points', key: keyBy('urn'), statusOf: statusOfCollection('points'),
  description: 'Service points with heights, offsets, requests/resolutions and classification.',
});

// ---------- Scene3D@1.4.0 ----------
export const Scene3DSchemaV1_4 = Scene3DSchemaV1_3.extend({ nodes: z.array(SceneNodeV1_3.extend(C)) });
export const Scene3DV1_4 = defineContract({
  id: 'Scene3D', version: '1.4.0', schema: Scene3DSchemaV1_4, collection: 'nodes', key: r => String((r as { id?: string })?.id ?? ''),
  statusOf: p => weakest([p.status, ...p.nodes.map(n => n.status as never)]),
  description: 'Scene node tree (1.3) with element classification on nodes.',
});

export const R2C_CHANGELOG: Record<string, { version: string; note: string }> = Object.fromEntries(
  [['Geometry.Level', '1.3.0'], ['RoomSet', '1.2.0'], ['SurfaceSet', '1.2.0'], ['PlacementSet', '1.2.0'], ['ServicePointSet', '1.2.0'], ['Scene3D', '1.4.0']].map(([id, version]) => [id, {
    version, note: 'Additive (R2, tech lead): optional element `classification: { system: ifc4x3 | uniclass2015 | uniformat2, code }[]`; producers fill the default of the element kind from standards/rules/classification.yaml (contracts/classification.ts).',
  }]),
);
