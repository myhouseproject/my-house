// Kernel entry point. Plan solving, dimension parsing and hit-testing are implemented here (kernel-plan);
// `assemble`, `semantic` and the measure functions come from kernel/building, kernel/semantic and
// kernel/measure (kernel-building) and are wired by the tech lead at integration – stubs until then.
import type { Kernel } from './api';
import { hitTest } from './hit';
import { parseLength } from './length';
import { solvePlan } from './solve';
export * from './api';
export { solvePlan } from './solve';
export { parseLength } from './length';
export { hitTest } from './hit';
export { parseBind, resolveBind, type BindRef, type BoundReading } from './bind';
export { DEFAULT_WALL_TYPES, DEFAULT_SLAB_TYPES, DEFAULT_OPENING_TYPES, coreType, lookupType, type OpeningTypeDef, type SlabTypeDef } from './library';
export * as coords from './coords';
export { toQ, fromQ, qmm, Q, COINCIDE_Q, JOIN_Q } from './tolerance';
export { weakestStatus } from './cells';
export { wallFrames, exteriorWalls } from './analysis';

const todo = (name: string) => () => { throw new Error(`kernel.${name}: not implemented yet (R1)`); };

export const kernel: Kernel = {
  solvePlan,
  assemble: todo('assemble'),
  semantic: todo('semantic'),
  standardMeasures: () => [],
  checkMeasure: todo('checkMeasure'),
  evaluateMeasure: todo('evaluateMeasure'),
  parseLength,
  hitTest,
};
