// Deliverable contracts: 2D drawings, tables, 3D scenes, variants and decisions.
import { z } from 'zod';
import { Mat4, Pt2, Urn, defineContract, keyBy } from './common';

// ---------- Drawing2D@1 ----------
export const Drawing2DSchema = z.object({
  units: z.literal('mm'),
  layers: z.array(z.object({ id: z.string(), name: z.string(), visible: z.boolean().default(true) })),
  items: z.array(z.object({
    id: z.string(),
    layer: z.string(),
    kind: z.enum(['line', 'polyline', 'polygon', 'circle', 'arc', 'text', 'dimension', 'hatch']),
    points: z.array(Pt2).min(1),
    text: z.string().optional(),
    style: z.object({ stroke: z.string().optional(), fill: z.string().optional(), width_mm: z.number().optional(), dash: z.array(z.number()).optional() }).optional(),
    pick: Urn.optional(),
  })),
});
export type Drawing2D = z.infer<typeof Drawing2DSchema>;
export const Drawing2D = defineContract({
  id: 'Drawing2D', version: '1.0.0', schema: Drawing2DSchema, collection: 'items', key: keyBy('id'),
  description: 'Display list in mm with layers, dimensions and annotations.',
});

// ---------- Table@1 ----------
const Cell = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export const TableSchema = z.object({
  columns: z.array(z.object({ id: z.string(), label: z.string(), type: z.enum(['string', 'number', 'boolean', 'date']), unit: z.string().optional() })).min(1),
  rows: z.array(z.object({ id: z.string(), cells: z.record(Cell) })),
}).superRefine((t, ctx) => {
  const cols = new Set(t.columns.map(c => c.id));
  for (const r of t.rows) for (const k of Object.keys(r.cells))
    if (!cols.has(k)) ctx.addIssue({ code: 'custom', message: `row ${r.id}: unknown column ${k}`, path: ['rows'] });
});
export type Table = z.infer<typeof TableSchema>;
export const Table = defineContract({
  id: 'Table', version: '1.0.0', schema: TableSchema, collection: 'rows', key: keyBy('id'),
  description: 'Typed columns + rows (schedules, cost tables).',
});

// ---------- Scene3D@1 ----------
export const Scene3DSchema = z.object({
  units: z.literal('m'),                            // runtime scenes use metres (AGENTS.md rule 5)
  nodes: z.array(z.object({
    id: z.string(), parent: z.string().optional(), name: z.string().optional(),
    transform: Mat4.optional(),
    geometry: z.object({ kind: z.enum(['box', 'extrusion', 'mesh']), buffer: z.string().optional(), params: z.record(z.number()).optional() }).optional(),
    material: z.string().optional(),
    pick: Urn.optional(),
  })),
  materials: z.array(z.object({ id: z.string(), color: z.string().optional(), texture: z.string().optional(), roughness: z.number().optional() })),
});
export type Scene3D = z.infer<typeof Scene3DSchema>;
export const Scene3D = defineContract({
  id: 'Scene3D', version: '1.0.0', schema: Scene3DSchema, collection: 'nodes', key: keyBy('id'),
  description: 'Scene node tree with geometry by reference, materials and pick ids (URNs).',
});

// ---------- VariantSet@1 ----------
export const VariantSetSchema = z.object({
  options: z.array(z.object({
    id: z.string(), label: z.string(), ownerComponent: z.string(), summary: z.string(),
    measures: z.record(z.number()),
  })),
});
export type VariantSet = z.infer<typeof VariantSetSchema>;
export const VariantSet = defineContract({
  id: 'VariantSet', version: '1.0.0', schema: VariantSetSchema, collection: 'options', key: keyBy('id'),
  description: 'Options offered by a component, with summary and measures, for the decision board.',
});

// ---------- Decision@1 ----------
export const DecisionSchema = z.object({
  chosen: z.string().nullable(),
  approvals: z.array(z.object({ by: z.string(), at: z.string(), note: z.string().optional() })),
});
export type Decision = z.infer<typeof DecisionSchema>;
export const Decision = defineContract({
  id: 'Decision', version: '1.0.0', schema: DecisionSchema,
  description: 'The chosen option and its approvals.',
});
