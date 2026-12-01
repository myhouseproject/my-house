// R1 additive contract versions (contracts owner: kernel-building). STAGED: defined, tested and listed in the
// changelog, but registered only when the tech lead flips `R1_STAGED` into the catalogue together with the
// produced-version table in sdk/ports.ts (docs/dev/INTERFACE_REQUESTS.md, "R1 – B kernel-building", IR-B1).
// Until then producers publish payloads that are valid under BOTH the registered and the staged version
// (tests in contracts/r1.test.ts pin that). Every change below is optional/additive: old payloads stay valid.
import { z } from 'zod';
import { Localized, Polygon, ReadingStatusSchema, Urn, defineContract, weakest } from './common';
import { GeometryLevelSchemaV1_1, SemanticModelSchema } from './building';
import { Scene3DSchemaV1_1 } from './deliverables';

// ---------- SemanticModel@1.1.0 ----------
// measures: unit '%' (window-to-floor ratio), grain 'opening', PL/EN description; relationships: navigation name and
// join columns (Rooms.urn = Surfaces.room …) so consumers can traverse without guessing; R1 tables (WallLayers, Stairs)
// travel in the existing `tables` record.
export const SemanticRelationshipV1_1 = z.object({
  from: z.string(), to: z.string(), cardinality: z.enum(['1:n', 'n:n']),
  name: z.string().optional(), fromColumn: z.string().optional(), toColumn: z.string().optional(),
});
export const SemanticMeasureV1_1 = z.object({
  id: z.string(), label: Localized, unit: z.enum(['m2', 'm', 'mm', 'm3', 'pcs', 'PLN', '%']), expr: z.string(),
  grain: z.array(z.enum(['house', 'level', 'room', 'surface', 'opening', 'product', 'option'])).min(1),
  description: z.union([z.string(), Localized]).optional(),
});
export const SemanticModelSchemaV1_1 = SemanticModelSchema.extend({
  relationships: z.array(SemanticRelationshipV1_1).default([]),
  measures: z.array(SemanticMeasureV1_1),
});
export type SemanticModelV1_1 = z.infer<typeof SemanticModelSchemaV1_1>;
export const SemanticModelV1_1 = defineContract({
  id: 'SemanticModel', version: '1.1.0', schema: SemanticModelSchemaV1_1,
  statusOf: p => weakest([p.status, ...Object.values(p.tables).flatMap(rows => rows.map(r => (typeof r.status === 'string' ? r.status as never : undefined)))]),
  description: 'Entity tables of the house (Levels, Rooms, Walls, Surfaces, Openings, Slabs, Roofs, WallLayers, Stairs) + named relationships with join columns + measure catalogue.',
});

