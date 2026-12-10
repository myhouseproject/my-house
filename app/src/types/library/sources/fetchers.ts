// Network for the catalogue sources (editor-only). A static browser app cannot read most shop pages (CORS), so a
// pasted link goes through the small link proxy (worker/link-proxy, a Cloudflare Worker) when one is configured in
// this browser; otherwise the app tries the page directly and, when the browser blocks it, asks the user to paste
// the page's source instead. Open libraries (Poly Haven, Art Institute of Chicago) answer browsers directly.
export const PROXY_KEY = 'myhouse.catalog.proxy.v1';
type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export function proxyUrl(): string | undefined {
  try { const v = localStorage.getItem(PROXY_KEY)?.trim(); if (v) return v; } catch { /* private mode */ }
  const env = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_LINK_PROXY;
  return env?.trim() || undefined;
}
export function setProxyUrl(v: string | null): void {
  try { if (v?.trim()) localStorage.setItem(PROXY_KEY, v.trim()); else localStorage.removeItem(PROXY_KEY); } catch { /* private mode */ }
}

export class PageBlockedError extends Error {
  constructor(public url: string) { super('The browser could not read that page directly (the shop does not allow it). Paste the page source below, or set up the link reader.'); this.name = 'PageBlockedError'; }
}

const MAX = 3_000_000;
/** The HTML of one product page: through the proxy when configured, else directly. */
export async function fetchPage(url: string, opts: { proxy?: string; fetchImpl?: FetchLike; signal?: AbortSignal } = {}): Promise<string> {
  const f = opts.fetchImpl ?? ((u, i) => fetch(u, i));
  const proxy = opts.proxy ?? proxyUrl();
  const target = proxy ? `${proxy.replace(/\/$/, '')}/page?url=${encodeURIComponent(url)}` : url;
  let res: Response;
  try { res = await f(target, { mode: 'cors', credentials: 'omit', signal: opts.signal, headers: { accept: 'text/html,application/xhtml+xml' } }); }
  catch (e) { if ((e as Error).name === 'AbortError') throw e; if (proxy) throw new Error('The link reader did not answer. Check its address, or paste the page source below.'); throw new PageBlockedError(url); }
  if (!res.ok) throw new Error(proxy && res.status === 403 ? 'The link reader refused this address.' : `The page answered ${res.status}. Check the link, or paste the page source below.`);
  const text = await res.text();
  return text.length > MAX ? text.slice(0, MAX) : text;
}

/** Bytes of a file the user picked from an open library (CORS-enabled hosts). */
export async function fetchBytes(url: string, fetchImpl: FetchLike = (u, i) => fetch(u, i)): Promise<Uint8Array> {
  const res = await fetchImpl(url, { mode: 'cors', credentials: 'omit' });
  if (!res.ok) throw new Error(`Download failed (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
}
