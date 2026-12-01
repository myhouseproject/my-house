// @myhouse/contracts – data contract descriptor (FROZEN INTERFACE for R0). Schemas live next to this file,
// one module per contract family, all registered in ./index.ts. Design: system-design.md §1.5.
import type { z } from 'zod';
import type { Status } from '../core/model';

export interface DataContract<T = unknown> {
  id: string;                                    // 'Measurements'
  version: string;                               // semver; MAJOR = breaking
  schema: z.ZodType<T>;
  /** Stable record identity inside the payload (element filters, diffs, impact). */
  key?: (record: unknown) => string;
  /** Path of the record collection inside the payload ('readings', 'rooms', 'surfaces'). */
  collection?: string;
  /** Weakest provenance status of the payload. */
  statusOf?: (payload: T) => Status | 'to_verify' | undefined;
  description: string;
}

/** 'Measurements@^1' / 'Measurements@1.0.0' → { id, range } */
export function parseContractRef(ref: string): { id: string; range: string } {
  const i = ref.indexOf('@');
  return i < 0 ? { id: ref, range: '*' } : { id: ref.slice(0, i), range: ref.slice(i + 1) };
}

/** Minimal semver range check supporting '*', exact 'x.y.z' and caret '^x' / '^x.y' / '^x.y.z'. */
export function satisfies(version: string, range: string): boolean {
  if (range === '*' || range === '') return true;
  const v = version.split('.').map(Number);
  if (range.startsWith('^')) {
    const r = range.slice(1).split('.').map(Number);
    if (v[0] !== r[0]) return false;
    for (let k = 1; k < r.length; k++) { if ((v[k] ?? 0) > r[k]) return true; if ((v[k] ?? 0) < r[k]) return false; }
    return true;
  }
  return version === range;
}
