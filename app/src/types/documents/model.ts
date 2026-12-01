// Documents – part schema and the private shapes of the contracts it publishes (FileSet@1, PdfPageSet@1).
// The canonical zod contracts live in app/src/contracts (Engine agent); these mirror system-design §1.5.
import { z } from 'zod';
import { ReadingStatusSchema } from '../../sdk';

export const PdfPage = z.object({ sizePt: z.tuple([z.number().positive(), z.number().positive()]), vector: z.boolean().optional() });

export const FileEntry = z.object({
  path: z.string().min(1),                       // store path of the blob
  name: z.string().min(1),                       // original file name
  mime: z.string(),
  size: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  added: z.string().optional(),                  // ISO date
  note: z.string().optional(),
  pages: z.array(PdfPage).optional(),            // PDF pages (when known)
  source: z.string().optional(),                 // legacy evidence id (blobs/manifest.yaml sources), kept by the migration
  status: ReadingStatusSchema.optional(),        // provenance of the document (e.g. 'ordered' for an order confirmation)
});
export type FileEntry = z.infer<typeof FileEntry>;

export const FilesPart = z.object({ files: z.array(FileEntry) });
export type FilesPart = z.infer<typeof FilesPart>;
export const FILES = 'files.yaml';
export const ICON = 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6';

/** FileSet@1 payload. */
export interface FileSet { files: { blob: string; name: string; mime: string; size: number; sha256: string; pages?: number }[] }
/** PdfPageSet@1 payload. */
export interface PdfPageSet { pages: { blob: string; page: number; sizePt: [number, number]; vector?: boolean }[] }
