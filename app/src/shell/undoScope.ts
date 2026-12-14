// Undo / redo per project part (ux-v2 "Undo per part", owner decision m-c): inside an editor, Undo / Redo step back
// and forward through THAT part's own changes, even when other parts were edited since (runtime/partUndo.ts holds
// the rules: a multi-part change is a unit and waits for later changes in the parts it touched; the inverse is
// validated on the current state). Outside an editor they are project-wide (newest change first).
// One host rule stays here: creating (deleting, restoring) the part itself is not undone from its own editor – a few
// Ctrl Z too many never delete the plan the user is drawing; that step is taken from the project page or History.
import type { Changeset, ComponentId } from '../core/model';
import type { StepCheck, StepTarget } from '../runtime/partUndo';

export interface EditorScope { ws: string; id: string }

/** True when the changeset creates, deletes or restores the part `id` itself. */
export function isLifecycleOf(cs: Changeset | undefined, id: ComponentId): boolean {
  return !!cs?.commands.some(c => (c.type === 'core.createComponent' || c.type === 'core.deleteComponent' || c.type === 'core.restoreComponent')
    && (c.payload as { id?: unknown } | null)?.id === id);
}

interface UndoRuntime {
  getSnapshot(): { undo: Changeset[]; redo: Changeset[] };
  undo(): void; redo(): void;
  canUndo?(t?: StepTarget): StepCheck; canRedo?(t?: StepTarget): StepCheck;
  undoStep?(t?: StepTarget): StepCheck; redoStep?(t?: StepTarget): StepCheck;
}
export type UndoRoute = { page: string; ws?: string; id?: string };

/** Why a step cannot be taken, as an i18n key + params (null = it can). */
export interface StepIssue { key: string; params?: Record<string, string> }

/** String key of the message shown when the step is the creation of the open part (i18n/shell.ts). */
export const OUT_OF_SCOPE_KEY = 'undo.outOfScope' as const;

const partOf = (route: UndoRoute): ComponentId | undefined => (route.page === 'component' && route.ws && route.id ? route.id : undefined);

/** Older runtimes (the demo's fake) have one stack only: the top, when it is the open part's (or any outside an editor). */
function legacyCheck(rt: UndoRuntime, dir: 'undo' | 'redo', t: StepTarget): StepCheck {
  const snap = rt.getSnapshot();
  const list = dir === 'undo' ? snap.undo : snap.redo;
  const top = list.at(-1);
  if (!top) return { ok: false, code: 'empty' };
  if (t.changeset && top.id !== t.changeset) return { ok: false, code: 'empty', changeset: list.find(c => c.id === t.changeset) };
  if (t.part && !top.commands.some(c => c.target.endsWith(`/${t.part}`))) return { ok: false, code: 'empty' };
  return { ok: true, changeset: top };
}

export function check(rt: UndoRuntime, dir: 'undo' | 'redo', t: StepTarget): StepCheck {
  const fn = dir === 'undo' ? rt.canUndo : rt.canRedo;
  return fn ? fn.call(rt, t) : legacyCheck(rt, dir, t);
}

/** The issue of a step check, worded for the user. `nameOf` gives a part's name ('' = project settings). */
export function issueOf(c: StepCheck, dir: 'undo' | 'redo', scopePart: ComponentId | undefined, nameOf: (id: ComponentId) => string): StepIssue | null {
  if (c.ok) return scopePart && dir === 'undo' && isLifecycleOf(c.changeset, scopePart) ? { key: OUT_OF_SCOPE_KEY } : null;
  if (c.code === 'empty') return scopePart ? { key: dir === 'undo' ? 'ed2.nothingToUndo' : 'ed2.nothingToRedo' } : null;   // project-wide: silent
  const by = c.blockedBy;
  const part = by ? nameOf(by.part) : '';
  if (c.code === 'blocked' && by) return { key: dir === 'undo' ? 'undo.blocked' : 'redo.blocked', params: { change: by.changeset.label, part } };
  if (by) return { key: dir === 'undo' ? 'undo.dependsOn' : 'redo.dependsOn', params: { change: by.changeset.label, part, what: c.changeset?.label ?? '' } };
  return { key: dir === 'undo' ? 'undo.invalid' : 'redo.invalid', params: { what: c.changeset?.label ?? '' } };
}

/** Undo / redo for the route: per part inside an editor, project-wide elsewhere; or exactly `changeset`.
 *  Returns null when the step was taken, else the issue (nothing changed). `onDone` gets the changeset that was
 *  undone / redone, so the caller can say so (SHL-NOTE-004: the status bar must not keep showing the undone action). */
export function scopedStep(rt: UndoRuntime, route: UndoRoute, dir: 'undo' | 'redo', nameOf: (id: ComponentId) => string = id => id, changeset?: string, onDone?: (cs: Changeset | undefined) => void): StepIssue | null {
  const part = partOf(route);
  const t: StepTarget = changeset ? { changeset } : part ? { part } : {};
  const c = check(rt, dir, t);
  const issue = issueOf(c, dir, changeset ? undefined : part, nameOf);
  if (issue || !c.ok) return issue;
  const step = dir === 'undo' ? rt.undoStep : rt.redoStep;
  if (step) {
    const r = step.call(rt, t);
    const after = issueOf(r, dir, undefined, nameOf);
    if (!after && r.ok) onDone?.(r.changeset ?? c.changeset);
    return after;
  }
  if (dir === 'undo') rt.undo(); else rt.redo();
  onDone?.(c.changeset);
  return null;
}

/** The status line after a step that was taken: "Undone: Draw wall" / "Redone: Draw wall". */
export function doneMessage(dir: 'undo' | 'redo', cs: Changeset | undefined): StepIssue {
  const what = cs?.label?.trim();
  return what ? { key: dir === 'undo' ? 'undo.done' : 'redo.done', params: { what } } : { key: dir === 'undo' ? 'undo.doneAny' : 'redo.doneAny' };
}

/** The part name for messages: the component's name, '' = project settings (`projectLabel`). */
export function partNamer(rt: { getSnapshot(): unknown }, projectLabel: string): (id: ComponentId) => string {
  return id => (id ? (rt.getSnapshot() as { current?: { components: Record<string, { component: { name: string } }> } | null }).current?.components[id]?.component.name ?? id : projectLabel);
}
