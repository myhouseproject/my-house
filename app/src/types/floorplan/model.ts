// Floor plan – part schemas.
//   v2 (current, R1): the kernel's authoring model (kernel/api.ts PlanModel) with claim stacks on every
//     authored number: wall types library, walls as a graph (axis walls with a line, or node/point walls,
//     attach-to-face ends), measured per-wall layer overrides, driving dimensions, openings positioned along
//     the host or from a named room corner, rooms as seeds (+ separators), annotations (slabs/roofs/stairs: building model).
//   v1 (R0, myhouse.document/2): axis/line/thickness walls, rooms with edges + vertices_mm – migrated on load
//     by migrate.ts.
import { z } from 'zod';
import type * as Contract from '../../contracts';
import { ParamSchema, ProvenanceSchema } from '../../sdk';
import { ClassificationSchema, type Classification } from '../../contracts/classification';
import { RoomVentilationSchema, type RoomVentilation } from '../../contracts/b5';
import { BuildStageSchema } from '../../contracts/stages';
import type { ReadingStatus, Status } from '../../sdk';

export const WALLS = 'walls.yaml', OPENINGS = 'openings.yaml', ROOMS = 'rooms.yaml', LEVELS = 'levels.yaml', ISSUES = 'issues.yaml';
export const ANNOTATIONS = 'annotations.yaml';   // slabs, roofs and stairs belong to the building model (tech lead, R1)
export const ICON = 'M3 3h18v18H3zM3 12h8V3M11 12v9M15 12h6';

const Side = z.union([z.literal(-1), z.literal(1)]);
const Pt = z.tuple([z.number(), z.number()]);
const FaceKind = z.enum(['core', 'finish', 'axis']);
export const FaceRefSchema = z.object({ wall: z.string(), side: Side, face: FaceKind });
const Reference = z.enum(['axis', 'core:-1', 'core:1', 'finish:-1', 'finish:1']);
const LayerFn = z.enum(['core', 'finish', 'insulation', 'membrane', 'air']);

export const Level = z.object({
  id: z.string(), name: z.string(), elevation_mm: z.number(), ceiling_mm: z.number(), wall_top_mm: z.number(), slab_thickness_mm: z.number(),
});
export type Level = z.infer<typeof Level>;

// ───────────── v2 ─────────────
export const WallTypeSchema = z.object({
  id: z.string().min(1), name: z.string(), priority: z.number(),
  layers: z.array(z.object({ name: z.string(), material: z.string(), thickness: ParamSchema, fn: LayerFn })).min(1),
  source: z.string().optional(),                 // 'library' | 'migration' | 'user'
});
export type WallTypeP = z.infer<typeof WallTypeSchema>;

export const WallEnd2 = z.union([
  z.object({ at: ParamSchema }),
  z.object({ node: z.string() }),
  z.object({ pt: z.tuple([ParamSchema, ParamSchema]) }),
  z.object({ attach: FaceRefSchema }),
]);
export type WallEnd2 = z.infer<typeof WallEnd2>;

export const WallKind = z.enum(['exterior', 'structural', 'partition', 'column']);
export const Wall2 = z.object({
  id: z.string().min(1), group: z.string(), kind: WallKind, level: z.string(),
  type: z.string(),
  axis: z.enum(['x', 'y']).optional(),
  line: ParamSchema.optional(),
  reference: Reference,
  start: WallEnd2, end: WallEnd2,
  base: ParamSchema, top: ParamSchema,
  layers: z.record(ParamSchema).optional(),      // measured per-side overrides: 'finish:-1', 'core', …
  classification: ClassificationSchema.optional(), // R2: authored override of the kind's default (IFC/Uniclass/Uniformat)
  /** Construction stage of the wall (its core) and of its layers ('<fn>:<side>'); absent = the default of the kind. */
  stage: BuildStageSchema.optional(),
  layerStages: z.record(BuildStageSchema).optional(),
  provenance: ProvenanceSchema,
});
export type Wall2 = z.infer<typeof Wall2>;

export const NodeSchema = z.object({ id: z.string().min(1), at: z.tuple([ParamSchema, ParamSchema]) });
export const DimensionSchema = z.object({
  id: z.string().min(1), a: FaceRefSchema, b: FaceRefSchema, axis: z.enum(['x', 'y']), target: ParamSchema, drives: z.string().optional(),
});
export type DimensionP = z.infer<typeof DimensionSchema>;

export const FrozenWall = z.object({
  id: z.string(), group: z.string(), kind: z.enum(['wall_core', 'partition', 'column', 'exterior', 'structural']), level: z.string(),
  footprint_mm: z.array(Pt).min(3), z_bottom_mm: z.number(), z_top_mm: z.number(), reason: z.string(), provenance: ProvenanceSchema,
});
export type FrozenWall = z.infer<typeof FrozenWall>;

