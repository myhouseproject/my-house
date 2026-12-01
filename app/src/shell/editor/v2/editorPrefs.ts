// Editor-frame preferences of the user (not project data): Basic / Pro and the last pane per editor type.
// Basic/Pro is one per-user preference (spec §5 rule 1). S1b adds `mode` to the shell prefs (shell/format.ts,
// PrefsStore); until then – and as the fallback – it is kept here in localStorage. When the PrefsStore exposes
// `mode` / `setMode`, the host uses them (so the choice follows the user's prefs export/import).
import { useSyncExternalStore } from 'react';
import type { PaneId } from '../../../sdk/chrome';

export type EditorMode = 'basic' | 'pro';
const KEY = 'myhouse.editor.v2';
interface State { mode: EditorMode; pane: Record<string, PaneId> }
const DEFAULT: State = { mode: 'basic', pane: {} };

function read(): State {
  try { const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null; if (raw) { const p = JSON.parse(raw); return { ...DEFAULT, ...p, mode: p.mode === 'pro' ? 'pro' : 'basic', pane: { ...(p.pane ?? {}) } }; } } catch { /* ignore */ }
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
  setMode: (mode: EditorMode) => set({ mode }),
  setPane: (typeId: string, pane: PaneId) => set({ pane: { ...state.pane, [typeId]: pane } }),
  /** Tests only. */
  reset: () => { state = DEFAULT; },
};

/** The shell PrefsStore as S1b extends it (optional members, so this compiles before and after S1b lands). */
interface ModePrefs { get(): { mode?: EditorMode }; setMode?(m: EditorMode): void }

/** Basic/Pro: the shell prefs when they carry `mode` (S1b), else the local store. */
export function useEditorMode(prefs: ModePrefs, prefsState: { mode?: EditorMode }): [EditorMode, (m: EditorMode) => void] {
  const local = useSyncExternalStore(subscribe, editorPrefs.get, editorPrefs.get);
  const shellMode = prefsState.mode;
  const mode: EditorMode = shellMode === 'pro' || shellMode === 'basic' ? shellMode : local.mode;
  const setMode = (m: EditorMode) => { if (prefs.setMode) prefs.setMode(m); editorPrefs.setMode(m); };
  return [mode, setMode];
}

export function useLastPane(typeId: string, available: PaneId[]): [PaneId, (p: PaneId) => void] {
  const s = useSyncExternalStore(subscribe, editorPrefs.get, editorPrefs.get);
  const p = s.pane[typeId];
  return [p && available.includes(p) ? p : 'props', (x: PaneId) => editorPrefs.setPane(typeId, x)];
}
