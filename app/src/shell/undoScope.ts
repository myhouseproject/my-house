// Undo boundary for project-part editors: inside an editor, Ctrl+Z / Undo only undoes edits of that part.
// Creating (or otherwise changing) the component itself is undone from the workspace view or the history panel –
// so a few Ctrl+Z too many never deletes the plan the user is drawing.
import type { Changeset } from '../core/model';

export interface EditorScope { ws: string; id: string }

/** Changesets an editor made in OTHER parts on purpose (routed edits – dispatchTo / transact of a façade such as the
 *  bathroom, which owns no data): changeset id → the editor's `ws/id`. They are undone from that editor too
 *  (ux-v2 S6a; before, the bathroom could never undo its own edits). Tab-session scope, like the undo stack. */
const routed = new Map<string, string>();
export function markRouted(csId: string | undefined, scope: EditorScope): void { if (csId) routed.set(csId, `${scope.ws}/${scope.id}`); }

/** True when the changeset may be undone/redone from inside the editor of `scope`. */
export function inEditorScope(cs: Changeset | undefined, scope: EditorScope): boolean {
  if (!cs || !cs.commands.length) return false;
  const self = `${scope.ws}/${scope.id}`;
  let touches = false;
  for (const c of cs.commands) {
    if (c.type === 'core.createComponent' || c.type === 'core.deleteComponent' || c.type === 'core.restoreComponent') {
      const p = c.payload as { id?: unknown } | null;
      if (p && p.id === scope.id) return false;
    }
    if (c.target === self) touches = true;
  }
  return touches || routed.get(cs.id) === self;
}

interface UndoRuntime { getSnapshot(): { undo: Changeset[]; redo: Changeset[] }; undo(): void; redo(): void }
export type UndoRoute = { page: string; ws?: string; id?: string };

/** Undo/redo that respects the editor boundary. Returns false (and does nothing) when the step is out of scope. */
export function scopedStep(rt: UndoRuntime, route: UndoRoute, dir: 'undo' | 'redo'): boolean {
  const snap = rt.getSnapshot();
  const top = dir === 'undo' ? snap.undo.at(-1) : snap.redo.at(-1);
  if (!top) return true;
  if (route.page === 'component' && route.ws && route.id && !inEditorScope(top, { ws: route.ws, id: route.id })) return false;
  if (dir === 'undo') rt.undo(); else rt.redo();
  return true;
}

/** String key of the message shown when Ctrl Z / Ctrl Y is out of the editor's scope (i18n/shell.ts). */
export const OUT_OF_SCOPE_KEY = 'undo.outOfScope' as const;
