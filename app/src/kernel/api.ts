// @myhouse/kernel – FROZEN R1 INTERFACE (change only through the tech lead, see docs/design/R1-PLAN.md).
// Pure TypeScript building-model kernel (system-design §2): no React, no three.js, no DOM, deterministic.
// Used by the floorplan plugin (per-storey authoring + solving) and the model plugin (vertical assembly,
// semantic model). Units: millimetres in, quantised to 0.1 mm; areas m² (3 decimals); angles degrees in data.

// ───────────────────────────── statuses & parameters ─────────────────────────────
import type { Classification } from '../contracts/classification';
export type { Classification } from '../contracts/classification';
export type Status = 'measured' | 'ordered' | 'project' | 'assumed' | 'derived';
/** Weakest-first order used for propagation: a derived value carries the weakest input status. */
export const STATUS_STRENGTH: Record<Status, number> = { measured: 4, ordered: 3, project: 2, assumed: 1, derived: 0 };

/** Effective value of an authored parameter (the claim stack itself lives in plugin parts, sdk/claims.ts). */
export interface PValue { value: number; status: Status; ref?: ParamPath; expression?: string }
/** Address of an authored parameter, e.g. 'walls/P12.1/line', 'openings/DR12/along', 'walls/P12.1/layers/finish:-1'. */
export type ParamPath = string;
/** A computed value with the weakest status of everything it was derived from (the "cell"). */
export interface Cell<T = number> { v: T; status: Status; from?: ParamPath[] }

export type Mm = number;
export type Pt = [Mm, Mm];
export type Loop = Pt[];                       // closed, counter-clockwise for outer boundaries
export type Urn = string;                      // '<component>#<element>', element e.g. 'P12.1', 'R07', 'R07.S2'

// ───────────────────────────── authoring model (kernel input) ─────────────────────────────
export interface LevelDef {
  id: string; name: string;
  elevation: PValue;                           // FFL of this level relative to ±0.00
  ceiling: PValue;                             // clear height to finished ceiling
  wallTop: PValue;                             // top of walls relative to FFL
  slab: PValue;                                // structural slab thickness under this level
}

export type LayerFunction = 'core' | 'finish' | 'insulation' | 'membrane' | 'air';
export interface Layer { name: string; material: string; thickness: PValue; fn: LayerFunction }
/** Layer assembly from side −1 to side +1. Exactly one contiguous run of 'core' layers. */
export interface WallType { id: string; name: string; layers: Layer[]; priority: number }   // join priority: higher wins (exterior 30 > structural 20 > partition 10)

/** A named face of a wall: the outer face of the outermost layer of `fn` on `side`. 'axis' = reference line. */
export type FaceKind = 'core' | 'finish' | 'axis';
export interface FaceRef { wall: string; side: -1 | 1; face: FaceKind }

/** Wall end: a coordinate along the wall direction (axis walls), a node, a point, or attachment to another wall's face. */
export type WallEnd =
  | { at: PValue }
  | { node: string }
  | { pt: [PValue, PValue] }
  | { attach: FaceRef };

export interface WallNode { id: string; at: [PValue, PValue] }

export interface KWall {
  id: string;                                  // 'P12.1'
  group: string;                               // 'P12'
  kind: 'exterior' | 'structural' | 'partition' | 'column';
  type: string;                                // WallType id
  /** Axis-aligned walls (the common case, migrated from document/2): direction + line coordinate. */
  axis?: 'x' | 'y';
  line?: PValue;                               // coordinate of the reference line perpendicular to `axis`
  reference: 'axis' | 'core:-1' | 'core:1' | 'finish:-1' | 'finish:1';
  start: WallEnd; end: WallEnd;
  base: PValue; top: PValue;                   // relative to level FFL
  /** Measured per-wall overrides of type layers, keyed '<fn>:<side>' (e.g. 'finish:-1' = 12 mm plaster). */
  layerOverrides?: Record<string, PValue>;
  /** Additive (R2 tech lead): element classification; absent → the solver fills the default for the element kind (contracts/classification.ts). */
  classification?: Classification;
  /** Additive (construction stages): authored stage of the element / of its layers ('<fn>:<side>'); absent → the
   *  default of the kind (contracts/stages.ts), resolved by the consumers. */
  stage?: string; layerStages?: Record<string, string>;
}

