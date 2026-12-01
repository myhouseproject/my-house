// @myhouse/sdk – fine-grained cell engine for heavy components (E06-F02-S09). Implementation: engine/cells.ts
// (pure TS). Plugins import it from here: `import { createCellDb } from '../../sdk/cells'`.
export { createCellDb, plainEqual, CellCycleError } from '../engine/cells';
export type { CellDb, CellFn, CellContext, CellKey, CellStats } from '../engine/cells';
