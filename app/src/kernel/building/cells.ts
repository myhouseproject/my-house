// Status propagation and Cell helpers shared by kernel/building, kernel/semantic and kernel/measure.
import type { Cell, KProblem, PValue, Status } from '../api';
import { STATUS_STRENGTH } from '../api';

/** Weakest status of the inputs (measured > ordered > project > assumed). 'derived' is neutral: it never
 *  downgrades a value (same rule as contracts/common.weakest); with no other input the result is 'derived'. */
export function weakestStatus(statuses: Iterable<Status | undefined>): Status {
  let best: Status | undefined;
  for (const s of statuses) {
    if (!s || s === 'derived') continue;
    if (best === undefined || STATUS_STRENGTH[s] < STATUS_STRENGTH[best]) best = s;
  }
  return best ?? 'derived';
}

export const cell = <T = number>(v: T, status: Status, from?: string[]): Cell<T> => (from?.length ? { v, status, from } : { v, status });
export const cellOf = (p: PValue, from?: string): Cell => cell(p.value, p.status, from ? [from] : undefined);

export function problem(code: KProblem['code'], severity: KProblem['severity'], en: string, pl: string, elements: string[], extra: Partial<KProblem> = {}): KProblem {
  return { code, severity, message: { en, pl }, elements, ...extra };
}
