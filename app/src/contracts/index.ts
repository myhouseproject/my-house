// @myhouse/contracts – the v1 contract catalogue and its registry (system-design.md §1.5).
// Contracts are the only coupling between component type plugins.
import type { DataContract } from './types';
import { parseContractRef, satisfies } from './types';
import { FileSet, Image, Measurements, PdfDocument, PdfPageSet, ScaledUnderlay } from './sources';
import { GeometryBuilding, GeometryBuildingV1_0, GeometryBuildingV1_1, GeometryBuildingV1_2, GeometryLevel, GeometryLevelV1_0, LevelDefs, RoomSet, RoomSetV1_0, SemanticModel, SurfaceSet, SurfaceSetV1_0 } from './building';
import { PatternLibrary, ProductRef, TypeLibrary } from './library';
import { PlacementSet, ServicePointSet } from './interiors';
import { BUDGET_1_2_CHANGELOG, Budget, BudgetV1_1, BudgetV1_2, COSTS_CHANGELOG, Quantities } from './money';
import { QuantitiesV1_1, RoomSetV1_3, SurfaceSetV1_3, U4_CHANGELOG } from './u4';
import { ROOM_CODE_CHANGELOG, SCHEDULES_CHANGELOG, SurfaceSetV1_4, TableV1_3 } from './schedules';
import { Decision, Drawing2D, Drawing2DV1_1, Drawing2DV1_2, RoomSheet, Scene3D, Scene3DV1_0, Table, TableV1_0, VariantSet } from './deliverables';
import { GeometryLevelV1_2, R1_STAGED_CHANGELOG, Scene3DV1_2, SemanticModelV1_1 } from './r1';
import { FINISH_LAYOUT_CHANGELOG, FinishLayout, FinishLayoutV1_1 } from './r2';
import { FileSetV1_1, PhotoSet, PlacementSetV1_1, ProductRefV1_1, R2B_NEW_CHANGELOG, R2B_STAGED_CHANGELOG, ScaledUnderlayV1_1, Scene3DV1_3, ServicePointSetV1_1, TableV1_2, TypeLibraryV1_1 } from './r2b';
import { GeometryLevelV1_3, PlacementSetV1_2, R2C_CHANGELOG, RoomSetV1_2, Scene3DV1_4, ServicePointSetV1_2, SurfaceSetV1_2 } from './r2c';
import { MapBackground, SITE_CHANGELOG, SiteFeatures, SitePlacement, SitePlacementV1_0, Terrain } from './site';
import { B5_CHANGELOG, GeometryLevelV1_4 } from './b5';
import { CATALOG_1_2_CHANGELOG, CATALOG_CHANGELOG, ProductRefV1_2, ProductRefV1_3 } from './catalog';
import { MeasurementsV1_1, S6C_CHANGELOG, ScaledUnderlayV1_2 } from './s6c';
import { BLOCKS_CHANGELOG, I2_CHANGELOG, PlacementSetV1_3, PlacementSetV1_4 } from './i2';
import { TypeLibraryV1_2, WALLTYPES_CHANGELOG } from './walltypes';
import { STAGES_CHANGELOG, Scene3DV1_5 } from './stageContracts';

export * from './types';
export * from './common';
export * from './sources';
export * from './building';
export * from './library';
export * from './interiors';
export * from './money';
export * from './deliverables';
export * from './provenance';
export * from './r1';
export * from './r2b';
export * from './site';
export * from './geo';
export * from './external';
export * from './r2c';
export * from './classification';
export * from './b5';
export * from './catalog';
export * from './s6c';
export * from './i2';
export * from './u4';
export * from './schedules';

export interface ContractRegistry {
  /** Latest registered version of a contract id, or the exact version when given. */
  get(id: string, version?: string): DataContract | undefined;
  /** Highest registered version satisfying a ref: 'Measurements@^1', 'RoomSet@1.0.0', 'FileSet'. */
  resolve(ref: string): DataContract | undefined;
  list(): DataContract[];
  register(contract: DataContract): void;
}

