// Provenance statuses and claim stacks – the shared building block of every measured/designed value.
// Ported from doc/schema.ts + doc/commands.ts (myhouse.document/2) without changing the meaning:
// statuses measured > ordered > project > assumed, `derived` computed; claims are append-only; a protected
// (measured/ordered) value resists a weaker claim unless the intent is deliberate ('change' | 'unlock').
import { z } from 'zod';
import type { Author, ClaimInput, Localized, ReadingStatus, Status } from './types';

export const StatusSchema = z.enum(['measured', 'ordered', 'project', 'assumed', 'derived']);
export const ReadingStatusSchema = z.enum(['measured', 'ordered', 'project', 'assumed', 'derived', 'to_verify']);
export const DatumSchema = z.enum(['core', 'finished', 'centerline', 'floor', 'world']);
export type Datum = z.infer<typeof DatumSchema>;

export const ClaimSchema = z.object({
  value: z.number(),
  status: StatusSchema,
  source_id: z.string().optional(),
  expression: z.string().optional(),            // '75+100+90cm' – as the contractor wrote it
  intent: z.enum(['correction', 'change', 'unlock']).optional(),
  by: z.string().optional(),
  on: z.string().optional(),                    // ISO date
  note: z.string().optional(),
});
export type Claim = z.infer<typeof ClaimSchema>;

export const ParamSchema = z.object({
  value: z.number(),                            // effective value
  status: StatusSchema,
  datum: DatumSchema.optional(),
  claims: z.array(ClaimSchema).min(1),
});
export type Param = z.infer<typeof ParamSchema>;

export const ProvenanceSchema = z.object({
  status: StatusSchema,
  source_status: z.string().optional(),
  source_id: z.string().optional(),
  source: z.record(z.union([z.string(), z.number()])).optional(),
  note: z.string().optional(),
});
export type Provenance = z.infer<typeof ProvenanceSchema>;

export const RANK: Record<Status, number> = { measured: 4, ordered: 3, project: 2, assumed: 1, derived: 0 };
const READING_RANK: Record<ReadingStatus, number> = { ...RANK, to_verify: -1 };

export const STATUS_LABEL: Record<ReadingStatus, Localized> = {
  measured: { pl: 'pomiar', en: 'measured' },
  ordered: { pl: 'zamówione', en: 'ordered' },
  project: { pl: 'projekt', en: 'design' },
  assumed: { pl: 'założenie', en: 'assumed' },
  derived: { pl: 'wyliczone', en: 'derived' },
  to_verify: { pl: 'do weryfikacji', en: 'to verify' },
};
export const STATUS_COLOR: Record<ReadingStatus, string> = {
  measured: '#2e7d4f', ordered: '#7b4fa8', project: '#3b6ea8', assumed: '#b8741a', derived: '#6b7a80', to_verify: '#c0392b',
};

/** Weakest status of a set (to_verify < derived < assumed < …); undefined for an empty set. */
export function weakest(statuses: Iterable<ReadingStatus | undefined>): ReadingStatus | undefined {
  let out: ReadingStatus | undefined;
  for (const s of statuses) if (s && (out === undefined || READING_RANK[s] < READING_RANK[out])) out = s;
  return out;
}

export function param(value: number, status: Status, extra: Partial<Claim> = {}, datum?: Datum): Param {
  return { value, status, ...(datum ? { datum } : {}), claims: [{ value, status, ...extra }] };
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Append a claim and resolve the effective value by status precedence (§3.3/§5.6 of PRODUCT_DESIGN). */
export function addClaim(p: Param, value: number, input: ClaimInput, stamp: { on: string; by: Author }): Param {
  const claim: Claim = {
    value: r1(value), status: input.status, on: stamp.on, by: stamp.by,
    ...(input.intent ? { intent: input.intent } : {}), ...(input.expression ? { expression: input.expression } : {}),
    ...(input.sourceId ? { source_id: input.sourceId } : {}), ...(input.note ? { note: input.note } : {}),
  };
  const claims = [...p.claims, claim];
  const protectedRank = Math.max(0, ...p.claims.filter(c => c.status === 'measured' || c.status === 'ordered').map(c => RANK[c.status]));
  const deliberate = input.intent === 'change' || input.intent === 'unlock';
  const winner = deliberate || RANK[claim.status] >= protectedRank ? claim : p.claims.filter(c => RANK[c.status] === protectedRank).at(-1)!;
  return { ...p, value: winner.value, status: winner.status, claims };
}

/** Does writing `input` onto `p` need the owner's decision (measured / ordered value resists)? */
export function resists(p: Param | undefined, input: ClaimInput | undefined): 'measured' | 'ordered' | null {
  if (!p || input?.intent) return null;
  return p.status === 'measured' || p.status === 'ordered' ? p.status : null;
}

/** Claim for each of the decision buttons shown when a protected value resists. */
export function claimForIntent(intent: 'correction' | 'change' | 'unlock', expression?: string): ClaimInput {
  const note = { correction: 'Pomiar poprawiony przez właściciela', change: 'Planowana zmiana względem stanu zmierzonego', unlock: 'Pomiar odblokowany jako założenie – do sprawdzenia' }[intent];
  return { status: intent === 'correction' ? 'measured' : 'assumed', intent, note, ...(expression ? { expression } : {}) };
}
