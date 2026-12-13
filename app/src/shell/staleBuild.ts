// Round 9: after a new version of the site goes live, a tab still running the old one asks for code files that the
// new version renamed ("Failed to fetch dynamically imported module"). Every page then failed to load until the
// browser was closed. Such an error is a stale page, not a broken editor: load the new version (once a minute at most).
const STALE = /dynamically imported module|a module script failed|Unable to preload/i;
function isStaleBuild(e: unknown): boolean { return STALE.test(String((e as Error)?.message ?? e)); }
export function reloadIfStale(e: unknown): boolean {
  if (!isStaleBuild(e)) return false;
  try {
    if (Date.now() - +(sessionStorage.mhStale ?? 0) < 6e4) return false;
    sessionStorage.mhStale = Date.now();
  } catch { /* storage off: still reload once */ }
  location.reload();
  return true;
}
