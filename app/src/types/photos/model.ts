// Photos & scans (Zdjęcia i skany, E12-F02-S01) – part schema. Each photo: blob, EXIF date, caption, tags, the pin
// on the plan where it was taken (project mm, level) and the camera direction, links to element URNs (rooms,
// walls, surfaces…) and annotations drawn on the photo (arrow, text, measurement overlay) in image fractions 0..1.
import { z } from 'zod';
import { ReadingStatusSchema } from '../../sdk';

export const PHOTOS = 'photos.yaml';
export const ICON = 'M4 8h4l2-3h4l2 3h4v11H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z';

const Frac = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]);
const Pt = z.tuple([z.number().finite(), z.number().finite()]);

export const Annotation = z.object({
  id: z.string().regex(/^a\d+$/),
  kind: z.enum(['arrow', 'text', 'measure', 'circle']),
  a: Frac,
  b: Frac.optional(),                               // arrow head / measure end / circle radius point
  text: z.string().max(500).optional(),
  value_mm: z.number().positive().optional(),       // measurement overlay: the real length written on the photo
  status: ReadingStatusSchema.optional(),           // 'measured' for a tape reading visible on the photo
});
export type Annotation = z.infer<typeof Annotation>;

export const Photo = z.object({
  id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/).max(64),
  path: z.string().min(1), name: z.string().min(1), mime: z.string(), size: z.number().int().nonnegative(), sha256: z.string().regex(/^[0-9a-f]{64}$/),
  takenAt: z.string().optional(),                   // ISO from EXIF DateTimeOriginal (or upload date)
  orientation: z.number().int().min(1).max(8).optional(),   // EXIF orientation (1 = upright)
  width: z.number().int().positive().optional(), height: z.number().int().positive().optional(),
  caption: z.string().max(1000).optional(),
  kind: z.enum(['photo', 'scan']).default('photo'),
  tags: z.array(z.string().min(1).max(40)).default([]),
  level: z.string().optional(),
  pin: Pt.optional(),
  heading_deg: z.number().min(0).lt(360).optional(),
  elements: z.array(z.string().min(1)).default([]),
  annotations: z.array(Annotation).default([]),
  status: ReadingStatusSchema.optional(),
});
export type Photo = z.infer<typeof Photo>;

export const PhotosPart = z.object({ photos: z.array(Photo) }).superRefine((p, ctx) => {
  const ids = new Set<string>();
  for (const x of p.photos) { if (ids.has(x.id)) ctx.addIssue({ code: 'custom', message: `duplicate photo id ${x.id}` }); ids.add(x.id); }
});
export type PhotosPart = z.infer<typeof PhotosPart>;

export const isHeic = (p: { mime?: string; name?: string }) => /heic|heif/i.test(p.mime ?? '') || /\.(heic|heif)$/i.test(p.name ?? '');

/** Next free photo id 'f<n>'. */
export function nextPhotoId(part: PhotosPart): string {
  const used = new Set(part.photos.map(p => p.id));
  let n = part.photos.length + 1;
  while (used.has('f' + n)) n++;
  return 'f' + n;
}
export function nextAnnotationId(p: Photo): string {
  const used = new Set(p.annotations.map(a => a.id));
  let n = p.annotations.length + 1;
  while (used.has('a' + n)) n++;
  return 'a' + n;
}

/** Inputs consumed: Geometry.Level (walls, rooms) for the pin map. */
export interface LevelGeom {
  level: { id: string; name?: string };
  walls: { urn: string; footprint: [number, number][] }[];
  rooms: { urn: string; polygon: [number, number][]; name?: string; number?: number }[];
  openings?: { urn: string; footprint: [number, number][]; type: string }[];
}