export interface KOpening {
  id: string; host: string;
  kind: 'window' | 'door' | 'passage' | 'niche';
  /** Position of the opening start: along the host from its start, or from a named room corner ("750 mm from N1"). */
  from: { along: PValue } | { corner: string; offset: PValue; seedAlong?: number };   // corner: '<room>.N1'
  // seedAlong (additive, R1 D): last known `along` of a corner-positioned opening. Only used to close the wall gap the
  // opening stands in (a door between two walls) while rooms – and so the corner itself – are being derived.
  width: PValue; sill: PValue; head: PValue;
  depth?: PValue;                              // niche depth
  swing?: 'L' | 'R' | 'none'; side?: -1 | 1;
  label?: string; product?: string;
  /** Additive (R2 tech lead): element classification; absent → the solver fills the default for the element kind (contracts/classification.ts). */
  classification?: Classification;
  /** Additive (construction stages): authored stage; absent → the default of the kind (contracts/stages.ts). */
  stage?: string;
}

export interface RoomTag {
  id: string; number: number; name: string;
  seed: Pt;                                    // point inside; room = arrangement face containing it
  clearHeight?: PValue;
  /** First wall surface (S1) of the room, clockwise numbering from there; default: the wall with the entrance door. */
  s1?: FaceRef;
  evidence?: { polygon: Loop; area_m2?: number };
  /** Additive (R2 tech lead): element classification; absent → the solver fills the default for the element kind (contracts/classification.ts). */
  classification?: Classification;
}

/** Virtual room boundary (open plan zones). */
export interface Separator { id: string; a: Pt; b: Pt }

/** A measured distance between two faces that drives one free parameter (system-design §2.6, level 3). */
export interface DrivingDimension {
  id: string;
  a: FaceRef; b: FaceRef;
  axis: 'x' | 'y';
  target: PValue;                              // e.g. 2650 measured, expression '265cm'
  drives?: ParamPath;                          // free parameter; default chosen by priority (partition line, never exterior)
}

export interface KSlab { id: string; type?: string; classification?: Classification; thickness: PValue; boundary: { follow: 'outer-core' | 'outer-finish' } | { loop: Loop }; holes?: Loop[] }
export interface KRoof { id: string; classification?: Classification; kind: 'gable' | 'hip' | 'mono' | 'flat'; pitchDeg: PValue; overhang: PValue; ridgeAxis?: 'x' | 'y'; footprint?: Loop;
  /** Flat roof only (rebuild bug 7): build-up above the wall plate (default 300 mm) and parapet height above the finished roof. */
  buildup?: Mm; parapet?: Mm }
export interface KStair { id: string; classification?: Classification; to: string; kind: 'straight' | 'L' | 'U'; path: Pt[]; width: PValue; risers?: number; going: PValue }
/** Geometry kept as-is from evidence (not yet modelled parametrically). */
export interface FrozenSolid { id: string; kind: KWall['kind']; footprint: Loop; base: Mm; top: Mm; reason: string; status: Status }

/** Everything authored on one storey. */
export interface PlanModel {
  level: LevelDef;
  types: WallType[];
  nodes: WallNode[];
  walls: KWall[];
  openings: KOpening[];
  rooms: RoomTag[];
  separators: Separator[];
  dimensions: DrivingDimension[];
  slabs: KSlab[];
  roofs: KRoof[];                              // usually on the top level
  stairs: KStair[];
  frozen: FrozenSolid[];
}

// ───────────────────────────── solution (kernel output) ─────────────────────────────
export interface KProblem {
  code: 'over-constrained' | 'under-constrained' | 'unresolved-attach' | 'room-no-face' | 'room-two-seeds' | 'face-no-seed'
    | 'opening-outside-host' | 'opening-overlap' | 'wall-zero-length' | 'evidence-mismatch' | 'cycle' | 'unknown-type' | 'stair-rule' | string;
  severity: 'error' | 'warning' | 'info';
  message: { en: string; pl: string };
  elements: string[];                          // element ids involved
  residual_mm?: number;                        // over-constraint: disagreement between claims
  params?: ParamPath[];
}

