// Editor-frame preference of the user (not project data): the last pane per editor type. Basic / Pro lives in the
// shell prefs (prefsState.mode / prefs.setMode, S1b).
import { useSyncExternalStore } from 'react';
import type { PaneId } from '../../../sdk/chrome';

const KEY = 'myhouse.editor.v2';
interface State { pane: Record<string, PaneId> }
const DEFAULT: State = { pane: {} };

function read(): State {
  try { const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null; if (raw) { const p = JSON.parse(raw); return { pane: { ...(p.pane ?? {}) } }; } } catch { /* ignore */ }
  return DEFAULT;
}
let state: State = read();
const listeners = new Set<() => void>();
function set(p: Partial<State>) {
  state = { ...state, ...p };
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* quota / no storage */ }
  listeners.forEach(l => l());
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export const editorPrefs = {
  get: () => state,
  setPane: (typeId: string, pane: PaneId) => set({ pane: { ...state.pane, [typeId]: pane } }),
  /** Tests only. */
  reset: () => { state = DEFAULT; },
};

export function useLastPane(typeId: string, available: PaneId[]): [PaneId, (p: PaneId) => void] {
  const s = useSyncExternalStore(subscribe, editorPrefs.get, editorPrefs.get);
  const p = s.pane[typeId];
  return [p && available.includes(p) ? p : 'props', (x: PaneId) => editorPrefs.setPane(typeId, x)];
}
