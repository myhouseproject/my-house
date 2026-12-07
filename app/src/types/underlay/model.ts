// Scaled underlay – part schema and the private shape of ScaledUnderlay@1 (+ the R1 superset fields requested as
// ScaledUnderlay@1.1: page id/name, pages[], scale, provenance – see INTERFACE_REQUESTS "R1 – D").
//
// Coordinates: "px" are page units at scale 1 – PDF points (1/72 in) for PDF pages, natural pixels for images –
// origin top-left, y down (pdf.js viewport at scale 1, rotation 0). Project millimetres keep the same handedness
// (y down = y down); `transform` maps px → mm.
import { z } from 'zod';
import { PageVectors } from './vectors';

export const UNDERLAY = 'underlay.yaml';
export const ICON = 'M4 4h16v16H4zM4 9h16M9 4v16';

const Pt = z.tuple([z.number(), z.number()]);
export type Pt = [number, number];

export const PageSource = z.object({
  kind: z.enum(['pdf', 'image']),
  blob: z.string().min(1),
  page: z.number().int().positive(),            // 1-based PDF page (1 for images)
  size: Pt,                                      // page size in px (pt for PDF)
  name: z.string().optional(),                   // file name, for provenance
});
export type PageSource = z.infer<typeof PageSource>;

export const Pair = z.object({ a: Pt, b: Pt, distance_mm: z.number().positive(), expression: z.string().optional() });
export type Pair = z.infer<typeof Pair>;

export const Calibration = z.object({
  mode: z.enum(['two-point', 'scale-bar', 'declared']),
  pair: Pair.optional(),                         // two-point / scale-bar: the measured pair
  check: Pair.optional(),                        // second pair to verify (residual)
  scale: z.number().positive().optional(),       // declared mode: 1:scale
});
export type Calibration = z.infer<typeof Calibration>;

export const UnderlayPage = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]+$/),
  name: z.string().min(1),                       // 'Rzut parteru'
  source: PageSource,
  calibration: Calibration.optional(),
  declaredScale: z.number().positive().optional(),   // what the drawing states (1:100) – compared with the measured scale
  rotationDeg: z.number().default(0),
  align: z.object({ a: Pt, b: Pt }).optional(),  // line aligned to horizontal (source of rotationDeg)
  anchor: z.object({ px: Pt, mm: Pt }).optional(),   // page point placed at a project point (default: calibration A → 0,0)
  crop: z.tuple([z.number(), z.number(), z.number().positive(), z.number().positive()]).optional(),   // x, y, w, h in px
  opacity: z.number().min(0).max(1).default(0.4),
  locked: z.boolean().default(false),
  vectors: PageVectors.optional(),               // E14-F01-S07: PDF vector snap layer (page px, encoded)
  // S6c (additive): PNG raster of a PDF page (store path + its pixel size), rendered by the editor – what plans draw.
  raster: z.object({ blob: z.string().min(1), size: Pt }).optional(),
});
export type UnderlayPage = z.infer<typeof UnderlayPage>;

export const UnderlayPart = z.object({ pages: z.array(UnderlayPage) }).superRefine((p, ctx) => {
  const seen = new Set<string>();
  for (const x of p.pages) { if (seen.has(x.id)) ctx.addIssue({ code: 'custom', message: `duplicate page id ${x.id}` }); seen.add(x.id); }
});
export type UnderlayPart = z.infer<typeof UnderlayPart>;

/** Provenance carried to everything traced from the underlay (E14-F01-S06). Same shape as sdk ProvenanceSchema,
 *  plus a localized label for the inspector: 'z rysunku (PDF s.7, skala 1:98,7)'. */
export interface UnderlayProvenance {
  status: 'project';
  source_status: 'drawing';
  source_id: string;                             // '<ws>/<component>#<pageId>'
  source: { kind: 'pdf' | 'image'; page: number; scale: number; file: string };
  note: string;                                  // Polish label (as stored in claims/provenance notes)
  label: { pl: string; en: string };
}

/** One calibrated page as published (ScaledUnderlay@1.0 fields + 1.1 superset). */
export interface UnderlayPayload {
  blob: string; page: number;
  transform: number[];                           // row-major Mat3, px → mm
  crop?: [number, number, number, number];
  opacity: number;
  calibration: { a: Pt; b: Pt; distance_mm: number; residual_mm: number };
  status: 'project' | 'assumed';
  // 1.1 superset
  id: string; name: string; kind: 'pdf' | 'image'; size: Pt;
  /** = size, under the names the floor plan's image layer reads (S6c, additive). */
  width: number; height: number;
  /** ScaledUnderlay 1.2: raster of a PDF page (store path) – plans draw this instead of the PDF. */
  image?: string;
  rotationDeg: number; locked: boolean; calibrated: boolean;
  scale: { mmPerPx: number; measured?: number; declared?: number; deviationPct?: number };
  residualPct?: number; rotationResidualDeg?: number;
  provenance: UnderlayProvenance;
  vectors?: { segments: number[]; count: number; truncated: boolean; minLength_mm?: number };
}

/** ScaledUnderlay@1 output: the first page at the top level (1.0 consumers) + every page in `pages` (1.1). */
export type ScaledUnderlayOut = UnderlayPayload & { pages: UnderlayPayload[] };

/** Inputs consumed. */
export interface PdfPageSet { pages: { blob: string; page: number; sizePt: Pt; vector?: boolean }[] }
export interface FileSet { files: { blob: string; name: string; mime: string; size: number; sha256: string; pages?: number }[] }
