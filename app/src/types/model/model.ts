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
  // `room`: the outline of a room of the floor plan (its urn), read live – the room's polygon is not copied here
  boundary: z.union([z.object({ follow: z.enum(['outer-core', 'outer-finish']) }), z.object({ loop: LoopS }), z.object({ room: z.string().min(1).max(300) })]),
  holes: z.array(LoopS).default([]),
  /** The slab above the storey (strop nad kondygnacją, under the roof) instead of the one under its floor. */
  over: z.boolean().optional(),
});
export type ModelSlab = z.infer<typeof ModelSlab>;
/** Per-edge roof definition (R1 E-3, R2): N = min y, S = max y, W = min x, E = max x of the footprint. */
export const RoofEdgeS = z.object({ side: z.enum(['N', 'E', 'S', 'W']), slope: z.boolean(), pitchDeg: z.number().min(0).max(75), overhang_mm: z.number().min(0).max(3000) });
export type RoofEdgeS = z.infer<typeof RoofEdgeS>;
/** A roof window (E12-F02-S02): the slope it sits in (the side it faces; 'top' on a flat roof), the offset of its middle
 *  sideways from the middle of the slope, the distance up the slope from the eave to its bottom edge (on a flat roof:
 *  offsets from the middle of the roof, x and y) and its outer frame size. Everything else is derived (roofwindows.ts). */
export const RoofWindow = z.object({
  id: Id, side: z.enum(['N', 'E', 'S', 'W', 'top']),
  along_mm: z.number().min(-50000).max(50000), up_mm: z.number().min(-50000).max(50000),
  width_mm: z.number().min(300).max(3000), height_mm: z.number().min(300).max(3000),
});
export type RoofWindow = z.infer<typeof RoofWindow>;
export const ModelRoof = z.object({
  id: Id, level: Id, kind: z.enum(['gable', 'hip', 'mono', 'flat']), pitchDeg: PV, overhang_mm: PV,
  ridgeAxis: z.enum(['x', 'y']).optional(), footprint: LoopS.optional(),
  edges: z.array(RoofEdgeS).length(4).optional(),          // overrides kind/pitch/overhang when present
  // flat roof (rebuild bug 7): build-up above the wall plate / ceiling slab (membrane, insulation to falls; default
  // 300) and a parapet rising above the finished roof (0 / absent: none; the outer walls carried up)
  buildup_mm: z.number().min(0).max(1500).optional(), parapet_mm: z.number().min(0).max(3000).optional(),
  windows: z.array(RoofWindow).max(50).optional(),           // roof windows set into its planes
});
export type ModelRoof = z.infer<typeof ModelRoof>;
export const ModelStair = z.object({
  id: Id, from: Id, to: Id, kind: z.enum(['straight', 'L', 'U']), path: z.array(Pt).min(2).max(4),
  width_mm: PV, going_mm: PV, risers: z.number().int().positive().max(40).optional(),
  /** Its railing (E11-F02-S01): absent / auto = on the open sides of each flight; or forced both, one side, none. */
  railing: z.enum(['auto', 'both', 'left', 'right', 'none']).optional(),
});
export type ModelStair = z.infer<typeof ModelStair>;

/** A drawn railing (E11-F02-S01): a path on a level (gallery, landing, balcony, terrace edge), its height above the
 *  level's floor and its infill. */
export const ModelRailing = z.object({
  id: Id, level: Id, path: z.array(Pt).min(2).max(50),
  height_mm: z.number().min(300).max(2000), infill: z.enum(['bars', 'glass', 'panel']),
});
export type ModelRailing = z.infer<typeof ModelRailing>;

/** A post or column (E11-F03-S01, homeowner reading: porch, carport, terrace roof): where it stands on a level, its
 *  section and material, and its height (absent: up to the top of that level's walls). */
export const ModelColumn = z.object({
  id: Id, level: Id, at: Pt, shape: z.enum(['square', 'round']), size_mm: z.number().min(50).max(1500),
  material: z.enum(['timber', 'steel', 'concrete']), height_mm: z.number().min(300).max(15000).optional(),
});
export type ModelColumn = z.infer<typeof ModelColumn>;

/** Scene categories (display layers) of the 3D view. */
export const CATEGORIES = ['structure', 'roof', 'openings', 'finishes', 'furniture', 'services', 'site', 'annotation'] as const;
const V3 = z.tuple([z.number(), z.number(), z.number()]);
/** Saved 3D view / camera (E16-F02-S02, E30-F01-S02): lens (fov), position, target, two-point correction, section box,
 *  visible categories, level cutaway and the option shown per option group. Project metres. */
export const SavedViewSchema = z.object({
  id: Id,
  name: z.string().min(1).max(80),
  camera: z.object({ target: V3, position: V3, fovDeg: z.number().min(5).max(120), verticalCorrection: z.boolean().optional() }),
  section: z.object({ min: V3, max: V3 }).nullable(),
  categories: z.array(z.enum(CATEGORIES)),
  level: z.string().nullable(),
  cutaway: z.boolean(),
  xray: z.boolean().optional(),
  options: z.record(z.string()).optional(),
});
export type SavedView = z.infer<typeof SavedViewSchema>;

