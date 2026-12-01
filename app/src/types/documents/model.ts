// Documents – part schema and the private shapes of the contracts it publishes (FileSet@1 / 1.1 superset,
// PdfPageSet@1). files.yaml stays version 1 (additive optional fields): each entry is the CURRENT version of a file;
// uploading a file with the same name pushes the current one onto `history` (newest first) – the version stack
// (E12-F01-S03). Old files and the legacy migration (migrate/legacy.ts writes files/1) keep working unchanged.
import { z } from 'zod';
import { ReadingStatusSchema } from '../../sdk';

export const PdfPage = z.object({ sizePt: z.tuple([z.number().positive(), z.number().positive()]), vector: z.boolean().optional() });
export type PdfPage = z.infer<typeof PdfPage>;

export const KINDS = ['drawing', 'photo', 'scan', 'offer', 'price-list', 'invoice', 'datasheet', 'model', 'other'] as const;
export type Kind = typeof KINDS[number];
export const KIND_LABEL: Record<Kind, { pl: string; en: string }> = {
  drawing: { pl: 'Rysunek / projekt', en: 'Drawing' }, photo: { pl: 'Zdjęcie', en: 'Photo' }, scan: { pl: 'Skan / szkic', en: 'Scan' },
  offer: { pl: 'Oferta / wycena', en: 'Quote' }, 'price-list': { pl: 'Cennik', en: 'Price list' }, invoice: { pl: 'Faktura / zamówienie', en: 'Invoice' },
  datasheet: { pl: 'Karta techniczna', en: 'Datasheet' }, model: { pl: 'Model 3D', en: '3D model' }, other: { pl: 'Inny', en: 'Other' },
};

const Sha = z.string().regex(/^[0-9a-f]{64}$/);
/** An earlier version of a file (kept in the stack). */
export const FileVersion = z.object({
  path: z.string().min(1), name: z.string().min(1), mime: z.string(), size: z.number().int().nonnegative(), sha256: Sha,
  added: z.string().optional(), pages: z.array(PdfPage).optional(), note: z.string().optional(),
});
export type FileVersion = z.infer<typeof FileVersion>;

export const FileEntry = z.object({
  path: z.string().min(1),                       // store path of the blob (current version)
  name: z.string().min(1),                       // original file name (stack key, case-insensitive)
  mime: z.string(),
  size: z.number().int().nonnegative(),
  sha256: Sha,
  added: z.string().optional(),                  // ISO date
  note: z.string().optional(),
  pages: z.array(PdfPage).optional(),            // PDF pages (when known)
  source: z.string().optional(),                 // legacy evidence id (blobs/manifest.yaml sources), kept by the migration
  status: ReadingStatusSchema.optional(),        // provenance of the document (e.g. 'ordered' for an order confirmation)
  // R2 (additive)
  tags: z.array(z.string().min(1).max(40)).optional(),
  kind: z.enum(KINDS).optional(),
  history: z.array(FileVersion).optional(),      // older versions, newest first
});
export type FileEntry = z.infer<typeof FileEntry>;

export const FilesPart = z.object({ files: z.array(FileEntry) });
export type FilesPart = z.infer<typeof FilesPart>;
export const FILES = 'files.yaml';
export const ICON = 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6';

/** Stack key: same file name (case-insensitive, trimmed) = same file. */
export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const versionCount = (f: FileEntry) => 1 + (f.history?.length ?? 0);

/** FileSet@1 payload (+1.1 fields). */
export interface FileSet { files: { blob: string; name: string; mime: string; size: number; sha256: string; pages?: number; id?: string; version?: number; versions?: number; tags?: string[]; kind?: Kind; added?: string; status?: z.infer<typeof ReadingStatusSchema> }[] }
/** PdfPageSet@1 payload. */
export interface PdfPageSet { pages: { blob: string; page: number; sizePt: [number, number]; vector?: boolean }[] }
