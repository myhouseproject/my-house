// Shared-workspace links (feature 9): take `#/open/<payload>` out of the address bar before the router reads it, as
// the owner's house link does. Small and in the shell chunk; the import itself is lazy (ShareOpenHost).
const PREFIX = '#/open/';
let pending: string | null = null;
const listeners = new Set<() => void>();
export function captureShareLink(loc: Pick<Location, 'hash' | 'pathname' | 'search'> | undefined = typeof location === 'undefined' ? undefined : location,
  hist: Pick<History, 'replaceState'> | undefined = typeof history === 'undefined' ? undefined : history): boolean {
  if (!loc?.hash.startsWith(PREFIX)) return false;
  pending = loc.hash.slice(PREFIX.length);
  hist?.replaceState(null, '', `${loc.pathname}${loc.search}#/home`);
  listeners.forEach(f => f());
  return true;
}
export function watchShareLink(): void {
  captureShareLink();
  if (typeof addEventListener !== 'undefined') addEventListener('hashchange', () => { captureShareLink(); });
}
export function takeShareLink(): string | null { const p = pending; pending = null; return p; }
export function onShareLink(f: () => void): () => void { listeners.add(f); return () => { listeners.delete(f); }; }
