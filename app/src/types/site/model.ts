// Site context (Otoczenie działki) – part schema. One part 'site.yaml':
//   geo       – placement of the project on the grid (PCS origin E/N, elevation of ±0.00, x-axis bearing); null =
//               raw canvas (not geo-referenced yet – the house can be designed without any site context)
//   parcels   – parcel boundaries in their source CRS (ULDK answers in EPSG:2180), stamped with provenance
//   features  – context features (neighbour buildings with heights, roads, trees, utilities) in their CRS
//   terrain   – height grid snapshot (metres, EVRF2007) aligned with its CRS axes, rows going south
//   layers    – background map bindings (Live: source id only – keys stay in the browser) or imported images
//   setbacks, zoning, sun study settings
// Canonical storage is in grid CRS so a placement change never rewrites the imported data; outputs project to PCS.
import { z } from 'zod';
import { GridCrsSchema, SourceStamp } from '../../contracts/site';

export const SITE = 'site.yaml';
export const ICON = 'M3 20 9 4l6 10 3-4 3 10zM14 7.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z';

const XYs = z.tuple([z.number().finite(), z.number().finite()]);
const Ring = z.array(XYs).min(3).max(5000);
const Id = z.string().min(1).max(80).regex(/^[A-Za-z0-9_.\-/ ]+$/);

export const GeoPart = z.object({
  crs: GridCrsSchema,
  origin: z.object({ e: z.number().finite(), n: z.number().finite(), h: z.number().finite() }),
  rotationDeg: z.number().finite().min(-360).max(720),
  source: z.string().max(300).optional(),
});
export type GeoPart = z.infer<typeof GeoPart>;

export const ParcelPart = z.object({
  id: Id, crs: GridCrsSchema, outline: Ring, holes: z.array(Ring).optional(),
  number: z.string().max(40).optional(), region: z.string().max(120).optional(), commune: z.string().max(120).optional(),
  county: z.string().max(120).optional(), voivodeship: z.string().max(60).optional(), teryt: z.string().max(40).optional(),
  role: z.enum(['own', 'neighbour']).default('own'),
  /** What lies beyond each side (index i = outline[i] → outline[i+1]): 'neighbour' – a neighbouring building plot (the WT
   *  minimum distances apply; the default), 'road' – a road or other land that is not a building plot (no WT minimum;
   *  the building line comes from the local plan as a setback line). */
  edgeRoles: z.array(z.enum(['neighbour', 'road']).nullable()).max(5000).optional(),
  source: SourceStamp.optional(),
  status: z.enum(['measured', 'project', 'assumed', 'to_verify']).default('measured'),
});
export type ParcelPart = z.infer<typeof ParcelPart>;

const Geometry = z.discriminatedUnion('type', [
  z.object({ type: z.literal('polygon'), coords: Ring, holes: z.array(Ring).optional() }),
  z.object({ type: z.literal('line'), coords: z.array(XYs).min(2).max(5000) }),
  z.object({ type: z.literal('point'), coords: XYs }),
]);
export const FeaturePart = z.object({
  id: Id, kind: z.enum(['building', 'road', 'tree', 'utility', 'water', 'fence', 'landuse', 'annotation', 'other']),
  crs: GridCrsSchema, geometry: Geometry,
  height_m: z.number().min(0).max(300).optional(), base_m: z.number().finite().optional(),
  name: z.string().max(200).optional(), attrs: z.record(z.string().max(500)).default({}),
  source: SourceStamp.optional(),
  status: z.enum(['measured', 'project', 'assumed', 'to_verify']).default('assumed'),
});
export type FeaturePart = z.infer<typeof FeaturePart>;

export const TerrainPart = z.object({
  crs: GridCrsSchema,
  origin: XYs,                                   // grid node (0,0) – north-west corner, metres
  step_m: z.number().positive().max(100),
  cols: z.number().int().min(2).max(129), rows: z.number().int().min(2).max(129),
  h: z.array(z.number().finite().nullable()),    // metres PL-EVRF2007-NH, row-major, rows going south
  kind: z.enum(['dtm', 'dsm']).default('dtm'),
  source: SourceStamp.optional(),
  status: z.enum(['measured', 'project', 'assumed', 'to_verify']).default('measured'),
}).superRefine((t, ctx) => { if (t.h.length !== t.cols * t.rows) ctx.addIssue({ code: 'custom', message: `terrain: ${t.h.length} heights, expected ${t.cols * t.rows}` }); });
export type TerrainPart = z.infer<typeof TerrainPart>;

export const LayerPart = z.object({
  id: Id, title: z.string().min(1).max(120), kind: z.enum(['raster', 'tiles3d']),
  sourceId: z.string().max(80).optional(), connector: z.string().min(1).max(80), layer: z.string().max(80).optional(),
  policy: z.enum(['live', 'import', 'file']).default('live'),
  visible: z.boolean().default(true), opacity: z.number().min(0).max(1).default(1),
  attribution: z.string().max(500).default(''), licence: z.string().max(300).optional(),
  image: z.object({ blob: z.string().min(1), crs: GridCrsSchema, corners: z.tuple([XYs, XYs, XYs]) }).optional(),
});
export type LayerPart = z.infer<typeof LayerPart>;