/** model.yaml v3: view settings + what the model owns – levels, slabs, roofs, stairs (E16-F01-S01). */
export const ModelPart = z.object({
  cut_mm: z.number().positive().nullable(),     // horizontal section height in the 3D view (null = no cut)
  surfaceDatum: z.enum(['core', 'finished']),    // which faces the surfaces are measured on (finish layers come in R2)
  autoSlabs: z.boolean().default(true),          // a slab per storey on the outer core faces where none is authored
  levels: z.array(ModelLevel).default([]),
  slabs: z.array(ModelSlab).default([]),
  roofs: z.array(ModelRoof).default([]),
  stairs: z.array(ModelStair).default([]),
  railings: z.array(ModelRailing).max(200).optional(),   // drawn railings (stairs carry their own)
  columns: z.array(ModelColumn).max(500).optional(),     // posts and columns
  views: z.array(SavedViewSchema).default([]),     // v3 (R2): saved views / cameras
});
export type ModelPart = z.infer<typeof ModelPart>;
/** model.yaml v1 → v2: nothing owned yet. */
export const migrateModelPart = {
  1: (old: unknown) => ({ ...(old as object), autoSlabs: true, levels: [], slabs: [], roofs: [], stairs: [] }),
  2: (old: unknown) => ({ ...(old as object), views: [] }),                    // v2 → v3: saved views
};
export const emptyModel = (): ModelPart => ({ cut_mm: null, surfaceDatum: 'core', autoSlabs: true, levels: [], slabs: [], roofs: [], stairs: [], views: [] });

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
  roomName?: string;                              // SurfaceSet@1.3: the name the user gave the room
  roomCode?: string;                              // SurfaceSet@1.4: the room number the plan shows ("R07")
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
  | { kind: 'polygon'; outline: P2[]; z: number; holes?: P2[][]; pieces?: { o: P2[]; s: number; r: number }[] };
export type SceneKind = 'wall' | 'opening' | 'glass' | 'frozen' | 'floor' | 'slab' | 'roof' | 'gable' | 'stair' | 'landing' | 'other';
/** Scene node. `pick` = `element` = the element URN (stable across recomputes); `owner` = the component that owns the
 *  element (route edits with dispatchTo), `level`, `kind`, layer `materials` and `status` (Scene3D@1.2, staged).
 *  `transform` (column-major 4×4, metres) places a `polygon` drawn in a local frame – used for sloped roof planes. */
export interface SceneNode {
  id: string; pick: string; layer: 'structure' | 'openings' | 'finishes' | 'roof' | 'furniture'; material: string; geometry: SceneGeometry;
  element?: string; owner?: string; level?: string; kind?: SceneKind; materials?: string[]; status?: Status; transform?: number[];
  /** R2 additive (Scene3D@1.3 proposal): option membership (cladding option A/B/C of one option group). */
  /** Additive (Scene3D@1.5.0): construction stage of the element; absent = the default of the node kind. */
  stage?: string;
  option?: { group: string; id: string };
  /** R2 additive: product GLB (blob path) replacing the box placeholder; placeholder size (m, w/d/h). */
  model?: string; size?: P3;
}
export interface SceneMaterial { id: string; color: string; roughness: number; opacity?: number }
/** Saved camera published with the scene (R2 additive, E30-F01-S02): usable by renders, boards and sheets. */
export interface SceneCamera {
  id: string; name: string; position: P3; target: P3; fovDeg: number; lens_mm: number;
  verticalCorrection?: boolean;                    // two-point perspective (verticals stay vertical)
  options?: Record<string, string>;                // option group → option shown in this view
  categories?: string[]; level?: string | null; section?: { min: P3; max: P3 } | null;
}
export interface SceneOptionGroup { group: string; label: string; options: { id: string; name: string; active: boolean }[] }
/** Scene3D@1.1: flat node list in METRES, project axes (x, y plan; z up); pick ids are element URNs.
 *  R2 additive: `cameras` (saved views), `options` (option groups of the finishes). */
export interface Scene3D { units: 'm'; nodes: SceneNode[]; materials: SceneMaterial[]; bounds: [P3, P3]; cut?: number; cameras?: SceneCamera[]; options?: SceneOptionGroup[] }

// Compile-time guarantee that the private shapes are valid contract payloads (produced) or contract subsets (consumed).
type Assert<T extends true> = T;
export type _ProducedFitContracts = Assert<RoomSet extends Contract.RoomSet ? SurfaceSet extends Contract.SurfaceSet ? Scene3D extends Contract.Scene3DV1_2 ? SemanticModel extends Contract.SemanticModelV1_1 ? true : false : false : false : false>;
