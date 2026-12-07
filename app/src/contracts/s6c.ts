// ux-v2 S6c (sources owner) – two additive contract versions. Every older payload stays valid.
//   Measurements@1.1.0    readings[].photo   store path of a site photo of the reading (camera location removed
//                                            before it is stored – sdk/image-clean.ts). Replaces "note: Photo: <path>".
//   ScaledUnderlay@1.2.0  width / height     page size in page px (= size) under the names image layers read;
//                         image              store path of a raster of a PDF page (PNG, rendered by the underlay
//                                            editor) – what a plan draws, since a PDF cannot be drawn as an image.
//                         (top level and every pages[] entry)
import { z } from 'zod';
import { BlobPath, defineContract, keyBy, statusOfCollection, weakest } from './common';
import { MeasurementsSchema, ReadingSchema } from './sources';
import { ScaledUnderlaySchemaV1_1 } from './r2b';

type Obj = z.AnyZodObject;

// ---------- Measurements@1.1.0 ----------
export const ReadingSchemaV1_1 = ReadingSchema.extend({ photo: BlobPath.optional() });
export const MeasurementsSchemaV1_1 = MeasurementsSchema.innerType()
  .extend({ readings: z.array(ReadingSchemaV1_1) })
  .superRefine((m: { readings: { key: string }[] }, ctx) => {
    const seen = new Set<string>();
    for (const r of m.readings) {
      if (seen.has(r.key)) ctx.addIssue({ code: 'custom', message: `duplicate reading key ${r.key}`, path: ['readings'] });
      seen.add(r.key);
    }
  });
export const MeasurementsV1_1 = defineContract({
  id: 'Measurements', version: '1.1.0', schema: MeasurementsSchemaV1_1, collection: 'readings', key: keyBy('key'),
  statusOf: statusOfCollection('readings'),
  description: 'Survey readings in mm with provenance status, expression, photo pin and an optional site photo per reading.',
});

// ---------- ScaledUnderlay@1.2.0 ----------
const extra = { width: z.number().positive().optional(), height: z.number().positive().optional(), image: BlobPath.optional() };
const PageV1_1 = (ScaledUnderlaySchemaV1_1.shape.pages as unknown as z.ZodOptional<z.ZodArray<Obj>>).unwrap().element;
export const ScaledUnderlaySchemaV1_2 = ScaledUnderlaySchemaV1_1.extend({ ...extra, pages: z.array(PageV1_1.extend(extra)).optional() });
export const ScaledUnderlayV1_2 = defineContract({
  id: 'ScaledUnderlay', version: '1.2.0', schema: ScaledUnderlaySchemaV1_2, collection: 'pages', key: keyBy('id'),
  statusOf: p => weakest([p.status, ...(p.pages ?? []).map(x => x.status)]),
  description: 'Calibrated raster/PDF pages placed in project millimetres (1.1) with the page size as width/height and a raster image of PDF pages for plans.',
});

export const S6C_CHANGELOG: Record<string, { version: string; note: string }> = {
  Measurements: { version: '1.1.0', note: 'Additive (S6c, sources owner): optional `readings[].photo` – store path of a site photo of the reading, camera location removed (phone Measure "Add photo").' },
  ScaledUnderlay: { version: '1.2.0', note: 'Additive (S6c, sources owner): optional `width` / `height` (page px, = size) and `image` (store path of a PNG raster of a PDF page) on the payload and every page – the floor plan draws PDF underlays from it.' },
};
