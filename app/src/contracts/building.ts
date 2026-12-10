// Building contracts: levels, level/building geometry, rooms, surfaces, semantic model.
import { z } from 'zod';
import { Localized, PayloadStatus, Polygon, Pt2, Pt3, ReadingStatusSchema, type ReadingStatus, Urn, defineContract, keyBy, statusOfCollection, statusOfPayload, weakest } from './common';

const Rect4 = z.tuple([z.number(), z.number(), z.number(), z.number()]);   // minx, miny, maxx, maxy (mm)

// ---------- LevelDefs@1 ----------
export const LevelDefSchema = z.object({
  id: z.string(), name: z.string(), elevation_mm: z.number(), ffl_mm: z.number().optional(),
  ceiling_mm: z.number(), slab_mm: z.number().nonnegative(),
});
export const LevelDefsSchema = z.object({ levels: z.array(LevelDefSchema).min(1), status: PayloadStatus });
export type LevelDefs = z.infer<typeof LevelDefsSchema>;
export const LevelDefs = defineContract({
  id: 'LevelDefs', version: '1.0.0', schema: LevelDefsSchema, collection: 'levels', key: keyBy('id'), statusOf: statusOfPayload,
  description: 'Storey definitions: elevation, finished floor level, ceiling height, slab thickness (mm).',
});

// ---------- Geometry.Level@1 ----------
export const WallGeomSchema = z.object({
  urn: Urn, kind: z.enum(['wall_core', 'partition', 'column']), footprint: Polygon, thickness_mm: z.number().positive(),
  z_bottom_mm: z.number(), z_top_mm: z.number(), type: z.string().optional(), status: ReadingStatusSchema,
});
export const OpeningGeomSchema = z.object({
  urn: Urn, type: z.enum(['window', 'door', 'passage']), host: Urn, footprint: Polygon,
  width_mm: z.number().positive(), sill_mm: z.number(), head_mm: z.number(), label: z.string().optional(),
  status: ReadingStatusSchema,
});
export const RoomBoundarySchema = z.object({ urn: Urn, polygon: Polygon, status: ReadingStatusSchema });
export const SlabGeomSchema = z.object({ urn: Urn, outline: Polygon, thickness_mm: z.number().positive(), top_mm: z.number(), status: ReadingStatusSchema });
export const GeometryLevelSchema = z.object({
  level: LevelDefSchema,
  walls: z.array(WallGeomSchema),
  openings: z.array(OpeningGeomSchema),
  rooms: z.array(RoomBoundarySchema),
  slabs: z.array(SlabGeomSchema).default([]),
  status: PayloadStatus,
});
const levelStatus = (p: { walls: { status: ReadingStatus }[]; openings: { status: ReadingStatus }[]; rooms: { status: ReadingStatus }[]; slabs: { status: ReadingStatus }[]; status?: ReadingStatus }) =>
  weakest([p.status, ...[...p.walls, ...p.openings, ...p.rooms, ...p.slabs].map(e => e.status)]);
/** Geometry.Level@1.0.0 – kept registered for producers that declare the exact 1.0.0 version. */
export const GeometryLevelV1_0 = defineContract({
  id: 'Geometry.Level', version: '1.0.0', schema: GeometryLevelSchema, collection: 'walls', key: keyBy('urn'),
  statusOf: levelStatus,
  description: 'Resolved geometry of one storey: walls, openings, room boundaries, slabs – numbers + status.',
});

// 1.1.0 (additive): the plan-level detail the floor plan already resolves and the building model consumes –
// element ids, axis-aligned rects, wall lengths, opening position/rooms, room number/name/areas, frozen
// (non-editable) footprints. All optional: a 1.0.0 payload is a valid 1.1.0 payload.
export const GeometryLevelSchemaV1_1 = GeometryLevelSchema.extend({
  level: LevelDefSchema.extend({ wall_top_mm: z.number().optional() }),
  walls: z.array(WallGeomSchema.extend({
    id: z.string().optional(), group: z.string().optional(), axis: z.enum(['x', 'y']).optional(), rect: Rect4.optional(),
    length_mm: z.number().nonnegative().optional(),
  })),
  openings: z.array(OpeningGeomSchema.extend({
    id: z.string().optional(), axis: z.enum(['x', 'y']).optional(), rect: Rect4.optional(), along_mm: z.number().optional(),
    rooms: z.array(z.number().int()).optional(),                   // room numbers the opening connects
  })),
  rooms: z.array(RoomBoundarySchema.extend({
    id: z.string().optional(), number: z.number().int().optional(), name: z.string().optional(),
    area_m2: z.number().nonnegative().optional(), perimeter_mm: z.number().nonnegative().optional(),
    clearHeight_mm: z.number().positive().optional(), reported_area_m2: z.number().optional(),
  })),
  frozen: z.array(z.object({
    urn: Urn, id: z.string().optional(), kind: z.string(), footprint: Polygon, z_bottom_mm: z.number(), z_top_mm: z.number(), status: ReadingStatusSchema,
  })).optional(),
});
export type GeometryLevel = z.infer<typeof GeometryLevelSchemaV1_1>;
export const GeometryLevel = defineContract({
  id: 'Geometry.Level', version: '1.1.0', schema: GeometryLevelSchemaV1_1, collection: 'walls', key: keyBy('urn'),
  statusOf: p => weakest([levelStatus(p), ...(p.frozen ?? []).map(e => e.status)]),
  description: 'Resolved geometry of one storey: walls, openings, room boundaries, slabs, frozen footprints – numbers + status.',
});

