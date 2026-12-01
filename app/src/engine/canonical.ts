// Canonical JSON + SHA-256 (system-design.md §3.1). The ONLY hashing implementation in the app.
// Canonical form: object keys sorted by UTF-16 code unit order, `undefined` object members dropped,
// `undefined` array items → null, -0 → 0, non-finite numbers rejected. Number quantisation (0.1 mm) is the
// serialiser's job (yaml.ts), not the engine's: the engine hashes values as given.
import type { Hash } from '../core/model';

export class CanonicalJsonError extends Error {}

export function canonicalJson(value: unknown): string {
  return write(value, '$');
}

function write(v: unknown, path: string): string {
  if (v === null) return 'null';
  switch (typeof v) {
    case 'boolean': return v ? 'true' : 'false';
    case 'string': return JSON.stringify(v);
    case 'number':
      if (!Number.isFinite(v)) throw new CanonicalJsonError(`non-finite number at ${path}`);
      return Object.is(v, -0) ? '0' : JSON.stringify(v);
    case 'undefined': return 'null';
    case 'bigint': case 'function': case 'symbol':
      throw new CanonicalJsonError(`unsupported ${typeof v} at ${path}`);
  }
  if (Array.isArray(v)) return '[' + v.map((x, i) => write(x, `${path}[${i}]`)).join(',') + ']';
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (ArrayBuffer.isView(v)) return write(Array.from(v as unknown as ArrayLike<number>), path);
  if (v instanceof Map) return write(Object.fromEntries(v), path);
  if (v instanceof Set) return write([...v], path);
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o).filter(k => o[k] !== undefined).sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + write(o[k], `${path}.${k}`)).join(',') + '}';
}

const enc = new TextEncoder();

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('WebCrypto (globalThis.crypto.subtle) is not available – need Node 18+ or a secure browser context');
  return s;
}

/** SHA-256 of a UTF-8 string as 'sha256:<64 hex>'. */
export async function sha256Text(text: string): Promise<Hash> {
  const buf = await subtle().digest('SHA-256', enc.encode(text));
  const b = new Uint8Array(buf);
  let hex = '';
  for (let i = 0; i < b.length; i++) hex += b[i].toString(16).padStart(2, '0');
  return `sha256:${hex}`;
}

/** SHA-256 over the canonical JSON of a value. */
export function hashValue(value: unknown): Promise<Hash> {
  return sha256Text(canonicalJson(value));
}

/** UI form: first 16 hex chars ('sha256:' stripped). Storage always keeps the full hash. */
export const shortHash = (h: Hash): string => h.replace(/^sha256:/, '').slice(0, 16);
