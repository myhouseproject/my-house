// Locale formatting (decimal comma and tabular figures in PL) and small local preferences.
import type { ComponentId, WorkspaceId } from '../core/model';
import type { Locale } from './i18n';

export const fmtNumber = (n: number, locale: Locale, digits = 0) =>
  new Intl.NumberFormat(locale === 'pl' ? 'pl-PL' : 'en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);

export function fmtRelative(iso: string | undefined, locale: Locale, now = Date.now()): string {
  if (!iso) return '—';
  const t = Date.parse(iso); if (Number.isNaN(t)) return '—';
  const s = Math.round((now - t) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale === 'pl' ? 'pl' : 'en', { numeric: 'auto', style: 'short' });
  if (Math.abs(s) < 45) return locale === 'pl' ? 'przed chwilą' : 'just now';
  if (Math.abs(s) < 3600) return rtf.format(-Math.round(s / 60), 'minute');
  if (Math.abs(s) < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
  if (Math.abs(s) < 86400 * 30) return rtf.format(-Math.round(s / 86400), 'day');
  return fmtDate(iso, locale);
}
export const fmtDate = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(locale === 'pl' ? 'pl-PL' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
export const fmtDateTime = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(locale === 'pl' ? 'pl-PL' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** Short monogram for a workspace chip ('Dom nad morzem' → 'DN'). */
export const monogram = (name: string) => name.split(/[\s–-]+/).filter(w => /\p{L}|\d/u.test(w[0] ?? '')).slice(0, 2).map(w => w[0]!.toUpperCase()).join('') || '?';

// ---------- preferences (local to this browser; not project data) ----------
export interface RecentEntry { ws: WorkspaceId; id: ComponentId; name: string; type: string; at: string }
export interface Prefs { locale: Locale; recent: RecentEntry[]; favourites: { ws: WorkspaceId; id: ComponentId }[]; pinnedWs: WorkspaceId[]; openWs: WorkspaceId[]; lastWs?: WorkspaceId }
const KEY = 'myhouse.shell.prefs';
const DEFAULT: Prefs = { locale: 'pl', recent: [], favourites: [], pinnedWs: [], openWs: [] };

type Listener = () => void;
export function createPrefs(storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null) {
  let state: Prefs = DEFAULT;
  try { const raw = storage?.getItem(KEY); if (raw) state = { ...DEFAULT, ...JSON.parse(raw) }; } catch { /* ignore */ }
  const listeners = new Set<Listener>();
  const set = (p: Partial<Prefs>) => { state = { ...state, ...p }; try { storage?.setItem(KEY, JSON.stringify(state)); } catch { /* quota */ } listeners.forEach(l => l()); };
  return {
    get: () => state,
    subscribe: (l: Listener) => { listeners.add(l); return () => { listeners.delete(l); }; },
    setLocale: (locale: Locale) => set({ locale }),
    touchRecent: (e: Omit<RecentEntry, 'at'>, at = new Date().toISOString()) =>
      set({ recent: [{ ...e, at }, ...state.recent.filter(r => !(r.ws === e.ws && r.id === e.id))].slice(0, 30) }),
    toggleFavourite: (ws: WorkspaceId, id: ComponentId) =>
      set({ favourites: state.favourites.some(f => f.ws === ws && f.id === id) ? state.favourites.filter(f => !(f.ws === ws && f.id === id)) : [...state.favourites, { ws, id }] }),
    isFavourite: (ws: WorkspaceId, id: ComponentId) => state.favourites.some(f => f.ws === ws && f.id === id),
    togglePin: (ws: WorkspaceId) => set({ pinnedWs: state.pinnedWs.includes(ws) ? state.pinnedWs.filter(w => w !== ws) : [...state.pinnedWs, ws] }),
    /** Up to 3 open workspaces (Fabric multitasking chips), most recent first. */
    openWorkspace: (ws: WorkspaceId) => { if (state.openWs[0] !== ws || state.lastWs !== ws) set({ lastWs: ws, openWs: [ws, ...state.openWs.filter(w => w !== ws)].slice(0, 3) }); },
    closeWorkspace: (ws: WorkspaceId) => set({ openWs: state.openWs.filter(w => w !== ws), lastWs: state.lastWs === ws ? undefined : state.lastWs }),
  };
}
export type PrefsStore = ReturnType<typeof createPrefs>;
