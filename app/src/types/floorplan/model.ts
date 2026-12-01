// Floor plan – part schemas (ported from myhouse.document/2: walls as a graph of axis segments with claim
// stacks, openings hosted by walls, rooms bound to wall faces) and the private shapes of Geometry.Level@1,
// RoomSet@1 and Measurements@1 (system-design §1.5, §2.4).
import { z } from 'zod';
import type * as Contract from '../../contracts';
import { ParamSchema, ProvenanceSchema } from '../../sdk';
import type { ReadingStatus, Status } from '../../sdk';

export const WALLS = 'walls.yaml', OPENINGS = 'openings.yaml', ROOMS = 'rooms.yaml', LEVELS = 'levels.yaml', ISSUES = 'issues.yaml';
export const ICON = 'M3 3h18v18H3zM3 12h8V3M11 12v9M15 12h6';

const Side = z.union([z.literal(-1), z.literal(1)]);
const Pt = z.tuple([z.number(), z.number()]);

export const Level = z.object({
  id: z.string(), name: z.string(), elevation_mm: z.number(), ceiling_mm: z.number(), wall_top_mm: z.number(), slab_thickness_mm: z.number(),
});
export type Level = z.infer<typeof Level>;

/** End of a segment: fixed coordinate along the axis, or attached to a face of another segment. */
export const WallEnd = z.union([z.object({ at: z.number() }), z.object({ attach: z.object({ wall: z.string(), side: Side }) })]);
export type WallEnd = z.infer<typeof WallEnd>;

export const Wall = z.object({
  id: z.string(), group: z.string(), kind: z.enum(['wall_core', 'partition', 'column']), level: z.string(),
  axis: z.enum(['x', 'y']),                     // direction of the segment
  line: ParamSchema,                            // coordinate of the axis line (x for axis 'y')
  thickness: ParamSchema,
  start: WallEnd, end: WallEnd,
  z_bottom_mm: z.number(), z_top_mm: z.number(),
  provenance: ProvenanceSchema,
});
export type Wall = z.infer<typeof Wall>;

export const FrozenWall = z.object({
  id: z.string(), group: z.string(), kind: z.enum(['wall_core', 'partition', 'column']), level: z.string(),
  footprint_mm: z.array(Pt).min(3), z_bottom_mm: z.number(), z_top_mm: z.number(), reason: z.string(), provenance: ProvenanceSchema,
});
export type FrozenWall = z.infer<typeof FrozenWall>;

export const Opening = z.object({
  id: z.string(), type: z.enum(['window', 'door', 'passage']), level: z.string(),
  host: z.string(),
  along: ParamSchema, width: ParamSchema, sill: ParamSchema, head: ParamSchema,
  axis: z.enum(['x', 'y']).optional(),
  cross_mm: Pt.optional(),
  label: z.string().optional(),
  rooms: z.array(z.number()),
  provenance: ProvenanceSchema,
});
export type Opening = z.infer<typeof Opening>;

export const RoomEdge = z.object({ axis: z.enum(['x', 'y']), c: z.number(), bind: z.object({ wall: z.string(), side: Side }).optional() });
export type RoomEdge = z.infer<typeof RoomEdge>;

export const Room = z.object({
  id: z.string(), number: z.number(), name: z.string(), level: z.string(),
  edges: z.array(RoomEdge).min(4),
  vertices_mm: z.array(Pt).min(4),               // source outline (evidence); vertices are derived by the kernel
  reported_area_m2: z.number().optional(),
  clear_height_mm: z.number().optional(),
  provenance: ProvenanceSchema,
});
export type Room = z.infer<typeof Room>;

export const WallsPart = z.object({ walls: z.array(Wall), frozen_walls: z.array(FrozenWall) });
export const OpeningsPart = z.object({ openings: z.array(Opening) });
export const RoomsPart = z.object({ rooms: z.array(Room) });
export const LevelsPart = z.object({ levels: z.array(Level).min(1) });
/** Open questions about the plan (document/2 `issues`, kept by the migration): topic, priority, observation, handling. */
export const Issue = z.object({ id: z.string().min(1), topic: z.string(), priority: z.string().optional(), observation: z.string().optional(), handling: z.string().optional() });
export const IssuesPart = z.object({ issues: z.array(Issue) });
export type IssuesPart = z.infer<typeof IssuesPart>;
export type WallsPart = z.infer<typeof WallsPart>;
export type OpeningsPart = z.infer<typeof OpeningsPart>;
export type RoomsPart = z.infer<typeof RoomsPart>;
export type LevelsPart = z.infer<typeof LevelsPart>;

/** All parts of one floor plan, as the geometry functions see them. */
export interface PlanData { level: Level; walls: Wall[]; frozen: FrozenWall[]; openings: Opening[]; rooms: Room[] }

export type Rect = [number, number, number, number];   // minx, miny, maxx, maxy (mm)
export type P2 = [number, number];

/** Geometry.Level@1.1 payload (resolved numbers + status, URNs as pick ids, footprints + the 1.1 plan detail). */
export interface GeometryLevel {
  level: { id: string; name: string; elevation_mm: number; ceiling_mm: number; wall_top_mm: number; slab_mm: number };
  walls: { urn: string; id: string; group: string; kind: Wall['kind']; axis: 'x' | 'y'; rect: Rect; footprint: P2[]; thickness_mm: number; length_mm: number; z_bottom_mm: number; z_top_mm: number; status: Status }[];
  frozen: { urn: string; id: string; kind: Wall['kind']; footprint: P2[]; z_bottom_mm: number; z_top_mm: number; status: Status }[];
  openings: { urn: string; id: string; type: Opening['type']; host: string; axis: 'x' | 'y'; rect: Rect; footprint: P2[]; along_mm: number; width_mm: number; sill_mm: number; head_mm: number; rooms: number[]; label?: string; status: Status }[];
  rooms: { urn: string; id: string; number: number; name: string; polygon: P2[]; area_m2: number; perimeter_mm: number; clearHeight_mm: number; reported_area_m2?: number; status: Status }[];
  slabs: never[];                                  // slabs come with the building model (R2)
  status?: ReadingStatus;
}

/** RoomSet@1 payload. */
export interface RoomSet {
  rooms: { urn: string; id: string; number: number; name: string; level: string; polygon: P2[]; area_m2: number; perimeter_mm: number; clearHeight_mm: number;
    openings: { urn: string; id: string; type: Opening['type']; width_mm: number; height_mm: number; sill_mm: number }[]; status: Status }[];
  status?: ReadingStatus;
}

type Assert<T extends true> = T;
export type _OutputsFitContracts = Assert<GeometryLevel extends Contract.GeometryLevel ? RoomSet extends Contract.RoomSet ? true : false : false>;

/** Measurements@1 payload (consumed). */
export interface Measurements { readings: { key: string; label: string; value_mm: number; status: ReadingStatus; datum?: string; expression?: string }[] }
