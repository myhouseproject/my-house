// my-house link reader – a tiny Cloudflare Worker that fetches ONE product page for the catalogue's "paste a product
// link" (and BIM portal pages), because a static browser app cannot read most shop pages (CORS).
//
//   GET /page?url=<https://shop/product>   → the page's HTML (text, at most 3 MB), CORS for the app's origins only
//   GET /health                             → "ok"
//
// Rules: http(s) only, no credentials in the address, no local or private network addresses, no redirects to them;
// one page per request, no crawling, no cookies sent or kept; a per-IP rate limit (30 pages / 10 min) on top of
// Cloudflare's own. The app parses the HTML itself (app/src/types/library/sources/pageparse.ts).
/** The part of Cloudflare's KV binding the reader uses (kept local, so no workers-types package is needed). */
export interface KVNamespace { get(key: string): Promise<string | null>; put(key: string, value: string, o?: { expirationTtl?: number }): Promise<void> }
export interface Env {
  /** Comma-separated origins allowed to call the reader, e.g. "https://myhouseproject.github.io,http://localhost:5173". */
  ALLOWED_ORIGINS?: string;
  /** Optional KV namespace for the rate limit; without it the limit is per isolate (best effort). */
  RATE?: KVNamespace;
}

const MAX_BYTES = 3_000_000;
const LIMIT = 30, WINDOW_S = 600;
const UA = 'my-house-link-reader/1.0 (+https://github.com/myhouseproject/my-house; one page per user paste)';

export function blockedHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || !h.includes('.') && !h.includes(':')) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const [a, b] = h.split('.').map(Number);
    const c = Number(h.split('.')[2]);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
      || (a === 198 && (b === 18 || b === 19)) || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113);
  }
  if (h.includes(':')) return true;   // no IPv6 literals
  return false;
}

export function checkTarget(raw: string | null): URL | string {
  if (!raw) return 'missing url';
  let u: URL;
  try { u = new URL(raw); } catch { return 'not a URL'; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'only http(s)';
  if (u.username || u.password) return 'no credentials';
  if (u.port && !['80', '443'].includes(u.port)) return 'standard ports only';
  if (blockedHost(u.hostname)) return 'local addresses are not allowed';
  u.hash = '';
  return u;
}

const hits = new Map<string, { n: number; t: number }>();
async function allowed(env: Env, ip: string): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000), key = `rl:${ip}:${Math.floor(now / WINDOW_S)}`;
  if (env.RATE) {
    const n = Number((await env.RATE.get(key)) ?? 0);
    if (n >= LIMIT) return false;
    await env.RATE.put(key, String(n + 1), { expirationTtl: WINDOW_S * 2 });
    return true;
  }
  const cur = hits.get(key) ?? { n: 0, t: now };
  cur.n++; hits.set(key, cur);
  if (hits.size > 5000) hits.clear();
  return cur.n <= LIMIT;
}

function cors(env: Env, origin: string | null): Record<string, string> {
  const list = (env.ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (!origin || !list.includes(origin)) return {};
  return { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': 'accept', vary: 'origin' };
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    try { return await handle(req, env); }
    catch { return new Response('the page could not be read', { status: 502, headers: cors(env, req.headers.get('origin')) }); }
  },
};

async function handle(req: Request, env: Env): Promise<Response> {
  {
    const url = new URL(req.url), origin = req.headers.get('origin'), h = cors(env, origin);
    if (req.method === 'OPTIONS') return new Response(null, { status: h['access-control-allow-origin'] ? 204 : 403, headers: h });
    if (url.pathname === '/health') return new Response('ok', { headers: h });
    if (url.pathname !== '/page' || req.method !== 'GET') return new Response('not found', { status: 404, headers: h });
    if (!h['access-control-allow-origin']) return new Response('origin not allowed', { status: 403 });
    if (!(await allowed(env, req.headers.get('cf-connecting-ip') ?? 'unknown'))) return new Response('too many pages, try again in a few minutes', { status: 429, headers: h });
    let target = checkTarget(url.searchParams.get('url'));
    if (typeof target === 'string') return new Response(target, { status: 403, headers: h });
    // follow up to 4 redirects by hand, checking every hop
    let res: Response | undefined;
    for (let hop = 0; hop < 5; hop++) {
      res = await fetch(target.toString(), { redirect: 'manual', headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml', 'accept-language': 'pl,en;q=0.8' } });
      if (res.status < 300 || res.status >= 400) break;
      const next = checkTarget(new URL(res.headers.get('location') ?? '', target).toString());
      if (typeof next === 'string') return new Response(`redirect refused: ${next}`, { status: 403, headers: h });
      target = next;
    }
    if (!res || (res.status >= 300 && res.status < 400)) return new Response('too many redirects', { status: 502, headers: h });
    const type = res.headers.get('content-type') ?? '';
    if (!/text\/html|application\/xhtml|text\/plain/i.test(type)) return new Response('not a web page', { status: 415, headers: h });
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = []; let size = 0;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length; chunks.push(value);
      if (size > MAX_BYTES) { await reader.cancel(); break; }
    }
    const body = new Uint8Array(Math.min(size, MAX_BYTES)); let off = 0;
    for (const c of chunks) { const n = Math.min(c.length, body.length - off); body.set(c.subarray(0, n), off); off += n; if (off >= body.length) break; }
    // re-encode as UTF-8 from the page's own charset (Polish shops still use windows-1250 / ISO-8859-2); served as
    // inert text so the reader's origin never renders third-party HTML
    const charset = /charset=([\w-]+)/i.exec(type)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(new TextDecoder('latin1').decode(body.subarray(0, 4096)))?.[1] ?? 'utf-8';
    let text: string;
    try { text = new TextDecoder(charset).decode(body); } catch { text = new TextDecoder('utf-8').decode(body); }
    return new Response(text, { status: res.ok ? 200 : res.status, headers: { ...h, 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff', 'content-security-policy': 'sandbox', 'cache-control': 'private, max-age=300', 'x-final-url': target.toString() } });
  }
}
