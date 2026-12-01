// Provenance status convention (E04-F01-S04, system-design §1.5/§2.7) – contract level.
//
//   1. Every record that comes from a claim carries `status` (measured > ordered > project > assumed; 'to_verify'
//      for readings awaiting verification; 'derived' is neutral and never downgrades).
//   2. Every port payload MAY carry a top-level `status`: the weakest status of everything it was computed from –
//      its own records AND the inputs it consumed. Producers stamp it with `stampStatus`.
//   3. `payloadStatus(contract, payload)` is how anyone (engine, wires, I/O panel, table cells) reads it: the
//      contract's `statusOf` if declared, else the top-level summary.
//   4. The engine passes each input's status in `ResolvedInputs[port][i].status`; `inputsStatus` folds them.
// So a cost line computed from an assumed plaster thickness shows as assumed, however many hops away it is.
import type { Status } from '../core/model';
import { weakest, type ReadingStatus } from './common';
import type { DataContract } from './types';

export type ProvenanceStatus = Status | 'to_verify';
/** Weakest first, for UI legends and sorting. */
export const STATUS_ORDER: readonly ReadingStatus[] = ['to_verify', 'assumed', 'project', 'ordered', 'measured', 'derived'];

/** Status summary of a payload as its contract defines it (falls back to the top-level `status`). */
export function payloadStatus(contract: DataContract | undefined, payload: unknown): ProvenanceStatus | undefined {
  if (payload === null || payload === undefined) return undefined;
  try { const s = contract?.statusOf?.(payload as never); if (s) return s; } catch { /* malformed payload: fall back */ }
  return typeof payload === 'object' ? weakest([(payload as { status?: ReadingStatus }).status]) : undefined;
}

/** Weakest status of resolved inputs: `{ payload, status? }[]` per port (engine-provided status wins). */
export function inputsStatus(inputs: Record<string, { payload: unknown; status?: ReadingStatus }[]> | undefined, contractOf?: (port: string) => DataContract | undefined): ProvenanceStatus | undefined {
  const all: (ReadingStatus | undefined)[] = [];
  for (const [port, list] of Object.entries(inputs ?? {})) for (const i of list ?? []) all.push(i.status ?? payloadStatus(contractOf?.(port), i.payload));
  return weakest(all);
}

/** Stamp the top-level summary: weakest of the payload's own records (via `own`) and the given input statuses.
 *  Returns a new object; leaves `status` out when nothing carries a status. */
export function stampStatus<T extends object>(payload: T, own: Iterable<ReadingStatus | undefined>, ...inputs: (ReadingStatus | undefined)[]): T & { status?: ProvenanceStatus } {
  const s = weakest([...own, ...inputs]);
  const { status: _drop, ...rest } = payload as T & { status?: unknown };
  return (s ? { ...rest, status: s } : rest) as T & { status?: ProvenanceStatus };
}