export const WallsPart2 = z.object({
  types: z.array(WallTypeSchema), nodes: z.array(NodeSchema), walls: z.array(Wall2), frozen_walls: z.array(FrozenWall), dimensions: z.array(DimensionSchema),
});
export type WallsPart2 = z.infer<typeof WallsPart2>;

export const OpeningKind = z.enum(['window', 'door', 'passage', 'niche']);
export const Opening2 = z.object({
  id: z.string().min(1), kind: OpeningKind, level: z.string(), host: z.string(),
  /** Along the host from its start; datum 'world' = absolute axis coordinate (migrated document/2 value). */
  along: ParamSchema.optional(),
  /** "750 mm from R07.N1": the near edge of the opening, measured along the room side on the host. */
  corner: z.object({ corner: z.string(), offset: ParamSchema }).optional(),
  width: ParamSchema, sill: ParamSchema, head: ParamSchema, depth: ParamSchema.optional(),
  swing: z.enum(['L', 'R', 'none']).optional(), side: Side.optional(),
  label: z.string().optional(), product: z.string().optional(), type: z.string().optional(),
  axis: z.enum(['x', 'y']).optional(),            // document/2: opening runs along another axis than its host
  cross_mm: Pt.optional(),                       // document/2 evidence: cross-section not following the host
  classification: ClassificationSchema.optional(),
  stage: BuildStageSchema.optional(),              // construction stage; absent = window/external door raw closed, internal door interior, passage/niche raw open
  provenance: ProvenanceSchema,
});
export type Opening2 = z.infer<typeof Opening2>;
export const OpeningsPart2 = z.object({ openings: z.array(Opening2) });
export type OpeningsPart2 = z.infer<typeof OpeningsPart2>;

export const Room2 = z.object({
  id: z.string().min(1), number: z.number(), name: z.string(), level: z.string(),
  seed: Pt,
  clear_height: ParamSchema.optional(),
  s1: FaceRefSchema.optional(),                  // room-local naming: first wall surface (clockwise from it)
  evidence: z.object({ polygon_mm: z.array(Pt).min(3), area_m2: z.number().optional() }).optional(),
  finishes: z.record(z.string()).optional(),
  classification: ClassificationSchema.optional(),
  /** B5: how the room is ventilated (room inspector); absent = not stated – the rules fall back to the name/openings. */
  ventilation: RoomVentilationSchema.optional(),
  provenance: ProvenanceSchema,
});
export type Room2 = z.infer<typeof Room2>;
export const SeparatorSchema = z.object({ id: z.string().min(1), a: Pt, b: Pt });
export const RoomsPart2 = z.object({ rooms: z.array(Room2), separators: z.array(SeparatorSchema) });
export type RoomsPart2 = z.infer<typeof RoomsPart2>;

// R1 C-03 (additive): a dimension's ends may be bound to wall faces – they follow the faces when walls move
export const AnnotationFaceRef = z.object({ wall: z.string().min(1), side: z.union([z.literal(-1), z.literal(1)]), face: z.enum(['core', 'finish', 'axis']).optional() });
export const AnnotationSchema = z.object({ id: z.string().min(1), kind: z.enum(['text', 'dimension', 'leader']), at: Pt, to: Pt.optional(), text: z.string().optional(), a: AnnotationFaceRef.optional(), b: AnnotationFaceRef.optional() });
export const AnnotationsPart = z.object({ annotations: z.array(AnnotationSchema) });
export type AnnotationsPart = z.infer<typeof AnnotationsPart>;

export const LevelsPart = z.object({ levels: z.array(Level).min(1) });
/** Open questions about the plan (document/2 `issues`, kept by the migration): topic, priority, observation, handling. */
export const Issue = z.object({ id: z.string().min(1), topic: z.string(), priority: z.string().optional(), observation: z.string().optional(), handling: z.string().optional() });
export const IssuesPart = z.object({ issues: z.array(Issue) });
export type IssuesPart = z.infer<typeof IssuesPart>;
export type LevelsPart = z.infer<typeof LevelsPart>;

// current part versions
export const PART_VERSIONS = { [WALLS]: 2, [OPENINGS]: 2, [ROOMS]: 2, [LEVELS]: 1, [ISSUES]: 1, [ANNOTATIONS]: 1 } as const;

