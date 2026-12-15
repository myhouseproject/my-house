// Schedules and sheets (backlog OUT-SCHED-010): additive minor version.
// Table@1.3.0 – optional `totalsAt: 'top'`: the total row sits right under the column headings and each subtotal right
//   under its group heading (totals above the rows, as in Revit and Excel's "Summary rows above detail"). Absent or
//   'bottom' = the 1.2 reading, totals after the rows. Every 1.2 payload is a valid 1.3 payload.
// SurfaceSet@1.4.0 (OUT-SHEET-016) – optional per-surface `roomCode` ("R07"): the room's number as the plan shows
//   it (a room created as R01 and renumbered to 7), so tiler sheets name it like room sheets: "R07 Bathroom".
//   Absent = the 1.3 reading; readers fall back to the id in the room URN.
import { z } from 'zod';
import { defineContract, keyBy, statusOfCollection } from './common';
import { TableSchemaV1_2Base } from './r2b';
import { SurfaceSetSchemaV1_3 } from './u4';

export const TableSchemaV1_3Base = TableSchemaV1_2Base.extend({ totalsAt: z.enum(['top', 'bottom']).optional() });
type T13 = z.infer<typeof TableSchemaV1_3Base>;
function knownColumns(t: T13, ctx: z.RefinementCtx) {
  const cols = new Set(t.columns.map(c => c.id));
  if (cols.size !== t.columns.length) ctx.addIssue({ code: 'custom', message: 'duplicate column id', path: ['columns'] });
  for (const r of t.rows) for (const k of [...Object.keys(r.cells), ...Object.keys(r.cellStatus ?? {})]) if (!cols.has(k)) ctx.addIssue({ code: 'custom', message: `row ${r.id}: unknown column ${k}`, path: ['rows'] });
  for (const k of [...Object.keys(t.totals ?? {}), ...(t.groups ?? []).flatMap(g => Object.keys(g.totals))]) if (!cols.has(k)) ctx.addIssue({ code: 'custom', message: `totals: unknown column ${k}`, path: ['totals'] });
}
export const TableSchemaV1_3 = TableSchemaV1_3Base.superRefine(knownColumns);
export const TableV1_3 = defineContract({
  id: 'Table', version: '1.3.0', schema: TableSchemaV1_3, collection: 'rows', key: keyBy('id'), statusOf: statusOfCollection('rows'),
  description: 'Typed columns + rows (+ totals above or below the rows, groups with subtotals, per-cell provenance and source element).',
});

const S13 = SurfaceSetSchemaV1_3.innerType();
export const SurfaceSetSchemaV1_4 = S13.extend({
  surfaces: z.array((S13.shape.surfaces as unknown as z.ZodArray<z.AnyZodObject>).element.extend({ roomCode: z.string().optional() })),
}).superRefine((s, ctx) => {
  s.surfaces.forEach((f, i) => {
    if (f.openings && f.openings.length !== f.holes.length)
      ctx.addIssue({ code: 'custom', message: `${f.urn}: openings (${f.openings.length}) must match holes (${f.holes.length})`, path: ['surfaces', i, 'openings'] });
  });
});
export const SurfaceSetV1_4 = defineContract({
  id: 'SurfaceSet', version: '1.4.0', schema: SurfaceSetSchemaV1_4, collection: 'surfaces', key: keyBy('urn'), statusOf: statusOfCollection('surfaces'),
  description: 'Finishable surfaces with outline, holes (with the cutting opening), net area, classification, and the code and name of their room.',
});

export const SCHEDULES_CHANGELOG: Record<string, { version: string; note: string }> = {
  Table: { version: '1.3.0', note: "Additive (OUT-SCHED-010): optional `totalsAt` ('top' | 'bottom') – totals and subtotals above the rows they sum." },
};

/** Applied after the round-4 changelog (SurfaceSet@1.3.0 lives in u4.ts). */
export const ROOM_CODE_CHANGELOG: Record<string, { version: string; note: string }> = {
  SurfaceSet: { version: '1.4.0', note: 'Additive (OUT-SHEET-016): optional per-surface `roomCode` – the room number as the plan shows it ("R07"), not the id in the URN.' },
};
