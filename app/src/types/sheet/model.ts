// Drawing sheet set (E28-F01-S01..S06): part schema and the private shapes of consumed contracts.
import { z } from 'zod';
import type { ReadingStatus } from '../../sdk';
import type { SurfaceFinish } from '../../contracts/r2';

export const SHEETS = 'sheets.yaml';
export const ICON = 'M5 3h14v18H5zM5 17h14M9 7h6';

const Size = z.enum(['A4', 'A3', 'A2']);
const Orientation = z.enum(['landscape', 'portrait']);
export const TEMPLATES = ['tiling', 'permit', 'electrical', 'client'] as const;
export const SCALE_PRESETS = [10, 20, 25, 50, 100, 200] as const;

export const ViewportSchema = z.object({
  id: z.string().min(1),
  /** input connector id the Drawing2D comes from ('c-view', 'c-view-2'). */
  connector: z.string().min(1),
  /** paper position of the viewport centre (mm from the sheet's top-left) and its size. */
  x: z.number(), y: z.number(), w: z.number().positive(), h: z.number().positive(),
  scale: z.number().positive(),
  /** model-space centre and crop (null = whole drawing). */
  center: z.tuple([z.number(), z.number()]).nullable().default(null),
  crop: z.tuple([z.number(), z.number(), z.number(), z.number()]).nullable().default(null),
  hidden: z.array(z.string()).default([]),
  title: z.string().optional(),
});
export type ViewportPart = z.infer<typeof ViewportSchema>;

export const TablePlacementSchema = z.object({ id: z.string().min(1), connector: z.string().min(1), x: z.number(), y: z.number(), w: z.number().positive() });

export const SheetSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  size: Size.optional(),
  orientation: Orientation.optional(),
  viewports: z.array(ViewportSchema).default([]),
  tables: z.array(TablePlacementSchema).default([]),
});
export type SheetPart = z.infer<typeof SheetSchema>;

/** Compact per-source summary recorded at issue, for "source changed since issue: Cladding (2 cuts)". */
export const SourceSummarySchema = z.object({
  digest: z.string(),
  records: z.record(z.object({ digest: z.string(), w: z.number().optional(), h: z.number().optional(), pieces: z.number().optional(), cuts: z.number().optional(), cutSig: z.string().optional() })).default({}),
});
export type SourceSummary = z.infer<typeof SourceSummarySchema>;

export const RevisionSchema = z.object({
  id: z.string().min(1),                 // 'A', 'B'…
  at: z.string(), by: z.string(),
  note: z.string().default(''),
  provisional: z.boolean().default(false),
  sources: z.record(SourceSummarySchema).default({}),     // connector id → summary
  pdf: z.object({ blob: z.string(), pages: z.number().int().positive(), sha256: z.string().optional() }).optional(),
});
export type Revision = z.infer<typeof RevisionSchema>;

export const SheetSetSchema = z.object({
  title: z.string(),
  room: z.string().default(''),
  author: z.string().default(''),
  template: z.enum(TEMPLATES).default('tiling'),
  units: z.enum(['cm', 'mm']).default('cm'),
  size: Size.default('A3'),
  orientation: Orientation.default('landscape'),
  sheets: z.array(SheetSchema).default([]),
  /** generated tiler pages from FinishLayout inputs (E28-F01-S04). */
  tiler: z.object({ enabled: z.boolean().default(true), option: z.string().nullable().default(null), overview: z.boolean().default(true), quantities: z.boolean().default(true), finishes: z.boolean().default(true) }).default({}),
  revisions: z.array(RevisionSchema).default([]),
});
export type SheetSetPart = z.infer<typeof SheetSetSchema>;

export const emptySheetSet = (title = 'Arkusze'): SheetSetPart => SheetSetSchema.parse({ title });

// ---------- consumed shapes ----------
export interface FinishLayoutIn { options: { id: string; name: string; active: boolean }[]; finishes: SurfaceFinish[]; status?: ReadingStatus }
export interface ProductIn { products?: ProductIn['product'][]; product: { urn: string; id?: string; sku?: string; name: string; nominal?: string; actual_mm?: { w: number; h: number }; pack?: { pcs: number; m2?: number } }; status?: ReadingStatus }
export interface SurfaceSetIn { surfaces: { urn: string; room: string; kind: string; polygon2d: [number, number][]; holes: [number, number][][]; openings?: { urn: string; x: number; y: number; w: number; h: number }[]; status: ReadingStatus }[] }
export interface TableIn { title?: string | { pl: string; en: string }; columns: { id: string; label: string | { pl: string; en: string }; type: string; unit?: string; digits?: number }[]; rows: { id: string; cells: Record<string, string | number | boolean | null>; status?: ReadingStatus }[]; totals?: Record<string, string | number | boolean | null>; status?: ReadingStatus }

/** Sheet output payload: PdfDocument@1 plus the review extras the editor shows. */
export interface SheetOutput {
  blob: string; pages: number; title?: string; revision?: string; status?: ReadingStatus;
  sheets: { id: string; title: string; kind: string; size: string }[];
  stale: { connector: string; changes: string[]; cuts: number }[];
  preflight: { urn: string; label: string; status: string; sheet?: string }[];
}
