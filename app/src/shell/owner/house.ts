// The owner's house from a private link (owner decision 2026-12-08, replaces the encrypted copy in the repo).
// The link carries the project bundle in the URL fragment: `#/house/<base64url(gzip(bundle))>`. A fragment never
// reaches a server, so nothing about the house is published with the app or stored in the repository. Opening the
// link imports the bundle once (one commit: the state before stays in History); opening the same link again does
// nothing. Links are made outside the repo with `npm run house-link -- <bundle.myhouse.json>`.

export const HOUSE_PREFIX = '#/house/';
const REV = 'mh.ownerHouse.rev';
const OLD_KEYS = ['mh.ownerHouse.key'];                 // the retired passphrase flow kept a key here

export type HouseState =
  | { kind: 'none' } | { kind: 'current'; rev: string; workspaces: string[] }
  | { kind: 'updated'; rev: string; workspaces: string[] }
  /** the link holds a newer version but a project has unsaved edits: loaded only when the owner asks */
  | { kind: 'waiting'; payload: string }
  | { kind: 'failed'; error: string };
export interface HouseRuntime {
  importBundle(file: File): Promise<{ workspaces: string[] }>;
  /** true when a project with unsaved edits would be replaced */
  busy?(): boolean;
  /** true when this browser still has the project (a deleted house is imported again from the same link) */
  has?(workspace: string): boolean;
}
interface Stored { rev: string; workspaces: string[] }
const readRev = (): Stored | null => {
  try { const v = JSON.parse(localStorage.getItem(REV) ?? 'null') as Stored | null; return v && typeof v.rev === 'string' && Array.isArray(v.workspaces) ? v : null; } catch { return null; }
};

// ---- link payload: gzip + base64url (no padding) ----
const toB64url = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const fromB64url = (s: string) => {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) throw new Error('The link is damaged (unexpected characters).');
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const pipe = async (bytes: Uint8Array, t: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(t)).arrayBuffer());

export async function encodeHouse(bundleText: string): Promise<string> {
  return toB64url(await pipe(new TextEncoder().encode(bundleText), new CompressionStream('gzip')));
}

/** Payload → bundle text and its revision (first 16 hex digits of SHA-256). Throws a readable error. */
/** Gunzip with a ceiling on the output, so a crafted link cannot expand into gigabytes. */
async function gunzipCapped(bytes: Uint8Array, max: number): Promise<Uint8Array> {
  const reader = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const parts: Uint8Array[] = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    n += value.length; if (n > max) { void reader.cancel(); throw new Error('The link is too large.'); }
    parts.push(value);
  }
  const out = new Uint8Array(n); let o = 0; for (const v of parts) { out.set(v, o); o += v.length; }
  return out;
}

export async function decodeHouse(payload: string, maxBytes = 64 * 1024 * 1024): Promise<{ text: string; rev: string }> {
  let text: string;
  try { text = new TextDecoder().decode(await gunzipCapped(fromB64url(payload), maxBytes)); }
  catch (err) { throw new Error(err instanceof Error && err.message.startsWith('The link') ? err.message : 'The link is damaged or cut short. Copy the whole link and open it again.'); }
  let format: unknown;
  try { format = (JSON.parse(text) as { format?: unknown }).format; } catch { format = undefined; }
  if (format !== 'myhouse.bundle/1') throw new Error('The link does not hold a project.');
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return { text, rev: [...hash.slice(0, 8)].map(b => b.toString(16).padStart(2, '0')).join('') };
}

// ---- taking the link out of the address bar (runs before the router reads the hash) ----
let pending: string | null = null;
const listeners = new Set<() => void>();
/** Keep the payload for the host and replace the address with Home, so the house is not left in the address bar,
 *  the back/forward list or a bookmark. The browser's own History list still keeps the opened link (no page can
 *  remove that): delete that History entry afterwards. A private window
 *  would not keep the house either, because it forgets its storage when closed. */
export function captureHouseLink(loc: Pick<Location, 'hash' | 'pathname' | 'search'> | undefined = typeof location === 'undefined' ? undefined : location,
  hist: Pick<History, 'replaceState'> | undefined = typeof history === 'undefined' ? undefined : history): boolean {
  if (!loc?.hash.startsWith(HOUSE_PREFIX)) return false;
  pending = loc.hash.slice(HOUSE_PREFIX.length);
  hist?.replaceState(null, '', `${loc.pathname}${loc.search}#/home`);
  listeners.forEach(f => f());
  return true;
}
/** Capture now and whenever a link is opened in a tab where the app already runs (same-page hash change). The
 *  listener is added before the router's, so the router only ever sees #/home. */
export function watchHouseLink(): void {
  captureHouseLink();
  if (typeof addEventListener !== 'undefined') addEventListener('hashchange', () => { captureHouseLink(); });
}
export function takeHouseLink(): string | null { const p = pending; pending = null; return p; }
/** Called after each captured link (the host then takes it). */
export function onHouseLink(f: () => void): () => void { listeners.add(f); return () => { listeners.delete(f); }; }

// one import at a time per page (phone/desktop switch, StrictMode)
let inflight: Promise<HouseState> | null = null;
const once = (f: () => Promise<HouseState>) => { const p = (inflight ?? Promise.resolve(null)).then(f, f); inflight = p.finally(() => { if (inflight === p) inflight = null; }); return p; };

/** Import the house from a link payload unless this version is already here. `force` ignores unsaved edits. */
export function openHouseLink(rt: HouseRuntime, payload: string, force = false): Promise<HouseState> {
  return once(async () => {
    for (const k of OLD_KEYS) localStorage.removeItem(k);
    let house: { text: string; rev: string };
    try { house = await decodeHouse(payload); } catch (err) { return { kind: 'failed', error: err instanceof Error ? err.message : String(err) }; }
    const here = readRev();
    if (here?.rev === house.rev && here.workspaces.every(w => rt.has?.(w) ?? true)) return { kind: 'current', rev: house.rev, workspaces: here.workspaces };
    if (!force && rt.busy?.()) return { kind: 'waiting', payload };
    try {
      const r = await rt.importBundle(new File([house.text], 'my-house.myhouse.json', { type: 'application/json' }));
      localStorage.setItem(REV, JSON.stringify({ rev: house.rev, workspaces: r.workspaces } satisfies Stored));
      return { kind: 'updated', rev: house.rev, workspaces: r.workspaces };
    } catch (err) {
      return { kind: 'failed', error: err instanceof Error ? err.message : String(err) };
    }
  });
}