export interface SolvedLayer { name: string; material: string; fn: LayerFunction; thickness: Cell; outline: Loop }
export interface SolvedWall {
  id: string; group: string; kind: KWall['kind']; type: string;
  a: Pt; b: Pt;                                // reference line end points after joins
  length: Cell; thickness: Cell;               // total thickness
  /** Signed offset of each face from the reference line, keyed '<face>:<side>' ('core:-1', 'finish:1', 'axis:1'). */
  faces: Record<string, Cell>;
  outline: Loop;                               // full wall footprint after joins, minus nothing (openings separate)
  layers: SolvedLayer[];
  base: Cell; top: Cell;
  status: Status;
  /** Additive (R2 tech lead): element classification; absent → the solver fills the default for the element kind (contracts/classification.ts). */
  classification?: Classification;
  /** Additive (construction stages): authored stage of the element / of its layers ('<fn>:<side>'); absent → the
   *  default of the kind (contracts/stages.ts), resolved by the consumers. */
  stage?: string; layerStages?: Record<string, string>;
}
export interface SolvedOpening {
  id: string; host: string; kind: KOpening['kind'];
  along: Cell; width: Cell; sill: Cell; head: Cell;
  gap: Loop;                                   // 2D cut through the host footprint
  rooms: string[];                             // room ids on each side (0–2)
  status: Status;
  /** R1 additive (C-04): door hinge side seen from `side` ('L' = hinge at the start u0) and the leaf side. */
  swing?: 'L' | 'R' | 'none';
  side?: -1 | 1;
  label?: string;
  /** Additive (R2 tech lead): element classification; absent → the solver fills the default for the element kind (contracts/classification.ts). */
  classification?: Classification;
  /** Additive (construction stages): authored stage; absent → the default of the kind (contracts/stages.ts). */
  stage?: string;
}
export interface SolvedSurface {
  urn: string;                                 // element part: 'R07.S2', 'R07.F', 'R07.C', 'R07.W05.reveal.left'
  room: string; kind: 'wall' | 'floor' | 'ceiling' | 'reveal';
  face?: FaceRef;                              // wall surfaces: which wall face
  corners?: [string, string];                  // named corners at u=0 and u=end ('N1','N2')
  /** Local frame: origin at the start corner, u along the wall, v up (wall surfaces) or plan axes (floor/ceiling). */
  frame: { origin: [Mm, Mm, Mm]; u: [number, number, number]; v: [number, number, number] };
  outline: Loop;                               // in the local frame (mm)
  openings: { id: string; outline: Loop }[];   // in the local frame
  width: Cell; height: Cell;
  grossArea_m2: Cell; netArea_m2: Cell; openingsArea_m2: Cell; perimeter_m: Cell;
  status: Status;
}
export interface SolvedRoom {
  id: string; number: number; name: string;
  polygon: Loop;                               // finish-face boundary
  corners: { name: string; at: Pt }[];         // N1…Nn clockwise from S1 start
  area_m2: Cell; perimeter_m: Cell; clearHeight: Cell; volume_m3: Cell;
  surfaces: string[];                          // surface urns
  openings: string[];
  status: Status;
  /** Additive (R2 tech lead): element classification; absent → the solver fills the default for the element kind (contracts/classification.ts). */
  classification?: Classification;
}
export interface SolvedSlab { id: string; classification?: Classification; outline: Loop; holes: Loop[]; thickness: Cell; top: Cell; area_m2: Cell; volume_m3: Cell; status: Status }
export interface SolvedRoof { id: string; classification?: Classification; outline: Loop; planes: { outline3d: [Mm, Mm, Mm][] }[]; pitchDeg: Cell; ridge: Cell; slopeArea_m2: Cell; status: Status }
export interface SolvedStair { id: string; classification?: Classification; outline: Loop; risers: number; riser: Cell; going: Cell; status: Status }

/** Residual report for each driving dimension. */
export interface DimensionResult { id: string; target: Cell; actual: Cell; drove?: ParamPath; residual_mm: number }

export interface PlanSolution {
  level: { id: string; name: string; elevation: Cell; ceiling: Cell; wallTop: Cell; slab: Cell };
  walls: SolvedWall[];
  openings: SolvedOpening[];
  rooms: SolvedRoom[];
  surfaces: SolvedSurface[];
  slabs: SolvedSlab[];
  roofs: SolvedRoof[];
  stairs: SolvedStair[];
  frozen: FrozenSolid[];
  dimensions: DimensionResult[];
  /** Parameter values changed by driving dimensions (to show "driven" glyphs; authored data is NOT modified). */
  driven: Record<ParamPath, Cell>;
  problems: KProblem[];
}

