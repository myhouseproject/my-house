// Kernel entry point. Plan solving, dimension parsing and hit-testing are implemented here (kernel-plan);
// `assemble`, `semantic` and the measure functions come from kernel/building, kernel/semantic and
// kernel/measure (kernel-building) and are re-exported here.
import type { Kernel } from './api';
import { hitTest } from './hit';
import { parseLength } from './length';
import { solvePlan } from './solve';
import { assemble } from './building';
import { semantic } from './semantic';
import { standardMeasures, checkMeasure, evaluateMeasure } from './measure';
export { assemble } from './building';
export { semantic } from './semantic';
export { standardMeasures, checkMeasure, evaluateMeasure } from './measure';
export * from './api';
export { solvePlan } from './solve';
export { parseLength } from './length';
export { hitTest } from './hit';
export { parseBind, resolveBind, type BindRef, type BoundReading } from './bind';
export { DEFAULT_WALL_TYPES, DEFAULT_SLAB_TYPES, DEFAULT_OPENING_TYPES, coreType, englishLibraryName, lookupType, type OpeningTypeDef, type SlabTypeDef } from './library';
export { U_MAX_EXTERIOR_WALL, lambdaOf, wallU, type ThermalLayer, type WallU } from './thermal';
export * as coords from './coords';
export { toQ, fromQ, qmm, Q, COINCIDE_Q, JOIN_Q } from './tolerance';
export { weakestStatus } from './cells';
export { wallFrames, exteriorWalls, outerEdges } from './analysis';

export const kernel: Kernel = {
  solvePlan,
  assemble: (levels) => assemble(levels),
  semantic,
  standardMeasures,
  checkMeasure,
  evaluateMeasure,
  parseLength,
  hitTest,
};
