// View and Edit modes for items (owner request 2026-12-12, "like the Power BI service"). Every item opens in View:
// navigate, zoom, select and inspect, no editing tools. Edit switches the item to editing; changes are possible only
// there. Leaving the item, closing it or going back to View with unsaved changes asks Save / Don't save / Cancel.
//
// There is no second store: an edit session is the runtime's own draft (runtime.ts, undo / redo, the draft persisted
// for recovery). Once the user changes something in a session, autosave stops committing versions (overlays.tsx
// useAutosave asks `hasUnsaved()`), so the draft holds the session's changes:
//   · Save          = runtime.save() – one version, undo history kept;
//   · Don't save    = undo the changesets made in the session (the undo entries not present when it began), then
//                     redo saved entries the session had undone; if that cannot be done step by step, the draft is
//                     discarded (back to the last saved version);
//   · entering Edit with an unsaved draft (left by an earlier crash or another page) saves it first.
// Pure module (no React): EditorHost drives it, main.tsx (Ctrl S / Ctrl Z), context.tsx (leave guard), chrome.tsx (save
// state) and the autosave read it. Tested in editMode.test.ts.
import type { ProjectRuntime } from '../core/runtime';

export interface EditSession {
  ws: string;
  id: string;
  /** Undo changeset ids present when the session began (or at its last Save). */
  entry: ReadonlySet<string>;
}

let session: EditSession | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach(f => f());

/** localStorage key: 'edit' = automation (the e2e suite, which edits right away and moves between items with the
 *  address bar): items open in Edit and changes are autosaved as before modes existed, with no Save question. Read
 *  once at start. */
export const ITEM_MODE_KEY = 'myhouse.itemMode';
const automation = (() => { try { return typeof localStorage !== 'undefined' && localStorage.getItem(ITEM_MODE_KEY) === 'edit'; } catch { return false; } })();

/** Items open in View unless automation asked for Edit (ITEM_MODE_KEY). */
export const opensInEdit = (): boolean => automation;

type SaveRuntime = Pick<ProjectRuntime, 'getSnapshot' | 'undo' | 'redo' | 'discardDraft'> & { save(message?: string): Promise<unknown> };

export const editMode = {
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
  get: (): EditSession | null => session,
  isEditing: (ws: string, id: string) => !!session && session.ws === ws && session.id === id,
  begin(ws: string, id: string, undoIds: readonly string[]) {
    session = { ws, id, entry: new Set(undoIds) };
    emit();
  },
  /** After a Save inside the session: Don't save reverts only what came after it. */
  rebase(undoIds: readonly string[]) {
    if (!session) return;
    session = { ...session, entry: new Set(undoIds) };
    emit();
  },
  end() {
    if (!session) return;
    session = null;
    emit();
  },
  /** Set by the item being edited while it has unsaved changes: called with the hash the user is going to; false =
   *  stay (the item asks Save / Don't save / Cancel and navigates itself afterwards). context.tsx calls it. */
  leaveGuard: null as null | ((toHash: string) => boolean),
  /** Items (ws/id) already opened in this page: a just-created item opens in Edit only the first time. */
  opened: new Set<string>(),
  /** Ctrl S while editing: the open item's Save (set by EditorHost). */
  saveHandler: null as null | (() => void),
};

/** Changes made in the session that are not saved yet: the draft is dirty AND the session changed something (a change
 *  of its own on the undo list, or a change from before it undone). A draft left dirty by the app itself (a new item's
 *  setup still being saved) is not the user's to answer for. */
export function hasUnsaved(rt: Pick<ProjectRuntime, 'getSnapshot'>): boolean {
  if (!session || automation) return false;
  const sn = rt.getSnapshot(), entry = session.entry;
  return sn.dirty && (sn.undo.some(c => !entry.has(c.id)) || sn.redo.some(c => entry.has(c.id)));
}

/** Don't save: put the workspace back where the session began. Returns true when it was done step by step (undo
 *  history kept), false when the draft had to be discarded. The caller saves afterwards to mark the draft clean. */
export function revertSession(rt: SaveRuntime, s: EditSession | null = session): boolean {
  if (!s) return true;
  const top = <T,>(xs: readonly T[]) => xs[xs.length - 1];
  let guard = 10000;
  // 1. undo the session's own changesets, newest first
  for (let cs = top(rt.getSnapshot().undo); cs && !s.entry.has(cs.id) && guard-- > 0; cs = top(rt.getSnapshot().undo)) {
    const before = rt.getSnapshot().undo.length;
    rt.undo();
    if (rt.getSnapshot().undo.length >= before) { rt.discardDraft(); return false; }
  }
  // 2. redo entries that existed at the start and were undone in the session
  for (let cs = top(rt.getSnapshot().redo); cs && s.entry.has(cs.id) && guard-- > 0; cs = top(rt.getSnapshot().redo)) {
    const before = rt.getSnapshot().redo.length;
    rt.redo();
    if (rt.getSnapshot().redo.length >= before) { rt.discardDraft(); return false; }
  }
  // a new change in the session can drop a saved change it had undone from the redo list (runtime clearRedoFor):
  // only an undo list equal to the one at the start is "back where the session began"
  const now = rt.getSnapshot().undo.map(c => c.id);
  if (guard <= 0 || now.length !== s.entry.size || now.some(id => !s.entry.has(id))) { rt.discardDraft(); return false; }
  return true;
}
