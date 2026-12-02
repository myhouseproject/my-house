// Site context contracts (R2 – G site-context). Producer: the Site component ('myhouse.site', Otoczenie działki).
// Consumers: floor plan (map/parcel underlay), building model 3D (terrain, neighbours, Google 3D tiles anchor),
// garden, sheets (PZT – site plan). All geometry is published in PROJECT coordinates (PCS mm, plan y down, z mm
// relative to ±0.00) so consumers never need geodesy; the GeoReference says how PCS maps to the grid
// (contracts/geo.ts: projectToGrid / gridToProject, same convention as kernel/coords.ts).
//
// New contract ids (no earlier version): SitePlacement@1.0.0, Terrain@1.0.0, MapBackground@1.0.0, SiteFeatures@1.0.0.
// SitePlacement and Terrain were referenced by the planned site/garden types since R0 (sdk/ports.ts).
import { z } from 'zod';
import { PayloadStatus, Polygon, Pt2, ReadingStatusSchema, Urn, defineContract, keyBy, statusOfCollection, weakest } from './common';

export const GridCrsSchema = z.enum(['EPSG:2180', 'EPSG:2176', 'EPSG:2177', 'EPSG:2178', 'EPSG:2179']);

/** Where a piece of external data came from (Authoring modes rule 2: "imported from <source> at <time>"). */
export const SourceStamp = z.object({
  connector: z.string().min(1),          // 'gugik.uldk', 'osm.overpass', 'file.kml'
  source: z.string().min(1),             // the configured source's name ("Geoportal – ULDK") or the file name
  at: z.string(),                        // ISO time of the snapshot (Import) or of the request (Live)
  policy: z.enum(['import', 'live', 'file', 'drawn']),
  attribution: z.string().optional(),    // text that must be shown wherever the data is displayed
  licence: z.string().optional(),
  request: z.string().optional(),        // parcel id, bbox, query – enough to refresh the snapshot
});
export type SourceStamp = z.infer<typeof SourceStamp>;

// ---------- SitePlacement@1.0.0 ----------
export const GeoReferenceSchema = z.object({
  crs: GridCrsSchema,
  heightDatum: z.literal('PL-EVRF2007-NH'),
  /** PCS origin (0,0,±0.00) in the grid (metres) and its elevation (m n.p.m.); x-axis bearing from grid north. */
  origin: z.object({ e: z.number(), n: z.number(), h: z.number() }),
  rotationDeg: z.number(),
  /** Derived for convenience: WGS84 of the origin, grid convergence, true north as a bearing on the plan
   *  (degrees clockwise from plan "up"), for north arrows, sun studies, Google 3D tiles / KML. */
  lonLat: Pt2,
  convergenceDeg: z.number(),
  trueNorthDeg: z.number(),
  source: z.string().optional(),         // evidence: 'PZT, rzędna wejścia', 'ULDK parcel centroid'
});
export type GeoReference = z.infer<typeof GeoReferenceSchema>;

export const ParcelSchema = z.object({
  id: z.string().min(1),                 // ULDK/EGiB id 'TTTTTT_T.OOOO.NR' or a user id
  urn: Urn,
  number: z.string().optional(), region: z.string().optional(), commune: z.string().optional(),
  county: z.string().optional(), voivodeship: z.string().optional(),
  outline: Polygon,                      // PCS mm
  holes: z.array(Polygon).optional(),
  area_m2: z.number().nonnegative(),
  role: z.enum(['own', 'neighbour']).default('own'),
  source: SourceStamp.optional(),
  status: ReadingStatusSchema.optional(),
});
export type Parcel = z.infer<typeof ParcelSchema>;

export const SetbackSchema = z.object({
  id: z.string(), parcel: z.string(), distance_mm: z.number().positive(),
  /** Indices of the parcel edges the setback applies to (edge i = outline[i] → outline[i+1]); all when absent. */
  edges: z.array(z.number().int().nonnegative()).optional(),
  label: z.string().optional(),
  line: z.array(Polygon).optional(),     // derived offset polygon(s) inside the parcel, PCS mm
});

export const ZoningNoteSchema = z.object({
  id: z.string(), title: z.string(), text: z.string(), attrs: z.record(z.string()).default({}),
  source: SourceStamp.optional(),
});

export const SitePlacementSchema = z.object({
  /** Absent while the site is not geo-referenced yet (house drawn on a raw canvas): consumers then get only
   *  what is defined in PCS (footprint, drawn setbacks). */
  geo: GeoReferenceSchema.optional(),
  parcels: z.array(ParcelSchema),
  setbacks: z.array(SetbackSchema).default([]),
  zoning: z.array(ZoningNoteSchema).default([]),
  /** Building footprint as placed (PCS mm, from the connected plan) – for garden and PZT; optional. */
  footprint: Polygon.optional(),
  status: PayloadStatus,
});
export const SitePlacementV1_0 = defineContract({
  id: 'SitePlacement', version: '1.0.0', schema: SitePlacementSchema, collection: 'parcels', key: keyBy('urn'),
  statusOf: statusOfCollection('parcels'),
  description: 'Geo-reference of the project (PL-1992/PL-2000, EVRF2007, true north), parcels, setbacks and zoning notes in project coordinates.',
});

