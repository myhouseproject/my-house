// Drawing sheet set (E28-F01-S01..S06): part schema and the private shapes of consumed contracts.
import { z } from 'zod';
import type { ReadingStatus } from '../../sdk';
import type { SurfaceFinish } from '../../contracts/r2';

export const SHEETS = 'sheets.yaml';
export const ICON = 'M5 3h14v18H5zM5 17h14M9 7h6';

const Size = z.enum(['A4', 'A3', 'A2']);
const Orientation = z.enum(['landscape', 'portrait']);
export const TEMPLATES = ['tiling', 'permit', 'electrical', 'client', 'working'] as const;
/** Standard drawing scales (PN-EN ISO 5455): the only ones the sheets offer and the automatic layout picks. */
export const SCALE_PRESETS = [10, 20, 25, 50, 100, 200, 500] as const;
/** Scales tried when a drawing does not fit at the preferred one (largest first that fits) – standard scales only,
 *  never 1:75 / 1:150 / 1:250 (architect finding D2/M2). */
export const FIT_SCALES = [10, 20, 25, 50, 100, 200, 500, 1000] as const;
export const isStandardScale = (s: number) => (FIT_SCALES as readonly number[]).includes(s);
/** Paper sizes in growing order: a drawing that does not fit at its preferred scale goes on a larger sheet first. */
export const SIZES = ['A4', 'A3', 'A2'] as const;
/** Design stage of the set (drives the title block and the 'provisional' watermark). */
export const STAGES = ['concept', 'permit', 'construction', 'survey'] as const;
export type Stage = typeof STAGES[number];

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
  /** project name in the title block (empty = the workspace name). */
  project: z.string().default(''),
  room: z.string().default(''),
  /** round 7 (additive): site address (after the project name) and the investor / client on the title block. */
  address: z.string().default(''),
  client: z.string().default(''),
  author: z.string().default(''),
  /** design stage; unset = Projekt budowlany (old sets keep working). */
  stage: z.enum(STAGES).optional(),
  /** the user marks the issue as preliminary: 'WSTĘPNY' watermark whatever the stage. */
  preliminary: z.boolean().default(false),
  template: z.enum(TEMPLATES).default('tiling'),
  units: z.enum(['cm', 'mm']).default('cm'),
  size: Size.default('A3'),
  orientation: Orientation.default('landscape'),
  sheets: z.array(SheetSchema).default([]),
  /** generated tiler pages from FinishLayout inputs (E28-F01-S04). */
  tiler: z.object({ enabled: z.boolean().default(true), option: z.string().nullable().default(null), overview: z.boolean().default(true), quantities: z.boolean().default(true), finishes: z.boolean().default(true) }).default({}),
  revisions: z.array(RevisionSchema).default([]),
  /** Digest of each placed source (connector id → digestOf(payload)) when it was placed or last reviewed: a source
   *  whose digest differs puts the sheets that show it in the "To review" state (ux-v2 §7). Additive. */
  seen: z.record(z.string()).default({}),
});
export type SheetSetPart = z.infer<typeof SheetSetSchema>;

export const emptySheetSet = (title = 'Sheets'): SheetSetPart => SheetSetSchema.parse({ title, template: 'working' });   // new sets show everything (furniture, fixtures); tiling stays the default for old parts

export const stageOf = (part: Pick<SheetSetPart, 'stage'>): Stage => part.stage ?? 'permit';
/** Sheet number as drawn ('A01' → 'A-01'); generated page ids stay as they are. */
export const sheetNo = (id: string) => id.replace(/^([A-Z])(\d+)$/, '$1-$2');

/** The measured-vs-assumed watermark belongs to as-built surveys: it is required only when the set is an
 *  Inwentaryzacja and the sheets show assumed / unverified values. Design values drawn in a plan are the design
 *  ('z projektu'), not assumptions. `preliminary` (user's choice) always stamps the sheets. */
export function watermarkOf(part: Pick<SheetSetPart, 'stage' | 'preliminary'>, preflight: readonly { status: string }[]): { required: boolean; assumed: boolean; stamp: boolean } {
  const assumed = stageOf(part) === 'survey' && preflight.some(p => p.status === 'assumed' || p.status === 'to_verify');
  return { required: assumed, assumed, stamp: part.preliminary || assumed };
}

// ---------- consumed shapes ----------
export interface FinishLayoutIn { options: { id: string; name: string; active: boolean }[]; finishes: SurfaceFinish[]; status?: ReadingStatus }
export interface ProductIn { products?: ProductIn['product'][]; product: { urn: string; id?: string; sku?: string; name: string; nominal?: string; actual_mm?: { w: number; h: number }; pack?: { pcs: number; m2?: number } }; status?: ReadingStatus }
export interface SurfaceSetIn { surfaces: { urn: string; room: string; kind: string; polygon2d: [number, number][]; holes: [number, number][][]; openings?: { urn: string; x: number; y: number; w: number; h: number }[]; /** SurfaceSet@1.3 */ roomCode?: string; roomName?: string; status: ReadingStatus }[] }
export interface TableIn { title?: string | { pl: string; en: string }; columns: { id: string; label: string | { pl: string; en: string }; type: string; unit?: string; digits?: number }[]; rows: { id: string; cells: Record<string, string | number | boolean | null>; status?: ReadingStatus }[]; totals?: Record<string, string | number | boolean | null>; /** Table@1.3 */ totalsAt?: 'top' | 'bottom'; status?: ReadingStatus }

/** Sheet output payload: PdfDocument@1 plus the review extras the editor shows. */
export interface SheetOutput {
  blob: string; pages: number; title?: string; revision?: string; status?: ReadingStatus;
  sheets: { id: string; title: string; kind: string; size: string }[];
  stale: { connector: string; changes: string[]; cuts: number }[];
  preflight: { urn: string; label: string; status: string; sheet?: string }[];
  /** stage of the set and whether its sheets carry the 'provisional' watermark (survey + assumed, or preliminary). */
  stage?: Stage;
  watermark?: boolean;
  /** placed views: fit on the sheet, standard scale, and the fix (ux-v2 S4c "Check before print"). */
  views?: ViewFit[];
  /** placed sources that changed since they were placed / last reviewed → their sheets are "To review". */
  review?: { connector: string; sheets: string[]; digest: string }[];
}
export interface ViewFit { sheet: string; id: string; title: string; scale: number; fits: boolean; standard: boolean; fix?: { scale: number; w?: number; h?: number; x: number; y: number } }

/** #878: what a sheet shows – placed drawings and placed schedules both count as "drawings" in its description. */
export const drawingsOn = (sheet: { viewports?: unknown[]; tables?: unknown[] }) => (sheet.viewports?.length ?? 0) + (sheet.tables?.length ?? 0);