// ---------- Geometry.Building@1 ----------
export const GeometryBuildingSchema = z.object({
  levels: z.array(GeometryLevelSchema).min(1),
  roofs: z.array(z.object({ urn: Urn, outline: Polygon, pitchDeg: z.number(), ridge_mm: z.number(), status: ReadingStatusSchema })).default([]),
  stairs: z.array(z.object({ urn: Urn, from: z.string(), to: z.string(), outline: Polygon, risers: z.number().int().positive() })).default([]),
  voids: z.array(z.object({ urn: Urn, level: z.string(), outline: Polygon })).default([]),
  status: PayloadStatus,
});
const buildingKey = (r: unknown) => (r as { level?: { id?: string } })?.level?.id ?? '';
const buildingStatus = (p: { status?: ReadingStatus; levels: { walls: { status: ReadingStatus }[]; openings: { status: ReadingStatus }[]; rooms: { status: ReadingStatus }[] }[] }) =>
  weakest([p.status, ...p.levels.flatMap(l => [...l.walls, ...l.openings, ...l.rooms].map(e => e.status))]);
/** Geometry.Building@1.0.0 – kept registered for producers that declare the exact 1.0.0 version. */
export const GeometryBuildingV1_0 = defineContract({
  id: 'Geometry.Building', version: '1.0.0', schema: GeometryBuildingSchema, collection: 'levels', key: buildingKey, statusOf: buildingStatus,
  description: 'All storeys + roofs + stairs + voids in project coordinates.',
});
// 1.1.0 (additive, ux-v2 S6d / S4a finding D1): what a consumer needs to draw the roof without guessing its shape –
// the roof kind, the ridge direction (gable / mono; 'x' = ridge parallel to the plan x axis), the eave height (mm above
// ±0, at the outline) and the roof planes themselves (plan polygon + plane z = a·x + b·y + c, mm; exact for hip, mono,
// per-side slopes and turned ridges). All optional: a 1.0.0 payload is a valid 1.1.0 payload; without `planes` a
// consumer rebuilds the planes from kind / ridgeAxis / eave_mm, without `kind` it assumes a gable with the ridge along
// the longer side of the outline (the 1.0.0 behaviour). Mono without planes: the low eave is on the min-y (ridge 'x')
// or min-x (ridge 'y') side, as the building kernel builds it.
export const RoofPlaneSchema = z.object({ outline: Polygon, eq: z.tuple([z.number(), z.number(), z.number()]) });
export const GeometryBuildingSchemaV1_1 = GeometryBuildingSchema.extend({
  roofs: z.array(z.object({
    urn: Urn, outline: Polygon, pitchDeg: z.number(), ridge_mm: z.number(), status: ReadingStatusSchema,
    kind: z.enum(['gable', 'hip', 'mono', 'flat']).optional(), ridgeAxis: z.enum(['x', 'y']).optional(), eave_mm: z.number().optional(),
    planes: z.array(RoofPlaneSchema).optional(),
  })).default([]),
});
/** Geometry.Building@1.1.0 – kept registered for producers that declare the exact 1.1.0 version. */
export const GeometryBuildingV1_1 = defineContract({
  id: 'Geometry.Building', version: '1.1.0', schema: GeometryBuildingSchemaV1_1, collection: 'levels', key: buildingKey, statusOf: buildingStatus,
  description: 'All storeys + roofs (kind, ridge direction, eave height, planes) + stairs + voids in project coordinates.',
});
// 1.2.0 (additive, rebuild bug 7): a flat roof's build-up (wall plate → finished roof, mm; its planes are the finished
// surface) and parapet (height above the finished roof and wall thickness, the ring following the roof outline inwards).
export const GeometryBuildingSchemaV1_2 = GeometryBuildingSchemaV1_1.extend({
  roofs: z.array(GeometryBuildingSchemaV1_1.shape.roofs.removeDefault().element.extend({
    buildup_mm: z.number().nonnegative().optional(), parapet_mm: z.number().nonnegative().optional(), parapetThickness_mm: z.number().positive().optional(),
  })).default([]),
});
/** Geometry.Building@1.2.0 – kept registered for producers that declare the exact 1.2.0 version. */
export const GeometryBuildingV1_2 = defineContract({
  id: 'Geometry.Building', version: '1.2.0', schema: GeometryBuildingSchemaV1_2, collection: 'levels', key: buildingKey, statusOf: buildingStatus,
  description: 'All storeys + roofs (kind, ridge direction, eave height, planes, flat-roof build-up and parapet) + stairs + voids in project coordinates.',
});
// 1.3.0 (additive, Building item 4): what a floor plan needs to draw a stair – the tread outlines bottom → top with
// each tread's top above the storey's floor (mm, same order), the landings, the walking line (bottom → top) and the riser height (mm). All optional: without them a consumer draws the outline.
export const GeometryBuildingSchemaV1_3 = GeometryBuildingSchemaV1_2.extend({
  stairs: z.array(GeometryBuildingSchema.shape.stairs.removeDefault().element.extend({
    treads: z.array(Polygon).optional(), treadTops_mm: z.array(z.number()).optional(), landings: z.array(Polygon).optional(), walk: z.array(Pt2).min(2).optional(), riser_mm: z.number().positive().optional(),
  })).default([]),
});
export type GeometryBuilding = z.infer<typeof GeometryBuildingSchemaV1_3>;
export const GeometryBuilding = defineContract({
  id: 'Geometry.Building', version: '1.3.0', schema: GeometryBuildingSchemaV1_3, collection: 'levels', key: buildingKey, statusOf: buildingStatus,
  description: 'All storeys + roofs (kind, ridge direction, eave height, planes, flat-roof build-up and parapet) + stairs (treads, landings, walking line) + voids in project coordinates.',
});

