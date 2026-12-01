// HTTP for connectors: timeout, CORS detection (a browser reports a blocked cross-origin request as a bare
// TypeError), and a cache that obeys each connector's CachePolicy:
//   none        – never kept (Google: terms forbid storing content outside the service; the browser's own HTTP
//                 cache still applies Cache-Control as the API instructs),
//   memory      – kept in this tab up to max-age (and never longer than the response's own max-age),
//   persistent  – Cache Storage ('myhouse-external-v1') up to max-age (open public data such as GUGiK PZGiK).
// Tests inject `fetchImpl`; no network in unit tests.
import type { CachePolicy } from './types';

export class CorsBlockedError extends Error {
  constructor(public url: string, public fallback?: string) {
    super(`Przeglądarka zablokowała zapytanie do ${new URL(url).host} (brak nagłówków CORS lub brak sieci).${fallback ? ' ' + fallback : ''}`);
    this.name = 'CorsBlockedError';
  }
}
export class HttpError extends Error {
  constructor(public url: string, public status: number, body: string) {
    super(`Serwer ${new URL(url).host} odpowiedział ${status}${body ? ': ' + body.slice(0, 160) : ''}`);
    this.name = 'HttpError';
  }
}

export interface HttpRequest { url: string; method?: 'GET' | 'POST'; body?: string; headers?: Record<string, string>; timeout_ms?: number; cache?: CachePolicy; fallback?: string; signal?: AbortSignal }
export interface Http {
  text(r: HttpRequest | string): Promise<string>;
  json<T = unknown>(r: HttpRequest | string): Promise<T>;
  bytes(r: HttpRequest | string): Promise<Uint8Array>;
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;
const CACHE_NAME = 'myhouse-external-v1';

function maxAgeOf(res: Response): number | undefined {
  const m = /max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '');
  return m ? Number(m[1]) : undefined;
}

export function createHttp(fetchImpl: FetchLike = (u, i) => fetch(u, i), now: () => number = () => Date.now()): Http & { clear(): void } {
  const mem = new Map<string, { at: number; ttl: number; body: Uint8Array }>();
  async function raw(r: HttpRequest): Promise<Uint8Array> {
    const key = `${r.method ?? 'GET'} ${r.url} ${r.body ?? ''}`;
    const policy = r.cache;
    if (policy && policy.store !== 'none') {
      const hit = mem.get(key);
      if (hit && now() - hit.at < hit.ttl * 1000) return hit.body;
      if (policy.store === 'persistent' && typeof caches !== 'undefined' && (r.method ?? 'GET') === 'GET') {
        try {
          const c = await caches.open(CACHE_NAME), res = await c.match(r.url);
          const at = Number(res?.headers.get('x-myhouse-at') ?? 0);
          if (res && now() - at < policy.maxAge_s * 1000) return new Uint8Array(await res.arrayBuffer());
        } catch { /* cache storage unavailable */ }
      }
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), r.timeout_ms ?? 30000);
    r.signal?.addEventListener('abort', () => ctl.abort());
    let res: Response;
    try {
      res = await fetchImpl(r.url, { method: r.method ?? 'GET', body: r.body, headers: r.headers, signal: ctl.signal, mode: 'cors', credentials: 'omit' });
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw new Error(`Przekroczono czas oczekiwania na ${new URL(r.url).host}`);
      throw new CorsBlockedError(r.url, r.fallback);
    } finally { clearTimeout(timer); }
    const body = new Uint8Array(await res.arrayBuffer());
    if (!res.ok) throw new HttpError(r.url, res.status, new TextDecoder().decode(body.slice(0, 400)));
    if (policy && policy.store !== 'none') {
      const ttl = Math.min(policy.maxAge_s, maxAgeOf(res) ?? policy.maxAge_s);
      if (ttl > 0) {
        mem.set(key, { at: now(), ttl, body });
        if (mem.size > 400) mem.delete(mem.keys().next().value as string);
        if (policy.store === 'persistent' && typeof caches !== 'undefined' && (r.method ?? 'GET') === 'GET') {
          try {
            const c = await caches.open(CACHE_NAME);
            await c.put(r.url, new Response(body.slice().buffer, { headers: { 'content-type': res.headers.get('content-type') ?? '', 'x-myhouse-at': String(now()) } }));
          } catch { /* quota or unavailable */ }
        }
      }
    }
    return body;
  }
  const norm = (r: HttpRequest | string): HttpRequest => (typeof r === 'string' ? { url: r } : r);
  return {
    bytes: r => raw(norm(r)),
    text: async r => new TextDecoder().decode(await raw(norm(r))),
    json: async r => JSON.parse(new TextDecoder().decode(await raw(norm(r)))),
    clear: () => mem.clear(),
  };
}

/** Builds a URL with query parameters (keeps the order given; encodes values). */
export function withQuery(base: string, params: Record<string, string | number | undefined>): string {
  const q = Object.entries(params).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&');
  return q ? `${base}${base.includes('?') ? (base.endsWith('?') || base.endsWith('&') ? '' : '&') : '?'}${q}` : base;
}

/** Loads an image without CORS (display-only check). Resolves false where Image is unavailable (tests/Node). */
export function probeImage(url: string, timeout_ms = 15000): Promise<boolean> {
  if (typeof Image === 'undefined') return Promise.resolve(false);
  return new Promise(res => {
    const img = new Image(), t = setTimeout(() => { img.src = ''; res(false); }, timeout_ms);
    img.onload = () => { clearTimeout(t); res(img.naturalWidth > 0); };
    img.onerror = () => { clearTimeout(t); res(false); };
    img.src = url;
  });
}
