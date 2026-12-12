// Construction stages (2026-12-12): Scene3D@1.5.0 – a node may carry the construction stage of its element, so a 3D
// view can show the building up to a stage (the stage slicer). Absent = the default of the node's kind.
import { z } from 'zod';
import { defineContract, weakest } from './common';
import { Scene3DSchemaV1_4 } from './r2c';
import { BuildStageSchema } from './stages';

const nodeV1_4 = (Scene3DSchemaV1_4.shape.nodes as unknown as z.ZodArray<z.AnyZodObject>).element;
export const Scene3DSchemaV1_5 = Scene3DSchemaV1_4.extend({ nodes: z.array(nodeV1_4.extend({ stage: BuildStageSchema.optional() })) });
export const Scene3DV1_5 = defineContract({
  id: 'Scene3D', version: '1.5.0', schema: Scene3DSchemaV1_5, collection: 'nodes', key: r => String((r as { id?: string })?.id ?? ''),
  statusOf: p => weakest([p.status, ...p.nodes.map(n => n.status as never)]),
  description: 'Scene node tree (1.4) with the construction stage of each node.',
});
export const STAGES_CHANGELOG: Record<string, { version: string; note: string }> = {
  Scene3D: { version: '1.5.0', note: 'Additive (construction stages): optional node `stage` (land | raw-open | raw-closed | developer | interior); absent = the default of the node kind (contracts/stages.ts).' },
};
