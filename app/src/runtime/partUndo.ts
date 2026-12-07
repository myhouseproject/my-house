// Per-part undo / redo (ux-v2 "Undo per part", owner decision m-c). The undo list stays ONE project-wide list in the
// real order of the changes; a step can now be taken out of order when nothing later depends on it:
//
//   parts(cs)   = the project parts a changeset changed: every component whose subtree its patches touch (creation,
//                 deletion, edits, connectors, pins) + the targets of its commands; '' = project settings (workspace).
//   owns(cs, p) = p ∈ parts(cs) or the changeset was made from p's editor (meta.origin – routed edits of a façade such
//                 as the bathroom, which owns no data).
//   Undo of X   is BLOCKED while a LATER applied changeset shares a part with X ("Undo first: <change> in <part>").
//               For a part's own undo the part's later changesets are by definition undone first, so only multi-part
//               changesets (transact, routed edits, connect + pin, templates…) can be blocked.
//   Redo of X   is BLOCKED while a MORE RECENTLY UNDONE changeset shares a part with X ("Redo first: …").
//   Validation  (never silently corrupt state): the inverse is applied to the CURRENT state and must round-trip (the
//               values at its paths are still the ones X produced), and every later changeset is replayed on the state
//               without X and must give exactly the current state (minus X): a later change that READ X's result
//               (duplicate, connect to a part X created…) refuses the step with its name.
//   New edits   clear the redo entries that share a part with them (or were made from the same editor), and – since
//               they were later in history – every redo entry that depends on a cleared one. Other parts keep redo.
import type { Changeset, ComponentId, ProjectState } from '../core/model';
import { applyChangeset, type Applied, type BusContext } from '../commands/bus';
import { applyPatches, diff } from '../commands/patch';

/** Part key of workspace-level changes (project settings, folders). */
export const PROJECT_PART = '';

export interface StepTarget {
  /** Step back / forward through this part's own changes (the editor of that part). */
  part?: ComponentId;
  /** Undo / redo exactly this changeset (a status-bar report, History, "Undo this change everywhere"). */
  changeset?: string;
}
export interface StepCheck {
  ok: boolean;
  /** The changeset the step would undo / redo (also when blocked or invalid). */
  changeset?: Changeset;
  /** empty: nothing to step; blocked: another change in a part it touched must go first; invalid: it no longer applies. */
  code?: 'empty' | 'blocked' | 'invalid';
  /** blocked / invalid by a later change: that change and the part they share ('' = project settings). */
  blockedBy?: { changeset: Changeset; part: ComponentId };
  /** English technical reason (logs, tests); the shell words the message from code + blockedBy. */
  reason?: string;
}

const partsCache = new WeakMap<Applied, Set<string>>();
/** Parts a changeset changed (see the header). Cached per applied entry. */
export function partsOf(a: Applied): Set<string> {
  let s = partsCache.get(a);
  if (s) return s;
  s = new Set<string>();
  for (const p of [...a.forward, ...a.inverse]) s.add(p.path[0] === 'components' && p.path.length > 1 ? String(p.path[1]) : PROJECT_PART);
  for (const c of a.changeset.commands) {
    const i = c.target.indexOf('/');
    const id = i < 0 ? '' : c.target.slice(i + 1);
    if (id) s.add(id);
  }
  partsCache.set(a, s);
  return s;
}
export const originOf = (cs: Changeset): ComponentId | undefined => (cs as Changeset & { meta?: { origin?: string } }).meta?.origin;
export const owns = (a: Applied, part: ComponentId) => partsOf(a).has(part) || originOf(a.changeset) === part;

function shared(a: Applied, b: Applied): ComponentId | undefined {
  const pb = partsOf(b);
  for (const p of partsOf(a)) if (pb.has(p)) return p;
  return undefined;
}

function pick(list: Applied[], t: StepTarget): number {
  if (t.changeset) return list.findIndex(a => a.changeset.id === t.changeset);
  if (t.part !== undefined) { for (let i = list.length - 1; i >= 0; i--) if (owns(list[i], t.part)) return i; return -1; }
  return list.length - 1;
}

/** Which changeset undo would revert for `t`, and whether the part rule allows it (cheap: no state work). */
export function checkUndo(undo: Applied[], t: StepTarget = {}): StepCheck & { index: number } {
  const i = pick(undo, t);
  if (i < 0) return { ok: false, code: 'empty', index: -1, reason: 'Nothing to undo' };
  const x = undo[i];
  for (let k = undo.length - 1; k > i; k--) {
    const part = shared(undo[k], x);
    if (part !== undefined) return { ok: false, code: 'blocked', index: i, changeset: x.changeset, blockedBy: { changeset: undo[k].changeset, part }, reason: `Undo first: ${undo[k].changeset.label}` };
  }
  return { ok: true, index: i, changeset: x.changeset };
}
/** Which changeset redo would re-apply for `t`, and whether the part rule allows it. */
export function checkRedo(redo: Applied[], t: StepTarget = {}): StepCheck & { index: number } {
  const j = pick(redo, t);
  if (j < 0) return { ok: false, code: 'empty', index: -1, reason: 'Nothing to redo' };
  const x = redo[j];
  for (let k = redo.length - 1; k > j; k--) {
    const part = shared(redo[k], x);
    if (part !== undefined) return { ok: false, code: 'blocked', index: j, changeset: x.changeset, blockedBy: { changeset: redo[k].changeset, part }, reason: `Redo first: ${redo[k].changeset.label}` };
  }
  return { ok: true, index: j, changeset: x.changeset };
}