// ───────────── v1 (document/2) – migration input ─────────────
/** End of a segment: fixed coordinate along the axis, or attached to a face of another segment. */
export const WallEnd = z.union([z.object({ at: z.number() }), z.object({ attach: z.object({ wall: z.string(), side: Side }) })]);
export type WallEnd = z.infer<typeof WallEnd>;
export const Wall = z.object({
  id: z.string(), group: z.string(), kind: z.enum(['wall_core', 'partition', 'column']), level: z.string(),
  axis: z.enum(['x', 'y']), line: ParamSchema, thickness: ParamSchema,
  start: WallEnd, end: WallEnd, z_bottom_mm: z.number(), z_top_mm: z.number(), provenance: ProvenanceSchema,
});
export type Wall = z.infer<typeof Wall>;
export const Opening = z.object({
  id: z.string(), type: z.enum(['window', 'door', 'passage']), level: z.string(), host: z.string(),
  along: ParamSchema, width: ParamSchema, sill: ParamSchema, head: ParamSchema,
  axis: z.enum(['x', 'y']).optional(), cross_mm: Pt.optional(), label: z.string().optional(), rooms: z.array(z.number()), provenance: ProvenanceSchema,
});
export type Opening = z.infer<typeof Opening>;
export const RoomEdge = z.object({ axis: z.enum(['x', 'y']), c: z.number(), bind: z.object({ wall: z.string(), side: Side }).optional() });
export type RoomEdge = z.infer<typeof RoomEdge>;
export const Room = z.object({
  id: z.string(), number: z.number(), name: z.string(), level: z.string(),
  edges: z.array(RoomEdge).min(4), vertices_mm: z.array(Pt).min(4),
  reported_area_m2: z.number().optional(), clear_height_mm: z.number().optional(), provenance: ProvenanceSchema,
});
export type Room = z.infer<typeof Room>;
export const WallsPart = z.object({ walls: z.array(Wall), frozen_walls: z.array(FrozenWall) });
export const OpeningsPart = z.object({ openings: z.array(Opening) });
export const RoomsPart = z.object({ rooms: z.array(Room) });
export type WallsPart = z.infer<typeof WallsPart>;
export type OpeningsPart = z.infer<typeof OpeningsPart>;
export type RoomsPart = z.infer<typeof RoomsPart>;

export type Rect = [number, number, number, number];   // minx, miny, maxx, maxy (mm)
export type P2 = [number, number];

// ───────────── output payloads ─────────────
/** Geometry.Level@1.4 payload (+ `solution`: the kernel PlanSolution, additive – see INTERFACE_REQUESTS). */
export interface GeometryLevel {
  level: { id: string; name: string; elevation_mm: number; ceiling_mm: number; wall_top_mm: number; slab_mm: number };
  walls: { urn: string; id: string; group: string; kind: 'wall_core' | 'partition' | 'column'; axis?: 'x' | 'y'; rect: Rect; footprint: P2[]; thickness_mm: number; length_mm: number; z_bottom_mm: number; z_top_mm: number; type?: string; classification?: Classification; status: Status }[];
  frozen: { urn: string; id: string; kind: string; footprint: P2[]; z_bottom_mm: number; z_top_mm: number; status: Status }[];
  openings: { urn: string; id: string; type: 'window' | 'door' | 'passage'; host: string; axis?: 'x' | 'y'; rect: Rect; footprint: P2[]; along_mm: number; width_mm: number; sill_mm: number; head_mm: number; rooms: number[]; label?: string; classification?: Classification; status: Status }[];
  rooms: { urn: string; id: string; number: number; name: string; polygon: P2[]; area_m2: number; perimeter_mm: number; clearHeight_mm: number; reported_area_m2?: number; classification?: Classification; ventilation?: RoomVentilation; status: Status }[];
  slabs: { urn: string; outline: P2[]; thickness_mm: number; top_mm: number; status: Status }[];
  status?: ReadingStatus;
  /** 1.4: plan bearing of true north (deg clockwise from plan up) – the floor plan's `northDeg` setting, default 0. */
  northDeg?: number;
  solution?: unknown;
}

/** RoomSet@1.1 payload. */
export interface RoomSet {
  rooms: { urn: string; id: string; number: number; name: string; level: string; polygon: P2[]; area_m2: number; perimeter_mm: number; clearHeight_mm: number;
    reported_area_m2?: number; openings: { urn: string; id: string; type: 'window' | 'door' | 'passage'; width_mm: number; height_mm: number; sill_mm: number; classification?: Classification }[]; classification?: Classification; status: Status }[];
  status?: ReadingStatus;
}

type Assert<T extends true> = T;
export type _OutputsFitContracts = Assert<GeometryLevel extends Contract.GeometryLevel ? RoomSet extends Contract.RoomSet ? true : false : false>;

/** Measurements@1 payload (consumed). */
export interface Measurements { spec?: { id: string }; readings: { key: string; label: string; value_mm: number; status: ReadingStatus; datum?: string; expression?: string }[] }