/** A line from the local plan (or a decision) for some / all sides of a plot. kind 'setback' (default): the building must
 *  stay at least `distance_mm` away. kind 'allowance': the local plan ALLOWS a wall without windows / doors closer than
 *  the WT minimum – at `distance_mm` (1 500) or on the boundary (0); it never raises a minimum. */
export const SetbackPart = z.object({ id: Id, parcel: Id, distance_mm: z.number().min(0).max(100000), edges: z.array(z.number().int().min(0)).optional(), label: z.string().max(80).optional(), kind: z.enum(['setback', 'allowance']).optional() });
export const ZoningPart = z.object({ id: Id, title: z.string().max(200), text: z.string().max(4000), attrs: z.record(z.string().max(500)).default({}), source: SourceStamp.optional() });

/** A level area (Land decision 3). `on` names the host: the building (footprint + margin) or a garden feature by id.
 *  `z_mm` – the ground level of the pad relative to ±0.00; `slope` – rise per run of the bank around it (0.5 = 1:2). */
/** Level areas per site (the schema limit; setPad refuses more). */
export const MAX_PADS = 20;
export const PadPart = z.object({
  id: Id, on: z.union([z.literal('building'), z.string().regex(/^feature:[A-Za-z0-9_.\-/ ]+$/)]),
  z_mm: z.number().min(-20000).max(20000), margin_mm: z.number().min(0).max(20000).default(1000), slope: z.number().min(0.1).max(3).default(0.5),
});
export type PadPart = z.infer<typeof PadPart>;

export const SitePartSchema = z.object({
  geo: GeoPart.nullable().default(null),
  parcels: z.array(ParcelPart).default([]),
  features: z.array(FeaturePart).max(5000).default([]),
  terrain: TerrainPart.nullable().default(null),
  layers: z.array(LayerPart).default([]),
  setbacks: z.array(SetbackPart).default([]),
  zoning: z.array(ZoningPart).default([]),
  /** Land decision 3: level areas under the building or a garden feature (./pads.ts); optional so older files stay unchanged. */
  pads: z.array(PadPart).max(MAX_PADS).optional(),
  /** Land decision 4: limits from the local plan (MPZP) or the planning decision (WZ) – the plot balance checks them. */
  limits: z.object({ builtUpMax_pct: z.number().min(0).max(100).optional(), greenMin_pct: z.number().min(0).max(100).optional() }).optional(),
  sun: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/) }).default({ date: '2026-06-21', time: '12:00' }),
}).superRefine((p, ctx) => {
  const dup = (xs: { id: string }[], what: string) => { const s = new Set<string>(); for (const x of xs) { if (s.has(x.id)) ctx.addIssue({ code: 'custom', message: `duplicate ${what} id ${x.id}` }); s.add(x.id); } };
  dup(p.parcels, 'parcel'); dup(p.features, 'feature'); dup(p.layers, 'layer'); dup(p.setbacks, 'setback'); dup(p.zoning, 'zoning');
  for (const s of p.setbacks) if (!p.parcels.some(x => x.id === s.parcel)) ctx.addIssue({ code: 'custom', message: `setback ${s.id}: unknown parcel ${s.parcel}` });
});
export type SitePart = z.infer<typeof SitePartSchema>;

export const emptySite = (): SitePart => SitePartSchema.parse({});

/** Inputs consumed: Geometry.Level (walls/frozen footprints, level elevation) for the placed footprint. */
export interface LevelInput {
  level: { id: string; name?: string; elevation_mm?: number };
  walls: { urn: string; footprint: [number, number][]; z_top_mm: number; kind?: string }[];
  frozen?: { footprint: [number, number][]; z_top_mm: number }[];
  /** Windows/doors (Geometry.Level carries them) – for the WT 2026 § 11 boundary distance (4 m with openings, 3 m without). */
  openings?: { type: 'window' | 'door' | 'passage'; footprint: [number, number][]; host?: string; sill_mm?: number; head_mm?: number }[];
  /** Geometry.Level@1.4: the floor plan's north (deg clockwise from plan up) – the one project north. */
  northDeg?: number;
}

/** Id of a plot the editor draws (passed with site.drawParcel so a replay is deterministic): 'plot' + one more than the
 *  largest number among the dz… / plot… ids – never a second "Plot 2". */