// ---------- SitePlacement@1.1.0 (additive, ux-v2 S4b) ----------
/** One outside wall of the placed building as it faces the plot boundaries: its footprint (PCS mm) and whether it has
 *  windows or doors. A boolean per wall, not the openings themselves: moving a window along its wall does not change
 *  the payload (no churn for consumers); adding the first / removing the last opening of a wall does. */
export const FacadeSchema = z.object({ urn: Urn.optional(), footprint: Polygon, openings: z.boolean().nullable() });   // null = the plan gives no window data
export const SitePlacementSchemaV1_1 = SitePlacementSchema.extend({
  /** Outside walls of the connected plan with an "openings" flag – the WT 2026 boundary-distance check (4 m / 3 m). */
  facades: z.array(FacadeSchema).optional(),
});
export type SitePlacement = z.infer<typeof SitePlacementSchemaV1_1>;
export const SitePlacement = defineContract({
  id: 'SitePlacement', version: '1.1.0', schema: SitePlacementSchemaV1_1, collection: 'parcels', key: keyBy('urn'),
  statusOf: statusOfCollection('parcels'),
  description: 'Geo-reference of the project (PL-1992/PL-2000, EVRF2007, true north), parcels, setbacks, zoning notes and the outside walls (with / without openings) in project coordinates.',
});

// ---------- Terrain@1.0.0 ----------
// A height grid. Cell (i = column, j = row) is at origin + i·step·colDir + j·step·rowDir (PCS mm). colDir/rowDir
// are unit vectors in PCS (the grid is usually aligned with grid north, i.e. rotated in PCS).
export const TerrainSchema = z.object({
  origin: Pt2,
  colDir: Pt2, rowDir: Pt2,
  step_mm: z.number().positive(),
  cols: z.number().int().min(2).max(513), rows: z.number().int().min(2).max(513),
  z_mm: z.array(z.number().nullable()),   // row-major, relative to ±0.00; null = no data
  min_mm: z.number(), max_mm: z.number(),
  datum: z.literal('PL-EVRF2007-NH'),
  kind: z.enum(['dtm', 'dsm']).default('dtm'),   // NMT (ground) or NMPT (surface incl. buildings/trees)
  source: SourceStamp.optional(),
  status: PayloadStatus,
}).superRefine((t, ctx) => {
  if (t.z_mm.length !== t.cols * t.rows) ctx.addIssue({ code: 'custom', message: `z_mm has ${t.z_mm.length} values, expected cols×rows = ${t.cols * t.rows}` });
});
export type Terrain = z.infer<typeof TerrainSchema>;
export const Terrain = defineContract({
  id: 'Terrain', version: '1.0.0', schema: TerrainSchema, statusOf: p => weakest([p.status]),
  description: 'Terrain height grid (DTM/DSM) in project coordinates, heights relative to ±0.00, PL-EVRF2007-NH.',
});

/** PCS position of grid node (i, j). */
export function terrainNode(t: Pick<Terrain, 'origin' | 'colDir' | 'rowDir' | 'step_mm'>, i: number, j: number): [number, number] {
  return [t.origin[0] + (i * t.colDir[0] + j * t.rowDir[0]) * t.step_mm, t.origin[1] + (i * t.colDir[1] + j * t.rowDir[1]) * t.step_mm];
}
/** Bilinear terrain height (mm rel. ±0.00) at a PCS point, or null outside / over missing data. */
export function terrainHeightAt(t: Terrain, p: [number, number]): number | null {
  const dx = p[0] - t.origin[0], dy = p[1] - t.origin[1];
  // colDir/rowDir are orthonormal: project onto them
  const u = (dx * t.colDir[0] + dy * t.colDir[1]) / t.step_mm, v = (dx * t.rowDir[0] + dy * t.rowDir[1]) / t.step_mm;
  if (u < 0 || v < 0 || u > t.cols - 1 || v > t.rows - 1) return null;
  const i = Math.min(t.cols - 2, Math.floor(u)), j = Math.min(t.rows - 2, Math.floor(v)), fu = u - i, fv = v - j;
  const z = (a: number, b: number) => t.z_mm[b * t.cols + a];
  const q = [z(i, j), z(i + 1, j), z(i, j + 1), z(i + 1, j + 1)];
  if (q.some(x => x === null)) return null;
  const [a, b, c, d] = q as number[];
  return a * (1 - fu) * (1 - fv) + b * fu * (1 - fv) + c * (1 - fu) * fv + d * fu * fv;
}
/** Triangle mesh of a terrain (PCS mm, z up): positions xyz per node and triangle indices; cells touching a
 *  missing value are left out. Consumers convert to scene units themselves. */
