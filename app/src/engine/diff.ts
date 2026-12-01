// Record-by-record diff of port payloads using the contract's collection + key (system-design.md §3.4).
import type { DataContract } from '../contracts/types';
import { getPath } from '../contracts/common';
import { canonicalJson } from './canonical';

export interface PayloadDiff {
  added: string[];
  removed: string[];
  changed: string[];
  /** Number of records changed (added + removed + changed); 1 for a changed payload without collection. */
  total: number;
  summary: string;
}

const safeCanon = (v: unknown) => { try { return canonicalJson(v); } catch { return String(v); } };
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const fmt = (v: number) => String(Math.round(v * 1000) / 1000);

/** Numeric field changes of one record, for a summary like 'R03: area_m2 6.36 → 6.5'. */
function numericDelta(a: unknown, b: unknown): string[] {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return [];
  const out: string[] = [];
  for (const k of Object.keys(b as object).sort()) {
    const x = (a as Record<string, unknown>)[k], y = (b as Record<string, unknown>)[k];
    if (typeof x === 'number' && typeof y === 'number' && x !== y) out.push(`${k} ${fmt(x)} → ${fmt(y)}`);
  }
  return out;
}

const shortKey = (k: string) => (k.includes('#') ? k.slice(k.lastIndexOf('#') + 1) : k);

export function diffPayload(contract: DataContract | undefined, before: unknown, after: unknown): PayloadDiff {
  const empty: PayloadDiff = { added: [], removed: [], changed: [], total: 0, summary: 'no change' };
  if (safeCanon(before) === safeCanon(after)) return empty;
  const coll = contract?.collection, key = contract?.key;
  const ra = coll ? getPath(before, coll) : undefined, rb = coll ? getPath(after, coll) : undefined;
  if (!coll || !key || (!Array.isArray(ra) && before !== undefined) || (!Array.isArray(rb) && after !== undefined)) {
    return { ...empty, total: 1, summary: before === undefined ? 'output added' : after === undefined ? 'output removed' : 'payload changed' };
  }
  const ma = new Map((Array.isArray(ra) ? ra : []).map(r => [key(r), r] as const));
  const mb = new Map((Array.isArray(rb) ? rb : []).map(r => [key(r), r] as const));
  const added = [...mb.keys()].filter(k => !ma.has(k)).sort();
  const removed = [...ma.keys()].filter(k => !mb.has(k)).sort();
  const changed = [...mb.keys()].filter(k => ma.has(k) && safeCanon(ma.get(k)) !== safeCanon(mb.get(k))).sort();
  const total = added.length + removed.length + changed.length;
  let summary: string;
  if (total === 0) summary = 'payload changed outside records';
  else if (total === 1 && changed.length === 1 && numericDelta(ma.get(changed[0]), mb.get(changed[0])).length) {
    summary = `${shortKey(changed[0])}: ${numericDelta(ma.get(changed[0]), mb.get(changed[0])).slice(0, 2).join(', ')}`;
  } else {
    const extra = [added.length ? `${added.length} added` : '', removed.length ? `${removed.length} removed` : ''].filter(Boolean);
    summary = `${plural(total, 'record')} changed${extra.length ? ` (${extra.join(', ')})` : ''}`;
  }
  return { added, removed, changed, total: total || 1, summary };
}