// ---------- Scene3D@1.2.0 ----------
// Nodes carry what a 3D editor needs to diff and route edits (E16-F01-S01): the element `element` URN (stable), the
// owning component id `owner` (dispatchTo target), `level` id, element `kind`, the layer `materials` of the element
// and its provenance `status`. Extrusions/polygons may have `holes` (slab voids). Sloped planes (roofs, gables) are
// `polygon` nodes in a local frame placed by `transform` (column-major 4×4, as in 1.0).
const SceneGeometryV1_2 = z.object({
  kind: z.enum(['box', 'extrusion', 'mesh', 'polygon']),
  buffer: z.string().optional(), params: z.record(z.number()).optional(),
  min: z.tuple([z.number(), z.number(), z.number()]).optional(), max: z.tuple([z.number(), z.number(), z.number()]).optional(),
  outline: Polygon.optional(), z0: z.number().optional(), z1: z.number().optional(), z: z.number().optional(),
  holes: z.array(Polygon).optional(),
}).superRefine((g, ctx) => {
  const need = (ok: boolean, what: string) => { if (!ok) ctx.addIssue({ code: 'custom', message: `${g.kind} geometry needs ${what}` }); };
  if (g.kind === 'box') need(!!(g.min && g.max) || !!g.params, 'min + max (or params)');
  if (g.kind === 'extrusion') need(!!(g.outline && g.z0 !== undefined && g.z1 !== undefined) || !!g.params || !!g.buffer, 'outline + z0 + z1 (or params/buffer)');
  if (g.kind === 'polygon') need(!!g.outline && g.z !== undefined, 'outline + z');
  if (g.kind === 'mesh') need(!!g.buffer, 'buffer');
});
const baseNode = (Scene3DSchemaV1_1.shape.nodes as z.ZodArray<z.AnyZodObject>).element;
export const SceneNodeV1_2 = baseNode.extend({
  element: Urn.optional(), owner: z.string().optional(), level: z.string().optional(),
  kind: z.enum(['wall', 'opening', 'glass', 'frozen', 'floor', 'slab', 'roof', 'gable', 'stair', 'landing', 'other']).optional(),
  materials: z.array(z.string()).optional(), status: ReadingStatusSchema.optional(),
  geometry: SceneGeometryV1_2.optional(),
});
export const Scene3DSchemaV1_2 = Scene3DSchemaV1_1.extend({ nodes: z.array(SceneNodeV1_2) });
export type Scene3DV1_2 = z.infer<typeof Scene3DSchemaV1_2>;
export const Scene3DV1_2 = defineContract({
  id: 'Scene3D', version: '1.2.0', schema: Scene3DSchemaV1_2, collection: 'nodes', key: r => String((r as { id?: string })?.id ?? ''),
  statusOf: p => weakest([p.status, ...p.nodes.map(n => n.status as never)]),
  description: 'Scene node tree (metres, z up) with inline geometry, materials, layers, pick ids and per-node element URN, owner component, level, kind, layer materials and status.',
});

// ---------- Geometry.Level@1.2.0 ----------
// `solution`: the kernel's full PlanSolution of the storey (kernel/api.ts) – layers, faces, surfaces with wall faces,
// reveals, driven parameters, problems – so the Building model assembles the storey without re-deriving it.
// Loosely checked here (ids + arrays); the kernel API is the authority on its shape.
const Loose = z.object({ id: z.string() }).passthrough();
export const PlanSolutionSchema = z.object({
  level: z.object({ id: z.string(), name: z.string() }).passthrough(),
  walls: z.array(Loose), openings: z.array(Loose), rooms: z.array(Loose),
  surfaces: z.array(z.object({ urn: z.string() }).passthrough()),
  slabs: z.array(Loose), roofs: z.array(Loose), stairs: z.array(Loose), frozen: z.array(Loose),
  dimensions: z.array(Loose).default([]), driven: z.record(z.unknown()).default({}), problems: z.array(z.object({ code: z.string() }).passthrough()).default([]),
}).passthrough();
export const GeometryLevelSchemaV1_2 = GeometryLevelSchemaV1_1.extend({ solution: PlanSolutionSchema.optional() });
export type GeometryLevelV1_2 = z.infer<typeof GeometryLevelSchemaV1_2>;
export const GeometryLevelV1_2 = defineContract({
  id: 'Geometry.Level', version: '1.2.0', schema: GeometryLevelSchemaV1_2, collection: 'walls', key: r => String((r as { urn?: string })?.urn ?? ''),
  statusOf: p => weakest([p.status, ...[...p.walls, ...p.openings, ...p.rooms, ...p.slabs, ...(p.frozen ?? [])].map(e => e.status)]),
  description: 'Resolved geometry of one storey (1.1) plus the optional full kernel PlanSolution.',
});

/** Staged R1 versions (see the header). */
export const R1_STAGED = { SemanticModelV1_1, Scene3DV1_2, GeometryLevelV1_2 } as const;
export const R1_STAGED_CHANGELOG: Record<string, { version: string; note: string }> = {
  SemanticModel: { version: '1.1.0', note: "Additive: measure unit '%', grain 'opening', PL/EN description; relationship name + fromColumn/toColumn; statusOf = weakest row status." },
  Scene3D: { version: '1.2.0', note: 'Additive: node element URN, owner component, level, kind, layer materials, status; geometry holes. Sloped planes via polygon + transform (already in 1.0).' },
  'Geometry.Level': { version: '1.2.0', note: 'Additive: optional `solution` – the kernel PlanSolution of the storey.' },
};
