// Cells: computed values that carry the weakest status of everything they were derived from (§2.7,
// E11-F04-S01). `derived` is the status of a value with no authored input at all; any authored input wins.
import type { Cell, ParamPath, PValue, Status } from './api';
import { STATUS_STRENGTH } from './api';

/** Weakest authored status; 'derived' only when nothing authored took part. */
export function weakestStatus(statuses: Iterable<Status | undefined>): Status {
  let out: Status | undefined;
  for (const s of statuses) {
    if (!s || s === 'derived') continue;
    if (out === undefined || STATUS_STRENGTH[s] < STATUS_STRENGTH[out]) out = s;
  }
  return out ?? 'derived';
}

export interface Src { status: Status; from?: ParamPath[] }
export const src = (p: PValue | undefined, path?: ParamPath): Src => ({ status: p?.status ?? 'derived', ...(path ? { from: [path] } : p?.ref ? { from: [p.ref] } : {}) });

/** A cell from a value and its inputs (statuses and lineage merged, paths sorted and unique). */
export function cell<T = number>(v: T, ...inputs: (Src | Cell<unknown> | undefined)[]): Cell<T> {
  const ins = inputs.filter((x): x is Src | Cell<unknown> => !!x);
  const status = weakestStatus(ins.map(i => i.status));
  const from = [...new Set(ins.flatMap(i => i.from ?? []))].sort();
  return from.length ? { v, status, from } : { v, status };
}
export const pv = (value: number, status: Status = 'project', extra: Partial<PValue> = {}): PValue => ({ value, status, ...extra });
export const num = (p: PValue | undefined, fallback = 0): number => (p && Number.isFinite(p.value) ? p.value : fallback);
