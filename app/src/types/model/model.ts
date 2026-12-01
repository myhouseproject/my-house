// Building model – settings part and the private shapes of the contracts it consumes (Geometry.Level@1) and
// produces (RoomSet@1, SurfaceSet@1, SemanticModel@1, Scene3D@1). Canonical schemas: app/src/contracts.
import { z } from 'zod';
import type { ReadingStatus, Status } from '../../sdk';
import type * as Contract from '../../contracts';
import type { SemanticTablesEx } from '../../kernel/semantic/schema';

export const MODEL = 'model.yaml';
export const ICON = 'M12 3 3 8v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8';

/** A parameter value with its provenance (the claim stack lives in the floor plan; the model stores effective values). */
export const PV = z.object({ value: z.number(), status: z.enum(['measured', 'ordered', 'project', 'assumed', 'derived']) });
export type PV = z.infer<typeof PV>;
const Pt = z.tuple([z.number(), z.number()]);
const LoopS = z.array(Pt).min(3);
const Id = z.string().min(1).max(64).regex(/^[\p{L}\p{N}_.-]+$/u, 'id: letters, digits, _ . -');

/** Storey definition owned by the model (published as LevelDefs; overrides the floor plan's level values). */
export const ModelLevel = z.object({
  id: Id, name: z.string().min(1).max(100),
  elevation_mm: PV, ceiling_mm: PV.optional(), wallTop_mm: PV.optional(), slab_mm: PV.optional(),
});
export type ModelLevel = z.infer<typeof ModelLevel>;
export const ModelSlab = z.object({
  id: Id, level: Id, thickness_mm: PV,
  boundary: z.union([z.object({ follow: z.enum(['outer-core', 'outer-finish']) }), z.object({ loop: LoopS })]),
  holes: z.array(LoopS).default([]),
});
export type ModelSlab = z.infer<typeof ModelSlab>;
export const ModelRoof = z.object({
  id: Id, level: Id, kind: z.enum(['gable', 'hip', 'mono', 'flat']), pitchDeg: PV, overhang_mm: PV,
  ridgeAxis: z.enum(['x', 'y']).optional(), footprint: LoopS.optional(),
});
export type ModelRoof = z.infer<typeof ModelRoof>;
export const ModelStair = z.object({
  id: Id, from: Id, to: Id, kind: z.enum(['straight', 'L', 'U']), path: z.array(Pt).min(2).max(4),
  width_mm: PV, going_mm: PV, risers: z.number().int().positive().max(40).optional(),
});
export type ModelStair = z.infer<typeof ModelStair>;

/** model.yaml v2: view settings + what the model owns – levels, slabs, roofs, stairs (E16-F01-S01). */
export const ModelPart = z.object({
  cut_mm: z.number().positive().nullable(),     // horizontal section height in the 3D view (null = no cut)
  surfaceDatum: z.enum(['core', 'finished']),    // which faces the surfaces are measured on (finish layers come in R2)
  autoSlabs: z.boolean().default(true),          // a slab per storey on the outer core faces where none is authored
  levels: z.array(ModelLevel).default([]),
  slabs: z.array(ModelSlab).default([]),
  roofs: z.array(ModelRoof).default([]),
  stairs: z.array(ModelStair).default([]),
});
export type ModelPart = z.infer<typeof ModelPart>;
/** model.yaml v1 → v2: nothing owned yet. */
export const migrateModelPart = { 1: (old: unknown) => ({ ...(old as object), autoSlabs: true, levels: [], slabs: [], roofs: [], stairs: [] }) };
export const emptyModel = (): ModelPart => ({ cut_mm: 1600, surfaceDatum: 'core', autoSlabs: true, levels: [], slabs: [], roofs: [], stairs: [] });

export type P2 = [number, number];
export type P3 = [number, number, number];
export type Rect = [number, number, number, number];

/** Geometry.Level@1.1 (consumed; the optional 1.1 detail fields the model needs are required here – a floor plan
 *  publishes them all). */
