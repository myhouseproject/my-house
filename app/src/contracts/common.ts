// Shared building blocks for the v1 contract catalogue (system-design.md §1.5).
// Units: lengths in mm, areas in m², prices in PLN. Points are [x, y] in mm in project coordinates.
import { z } from 'zod';
import type { Status } from '../core/model';
import type { DataContract } from './types';

export const StatusSchema = z.enum(['measured', 'ordered', 'project', 'assumed', 'derived']);
export const ReadingStatusSchema = z.enum(['measured', 'ordered', 'project', 'assumed', 'derived', 'to_verify']);
export type ReadingStatus = z.infer<typeof ReadingStatusSchema>;
/** Optional top-level provenance summary every payload may carry (system-design §1.5, R0-IR-04): the weakest status
 *  of the records it was computed from. Producers set it; `statusOf` combines it with the record statuses. */
export const PayloadStatus = ReadingStatusSchema.optional();

export const Pt2 = z.tuple([z.number(), z.number()]);
export const Pt3 = z.tuple([z.number(), z.number(), z.number()]);
export const Polygon = z.array(Pt2).min(3);
export const Urn = z.string().min(1);
export const Localized = z.object({ en: z.string(), pl: z.string() });
/** Row-major 3×3 matrix (9 numbers), used for 2D affine transforms (px → mm). */
export const Mat3 = z.array(z.number()).length(9);
/** Column-major 4×4 matrix (16 numbers), as in three.js. */
export const Mat4 = z.array(z.number()).length(16);

/** Reference to a binary in the project's blob store (store-internal path + content hash). */
export const BlobPath = z.string().min(1);
export const Sha256Hex = z.string().regex(/^[0-9a-f]{64}$/, 'sha256 must be 64 lowercase hex chars');

/** Weakest-first order for provenance summaries. 'derived' is neutral: it never downgrades a payload. */
const WEAKNESS: Record<ReadingStatus, number> = { to_verify: 0, assumed: 1, project: 2, ordered: 3, measured: 4, derived: 5 };

/** Weakest provenance status of a list (to_verify < assumed < project < ordered < measured; derived is neutral). */
export function weakest(statuses: Iterable<ReadingStatus | undefined>): Status | 'to_verify' | undefined {
  let best: ReadingStatus | undefined;
  for (const s of statuses) if (s && (best === undefined || WEAKNESS[s] < WEAKNESS[best])) best = s;
  return best;
}

const topStatus = (payload: unknown): ReadingStatus | undefined =>
  payload && typeof payload === 'object' ? (payload as { status?: ReadingStatus }).status : undefined;

/** statusOf for a payload whose records live in `collection` and carry a `status` field; the payload's own
 *  top-level `status` summary (if any) takes part too. */
export function statusOfCollection(collection: string) {
  return (payload: unknown): Status | 'to_verify' | undefined => {
    const recs = getPath(payload, collection);
    const own = Array.isArray(recs) ? recs.map(r => (r && typeof r === 'object' ? (r as { status?: ReadingStatus }).status : undefined)) : [];
    return weakest([topStatus(payload), ...own]);
  };
}

/** statusOf for payloads without record statuses: the top-level `status` summary (R0-IR-04). */
export const statusOfPayload = (payload: unknown): Status | 'to_verify' | undefined => weakest([topStatus(payload)]);

/** Read a dotted path ('tables.Rooms') from a JSON-like value. */
export function getPath(value: unknown, path: string): unknown {
  let cur: unknown = value;
  for (const seg of path.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

/** Key by a string field of the record ('urn', 'id', 'key'). */
export const keyBy = (field: string) => (record: unknown): string => {
  const v = record && typeof record === 'object' ? (record as Record<string, unknown>)[field] : undefined;
  return typeof v === 'string' || typeof v === 'number' ? String(v) : '';
};

/** Builds a descriptor; keeps the generic schema type while matching the frozen DataContract interface. */
export function defineContract<S extends z.ZodTypeAny>(c: {
  id: string; version: string; schema: S; description: string;
  key?: (record: unknown) => string; collection?: string;
  statusOf?: (payload: z.infer<S>) => Status | 'to_verify' | undefined;
}): DataContract<z.infer<S>> {
  return c as DataContract<z.infer<S>>;
}
