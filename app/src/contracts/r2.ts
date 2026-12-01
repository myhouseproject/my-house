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