/** The engine cache (Component.state, written at save) is not part of a change: ignored when comparing states. */
const isCache = (path: (string | number)[]) => path[0] === 'components' && path[2] === 'component' && path[3] === 'state';
export function sameState(a: ProjectState, b: ProjectState): boolean {
  return a === b || diff(a, b).every(p => isCache(p.path));
}

/** `patches` applied to `state`, only when `back` restores `state` exactly (the values at their paths are still the
 *  ones the change left there). */
function applyChecked(state: ProjectState, patches: Applied['forward'], back: Applied['forward']): ProjectState | string {
  let next: ProjectState;
  try { next = applyPatches(state, patches); } catch (e) { return (e as Error).message; }
  try { if (!sameState(applyPatches(next, back), state)) return 'it was changed again later'; } catch (e) { return (e as Error).message; }
  return next;
}

export interface UndoResult { state: ProjectState; undo: Applied[]; mid?: ProjectState; check: StepCheck }

/** Undo `undo[i]` on `state` (validated). `savedAt` = number of saved entries: when i < savedAt the returned `mid`
 *  is the new start of the unsaved changesets (draft = revert(base → mid) + undo.slice(savedAt − 1)). */
export function undoAt(state: ProjectState, undo: Applied[], i: number, ctx: BusContext, savedAt: number): UndoResult | StepCheck {
  const x = undo[i];
  const without = applyChecked(state, x.inverse, x.forward);
  if (typeof without === 'string') return { ok: false, code: 'invalid', changeset: x.changeset, reason: `“${x.changeset.label}” no longer applies: ${without}` };
  const later = undo.slice(i + 1);
  let mid: ProjectState | undefined = i < savedAt ? without : undefined;
  if (later.length) {
    // states before each later changeset, without X (their own inverses still apply: they share no part with X)
    const pre: ProjectState[] = new Array(later.length + 1);
    pre[later.length] = without;
    for (let k = later.length - 1; k >= 0; k--) {
      const s = applyChecked(pre[k + 1], later[k].inverse, later[k].forward);
      if (typeof s === 'string') return { ok: false, code: 'invalid', changeset: x.changeset, blockedBy: { changeset: later[k].changeset, part: [...partsOf(later[k])][0] ?? PROJECT_PART }, reason: s };
      pre[k] = s;
    }
    // every later changeset must give the same result without X (it did not read what X changed)
    for (let k = 0; k < later.length; k++) {
      let replayed: ProjectState | string;
      try { replayed = applyChangeset(pre[k], later[k].changeset, ctx).state; } catch (e) { replayed = (e as Error).message; }
      if (typeof replayed === 'string' || !sameState(replayed, pre[k + 1])) {
        return { ok: false, code: 'invalid', changeset: x.changeset, blockedBy: { changeset: later[k].changeset, part: [...partsOf(later[k])][0] ?? PROJECT_PART },
          reason: `“${later[k].changeset.label}” depends on it${typeof replayed === 'string' ? `: ${replayed}` : ''}` };
      }
    }
    if (i < savedAt && savedAt - (i + 1) < later.length) mid = pre[savedAt - (i + 1)];
  }
  return { state: without, undo: [...undo.slice(0, i), ...later], ...(mid ? { mid } : {}), check: { ok: true, changeset: x.changeset } };
}

export interface RedoResult { state: ProjectState; applied: Applied; check: StepCheck }
/** Redo `a` on the current state (validated: its patches round-trip and its commands still give the same result). */
export function redoOn(state: ProjectState, a: Applied, ctx: BusContext): RedoResult | StepCheck {
  const next = applyChecked(state, a.forward, a.inverse);
  if (typeof next === 'string') return { ok: false, code: 'invalid', changeset: a.changeset, reason: `“${a.changeset.label}” no longer applies: ${next}` };
  let replayed: ProjectState | string;
  try { replayed = applyChangeset(state, a.changeset, ctx).state; } catch (e) { replayed = (e as Error).message; }
  if (typeof replayed === 'string' || !sameState(replayed, next)) return { ok: false, code: 'invalid', changeset: a.changeset, reason: `“${a.changeset.label}” no longer gives the same result${typeof replayed === 'string' ? `: ${replayed}` : ''}` };
  return { state: next, applied: { changeset: a.changeset, forward: diff(state, next), inverse: diff(next, state), ...(a.group ? { group: a.group } : {}) }, check: { ok: true, changeset: a.changeset } };
}

/** Redo entries left after a new change `a`: drop the ones sharing a part with it (or made from the same editor) and,
 *  transitively, the ones undone before them that share a part (they were later in history and built on them). */
export function clearRedoFor(redo: Applied[], a: Applied): Applied[] {
  if (!redo.length) return redo;
  const dirty = new Set(partsOf(a));
  const origin = originOf(a.changeset);
  const keep: Applied[] = [];
  for (let k = redo.length - 1; k >= 0; k--) {
    const r = redo[k];
    const ps = partsOf(r);
    if ((origin !== undefined && originOf(r.changeset) === origin) || [...ps].some(p => dirty.has(p))) { ps.forEach(p => dirty.add(p)); continue; }
    keep.push(r);
  }
  return keep.reverse();
}