export interface SolveOptions {
  /** Skip surfaces/reveals for fast previews during a drag (pointer-up does a full solve). */
  preview?: boolean;
  signal?: AbortSignal;
}

// ───────────────────────────── building assembly & semantic model ─────────────────────────────
export interface BuildingSolution {
  levels: PlanSolution[];                      // sorted by elevation
  problems: KProblem[];
}

export interface SemanticTables {
  Levels: { id: string; name: string; elevation_mm: number; status: Status }[];
  Rooms: { urn: Urn; id: string; number: number; name: string; level: string; area_m2: number; perimeter_m: number; clearHeight_mm: number; volume_m3: number; status: Status }[];
  Walls: { urn: Urn; id: string; level: string; type: string; kind: string; length_m: number; height_m: number; thickness_mm: number; grossArea_m2: number; netArea_m2: number; status: Status }[];
  Surfaces: { urn: Urn; room: Urn; kind: SolvedSurface['kind']; grossArea_m2: number; netArea_m2: number; openingsArea_m2: number; perimeter_m: number; width_mm: number; height_mm: number; status: Status }[];
  Openings: { urn: Urn; id: string; kind: KOpening['kind']; host: Urn; width_mm: number; height_mm: number; sill_mm: number; area_m2: number; rooms: Urn[]; status: Status }[];
  Slabs: { urn: Urn; level: string; area_m2: number; volume_m3: number; status: Status }[];
  Roofs: { urn: Urn; slopeArea_m2: number; pitchDeg: number; status: Status }[];
}
export type TableName = keyof SemanticTables;

export interface MeasureDef {
  id: string;                                  // 'room.netWallArea'
  label: { en: string; pl: string };
  unit: 'm2' | 'm' | 'mm' | 'm3' | 'pcs' | 'PLN' | '%';
  expr: string;                                // "sum(Surfaces.netArea_m2 where kind = 'wall')"
  grain: Array<'house' | 'level' | 'room' | 'surface' | 'opening'>;
  description?: { en: string; pl: string };
}

export interface MeasureResult { value: number; status: Status; unit: MeasureDef['unit']; rows?: { key: string; value: number; status: Status }[] }

// ───────────────────────────── entry points (implemented in kernel/index.ts) ─────────────────────────────
export interface Kernel {
  /** Solve one storey. Pure and deterministic; never throws on bad data – problems are reported. */
  solvePlan(model: PlanModel, opts?: SolveOptions): PlanSolution;
  /** Assemble storeys (sorted by elevation), resolve slabs/roofs/stairs across levels. */
  assemble(levels: PlanSolution[]): BuildingSolution;
  /** Entity tables over a building, URNs prefixed with `component` ids per level. */
  semantic(building: BuildingSolution, urnPrefix: (levelId: string) => string): SemanticTables;
  /** Standard measures v1 (system-design §2.8). */
  standardMeasures(): MeasureDef[];
  /** Parse + type-check a measure expression; errors are human-readable (pl/en). */
  checkMeasure(expr: string): { ok: true; resultType: 'number' | 'table' } | { ok: false; error: { en: string; pl: string; at: number } };
  evaluateMeasure(expr: string, tables: SemanticTables, filter?: { by?: 'level' | 'room'; key?: string }): MeasureResult;
  /** Parse a dimension entry: '75+100+90cm', '2,65 m', '2650', '+52,6', '-10' → mm (relative when signed). */
  parseLength(input: string): { ok: true; mm: number; relative: boolean; expression: string } | { ok: false; error: { en: string; pl: string } };
  /** Point/segment snapping and hit-testing helpers shared by the 2D editors. */
  hitTest(solution: PlanSolution, at: Pt, tolerance_mm: number): { kind: 'wall' | 'opening' | 'room' | 'surface' | 'dimension'; id: string; face?: FaceRef } | null;
}

/** Tolerances (system-design §2.2). All topology decisions use integer 0.1 mm units. */
export const TOL = { quantum: 0.1, coincide: 0.5, joinSearch: 2, minCut: 50 } as const;