export function newParcelId(used: { id: string }[]): string {
  const s = new Set(used.map(x => x.id));
  let n = 1 + Math.max(0, ...used.map(x => Number(x.id.match(/^(?:dz|plot)(\d+)$/)?.[1] ?? 0)));
  while (s.has(`plot${n}`)) n++;
  return `plot${n}`;
}
/** "Plot 3" for dz3 / plot3, the plot number when it has one, else the id. */
export const plotLabel = (x: { id: string; number?: string }) => x.number ?? (/^(?:dz|plot)\d+$/.test(x.id) ? `Plot ${x.id.replace(/^(?:dz|plot)/, '')}` : x.id);
export function nextId(prefix: string, used: { id: string }[]): string {
  const s = new Set(used.map(x => x.id));
  let n = used.length + 1;
  while (s.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

// ---------- garden (Land decision 2, 2026-12-09: driveway, terrace, lawn and fence are drawn in Land) ----------
// A garden element is an ordinary feature drawn by hand: kind + attrs.surface say what it is, the geometry where.
// Projects drawn before this (attrs.surface 'paved') read as a driveway.
export const GARDEN = {
  driveway: { kind: 'road', geom: 'polygon', label: 'Driveway', group: 'paved' },
  path: { kind: 'road', geom: 'polygon', label: 'Path', group: 'paved' },
  terrace: { kind: 'landuse', geom: 'polygon', label: 'Terrace', group: 'paved' },
  lawn: { kind: 'landuse', geom: 'polygon', label: 'Lawn', group: 'green' },
  planting: { kind: 'landuse', geom: 'polygon', label: 'Planting bed', group: 'green' },
  fence: { kind: 'fence', geom: 'line', label: 'Fence', group: null },
  tree: { kind: 'tree', geom: 'point', label: 'Tree', group: null },
} as const;
export type GardenKind = keyof typeof GARDEN;
export const GARDEN_KINDS = Object.keys(GARDEN) as GardenKind[];
/** The garden kind of a drawn feature (null for imported context: neighbours, roads, OSM trees). */
export function gardenKindOf(f: { attrs?: Record<string, string>; source?: { policy?: string; connector?: string } }): GardenKind | null {
  // only what was drawn by hand: an imported OSM road tagged surface=paved is context, not our driveway
  if (f.source && f.source.policy !== 'drawn' && f.source.connector !== 'drawn') return null;
  const s = f.attrs?.surface;
  if (s === 'paved') return 'driveway';
  return s && Object.hasOwn(GARDEN, s) ? s as GardenKind : null;
}

// ---------- Land items (2026-12-10: Land split into layer items) ----------
// Land is a family of items, each with its own part: Plot (this type, 'site.yaml': parcels, placement, setbacks, local
// plan), Map (base layers), Terrain (height grid + level areas), Surroundings (neighbouring buildings, roads, trees,
// utilities) and Garden (what is drawn by hand). They exchange data only through contracts; the Plot's own part still
// accepts terrain / features / layers / pads so older projects open and old History replays (the shell moves them into
// the items when the workspace opens – ./split.ts).
export const LAND = {
  plot: 'myhouse.site', map: 'myhouse.map', terrain: 'myhouse.terrain', surroundings: 'myhouse.surroundings', garden: 'myhouse.garden',
} as const;
export type LandKind = keyof typeof LAND;
export const LAND_KINDS = Object.keys(LAND) as LandKind[];
export const landKindOf = (typeId: string): LandKind | null => (LAND_KINDS.find(k => LAND[k] === typeId) ?? null);

export const TERRAIN_PART = 'terrain.yaml', SURROUNDINGS_PART = 'surroundings.yaml', MAP_PART = 'map.yaml', GARDEN_PART = 'garden.yaml';
const dupIds = (what: string) => (xs: { id: string }[], ctx: z.RefinementCtx) => {
  const s = new Set<string>(); for (const x of xs) { if (s.has(x.id)) ctx.addIssue({ code: 'custom', message: `duplicate ${what} id ${x.id}` }); s.add(x.id); }
};
export const TerrainItemSchema = z.object({
  terrain: TerrainPart.nullable().default(null),
  pads: z.array(PadPart).max(MAX_PADS).default([]),
}).superRefine((p, ctx) => dupIds('level area')(p.pads, ctx));
export type TerrainItem = z.infer<typeof TerrainItemSchema>;
export const FeaturesItemSchema = z.object({ features: z.array(FeaturePart).max(5000).default([]) }).superRefine((p, ctx) => dupIds('feature')(p.features, ctx));
export type FeaturesItem = z.infer<typeof FeaturesItemSchema>;
export const MapItemSchema = z.object({ layers: z.array(LayerPart).max(40).default([]) }).superRefine((p, ctx) => dupIds('layer')(p.layers, ctx));
export type MapItem = z.infer<typeof MapItemSchema>;

/** Part path and the Plot fields each item owns. */
export const ITEM_PART: Record<Exclude<LandKind, 'plot'>, { path: string; fields: readonly ('terrain' | 'pads' | 'features' | 'layers')[] }> = {
  map: { path: MAP_PART, fields: ['layers'] },
  terrain: { path: TERRAIN_PART, fields: ['terrain', 'pads'] },
  surroundings: { path: SURROUNDINGS_PART, fields: ['features'] },
  garden: { path: GARDEN_PART, fields: ['features'] },
};
