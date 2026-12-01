// Building model – settings part and the private shapes of the contracts it consumes (Geometry.Level@1) and
// produces (RoomSet@1, SurfaceSet@1, SemanticModel@1, Scene3D@1). Canonical schemas: app/src/contracts.
import { z } from 'zod';
import type { ReadingStatus, Status } from '../../sdk';
import type * as Contract from '../../contracts';

export const MODEL = 'model.yaml';
export const ICON = 'M12 3 3 8v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8';

export const ModelPart = z.object({
  cut_mm: z.number().positive().nullable(),     // horizontal section height in the 3D view (null = no cut)
  surfaceDatum: z.enum(['core', 'finished']),    // which faces the surfaces are measured on (finish layers come in R2)
});
export type ModelPart = z.infer<typeof ModelPart>;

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

export interface SemanticModel {
  tables: {
    Levels: { id: string; name: string; elevation_mm: number; ffl_mm: number }[];
    Rooms: { urn: string; number: number; name: string; level: string; area_m2: number; perimeter_m: number; clearHeight_mm: number; volume_m3: number; status: Status }[];
    Walls: { urn: string; level: string; type: string; length_m: number; height_m: number; grossArea_m2: number; netArea_m2: number; status: Status }[];
    Surfaces: { urn: string; room: string; kind: string; grossArea_m2: number; netArea_m2: number; openingsArea_m2: number; perimeter_m: number; status: Status }[];
    Openings: { urn: string; kind: string; host: string; width_mm: number; height_mm: number; area_m2: number; rooms: string[]; status: Status }[];
    Slabs: { urn: string; level: string; area_m2: number; volume_m3: number }[];
    Roofs: { urn: string; area_m2: number; slopeArea_m2: number; pitchDeg: number }[];
  };
  relationships: { from: string; to: string; cardinality: '1:n' | 'n:n' }[];
  measures: { id: string; label: { pl: string; en: string }; unit: 'm2' | 'm' | 'mm' | 'm3' | 'pcs' | 'PLN'; expr: string; grain: ('house' | 'level' | 'room' | 'surface' | 'product' | 'option')[] }[];
  status?: ReadingStatus;
}

export type SceneGeometry =
  | { kind: 'box'; min: P3; max: P3 }
  | { kind: 'extrusion'; outline: P2[]; z0: number; z1: number }
  | { kind: 'polygon'; outline: P2[]; z: number };
export interface SceneNode { id: string; pick: string; layer: 'structure' | 'openings' | 'finishes'; material: string; geometry: SceneGeometry }
export interface SceneMaterial { id: string; color: string; roughness: number; opacity?: number }
/** Scene3D@1.1: flat node list in METRES, project axes (x, y plan; z up); pick ids are element URNs. */
export interface Scene3D { units: 'm'; nodes: SceneNode[]; materials: SceneMaterial[]; bounds: [P3, P3]; cut?: number }

// Compile-time guarantee that the private shapes are valid contract payloads (produced) or contract subsets (consumed).
type Assert<T extends true> = T;
export type _ProducedFitContracts = Assert<RoomSet extends Contract.RoomSet ? SurfaceSet extends Contract.SurfaceSet ? Scene3D extends Contract.Scene3D ? SemanticModel extends Contract.SemanticModel ? true : false : false : false : false>;
