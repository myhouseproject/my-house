// Undo / redo bound to ONE changeset (toasts, notices, "Undo this change everywhere"): per-part undo means the newest
// change of the project is not necessarily the one a message reports. Call bindUndo right after the change was made;
// a refused step (a later change in a part it touched, or it no longer applies) is reported as a status message.
import type { ProjectRuntime } from '../core/runtime';
import type { T } from './i18n';
import { notify } from './notify/notify';
import { doneMessage, partNamer, scopedStep, type StepIssue } from './undoScope';

const say = (t: T, issue: StepIssue | null) => { if (issue) notify({ kind: 'result', text: t(issue.key as never, issue.params as never) }); };
/** A step that was taken replaces the message about the change it undid (SHL-NOTE-004). */
const sayDone = (t: T, dir: 'undo' | 'redo') => (cs: Parameters<typeof doneMessage>[1]) => say(t, doneMessage(dir, cs));

/** Undo / redo exactly `changeset` (same rules as the editor's Undo); refusals → a status message. */
export function stepChangeset(rt: ProjectRuntime, t: T, dir: 'undo' | 'redo', changeset: string): boolean {
  const issue = scopedStep(rt as never, { page: '' }, dir, partNamer(rt, t('undo.projectPart' as never)), changeset, sayDone(t, dir));
  say(t, issue);
  return !issue;
}

/** Undo of the changeset made just now (the newest one at call time). */
export function bindUndo(rt: ProjectRuntime, t: T): () => void {
  const id = rt.getSnapshot().undo.at(-1)?.id;
  return () => { if (id) stepChangeset(rt, t, 'undo', id); };
}

/** Undo for a step made of several changesets (create an item, connect it, add the Catalog): undoes, newest first,
 *  every changeset recorded since the undo stack had `from` entries. */
export function bindUndoSince(rt: ProjectRuntime, t: T, from: number): () => void {
  const undo = rt.getSnapshot().undo;
  const ids = (undo.length > from ? undo.slice(from) : undo.slice(-1)).map(c => c.id).reverse();
  return () => { for (const id of ids) stepChangeset(rt, t, 'undo', id); };
}

/** Ctrl K / keyboard Undo-Redo for a route: per part in an editor, project-wide elsewhere. */
export function stepRoute(rt: ProjectRuntime, t: T, route: { page: string; ws?: string; id?: string }, dir: 'undo' | 'redo'): void {
  say(t, scopedStep(rt as never, route, dir, partNamer(rt, t('undo.projectPart' as never)), undefined, sayDone(t, dir)));
}
