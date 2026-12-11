// R2 FROZEN contract (tech lead): FinishLayout@1 – the cladding result per surface. Producer: cladding plugin
// (agent A, tiles). Consumers: drawings/sheets (tiler sheet set, room unfoldings), the 3D model (tiles on surfaces),
// schedules, costs. All geometry in the SURFACE's own frame (SurfaceSet polygon2d frame, mm, u right, v up, origin
// at the start corner); 3D placement comes from the surface frame3d. Additive changes only (minor version bumps).
import { z } from 'zod';
import { PayloadStatus, Polygon, ReadingStatusSchema, Urn, defineContract, statusOfCollection } from './common';

const Pt = z.tuple([z.number(), z.number()]);

export const FinishPieceSchema = z.object({
  id: z.string(),                                   // stable within a surface layout: 'r3c7' (row/column) or 'p12'
  outline: Polygon,                                 // clipped tile/board outline in the surface frame (mm)
  full: z.boolean(),                                // uncut piece
  cut: z.object({                                   // only for cut pieces
    minDim_mm: z.number().nonnegative(),            // smallest dimension of the cut piece
    small: z.boolean(),                             // below the minimum cut rule
    kind: z.enum(['straight', 'L', 'notch', 'diagonal', 'complex']),
    reuseOf: z.string().optional(),                 // piece id whose offcut is reused
  }).optional(),
  product: z.string(),                              // product id (ProductRef / library)
  rotationDeg: z.number().default(0),
  seed: z.number().int().optional(),                // texture variation seed for realistic rendering
});

export const FinishBandSchema = z.object({
  id: z.string(),                                   // 'B1'
  kind: z.enum(['tiles', 'boards', 'paint', 'plaster', 'panel', 'none']),
  product: z.string().optional(),
  from_mm: z.number(), to_mm: z.number(),           // band in v (height) for walls, whole surface for floors/ceilings
  pattern: z.string().optional(),                   // PatternLibrary id: 'grid', 'brick-1/2', 'brick-1/3', 'herringbone', 'chevron', …
  origin: Pt.optional(),                            // grid origin (start point) in the surface frame
  rotationDeg: z.number().default(0),
  joint: z.object({ width_mm: z.number().nonnegative(), color: z.string().optional() }).optional(),
  direction: z.enum(['u', 'v']).optional(),         // boards: laying direction
});

export const SurfaceFinishSchema = z.object({
  surface: Urn,                                     // 'plan-ground#R07.S2' – a SurfaceSet record
  room: Urn,
  option: z.string().default('A'),                  // option id inside the cladding component ('A','B','C')
  outline: Polygon,                                 // surface outline used (finished datum)
  holes: z.array(Polygon).default([]),
  bands: z.array(FinishBandSchema),
  pieces: z.array(FinishPieceSchema).default([]),   // empty for paint/plaster
  startCorner: z.string().optional(),               // named corner the dimensions are measured from ('N1')
  quantities: z.array(z.object({
    product: z.string(), area_m2: z.number(), pieces: z.number().int(), fullPieces: z.number().int(),
    cutPieces: z.number().int(), smallCuts: z.number().int(), boxes: z.number().int().optional(),
    wastePct: z.number(), adhesive_kg: z.number().optional(), grout_kg: z.number().optional(),
  })).default([]),
  status: ReadingStatusSchema,                      // weakest of surface geometry and finish decisions
});
export type SurfaceFinish = z.infer<typeof SurfaceFinishSchema>;

export const FinishLayoutSchema = z.object({
  options: z.array(z.object({ id: z.string(), name: z.string(), active: z.boolean() })).default([{ id: 'A', name: 'A', active: true }]),
  finishes: z.array(SurfaceFinishSchema),
  status: PayloadStatus,
});
export type FinishLayout = z.infer<typeof FinishLayoutSchema>;
export const FinishLayout = defineContract({
  id: 'FinishLayout', version: '1.0.0', schema: FinishLayoutSchema, collection: 'finishes',
  key: (r: unknown) => { const f = r as SurfaceFinish; return `${f.surface}|${f.option}`; }, statusOf: statusOfCollection('finishes'),
  description: 'Cladding result per surface and option: bands, clipped pieces with cut analysis, quantities (surface frame, mm).',
});