function cmpSemver(a: string, b: string): number {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

export function createContractRegistry(initial: DataContract[] = []): ContractRegistry {
  const byId = new Map<string, DataContract[]>();
  const reg: ContractRegistry = {
    register(c) {
      const list = byId.get(c.id) ?? [];
      if (list.some(x => x.version === c.version)) throw new Error(`contract ${c.id}@${c.version} registered twice`);
      list.push(c);
      list.sort((a, b) => cmpSemver(b.version, a.version));      // newest first
      byId.set(c.id, list);
    },
    get(id, version) {
      const list = byId.get(id);
      return version ? list?.find(c => c.version === version) : list?.[0];
    },
    resolve(ref) {
      const { id, range } = parseContractRef(ref);
      return byId.get(id)?.find(c => satisfies(c.version, range));
    },
    list() {
      return [...byId.values()].flat().sort((a, b) => a.id.localeCompare(b.id) || cmpSemver(a.version, b.version));
    },
  };
  for (const c of initial) reg.register(c);
  return reg;
}

/** The v1 catalogue (latest version of each contract), in the order of system-design.md §1.5, plus RoomSheet (§1.4). */
export const CATALOGUE_V1: DataContract[] = [
  FileSetV1_1, PdfPageSet, MeasurementsV1_1, ScaledUnderlayV1_2, LevelDefs, GeometryLevelV1_4, GeometryBuilding, RoomSetV1_3, SurfaceSetV1_4,
  SemanticModelV1_1, ProductRefV1_3, TypeLibraryV1_2, PatternLibrary, PlacementSetV1_4, ServicePointSetV1_2, QuantitiesV1_1, BudgetV1_2,
  Drawing2DV1_2, TableV1_3, Scene3DV1_5, VariantSet, Decision, Image, PdfDocument, RoomSheet, FinishLayoutV1_1, PhotoSet,
  SitePlacement, Terrain, MapBackground, SiteFeatures,
] as DataContract[];

/** Earlier 1.x versions that stay registered, so a producer declaring the exact older version still validates. */
export const SUPERSEDED_V1: DataContract[] = [GeometryLevelV1_0, GeometryLevel, RoomSetV1_0, SurfaceSetV1_0, SemanticModel, TableV1_0, Scene3DV1_0, Scene3D,
  Table, Scene3DV1_2, FileSet, ScaledUnderlay, ProductRef, TypeLibrary, PlacementSet, ServicePointSet, Drawing2D, Drawing2DV1_1, FinishLayout,
  GeometryLevelV1_2, RoomSet, SurfaceSet, PlacementSetV1_1, ServicePointSetV1_1, Scene3DV1_3, GeometryLevelV1_3, SitePlacementV1_0, GeometryBuildingV1_0, ProductRefV1_1, Measurements, ScaledUnderlayV1_1, GeometryBuildingV1_1, GeometryBuildingV1_2, PlacementSetV1_2, PlacementSetV1_3, ProductRefV1_2, RoomSetV1_2, Quantities, TypeLibraryV1_1, Scene3DV1_4, Budget, BudgetV1_1, TableV1_2, SurfaceSetV1_2, SurfaceSetV1_3] as DataContract[];

/** Default registry with the full v1 catalogue. */
export const contracts: ContractRegistry = createContractRegistry([...CATALOGUE_V1, ...SUPERSEDED_V1]);

const INITIAL = 'Initial v1 catalogue (R0).';
const STATUS_NOTE = 'R0 integration: optional top-level `status` summary declared (R0-IR-04; it was already accepted as an unknown key); `statusOf` includes it.';
/** Per-contract changelog, oldest first (MAJOR bumps require adapters or a coordinated migration). */
export const CHANGELOG: Record<string, { version: string; note: string }[]> = {
  ...Object.fromEntries(CATALOGUE_V1.map(c => [c.id, [{ version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` }]])),
  'Geometry.Building': [
    { version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` },
    { version: '1.1.0', note: 'Additive (ux-v2 S6d, S4a finding D1): optional roof `kind`, `ridgeAxis`, `eave_mm` and `planes` (plan polygon + plane equation) so sections and elevations draw hip, mono, per-side and turned roofs as modelled.' },
    { version: '1.2.0', note: 'Additive (rebuild bug 7): optional flat-roof `buildup_mm`, `parapet_mm` and `parapetThickness_mm`, so sections draw the real build-up and the parapet instead of rafters.' },
    { version: '1.3.0', note: 'Additive (Building item 4): optional stair `treads`, `treadTops_mm`, `landings`, `walk` (walking line) and `riser_mm`, so floor plans draw stairs with the cut line and the direction arrow.' },
  ],
  'Geometry.Level': [
    { version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` },
    { version: '1.1.0', note: 'Additive: optional element ids, axis, rect, wall length, opening along/rooms, room number/name/areas/clear height, level wall_top_mm and `frozen` footprints (what the floor plan resolves and the model consumes).' },
  ],
  RoomSet: [
    { version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` },
    { version: '1.1.0', note: 'Additive: optional room `id`, opening `id` and `height_mm` (clear height = head − sill).' },
  ],
  SurfaceSet: [
    { version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` },
    { version: '1.1.0', note: 'Additive: optional per-surface `openings` ({ urn, x, y, w, h } in the surface frame, parallel to `holes`) and `perimeter_m`.' },
  ],
  Table: [
    { version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` },
    { version: '1.1.0', note: 'Additive: labels may be { pl, en } (read with labelText), column `digits`, `title`, `totals` row keyed by column id, row `status`; statusOf = weakest row/payload status.' },
  ],
  Scene3D: [
    { version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` },
    { version: '1.1.0', note: 'Additive: inline geometry in metres with z up (box min/max, extrusion outline/z0/z1, new `polygon` kind outline/z), node `layer`, material `opacity`, scene `bounds` and `cut`. Units stay metres.' },
  ],
  Drawing2D: [
    { version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` },
    { version: '1.1.0', note: 'Additive (R2-C2): item `pen`, `size`, `anchor`, `baseline`, `rot`, `bold`, `hatch`, `holes`, `offset`, `r`, `paperR`, `a0`/`a1`, `cat`; payload `title`, `yUp`, `scale`, `bounds`, `datum`, `assumed[]` (pre-flight).' },
    { version: '1.2.0', note: 'Additive (architect review B4, floor plan owner): item `group` + `role` (dimension-chain, room-tag, opening-tag, level-mark, section-mark, north-arrow, scale-bar, legend) and payload `legend[]` – annotated plan drawings for documentation.' },
  ],
  RoomSheet: [{ version: '1.0.0', note: 'New (R0 integration): the room type\'s output (§1.4), was referenced but not registered.' }],
  ...R2B_NEW_CHANGELOG,
  FinishLayout: [{ version: '1.0.0', note: 'New (R2, frozen by the tech lead): cladding result per surface and option.' }, FINISH_LAYOUT_CHANGELOG],
  ...SITE_CHANGELOG,
};
// R1 (contracts owner: kernel-building): the staged versions of contracts/r1.ts are live.
for (const [id, entry] of Object.entries(R1_STAGED_CHANGELOG)) {
  CHANGELOG[id] = [...(CHANGELOG[id] ?? [{ version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` }]), entry];
}
// R2 (contracts owner: library-docs, B-01): the R2 versions are live.
for (const [id, entry] of Object.entries(R2B_STAGED_CHANGELOG)) {
  CHANGELOG[id] = [...(CHANGELOG[id] ?? [{ version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` }]), entry];
}
// R2 (platform, tech lead addendum): element classification.
for (const [id, entry] of Object.entries(R2C_CHANGELOG)) {
  CHANGELOG[id] = [...(CHANGELOG[id] ?? [{ version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` }]), entry];
}
// S6c (sources owner): Measurements photo, ScaledUnderlay width/height/image.
for (const [id, entry] of Object.entries(S6C_CHANGELOG)) {
  CHANGELOG[id] = [...(CHANGELOG[id] ?? [{ version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` }]), entry];
}
// B5 (floor plan owner): room ventilation + plan north on Geometry.Level.
for (const [id, entry] of Object.entries(B5_CHANGELOG)) {
  CHANGELOG[id] = [...(CHANGELOG[id] ?? [{ version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` }]), entry];
}
// S6e (catalog owner): ProductRef@1.2.0 – product source (prepared for E35 External sources).
for (const [id, entry] of [...Object.entries(CATALOG_1_2_CHANGELOG), ...Object.entries(CATALOG_CHANGELOG)]) {
  CHANGELOG[id] = [...(CHANGELOG[id] ?? [{ version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` }]), entry];
}
// Interior 2 (furnishing owner): PlacementSet@1.3.0 – built-in sections for wall unfoldings.
for (const [id, entry] of Object.entries(I2_CHANGELOG)) {
  CHANGELOG[id] = [...(CHANGELOG[id] ?? [{ version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` }]), entry];
}
// Space block → real product (furnishing owner): PlacementSet@1.4.0 – `type` and `fill_mm`.
for (const [id, entry] of Object.entries(BLOCKS_CHANGELOG)) {
  CHANGELOG[id] = [...(CHANGELOG[id] ?? [{ version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` }]), entry];
}
// Construction stages: Scene3D@1.5.0 – node stage.
for (const [id, entry] of Object.entries(STAGES_CHANGELOG)) {
  CHANGELOG[id] = [...(CHANGELOG[id] ?? [{ version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` }]), entry];
}
// One owner of wall types (floorplan owner): TypeLibrary@1.2.0 – wall type priority.
for (const [id, entry] of Object.entries(WALLTYPES_CHANGELOG)) {
  CHANGELOG[id] = [...(CHANGELOG[id] ?? [{ version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` }]), entry];
}
// Schedules and sheets: Table@1.3.0 – totals above the rows.
for (const [id, entry] of Object.entries(SCHEDULES_CHANGELOG)) {
  CHANGELOG[id] = [...(CHANGELOG[id] ?? [{ version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` }]), entry];
}
// Cost estimate: Budget@1.1.0 (VAT and stage per line).
for (const [id, entry] of [...Object.entries(COSTS_CHANGELOG), ...Object.entries(BUDGET_1_2_CHANGELOG)]) {
  CHANGELOG[id] = [...(CHANGELOG[id] ?? [{ version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` }]), entry];
}
// Usability round 4: RoomSet@1.3.0 (storey name per room), SurfaceSet@1.3.0 (room name per surface), Quantities@1.1.0 (unit price per line).
for (const [id, entry] of [...Object.entries(U4_CHANGELOG), ...Object.entries(ROOM_CODE_CHANGELOG)]) {
  CHANGELOG[id] = [...(CHANGELOG[id] ?? [{ version: '1.0.0', note: `${INITIAL} ${STATUS_NOTE}` }]), entry];
}
