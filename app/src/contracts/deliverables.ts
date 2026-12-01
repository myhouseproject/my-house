// Deliverable contracts: 2D drawings, tables, 3D scenes, variants and decisions.
import { z } from 'zod';
import { Localized, Mat4, ReadingStatusSchema, PayloadStatus, Polygon, Pt2, Pt3, Urn, defineContract, keyBy, statusOfCollection, statusOfPayload, weakest } from './common';
import { RoomOpeningSchema } from './building';
import { ReadingSchema } from './sources';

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
  status: PayloadStatus,
});
export type Drawing2D = z.infer<typeof Drawing2DSchema>;
export const Drawing2D = defineContract({
  id: 'Drawing2D', version: '1.0.0', schema: Drawing2DSchema, collection: 'items', key: keyBy('id'), statusOf: statusOfPayload,
  description: 'Display list in mm with layers, dimensions and annotations.',
});

// ---------- Table@1 ----------
const Cell = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const ColumnType = z.enum(['string', 'number', 'boolean', 'date']);
function knownColumns(t: { columns: { id: string }[]; rows: { id: string; cells: Record<string, unknown> }[]; totals?: Record<string, unknown> }, ctx: z.RefinementCtx) {
  const cols = new Set(t.columns.map(c => c.id));
  if (cols.size !== t.columns.length) ctx.addIssue({ code: 'custom', message: 'duplicate column id', path: ['columns'] });
  for (const r of t.rows) for (const k of Object.keys(r.cells))
    if (!cols.has(k)) ctx.addIssue({ code: 'custom', message: `row ${r.id}: unknown column ${k}`, path: ['rows'] });
  for (const k of Object.keys(t.totals ?? {}))
    if (!cols.has(k)) ctx.addIssue({ code: 'custom', message: `totals: unknown column ${k}`, path: ['totals'] });
}
export const TableSchema = z.object({
  columns: z.array(z.object({ id: z.string(), label: z.string(), type: ColumnType, unit: z.string().optional() })).min(1),
  rows: z.array(z.object({ id: z.string(), cells: z.record(Cell) })),
  status: PayloadStatus,
}).superRefine(knownColumns);
/** Table@1.0.0 – kept registered for producers that declare the exact 1.0.0 version. */
export const TableV1_0 = defineContract({
  id: 'Table', version: '1.0.0', schema: TableSchema, collection: 'rows', key: keyBy('id'), statusOf: statusOfPayload,
  description: 'Typed columns + rows (schedules, cost tables).',
});
// 1.1.0 (additive): bilingual labels ({ pl, en } next to plain strings), display digits, a title, a totals row
// keyed by column id and a per-row provenance status. A 1.0.0 payload is a valid 1.1.0 payload.
/** A plain label or a PL/EN pair; read it with `labelText(label, locale)`. */
export const Label = z.union([z.string(), Localized]);
export type Label = z.infer<typeof Label>;
export const labelText = (label: Label | undefined, locale: 'pl' | 'en'): string => (label === undefined ? '' : typeof label === 'string' ? label : label[locale]);
export const TableSchemaV1_1 = z.object({
  title: Label.optional(),
  columns: z.array(z.object({
    id: z.string(), label: Label, type: ColumnType, unit: z.string().optional(), digits: z.number().int().min(0).max(10).optional(),
  })).min(1),
  rows: z.array(z.object({ id: z.string(), cells: z.record(Cell), status: ReadingStatusSchema.optional() })),
  totals: z.record(Cell).optional(),
  status: PayloadStatus,
}).superRefine(knownColumns);
export type Table = z.infer<typeof TableSchemaV1_1>;
export const Table = defineContract({
  id: 'Table', version: '1.1.0', schema: TableSchemaV1_1, collection: 'rows', key: keyBy('id'), statusOf: statusOfCollection('rows'),
  description: 'Typed columns (PL/EN labels, unit, digits) + rows (+ totals) – schedules, cost tables.',
});

