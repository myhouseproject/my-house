// Tab lifecycle registry (E01-F01-S04): the mounted editor of each tab registers its EditorLifecycle through
// frame.registerLifecycle; deactivation caches its view state (restored on return); closing asks save/discard/cancel
// when tool state is uncommitted. Module-level (per browser tab), not persisted.
import type { Json } from '../../core/model';
import type { EditorLifecycle } from '../../sdk/frame';

interface Entry { lifecycle?: EditorLifecycle; cached?: Json; uncommitted?: boolean }
const entries = new Map<string, Entry>();
const get = (key: string) => { let e = entries.get(key); if (!e) { e = {}; entries.set(key, e); } return e; };

export const lifecycles = {
  register(key: string, l: EditorLifecycle) { get(key).lifecycle = l; return () => { if (entries.get(key)?.lifecycle === l) get(key).lifecycle = undefined; }; },
  restored: (key: string): Json | undefined => entries.get(key)?.cached,
  canDeactivate(key: string): boolean { try { return entries.get(key)?.lifecycle?.canDeactivate?.() ?? true; } catch { return true; } },
  /** Called when the editor unmounts (tab switch / navigation): cache its view state. */
  deactivate(key: string) {
    const e = entries.get(key);
    if (!e?.lifecycle) return;
    try { e.cached = e.lifecycle.onDeactivate?.(); e.uncommitted = !!e.lifecycle.hasUncommittedToolState?.(); } catch { /* an editor bug must not block navigation */ }
    e.lifecycle = undefined;
  },
  /** Does closing this tab need the save/discard/cancel prompt? */
  needsPrompt(key: string): boolean {
    const e = entries.get(key);
    if (!e) return false;
    try { return e.lifecycle ? !!e.lifecycle.hasUncommittedToolState?.() : !!e.uncommitted; } catch { return false; }
  },
  isMounted: (key: string) => !!entries.get(key)?.lifecycle,
  commit(key: string) { entries.get(key)?.lifecycle?.commitToolState?.(); },
  discard(key: string) { entries.get(key)?.lifecycle?.discardToolState?.(); },
  forget(key: string) { entries.delete(key); },
};