export interface GeometryLevel {
  level: { id: string; name: string; elevation_mm: number; ceiling_mm: number; slab_mm: number };
  walls: { urn: string; id: string; group: string; kind: string; axis: 'x' | 'y'; rect: Rect; thickness_mm: number; length_mm: number; z_bottom_mm: number; z_top_mm: number; status: Status }[];
  frozen: { urn: string; id: string; kind: string; footprint: P2[]; z_bottom_mm: number; z_top_mm: number; status: Status }[];
  openings: { urn: string; id: string; type: 'window' | 'door' | 'passage'; host: string; axis: 'x' | 'y'; rect: Rect; along_mm: number; width_mm: number; sill_mm: number; head_mm: number; rooms: number[]; label?: string; status: Status }[];
  rooms: { urn: string; id: string; number: number; name: string; polygon: P2[]; area_m2: number; perimeter_mm: number; clearHeight_mm: number; reported_area_m2?: number; status: Status }[];
  status?: ReadingStatus;
  /** Geometry.Level@1.2 (staged): the floor plan's full kernel solution, used when present. */
  solution?: unknown;
}

export interface RoomSet {
  rooms: { urn: string; id: string; number: number; name: string; level: string; polygon: P2[]; area_m2: number; perimeter_mm: number; clearHeight_mm: number;
    openings: { urn: string; id: string; type: 'window' | 'door' | 'passage'; width_mm: number; height_mm: number; sill_mm: number }[]; status: Status }[];
  status?: ReadingStatus;
}

export interface Surface {
  urn: string; room: string; kind: 'floor' | 'wall' | 'ceiling' | 'reveal';
  polygon2d: P2[];                                // in the surface frame (mm)
  frame3d: { origin: P3; u: P3; v: P3 };           // unit vectors in project coordinates (x, y plan; z up)
  holes: P2[][];                                  // hole outlines in the surface frame (contract truth)
  openings: { urn: string; x: number; y: number; w: number; h: number }[];   // the opening cutting each hole (same order)
  grossArea_m2: number; netArea_m2: number; perimeter_m: number; datum: 'core' | 'finished'; status: Status;
}
export interface SurfaceSet { surfaces: Surface[]; status?: ReadingStatus }

/** SemanticModel@1 payload: the kernel's tables (frozen core + R1 additive columns/tables), relationships with join
 *  columns, and the measure catalogue (the subset expressible in the registered contract version – see contracts/r1.ts). */
export interface SemanticModel {
  tables: { [K in keyof SemanticTablesEx]: SemanticTablesEx[K] };
  relationships: { from: string; to: string; cardinality: '1:n' | 'n:n'; name: string; fromColumn: string; toColumn: string }[];
  measures: { id: string; label: { pl: string; en: string }; unit: 'm2' | 'm' | 'mm' | 'm3' | 'pcs' | 'PLN' | '%'; expr: string; grain: ('house' | 'level' | 'room' | 'surface' | 'opening' | 'product' | 'option')[]; description?: { pl: string; en: string } }[];
  status?: ReadingStatus;
}

export type SceneGeometry =
  | { kind: 'box'; min: P3; max: P3 }
  | { kind: 'extrusion'; outline: P2[]; z0: number; z1: number; holes?: P2[][] }
  | { kind: 'polygon'; outline: P2[]; z: number; holes?: P2[][] };
export type SceneKind = 'wall' | 'opening' | 'glass' | 'frozen' | 'floor' | 'slab' | 'roof' | 'gable' | 'stair' | 'landing' | 'other';
/** Scene node. `pick` = `element` = the element URN (stable across recomputes); `owner` = the component that owns the
 *  element (route edits with dispatchTo), `level`, `kind`, layer `materials` and `status` (Scene3D@1.2, staged).
 *  `transform` (column-major 4×4, metres) places a `polygon` drawn in a local frame – used for sloped roof planes. */
export interface SceneNode {
  id: string; pick: string; layer: 'structure' | 'openings' | 'finishes' | 'roof'; material: string; geometry: SceneGeometry;
  element?: string; owner?: string; level?: string; kind?: SceneKind; materials?: string[]; status?: Status; transform?: number[];
}
export interface SceneMaterial { id: string; color: string; roughness: number; opacity?: number }
/** Scene3D@1.1: flat node list in METRES, project axes (x, y plan; z up); pick ids are element URNs. */
export interface Scene3D { units: 'm'; nodes: SceneNode[]; materials: SceneMaterial[]; bounds: [P3, P3]; cut?: number }

// Compile-time guarantee that the private shapes are valid contract payloads (produced) or contract subsets (consumed).
type Assert<T extends true> = T;
export type _ProducedFitContracts = Assert<RoomSet extends Contract.RoomSet ? SurfaceSet extends Contract.SurfaceSet ? Scene3D extends Contract.Scene3DV1_2 ? SemanticModel extends Contract.SemanticModelV1_1 ? true : false : false : false : false>;