export function terrainMesh(t: Terrain): { positions: Float32Array; indices: Uint32Array; uv: Float32Array } {
  const positions = new Float32Array(t.cols * t.rows * 3), uv = new Float32Array(t.cols * t.rows * 2);
  for (let j = 0; j < t.rows; j++) for (let i = 0; i < t.cols; i++) {
    const k = j * t.cols + i, [x, y] = terrainNode(t, i, j);
    positions[k * 3] = x; positions[k * 3 + 1] = y; positions[k * 3 + 2] = t.z_mm[k] ?? 0;
    uv[k * 2] = i / (t.cols - 1); uv[k * 2 + 1] = 1 - j / (t.rows - 1);
  }
  const idx: number[] = [];
  for (let j = 0; j < t.rows - 1; j++) for (let i = 0; i < t.cols - 1; i++) {
    const a = j * t.cols + i, b = a + 1, c = a + t.cols, d = c + 1;
    if ([a, b, c, d].some(k => t.z_mm[k] === null)) continue;
    idx.push(a, c, b, b, c, d);
  }
  return { positions, indices: Uint32Array.from(idx), uv };
}

// ---------- MapBackground@1.0.0 ----------
// Background layers for 2D/3D views. Live layers carry what a viewer needs to draw them through the external
// sources service (contracts/external.ts) – the source id and kind, never an API key. Imported layers carry a blob.
export const MapLayerSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  kind: z.enum(['raster', 'tiles3d']),
  sourceId: z.string().optional(),       // configured source (browser-local settings) for live layers
  connector: z.string(),
  policy: z.enum(['live', 'import', 'file']),
  visible: z.boolean().default(true),
  opacity: z.number().min(0).max(1).default(1),
  extent: Polygon.optional(),            // PCS mm area of interest
  image: z.object({ blob: z.string(), corners: z.tuple([Pt2, Pt2, Pt2]) }).optional(),   // imported: TL, TR, BL in PCS mm
  attribution: z.string().default(''),
  licence: z.string().optional(),
});
export type MapLayer = z.infer<typeof MapLayerSchema>;
export const MapBackgroundSchema = z.object({
  layers: z.array(MapLayerSchema),
  geo: GeoReferenceSchema.optional(),
  status: PayloadStatus,
});
export type MapBackground = z.infer<typeof MapBackgroundSchema>;
export const MapBackground = defineContract({
  id: 'MapBackground', version: '1.0.0', schema: MapBackgroundSchema, collection: 'layers', key: keyBy('id'),
  statusOf: p => weakest([p.status]),
  description: 'Map/orthophoto/3D-tiles background layers (live source references or imported images) with attribution.',
});

// ---------- SiteFeatures@1.0.0 ----------
export const SiteGeometry = z.discriminatedUnion('type', [
  z.object({ type: z.literal('polygon'), coords: Polygon, holes: z.array(Polygon).optional() }),
  z.object({ type: z.literal('line'), coords: z.array(Pt2).min(2) }),
  z.object({ type: z.literal('point'), coords: Pt2 }),
]);
export const SiteFeatureSchema = z.object({
  id: z.string().min(1),
  urn: Urn,
  kind: z.enum(['building', 'road', 'tree', 'utility', 'water', 'fence', 'landuse', 'annotation', 'other']),
  geometry: SiteGeometry,               // PCS mm
  base_mm: z.number().optional(),       // ground level under the feature, rel. ±0.00
  height_mm: z.number().nonnegative().optional(),   // building/tree height above base
  name: z.string().optional(),
  attrs: z.record(z.string()).default({}),
  source: SourceStamp.optional(),
  status: ReadingStatusSchema.optional(),
});
export type SiteFeature = z.infer<typeof SiteFeatureSchema>;
export const SiteFeaturesSchema = z.object({ features: z.array(SiteFeatureSchema), status: PayloadStatus });
export type SiteFeatures = z.infer<typeof SiteFeaturesSchema>;
export const SiteFeatures = defineContract({
  id: 'SiteFeatures', version: '1.0.0', schema: SiteFeaturesSchema, collection: 'features', key: keyBy('urn'),
  statusOf: statusOfCollection('features'),
  description: 'Context features around the plot – neighbouring buildings (footprint, height), roads, trees, utilities – in project coordinates.',
});

export const SITE_CONTRACTS = [SitePlacement, Terrain, MapBackground, SiteFeatures];
export const SITE_CHANGELOG: Record<string, { version: string; note: string }[]> = {
  SitePlacement: [{ version: '1.0.0', note: 'New (R2 – G site-context): geo-reference (PL-1992/PL-2000, EVRF2007, true north), parcels, setbacks, zoning notes, placed footprint; PCS mm.' },
    { version: '1.1.0', note: 'Additive (ux-v2 S4b): optional `facades` – outside walls of the placed building with an openings flag, for the WT 2026 boundary-distance check.' }],
  Terrain: [{ version: '1.0.0', note: 'New (R2 – G site-context): DTM/DSM height grid in PCS (origin, col/row directions, step), heights rel. ±0.00; helpers terrainHeightAt/terrainMesh.' }],
  MapBackground: [{ version: '1.0.0', note: 'New (R2 – G site-context): background layers (live source refs without keys, or imported images) with attribution.' }],
  SiteFeatures: [{ version: '1.0.0', note: 'New (R2 – G site-context): context features (buildings with heights, roads, trees, utilities) with provenance.' }],
};
