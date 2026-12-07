// Survey – readings part (version 2, extended additively in R1 with optional fields) and the private shape of Measurements@1 (+ the R1 superset fields requested
// as Measurements@1.1, see docs/dev/INTERFACE_REQUESTS.md "R1 – D survey-underlay").
import { z } from 'zod';
import { DatumSchema, ReadingStatusSchema } from '../../sdk';
import type { Json, ReadingStatus } from '../../sdk';

export const READINGS = 'readings.yaml';
export const ICON = 'M4 17 17 4l3 3L7 20H4zM13 8l3 3M8 13l2 2';

export const Pin = z.tuple([z.number().min(0).max(100), z.number().min(0).max(100)]);   // % of photo width/height

/** How a value was obtained (E13-F01-S03). 'drawing' = read off a drawing, not measured on site. */
export const MethodSchema = z.enum(['laser', 'tape', 'drawing', 'lidar']);
export type Method = z.infer<typeof MethodSchema>;

/** What a reading measures on its element. */
export const QuantitySchema = z.enum([
  'length',        // clear length of a wall surface (R01.S1) or a wall run
  'thickness',     // wall core / total thickness (P12)
  'width',         // opening width (D1)
  'offset',        // opening start from a named room corner (D1 from R01.N1)
  'sill', 'head',  // opening heights
  'height',        // clear room height (R01)
  'diagonal',      // room diagonal between two corners (R01 N1→N3) – a check, not a plan parameter
  'other',
]);
export type Quantity = z.infer<typeof QuantitySchema>;

/** Element ids as written in the plan: 'R01', 'R01.S1', 'R01.N1', 'P12', 'P12.1', 'D1'. */
const ElementId = z.string().regex(/^[A-Za-z0-9_.-]+$/);

/** Where on the building a reading belongs (set by phone Capture when the user taps a wall, or by hand). */
export const TargetHint = z.object({
  element: ElementId,
  quantity: QuantitySchema,
  from: ElementId.optional(),                    // corner for 'offset' / first corner of a 'diagonal'
  to: ElementId.optional(),                      // second corner of a 'diagonal'
});
export type TargetHint = z.infer<typeof TargetHint>;

const SketchPt = z.tuple([z.number(), z.number()]);

export const Reading = z.object({
  key: z.string().regex(/^[A-Za-z0-9_.-]+$/),
  label: z.string().min(1),
  value_mm: z.number(),
  status: ReadingStatusSchema,
  datum: DatumSchema.optional(),                 // which face the reading refers to; default 'finished'
  expression: z.string().optional(),            // '75+100+90cm' as written by the contractor
  note: z.string().optional(),
  pin: Pin.optional(),
  // R1 (additive, optional – no part version bump): how much to trust the number (E13-F01-S03)
  method: MethodSchema.optional(),
  by: z.string().optional(),                     // who measured ('owner', 'Jan Kowalski')
  at: z.string().optional(),                     // when (ISO date or date-time)
  device: z.string().optional(),                 // 'Bosch GLM 50-27 C'
  room: ElementId.optional(),                    // 'R01'
  target: TargetHint.optional(),
  segmentOf: z.string().optional(),              // key of the overall reading this one is a segment of (sum check)
  sketch: z.tuple([SketchPt, SketchPt]).optional(),   // free-sketch line in sketch mm (no plan connected)
  // S6c (additive, optional – survey 1.2.0): store path of a site photo of this reading (phone Measure "Add photo";
  // EXIF / location is dropped before it is stored). Replaces the `note: "Photo: <path>"` workaround.
  photo: z.string().min(1).optional(),
});
export type Reading = z.infer<typeof Reading>;

export const ReadingsPart = z.object({
  evidence: z.string().optional(),               // blob path of the evidence photo (from a connected FileSet)
  note: z.string().optional(),
  readings: z.array(Reading),
}).superRefine((p, ctx) => {
  const seen = new Set<string>();
  for (const r of p.readings) { if (seen.has(r.key)) ctx.addIssue({ code: 'custom', message: `duplicate reading key ${r.key}` }); seen.add(r.key); }
});
export type ReadingsPart = z.infer<typeof ReadingsPart>;

/** v1 = the `specs[]` entry of myhouse.document/2: { id, source?, evidence?, note?, measurements: [{ value, … }] }. */
export function migrateV1(old: Json): Json {
  const o = (old ?? {}) as { evidence?: string; note?: string; measurements?: { key: string; label: string; value: number; status: string; expression?: string; note?: string; pin?: [number, number] }[] };
  return {
    ...(o.evidence ? { evidence: o.evidence } : {}),
    ...(o.note ? { note: o.note } : {}),
    readings: (o.measurements ?? []).map(m => ({
      key: m.key, label: m.label, value_mm: m.value, status: m.status,
      ...(m.expression ? { expression: m.expression } : {}), ...(m.note ? { note: m.note } : {}), ...(m.pin ? { pin: m.pin } : {}),
    })),
  } as Json;
}


/** One Measurements@1 reading as published (1.0 fields + the 1.1 superset requested from the contracts owner). */
export interface MeasurementReading {
  key: string; label: string; value_mm: number; status: ReadingStatus; datum: string;
  expression?: string; note?: string; pin?: [number, number]; evidence?: string;
  method?: Method; by?: string; at?: string; device?: string; room?: string; target?: TargetHint; segmentOf?: string;
  /** S6c: site photo (store path). */
  photo?: string;
}

/** Measurements@1 payload. */
export interface Measurements {
  spec?: { id: string; source?: string; evidence?: string; note?: string };
  readings: MeasurementReading[];
  status?: ReadingStatus;
}

/** FileSet@1 payload (consumed on the evidence port). */
export interface FileSet { files: { blob: string; name: string; mime: string; size: number; sha256: string }[] }

export const METHOD_LABEL: Record<Method, { pl: string; en: string }> = {
  laser: { pl: 'dalmierz', en: 'laser' },
  tape: { pl: 'taśma', en: 'tape' },
  drawing: { pl: 'z rysunku', en: 'from drawing' },
  lidar: { pl: 'LiDAR', en: 'LiDAR' },
};

export const QUANTITY_LABEL: Record<Quantity, { pl: string; en: string }> = {
  length: { pl: 'długość', en: 'length' },
  thickness: { pl: 'grubość', en: 'thickness' },
  width: { pl: 'szerokość', en: 'width' },
  offset: { pl: 'od narożnika', en: 'from corner' },
  sill: { pl: 'parapet', en: 'sill' },
  head: { pl: 'nadproże', en: 'head' },
  height: { pl: 'wysokość w świetle', en: 'clear height' },
  diagonal: { pl: 'przekątna', en: 'diagonal' },
  other: { pl: 'inny', en: 'other' },
};

export const DATUM_LABEL: Record<string, { pl: string; en: string }> = {
  finished: { pl: 'na gotowo', en: 'finished' },
  core: { pl: 'surowy (rdzeń)', en: 'core' },
  centerline: { pl: 'oś', en: 'centreline' },
  floor: { pl: 'od posadzki', en: 'from floor' },
  world: { pl: 'globalnie', en: 'world' },
};
