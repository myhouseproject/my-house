// Undo boundary for component editors: inside an editor, Ctrl+Z / "Cofnij" only undoes edits of that component.
// Creating (or otherwise changing) the component itself is undone from the workspace view or the history panel –
// so a few Ctrl+Z too many never deletes the plan the user is drawing.
import type { Changeset } from '../core/model';

export interface EditorScope { ws: string; id: string }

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
  return touches;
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

export const OUT_OF_SCOPE_PL = 'Ten krok nie dotyczy tego składnika (np. jego utworzenie) – cofnij go z widoku obszaru roboczego albo z panelu Historia.';
export const OUT_OF_SCOPE_EN = 'This step is not an edit of this component (e.g. its creation) – undo it from the workspace view or the History panel.';
