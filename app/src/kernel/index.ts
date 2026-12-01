// Kernel entry point. R1 work in progress: the kernel-plan and kernel-building agents replace the stubs.
import type { Kernel } from './api';
export * from './api';

const todo = (name: string) => () => { throw new Error(`kernel.${name}: not implemented yet (R1)`); };

export const kernel: Kernel = {
  solvePlan: todo('solvePlan'),
  assemble: todo('assemble'),
  semantic: todo('semantic'),
  standardMeasures: () => [],
  checkMeasure: todo('checkMeasure'),
  evaluateMeasure: todo('evaluateMeasure'),
  parseLength: todo('parseLength'),
  hitTest: todo('hitTest'),
};
