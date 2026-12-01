// Content digest of input payloads (stable JSON + FNV-1a 64) – sheets record it when a revision is issued and
// compare on every compute, so a 10 mm change upstream flags the sheet set within one propagation (E28-F01-S05).
export function stableJson(v: unknown): string {
  if (v === null || typeof v !== 'object') return typeof v === 'number' ? (Number.isFinite(v) ? String(Math.round(v * 1e4) / 1e4) : 'null') : JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter(k => o[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${stableJson(o[k])}`).join(',')}}`;
}

/** FNV-1a 64-bit as 16 hex chars (two 32-bit halves, no BigInt in the hot loop). */
export function fnv64(s: string): string {
  let h1 = 0x811c9dc5 | 0, h2 = 0xcbf29ce4 | 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c ^ (h1 >>> 7), 0x01000193);
  }
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}
export const digestOf = (v: unknown) => fnv64(stableJson(v));