// ---------- Scene3D@1 ----------
const SceneNode = z.object({
  id: z.string(), parent: z.string().optional(), name: z.string().optional(),
  transform: Mat4.optional(),
  geometry: z.object({ kind: z.enum(['box', 'extrusion', 'mesh']), buffer: z.string().optional(), params: z.record(z.number()).optional() }).optional(),
  material: z.string().optional(),
  pick: Urn.optional(),
});
const SceneMaterial = z.object({ id: z.string(), color: z.string().optional(), texture: z.string().optional(), roughness: z.number().optional() });
export const Scene3DSchema = z.object({
  units: z.literal('m'),                            // runtime scenes use metres (AGENTS.md rule 5)
  nodes: z.array(SceneNode),
  materials: z.array(SceneMaterial),
  status: PayloadStatus,
});
/** Scene3D@1.0.0 – kept registered for producers that declare the exact 1.0.0 version. */
export const Scene3DV1_0 = defineContract({
  id: 'Scene3D', version: '1.0.0', schema: Scene3DSchema, collection: 'nodes', key: keyBy('id'), statusOf: statusOfPayload,
  description: 'Scene node tree with geometry by reference, materials and pick ids (URNs).',
});
// 1.1.0 (additive): inline geometry for generated scenes, in scene units (metres) and project axes
// (x, y = plan, z = up; viewers convert to their own up axis). A node's `transform` applies on top.
//   box       – min/max corners (or params as in 1.0.0)
//   extrusion – plan `outline` extruded from z0 to z1 (or params/buffer as in 1.0.0)
//   polygon   – flat plan `outline` at height z (floor finishes, markers) – new kind
//   mesh      – `buffer` (blob ref)
// Plus a display `layer` per node, material opacity, scene `bounds` and the horizontal `cut` height.
const SceneGeometryV1_1 = z.object({
  kind: z.enum(['box', 'extrusion', 'mesh', 'polygon']),
  buffer: z.string().optional(), params: z.record(z.number()).optional(),
  min: Pt3.optional(), max: Pt3.optional(),
  outline: Polygon.optional(), z0: z.number().optional(), z1: z.number().optional(), z: z.number().optional(),
}).superRefine((g, ctx) => {
  const need = (ok: boolean, what: string) => { if (!ok) ctx.addIssue({ code: 'custom', message: `${g.kind} geometry needs ${what}` }); };
  if (g.kind === 'box') need(!!(g.min && g.max) || !!g.params, 'min + max (or params)');
  if (g.kind === 'extrusion') need(!!(g.outline && g.z0 !== undefined && g.z1 !== undefined) || !!g.params || !!g.buffer, 'outline + z0 + z1 (or params/buffer)');
  if (g.kind === 'polygon') need(!!g.outline && g.z !== undefined, 'outline + z');
  if (g.kind === 'mesh') need(!!g.buffer, 'buffer');
});
export const Scene3DSchemaV1_1 = Scene3DSchema.extend({
  nodes: z.array(SceneNode.extend({ geometry: SceneGeometryV1_1.optional(), layer: z.string().optional() })),
  materials: z.array(SceneMaterial.extend({ opacity: z.number().min(0).max(1).optional() })),
  bounds: z.tuple([Pt3, Pt3]).optional(),
  cut: z.number().optional(),                       // horizontal section height (scene units), if any
});
export type Scene3D = z.infer<typeof Scene3DSchemaV1_1>;
export const Scene3D = defineContract({
  id: 'Scene3D', version: '1.1.0', schema: Scene3DSchemaV1_1, collection: 'nodes', key: keyBy('id'), statusOf: statusOfPayload,
  description: 'Scene node tree (metres, z up) with inline or referenced geometry, materials, layers and pick ids (URNs).',
});

// ---------- VariantSet@1 ----------
export const VariantSetSchema = z.object({
  options: z.array(z.object({
    id: z.string(), label: z.string(), ownerComponent: z.string(), summary: z.string(),
    measures: z.record(z.number()),
  })),
  status: PayloadStatus,
});
export type VariantSet = z.infer<typeof VariantSetSchema>;
export const VariantSet = defineContract({
  id: 'VariantSet', version: '1.0.0', schema: VariantSetSchema, collection: 'options', key: keyBy('id'), statusOf: statusOfPayload,
  description: 'Options offered by a component, with summary and measures, for the decision board.',
});

// ---------- Decision@1 ----------
export const DecisionSchema = z.object({
  chosen: z.string().nullable(),
  approvals: z.array(z.object({ by: z.string(), at: z.string(), note: z.string().optional() })),
  status: PayloadStatus,
});
export type Decision = z.infer<typeof DecisionSchema>;
export const Decision = defineContract({
  id: 'Decision', version: '1.0.0', schema: DecisionSchema, statusOf: statusOfPayload,
  description: 'The chosen option and its approvals.',
});

