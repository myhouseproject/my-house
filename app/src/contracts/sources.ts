// Source-side contracts: files, PDF pages, survey measurements, scaled underlays, images, PDF documents.
import { z } from 'zod';
import { BlobPath, Mat3, PayloadStatus, Pt2, ReadingStatusSchema, Sha256Hex, defineContract, keyBy, statusOfCollection, statusOfPayload, weakest } from './common';

// ---------- FileSet@1 ----------
export const FileSetSchema = z.object({
  files: z.array(z.object({
    blob: BlobPath, name: z.string(), mime: z.string(), size: z.number().int().nonnegative(), sha256: Sha256Hex,
    pages: z.number().int().positive().optional(),
  })),
  status: PayloadStatus,
});
export type FileSet = z.infer<typeof FileSetSchema>;
export const FileSet = defineContract({
  id: 'FileSet', version: '1.0.0', schema: FileSetSchema, collection: 'files', key: keyBy('blob'), statusOf: statusOfPayload,
  description: 'Files held by a Documents component (blob refs + metadata).',
});

// ---------- PdfPageSet@1 ----------
export const PdfPageSetSchema = z.object({
  pages: z.array(z.object({
    blob: BlobPath, page: z.number().int().positive(), sizePt: Pt2, vector: z.boolean().optional(),
  })),
  status: PayloadStatus,
});
export type PdfPageSet = z.infer<typeof PdfPageSetSchema>;
export const PdfPageSet = defineContract({
  id: 'PdfPageSet', version: '1.0.0', schema: PdfPageSetSchema, collection: 'pages', statusOf: statusOfPayload,
  key: r => { const p = r as { blob?: string; page?: number }; return `${p?.blob ?? ''}#${p?.page ?? ''}`; },
  description: 'Individual PDF pages addressable for underlays and sheets.',
});

// ---------- Measurements@1 ----------
// Fits today's survey data (doc/schema.ts Spec/Measurement): key, label, value (mm), status incl. to_verify,
// expression as written by the contractor ('75+100+90cm'), note, pin on the evidence photo [x %, y %].
export const ReadingSchema = z.object({
  key: z.string().min(1),
  label: z.string(),
  value_mm: z.number(),
  status: ReadingStatusSchema,
  datum: z.enum(['core', 'finished', 'centerline', 'floor', 'world']).optional(),
  expression: z.string().optional(),
  note: z.string().optional(),
  pin: z.tuple([z.number().min(0).max(100), z.number().min(0).max(100)]).optional(),
  evidence: z.string().optional(),
});
export type Reading = z.infer<typeof ReadingSchema>;
export const MeasurementsSchema = z.object({
  spec: z.object({ id: z.string(), source: z.string().optional(), evidence: z.string().optional(), note: z.string().optional() }).optional(),
  readings: z.array(ReadingSchema),
  status: PayloadStatus,
}).superRefine((m, ctx) => {
  const seen = new Set<string>();
  for (const r of m.readings) {
    if (seen.has(r.key)) ctx.addIssue({ code: 'custom', message: `duplicate reading key ${r.key}`, path: ['readings'] });
    seen.add(r.key);
  }
});
export type Measurements = z.infer<typeof MeasurementsSchema>;
export const Measurements = defineContract({
  id: 'Measurements', version: '1.0.0', schema: MeasurementsSchema, collection: 'readings', key: keyBy('key'),
  statusOf: statusOfCollection('readings'),
  description: 'Survey readings in mm with provenance status (to_verify allowed), expression and photo pin.',
});

/** Adapter from today's survey spec (doc/schema.ts Spec) – structural, so contracts never import doc/. */
export function measurementsFromSpec(spec: {
  id: string; source?: string; evidence?: string; note?: string;
  measurements: { key: string; label: string; value: number; status: Reading['status']; expression?: string; note?: string; pin?: [number, number] }[];
}): Measurements {
  return {
    spec: { id: spec.id, ...(spec.source ? { source: spec.source } : {}), ...(spec.evidence ? { evidence: spec.evidence } : {}), ...(spec.note ? { note: spec.note } : {}) },
    readings: spec.measurements.map(m => ({
      key: m.key, label: m.label, value_mm: m.value, status: m.status,
      ...(m.expression ? { expression: m.expression } : {}), ...(m.note ? { note: m.note } : {}), ...(m.pin ? { pin: m.pin } : {}),
    })),
  };
}

// ---------- ScaledUnderlay@1 ----------
export const ScaledUnderlaySchema = z.object({
  blob: BlobPath,
  page: z.number().int().positive(),
  transform: Mat3,                                  // px → mm
  crop: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),   // x, y, w, h in px
  opacity: z.number().min(0).max(1),
  calibration: z.object({ a: Pt2, b: Pt2, distance_mm: z.number().positive(), residual_mm: z.number().nonnegative() }),
  status: PayloadStatus,
});
export type ScaledUnderlay = z.infer<typeof ScaledUnderlaySchema>;
export const ScaledUnderlay = defineContract({
  id: 'ScaledUnderlay', version: '1.0.0', schema: ScaledUnderlaySchema,
  statusOf: p => weakest([p.status]),
  description: 'A calibrated raster/PDF page placed in project millimetres.',
});

// ---------- Image@1 ----------
export const ImageSchema = z.object({
  blob: BlobPath, mime: z.string(), width_px: z.number().int().positive(), height_px: z.number().int().positive(),
  sha256: Sha256Hex.optional(), caption: z.string().optional(), status: PayloadStatus,
});
export type ImagePayload = z.infer<typeof ImageSchema>;
export const Image = defineContract({
  id: 'Image', version: '1.0.0', schema: ImageSchema, statusOf: statusOfPayload,
  description: 'A raster image (render, photo) as a blob ref with metadata.',
});

// ---------- PdfDocument@1 ----------
export const PdfDocumentSchema = z.object({
  blob: BlobPath, pages: z.number().int().positive(), title: z.string().optional(), sha256: Sha256Hex.optional(),
  revision: z.string().optional(), status: PayloadStatus,
});
export type PdfDocumentPayload = z.infer<typeof PdfDocumentSchema>;
export const PdfDocument = defineContract({
  id: 'PdfDocument', version: '1.0.0', schema: PdfDocumentSchema, statusOf: statusOfPayload,
  description: 'A generated or issued PDF (sheet set) as a blob ref with metadata.',
});