// ---------- FinishLayout@1.1.0 (additive; producer agent A, approved by the tech lead) ----------
// The cladding component became the full Finishes component (floors, walls, ceilings, trims). Additive only: every
// 1.0 payload is a valid 1.1 payload; consumers that know 1.0 ignore the new keys.
//   bands[].kind      + wallpaper, slats, carpet, resin (epoxy / microcement / seamless), ceiling (plasterboard,
//                       suspended, stretch, slat and acoustic systems), veneer (stone / brick)
//   bands[].finish    product family detail: 'laminate' | 'vinyl' | 'engineered' | 'stone' | 'microcement' | …
//   bands[].colour    { system: 'NCS' | 'RAL' | 'manufacturer' | 'hex', code, hex? } (paint, plaster, joint stays in joint)
//   bands[].module    slats / panels / wallpaper: { width_mm, gap_mm?, length_mm?, repeat_mm?, match? }
//   bands[].ceiling   { system, drop_mm?, levels?, cove?: { width_mm, led }, hatches? }
//   bands[].layers    floor build-up below the finish, bottom → top: { material, thickness_mm, product? }
//   finishedLevel_mm  floors: sum of the build-up + finish thickness above the structural slab
//   expansionGap_mm   floors: perimeter gap
//   trims[]           { kind: skirting | cornice | edge | corner_bead | transition, product?, length_m, height_mm?,
//                       profile?, corners? }
const Colour = z.object({ system: z.enum(['NCS', 'RAL', 'manufacturer', 'hex']), code: z.string(), hex: z.string().optional() });
export const FinishBandSchemaV1_1 = FinishBandSchema.extend({
  kind: z.enum(['tiles', 'boards', 'paint', 'plaster', 'panel', 'none', 'wallpaper', 'slats', 'carpet', 'resin', 'ceiling', 'veneer']),
  finish: z.string().optional(),
  colour: Colour.optional(),
  module: z.object({ width_mm: z.number().positive(), gap_mm: z.number().nonnegative().optional(), length_mm: z.number().positive().optional(), repeat_mm: z.number().nonnegative().optional(), match: z.enum(['straight', 'offset', 'random']).optional() }).optional(),
  ceiling: z.object({ system: z.enum(['plasterboard', 'suspended', 'stretch', 'slats', 'acoustic']), drop_mm: z.number().nonnegative().optional(), levels: z.number().int().positive().optional(), cove: z.object({ width_mm: z.number().positive(), led: z.boolean() }).optional(), hatches: z.number().int().nonnegative().optional() }).optional(),
  layers: z.array(z.object({ material: z.string(), thickness_mm: z.number().nonnegative(), product: z.string().optional() })).optional(),
});
export const FinishTrimSchema = z.object({
  kind: z.enum(['skirting', 'cornice', 'edge', 'corner_bead', 'transition']),
  product: z.string().optional(), length_m: z.number().nonnegative(), height_mm: z.number().positive().optional(), profile: z.string().optional(), corners: z.number().int().nonnegative().optional(),
});
export const SurfaceFinishSchemaV1_1 = SurfaceFinishSchema.extend({
  bands: z.array(FinishBandSchemaV1_1),
  finishedLevel_mm: z.number().optional(),
  expansionGap_mm: z.number().nonnegative().optional(),
  trims: z.array(FinishTrimSchema).optional(),
  // what stands on the floor or against the wall (furnishing placements seen on this surface, surface frame): the
  // tiler sheets draw and dimension them so the cuts and joints can be checked against the vanity, WC, tub, …
  fixtures: z.array(z.object({ urn: z.string(), label: z.string(), u0: z.number(), u1: z.number(), v0: z.number(), v1: z.number(), hung: z.boolean(), outline: Polygon.optional() })).optional(),
});
export type SurfaceFinishV1_1 = z.infer<typeof SurfaceFinishSchemaV1_1>;
export const FinishLayoutSchemaV1_1 = FinishLayoutSchema.extend({ finishes: z.array(SurfaceFinishSchemaV1_1) });
export type FinishLayoutV1_1 = z.infer<typeof FinishLayoutSchemaV1_1>;
export const FinishLayoutV1_1 = defineContract({
  id: 'FinishLayout', version: '1.1.0', schema: FinishLayoutSchemaV1_1, collection: 'finishes',
  key: (r: unknown) => { const f = r as SurfaceFinish; return `${f.surface}|${f.option}`; }, statusOf: statusOfCollection('finishes'),
  description: 'Finishes per surface and option (floors, walls, ceilings): bands of any finish kind with build-up, colour, module and ceiling system, clipped pieces with cut analysis, trims, quantities (surface frame, mm).',
});
export const FINISH_LAYOUT_CHANGELOG = { version: '1.1.0', note: 'Additive (R2, agent A, approved by the tech lead): band kinds wallpaper/slats/carpet/resin/ceiling/veneer, band finish/colour/module/ceiling/layers, finish finishedLevel_mm/expansionGap_mm/trims[]/fixtures[] – the Finishes component covers floors, walls, ceilings and trims.' };