// ---------- RoomSet@1 ----------
// Fits doc/derive.ts: polygon (mm, 0.1 mm quantised), area_m2 (polygonArea / 1e6), plus perimeter,
// clear height and openings (doc Opening.rooms references the room number).
export const RoomOpeningSchema = z.object({
  urn: Urn, type: z.enum(['window', 'door', 'passage']), host: z.string().optional(),
  width_mm: z.number().positive(), sill_mm: z.number().optional(), head_mm: z.number().optional(), label: z.string().optional(),
});
export const RoomSchema = z.object({
  urn: Urn, number: z.number().int(), name: z.string(), level: z.string(),
  polygon: Polygon, area_m2: z.number().nonnegative(), perimeter_mm: z.number().nonnegative(),
  clearHeight_mm: z.number().positive().optional(), reported_area_m2: z.number().optional(),
  openings: z.array(RoomOpeningSchema),
  status: ReadingStatusSchema,
});
export type RoomRecord = z.infer<typeof RoomSchema>;
export const RoomSetSchema = z.object({ rooms: z.array(RoomSchema), status: PayloadStatus });
/** RoomSet@1.0.0 – kept registered for producers that declare the exact 1.0.0 version. */
export const RoomSetV1_0 = defineContract({
  id: 'RoomSet', version: '1.0.0', schema: RoomSetSchema, collection: 'rooms', key: keyBy('urn'),
  statusOf: statusOfCollection('rooms'),
  description: 'Rooms with polygon (mm), area (m²), perimeter (mm), clear height and openings.',
});
// 1.1.0 (additive): short element ids next to the URNs and the opening's clear height (head − sill), which
// consumers (room sheet, schedule) need for net wall areas.
export const RoomSetSchemaV1_1 = RoomSetSchema.extend({
  rooms: z.array(RoomSchema.extend({
    id: z.string().optional(),
    openings: z.array(RoomOpeningSchema.extend({ id: z.string().optional(), height_mm: z.number().nonnegative().optional() })),
  })),
});
export type RoomSet = z.infer<typeof RoomSetSchemaV1_1>;
export const RoomSet = defineContract({
  id: 'RoomSet', version: '1.1.0', schema: RoomSetSchemaV1_1, collection: 'rooms', key: keyBy('urn'),
  statusOf: statusOfCollection('rooms'),
  description: 'Rooms with polygon (mm), area (m²), perimeter (mm), clear height and openings (with clear height).',
});

