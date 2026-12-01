// Survey – readings part (version 2) and the private shape of Measurements@1 (system-design §1.5).
import { z } from 'zod';
import { DatumSchema, ReadingStatusSchema } from '../../sdk';
import type { Json, ReadingStatus } from '../../sdk';

export const READINGS = 'readings.yaml';
export const ICON = 'M4 17 17 4l3 3L7 20H4zM13 8l3 3M8 13l2 2';

export const Pin = z.tuple([z.number().min(0).max(100), z.number().min(0).max(100)]);   // % of photo width/height

export const Reading = z.object({
  key: z.string().regex(/^[A-Za-z0-9_.-]+$/),
  label: z.string().min(1),
  value_mm: z.number(),
  status: ReadingStatusSchema,
  datum: DatumSchema.optional(),                 // which face the reading refers to; default 'finished'
  expression: z.string().optional(),             // '75+100+90cm' as written by the contractor
  note: z.string().optional(),
  pin: Pin.optional(),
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

/** Measurements@1 payload. */
export interface Measurements {
  readings: { key: string; label: string; value_mm: number; status: ReadingStatus; datum: string; expression?: string; pin?: [number, number]; evidence?: string }[];
  status?: ReadingStatus;
}

/** FileSet@1 payload (consumed on the evidence port). */
export interface FileSet { files: { blob: string; name: string; mime: string; size: number; sha256: string }[] }
