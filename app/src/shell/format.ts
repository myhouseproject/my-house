// Locale formatting via Intl with the locale tag (decimal comma in PL) and small local preferences.
import type { ComponentId, WorkspaceId } from '../core/model';
import type { Locale } from './i18n';
import type { DisplayPrefs } from '../sdk/frame';
import { emptyTabs, type TabsState } from './tabs';

/** BCP 47 tag used for Intl formatting (English UI keeps British date/number style). */
export const localeTag = (locale: Locale): string => ({ pl: 'pl-PL', en: 'en-GB' } as Record<string, string>)[locale] ?? locale;

export const fmtNumber = (n: number, locale: Locale, digits = 0) =>
  new Intl.NumberFormat(localeTag(locale), { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);

export function fmtRelative(iso: string | undefined, locale: Locale, now = Date.now()): string {
  if (!iso) return '—';
  const t = Date.parse(iso); if (Number.isNaN(t)) return '—';
  const s = Math.round((now - t) / 1000);
  const rtf = new Intl.RelativeTimeFormat(localeTag(locale), { numeric: 'auto', style: 'short' });
  if (Math.abs(s) < 45) return rtf.format(0, 'second');
  if (Math.abs(s) < 3600) return rtf.format(-Math.round(s / 60), 'minute');
  if (Math.abs(s) < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
  if (Math.abs(s) < 86400 * 30) return rtf.format(-Math.round(s / 86400), 'day');
  return fmtDate(iso, locale);
}
export const fmtDate = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(localeTag(locale), { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
export const fmtDateTime = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(localeTag(locale), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** Short monogram for a workspace chip ('Dom nad morzem' → 'DN'). */
export const monogram = (name: string) => name.split(/[\s–-]+/).filter(w => /\p{L}|\d/u.test(w[0] ?? '')).slice(0, 2).map(w => w[0]!.toUpperCase()).join('') || '?';

// ---------- preferences (local to this browser; not project data) ----------
export interface RecentEntry { ws: WorkspaceId; id: ComponentId; name: string; type: string; at: string }
export interface PaneState { width: number; open: boolean }
export interface Prefs {
  locale: Locale; recent: RecentEntry[]; favourites: { ws: WorkspaceId; id: ComponentId }[]; pinnedWs: WorkspaceId[]; openWs: WorkspaceId[]; lastWs?: WorkspaceId;
  /** E01-F01-S03 open component tabs. */
  tabs: TabsState;
  /** E01-F06-S03 personal display settings (units display only – storage stays mm). */
  display: DisplayPrefs;
  /** E03-F03-S01 right pane width/open per editor type; simplified ribbon. */
  panes: Record<string, PaneState>;
  /** @deprecated replaced by `mode` (ux-v2 S1b); still read by the v1 editor ribbon until S2. */
  ribbonSimple: boolean;
  /** ux-v2 §5: density preference Basic / Pro, per user (follows the prefs store), default Basic. */
  mode: 'basic' | 'pro';
  /** E01-F04-S02 dismissed recommendation ids (ws/rec-id). */
  dismissed: string[];
  /** E38-F03-S04: developer mode (engine dev panel, dependsOn verification). */
  devMode?: boolean;
}
export const PREFS_KEY = 'myhouse.shell.prefs';
const KEY = PREFS_KEY;
export const DEFAULT_DISPLAY: DisplayPrefs = { units: 'mm', density: 'comfortable', touch: false, keyboard: 'default' };
const DEFAULT: Prefs = { locale: 'en', recent: [], favourites: [], pinnedWs: [], openWs: [], tabs: emptyTabs(), display: DEFAULT_DISPLAY, panes: {}, ribbonSimple: false, mode: 'basic', dismissed: [] };

type Listener = () => void;
export function createPrefs(storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null) {
  let state: Prefs = DEFAULT;
  try { const raw = storage?.getItem(KEY); if (raw) { const p = JSON.parse(raw); state = { ...DEFAULT, ...p, display: { ...DEFAULT_DISPLAY, ...(p.display ?? {}) }, mode: p.mode === 'pro' ? 'pro' : 'basic' }; } } catch { /* ignore */ }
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
    setTabs: (tabs: TabsState) => set({ tabs }),
    setDisplay: (d: Partial<DisplayPrefs>) => set({ display: { ...state.display, ...d } }),
    setPane: (typeId: string, p: Partial<PaneState>) => set({ panes: { ...state.panes, [typeId]: { ...{ width: 340, open: true }, ...state.panes[typeId], ...p } } }),
    setRibbonSimple: (v: boolean) => set({ ribbonSimple: v }),
    setMode: (mode: 'basic' | 'pro') => set({ mode }),
    setDevMode: (v: boolean) => set({ devMode: v }),
    dismiss: (id: string) => set({ dismissed: [...state.dismissed.filter(x => x !== id), id].slice(-200) }),
    /** Export / import of personal settings (pre-fill a new device until sign-in sync exists). */
    exportPrefs: () => JSON.stringify({ locale: state.locale, display: state.display, panes: state.panes, ribbonSimple: state.ribbonSimple, mode: state.mode }),
    importPrefs: (json: string) => { const p = JSON.parse(json); set({ ...(p.locale ? { locale: p.locale } : {}), ...(p.display ? { display: { ...DEFAULT_DISPLAY, ...p.display } } : {}), ...(p.panes ? { panes: p.panes } : {}), ...(typeof p.ribbonSimple === 'boolean' ? { ribbonSimple: p.ribbonSimple } : {}), ...(p.mode === 'basic' || p.mode === 'pro' ? { mode: p.mode } : {}) }); },
    closeWorkspace: (ws: WorkspaceId) => set({ openWs: state.openWs.filter(w => w !== ws), lastWs: state.lastWs === ws ? undefined : state.lastWs }),
  };
}
export type PrefsStore = ReturnType<typeof createPrefs>;
