// Bound claims (E04-F03-S02): a claim whose `source_id` is 'bind:<component>:<port>/<key>' (or the short
// 'bind:<key>') takes its value from a connected port payload and is re-read on every refresh. The kernel
// only parses and resolves references; plugins supply the readings of their connected inputs.
import type { Status } from './api';

export interface BindRef { component?: string; port?: string; key: string; raw: string }
export interface BoundReading { component?: string; port?: string; key: string; value_mm: number; status: Status | 'to_verify' }

/** 'bind:spec-r07:measurements/s1_finished_mm' → { component, port, key }; 'bind:s1' → { key }. */
export function parseBind(sourceId: string | undefined): BindRef | null {
  if (!sourceId || !sourceId.startsWith('bind:')) return null;
  const body = sourceId.slice(5).trim();
  if (!body) return null;
  const m = /^(?:([^:/]+):)?(?:([^/]+)\/)?(.+)$/.exec(body);
  if (!m || !m[3]) return null;
  return { ...(m[1] ? { component: m[1] } : {}), ...(m[2] ? { port: m[2] } : {}), key: m[3], raw: sourceId };
}

export type BindResolution = { ok: true; value: number; status: Status } | { ok: false; reason: 'missing' | 'ambiguous'; message: { en: string; pl: string } };

/** Resolve a reference against the available readings (component and port narrow the match when given). */
export function resolveBind(ref: BindRef, readings: BoundReading[]): BindResolution {
  const hits = readings.filter(r => r.key === ref.key && (!ref.component || r.component === ref.component) && (!ref.port || !r.port || r.port === ref.port));
  if (!hits.length) return { ok: false, reason: 'missing', message: { en: `bound reading ${ref.raw.slice(5)} not found in connected inputs`, pl: `nie znaleziono powiązanego pomiaru ${ref.raw.slice(5)} we wejściach` } };
  const values = new Set(hits.map(h => h.value_mm));
  if (values.size > 1) return { ok: false, reason: 'ambiguous', message: { en: `bound reading ${ref.key} has different values in ${hits.length} inputs – qualify it with the component`, pl: `powiązany pomiar ${ref.key} ma różne wartości w ${hits.length} wejściach – wskaż składnik` } };
  const h = hits[0];
  return { ok: true, value: h.value_mm, status: h.status === 'to_verify' ? 'assumed' : h.status };
}
