// Synthetic plan fixtures and their solutions (solved on demand – the solver is the source of truth;
// golden numbers are pinned in kernel tests).
import type { PlanSolution } from '../api';
import { solvePlan } from '../solve';
import { lShapedPlan, twoRoomPlan } from './plans';
export { lShapedPlan, twoRoomPlan } from './plans';

let two: PlanSolution | undefined, ell: PlanSolution | undefined;
export const twoRoomSolution = (): PlanSolution => (two ??= solvePlan(twoRoomPlan()));
export const lShapedSolution = (): PlanSolution => (ell ??= solvePlan(lShapedPlan()));
