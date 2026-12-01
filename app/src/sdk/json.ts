// Small JSON utilities shared by plugins and the conformance kit (no hashing here – hashing lives in engine/).
import type { Json } from '../core/model';

/** Cast typed plugin data to the platform's Json type (drops `undefined` members on serialisation). */
export const asJson = (value: unknown): Json => value as Json;

/** Deep copy of plain JSON data. */
export function clone<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

/** Recursively freezes plain data so accidental mutation throws in strict mode. */
export function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
  }
  return value;
}

/** Stable stringification (sorted keys, `undefined` dropped) – for equality checks and readable diffs. */
export function stableStringify(value: unknown): string {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(x => (x === undefined ? null : walk(x)));
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v as object).sort()) {
        const x = (v as Record<string, unknown>)[k];
        if (x !== undefined) out[k] = walk(x);
      }
      return out;
    }
    if (typeof v === 'number' && Object.is(v, -0)) return 0;
    return v;
  };
  return JSON.stringify(walk(value)) ?? 'undefined';
}

export const deepEqual = (a: unknown, b: unknown): boolean => stableStringify(a) === stableStringify(b);

/** Round to the 0.1 mm policy of the kernel. */
export const r1 = (v: number): number => { const r = Math.round(v * 10) / 10; return Object.is(r, -0) ? 0 : r; };
