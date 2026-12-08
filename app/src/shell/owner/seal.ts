// The owner's own house, published with the app only in encrypted form (owner decision 2026-12-08: an encrypted copy
// on the public site, unlocked once per browser). Format `myhouse.sealed/1`: the project bundle (.myhouse.json text),
// gzip-compressed, AES-256-GCM with a key derived from the passphrase (PBKDF2-SHA-256). `rev` names the plaintext
// (first 16 hex of its SHA-256), so a browser imports each published version once. Works in browsers and Node 20+.
export interface Sealed {
  format: 'myhouse.sealed/1';
  rev: string;
  sealedAt: string;
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string };
  iv: string;
  data: string;
}

export const MIN_ITERATIONS = 600_000;
type Bytes = Uint8Array<ArrayBuffer>;
const enc = new TextEncoder(), dec = new TextDecoder();
export const toB64 = (b: Bytes): string => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
export const fromB64 = (s: string): Bytes => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function pipe(data: Bytes, stream: CompressionStream | DecompressionStream): Promise<Bytes> {
  const out = new Response(new Blob([data]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

export function isSealed(v: unknown): v is Sealed {
  const s = v as Partial<Sealed> | null;
  return !!s && s.format === 'myhouse.sealed/1' && typeof s.rev === 'string' && typeof s.iv === 'string' && typeof s.data === 'string'
    && !!s.kdf && s.kdf.name === 'PBKDF2' && typeof s.kdf.salt === 'string' && Number.isInteger(s.kdf.iterations) && s.kdf.iterations >= MIN_ITERATIONS;
}

/** The AES key for a passphrase and salt; raw bytes so a browser can keep it and skip the passphrase next time. */
export async function deriveKey(passphrase: string, kdf: Sealed['kdf']): Promise<Bytes> {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase.trim()), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(kdf.salt), iterations: kdf.iterations }, base, 256);
  return new Uint8Array(bits);
}

const aes = (raw: Bytes, use: KeyUsage) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [use]);

/** The bundle text; throws when the key is wrong or the data was changed (GCM tag). */
export async function openSealed(s: Sealed, rawKey: Bytes): Promise<string> {
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(s.iv) }, await aes(rawKey, 'decrypt'), fromB64(s.data)));
  return dec.decode(await pipe(plain, new DecompressionStream('gzip')));
}

/** Version id: HMAC-SHA-256 of the plaintext under the key (16 hex), so it reveals nothing about the content. */
export async function revOf(text: string, rawKey: Bytes): Promise<string> {
  const k = await crypto.subtle.importKey('raw', rawKey, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(text)));
  return [...h.slice(0, 8)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Options to seal a new version under the same key as `prev` (same salt and iterations), so browsers that kept the
 *  key load it by themselves; {} when `prev` does not open with this passphrase (a new passphrase: a new salt). */
export async function keepKeyOf(prev: unknown, passphrase: string): Promise<{ salt?: Bytes; iterations?: number }> {
  if (!isSealed(prev)) return {};
  try { await openSealed(prev, await deriveKey(passphrase, prev.kdf)); } catch { return {}; }
  return { salt: fromB64(prev.kdf.salt), iterations: prev.kdf.iterations };
}

export async function seal(text: string, passphrase: string, opts: { iterations?: number; at?: string; salt?: Bytes } = {}): Promise<Sealed> {
  const kdf = { name: 'PBKDF2' as const, hash: 'SHA-256' as const, iterations: Math.max(opts.iterations ?? MIN_ITERATIONS, MIN_ITERATIONS), salt: toB64(opts.salt ?? crypto.getRandomValues(new Uint8Array(16))) };
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const zipped = await pipe(enc.encode(text), new CompressionStream('gzip'));
  const key = await deriveKey(passphrase, kdf);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(key, 'encrypt'), zipped));
  return { format: 'myhouse.sealed/1', rev: await revOf(text, key), sealedAt: opts.at ?? new Date().toISOString(), kdf, iv: toB64(iv), data: toB64(data) };
}