/** Shoelace area in mm² (same formula as doc/derive.ts polygonArea). */
export function polygonAreaMm2(p: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; }
  return Math.abs(a) / 2;
}
export function polygonPerimeterMm(p: [number, number][]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; s += Math.hypot(q[0] - p[i][0], q[1] - p[i][1]); }
  return Math.round(s * 10) / 10;
}

// ---------- SurfaceSet@1 ----------
export const SurfaceSchema = z.object({
  urn: Urn,                                         // 'R03.S2'
  room: Urn,
  kind: z.enum(['floor', 'wall', 'ceiling', 'reveal']),
  polygon2d: Polygon,                               // in the surface's own frame, mm
  frame3d: z.object({ origin: Pt3, u: Pt3, v: Pt3 }).optional(),
  holes: z.array(Polygon).default([]),
  grossArea_m2: z.number().nonnegative().optional(),
  netArea_m2: z.number().nonnegative(),
  datum: z.enum(['core', 'finished']).optional(),
  status: ReadingStatusSchema,
});
export type SurfaceRecord = z.infer<typeof SurfaceSchema>;
export const SurfaceSetSchema = z.object({ surfaces: z.array(SurfaceSchema), status: PayloadStatus });
/** SurfaceSet@1.0.0 – kept registered for producers that declare the exact 1.0.0 version. */
export const SurfaceSetV1_0 = defineContract({
  id: 'SurfaceSet', version: '1.0.0', schema: SurfaceSetSchema, collection: 'surfaces', key: keyBy('urn'),
  statusOf: statusOfCollection('surfaces'),
  description: 'Finishable surfaces (floor/wall/ceiling/reveal) with 2D outline, holes and net area.',
});
// 1.1.0 (additive): which opening cuts each hole (axis-aligned rect in the surface frame, same order as
// `holes`), and the surface perimeter (m) for trims/skirting. `holes` stays the geometric truth.
export const SurfaceOpeningSchema = z.object({
  urn: Urn, x: z.number(), y: z.number(), w: z.number().positive(), h: z.number().positive(),
});
export const SurfaceSchemaV1_1 = SurfaceSchema.extend({
  openings: z.array(SurfaceOpeningSchema).optional(),
  perimeter_m: z.number().nonnegative().optional(),
});
export type SurfaceRecordV1_1 = z.infer<typeof SurfaceSchemaV1_1>;
export const SurfaceSetSchemaV1_1 = SurfaceSetSchema.extend({ surfaces: z.array(SurfaceSchemaV1_1) }).superRefine((s, ctx) => {
  s.surfaces.forEach((f, i) => {
    if (f.openings && f.openings.length !== f.holes.length)
      ctx.addIssue({ code: 'custom', message: `${f.urn}: openings (${f.openings.length}) must match holes (${f.holes.length})`, path: ['surfaces', i, 'openings'] });
  });
});
export type SurfaceSet = z.infer<typeof SurfaceSetSchemaV1_1>;
export const SurfaceSet = defineContract({
  id: 'SurfaceSet', version: '1.1.0', schema: SurfaceSetSchemaV1_1, collection: 'surfaces', key: keyBy('urn'),
  statusOf: statusOfCollection('surfaces'),
  description: 'Finishable surfaces (floor/wall/ceiling/reveal) with 2D outline, holes (with the cutting opening) and net area.',
});

// ---------- SemanticModel@1 (kept simple for R0: tables + relationships + measure catalogue) ----------
const Cell = z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())]);
export const SemanticModelSchema = z.object({
  tables: z.record(z.array(z.record(Cell))),
  relationships: z.array(z.object({ from: z.string(), to: z.string(), cardinality: z.enum(['1:n', 'n:n']) })).default([]),
  measures: z.array(z.object({
    id: z.string(), label: Localized, unit: z.enum(['m2', 'm', 'mm', 'm3', 'pcs', 'PLN']), expr: z.string(),
    grain: z.array(z.enum(['house', 'level', 'room', 'surface', 'product', 'option'])).min(1),
    description: z.string().optional(),
  })),
  status: PayloadStatus,
});
export type SemanticModel = z.infer<typeof SemanticModelSchema>;
export const SemanticModel = defineContract({
  id: 'SemanticModel', version: '1.0.0', schema: SemanticModelSchema, statusOf: statusOfPayload,
  description: 'Entity tables of the house (Levels, Rooms, Surfaces, Openings…) + measure catalogue.',
});