// ---------- RoomSheet@1 ----------
// One room as a sheet (system-design §1.4 room type): outline and areas, wall runs with lengths, openings and
// the survey readings that concern it. `room` is null when no room is selected/available.
export const RoomSheetSchema = z.object({
  room: z.object({
    urn: Urn, id: z.string().optional(), number: z.number().int(), name: z.string(), level: z.string(),
    polygon: Polygon, area_m2: z.number().nonnegative(), perimeter_m: z.number().nonnegative(),
    clearHeight_mm: z.number().nonnegative(),       // 0 when the room set gives no clear height (walls then 0 m²)
    grossWall_m2: z.number().nonnegative(), netWall_m2: z.number(),
  }).nullable(),
  walls: z.array(z.object({ index: z.number().int().positive(), from: Pt2, to: Pt2, length_mm: z.number().nonnegative(), gross_m2: z.number().nonnegative() })),
  openings: z.array(RoomOpeningSchema.extend({ id: z.string().optional(), height_mm: z.number().nonnegative().optional() })),
  readings: z.array(ReadingSchema),
  status: PayloadStatus,
});
export type RoomSheet = z.infer<typeof RoomSheetSchema>;
export const RoomSheet = defineContract({
  id: 'RoomSheet', version: '1.0.0', schema: RoomSheetSchema,
  statusOf: p => weakest([p.status, ...p.readings.map(r => r.status)]),
  description: 'One room: outline, areas (floor, gross/net walls), wall runs, openings and related survey readings.',
});

// ---------- Drawing2D@1.1.0 (additive, R2-C2: drawings that become paper) ----------
// Presentation keys resolved in PAPER space by the sheet composer (sdk/drawing): pen class, text height/anchor/
// baseline/rotation/weight, hatch pattern, polygon holes, dimension offset, circle radius (or a paper-size symbol),
// arc angles, view-template category; payload title, orientation (yUp), suggested scale, bounds, datum and the
// assumed values for the pre-flight check. Every 1.0 payload is a valid 1.1 payload. Conventions kept from 1.0:
// circle = [centre, point on circle], arc = [centre, start, end], dimension = [from, to, (offset point)].
export const Drawing2DItemV1_1 = (Drawing2DSchema.shape.items as unknown as z.ZodArray<z.AnyZodObject>).element.extend({
  pen: z.string().optional(),
  size: z.number().positive().optional(),
  anchor: z.enum(['start', 'middle', 'end']).optional(),
  baseline: z.enum(['top', 'middle', 'bottom']).optional(),
  rot: z.number().optional(),
  bold: z.boolean().optional(),
  hatch: z.string().optional(),
  holes: z.array(z.array(Pt2)).optional(),
  offset: z.number().optional(),
  r: z.number().nonnegative().optional(),
  paperR: z.boolean().optional(),
  a0: z.number().optional(), a1: z.number().optional(),
  cat: z.string().optional(),
});
export const Drawing2DSchemaV1_1 = Drawing2DSchema.extend({
  items: z.array(Drawing2DItemV1_1),
  title: z.string().optional(),
  yUp: z.boolean().optional(),
  scale: z.number().positive().optional(),
  bounds: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  datum: z.string().optional(),
  assumed: z.array(z.object({ urn: z.string(), label: z.string(), status: z.string() })).optional(),
});
export type Drawing2DV1_1 = z.infer<typeof Drawing2DSchemaV1_1>;
export const Drawing2DV1_1 = defineContract({
  id: 'Drawing2D', version: '1.1.0', schema: Drawing2DSchemaV1_1, collection: 'items', key: keyBy('id'), statusOf: statusOfPayload,
  description: 'Display list in mm with layers, dimensions and annotations; paper-space presentation keys (pens, text, hatches, offsets), orientation, scale, datum.',
});

// ---------- Drawing2D@1.2.0 (additive, architect review B4: annotated floor plans for documentation) ----------
// Items may belong to one ANNOTATION: `group` (id shared by the items of one dimension chain, room tag, opening tag,
// level mark, north arrow, scale bar, …) and `role` (what the group is). Consumers that do not know the keys draw the
// items as before (dimensions, texts, polygons, hatches); sheets can keep a group together or hide a role.
// Payload `legend`: hatches used, for a legend block. Every 1.1 payload is a valid 1.2 payload.
export const DRAWING_ROLES = ['dimension-chain', 'room-tag', 'opening-tag', 'level-mark', 'section-mark', 'north-arrow', 'scale-bar', 'legend'] as const;
export const Drawing2DItemV1_2 = Drawing2DItemV1_1.extend({
  group: z.string().optional(),
  role: z.enum(DRAWING_ROLES).optional(),
});
export const Drawing2DSchemaV1_2 = Drawing2DSchemaV1_1.extend({
  items: z.array(Drawing2DItemV1_2),
  legend: z.array(z.object({ hatch: z.string(), label: z.string() })).optional(),
});
export type Drawing2DV1_2 = z.infer<typeof Drawing2DSchemaV1_2>;
export const Drawing2DV1_2 = defineContract({
  id: 'Drawing2D', version: '1.2.0', schema: Drawing2DSchemaV1_2, collection: 'items', key: keyBy('id'), statusOf: statusOfPayload,
  description: 'Display list in mm with layers, dimensions and annotations; paper-space presentation keys; annotation groups (dimension chains, room/opening tags, level marks, north arrow, scale bar) and a hatch legend.',
});
