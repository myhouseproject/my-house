import { describe, expect, it } from 'vitest';
import { bindUndo, stepChangeset, stepRoute } from './undoBind';
import { notifier } from './notify/notify';
import type { StepTarget } from '../runtime/partUndo';
import type { ProjectRuntime } from '../core/runtime';

const t = ((k: string, v?: Record<string, string>) => `${k}${v ? ' ' + JSON.stringify(v) : ''}`) as never;
function fake() {
  const undo = [{ id: 'c1', label: 'Wall', commands: [] }, { id: 'c2', label: 'Roof', commands: [] }];
  const calls: [string, StepTarget][] = [];
  let blocked = false;
  const rt = {
    getSnapshot: () => ({ undo, redo: [], current: { components: { roof: { component: { name: 'Roof' } } } } }),
    undo: () => undefined, redo: () => undefined,
    canUndo: (x: StepTarget = {}) => (blocked ? { ok: false, code: 'blocked', blockedBy: { changeset: { label: 'Pitch' }, part: 'roof' } } : { ok: true, changeset: undo.find(c => c.id === x.changeset) ?? undo.at(-1) }),
    canRedo: () => ({ ok: true, changeset: undo[0] }),
    undoStep: (x: StepTarget = {}) => { calls.push(['undo', x]); return { ok: true }; },
    redoStep: (x: StepTarget = {}) => { calls.push(['redo', x]); return { ok: true }; },
  };
  return { rt: rt as unknown as ProjectRuntime, calls, undo, block: () => { blocked = true; } };
}

describe('undo bound to a changeset (toasts, Dependencies, Ctrl K)', () => {
  it('a toast\'s Undo undoes the change it reports, even after newer changes', () => {
    const f = fake();
    const undoIt = bindUndo(f.rt, t);                      // bound to c2 (newest at the time)
    f.undo.push({ id: 'c3', label: 'Other', commands: [] });
    undoIt();
    expect(f.calls).toEqual([['undo', { changeset: 'c2' }]]);
  });
  it('refusals become a status message naming what to undo first; nothing is stepped', () => {
    const f = fake(); f.block();
    expect(stepChangeset(f.rt, t, 'undo', 'c1')).toBe(false);
    expect(f.calls).toEqual([]);
    expect(String(notifier.get().status?.text)).toContain('undo.blocked');
    expect(String(notifier.get().status?.text)).toContain('Roof');
  });
  it('Ctrl K / keyboard: per part in an editor, project-wide elsewhere', () => {
    const f = fake();
    stepRoute(f.rt, t, { page: 'component', ws: 'w', id: 'roof' }, 'undo');
    stepRoute(f.rt, t, { page: 'home' }, 'redo');
    expect(f.calls).toEqual([['undo', { part: 'roof' }], ['redo', {}]]);
  });
  it('SHL-NOTE-004 (#714): after an undo the status names the undo, not the undone action', () => {
    const f = fake();
    notifier.notify({ kind: 'result', text: 'Roof added', undo: () => undefined });
    bindUndo(f.rt, t)();
    expect(String(notifier.get().status?.text)).toBe('undo.done {"what":"Roof"}');
    expect(notifier.get().status?.action).toBeUndefined();          // no stale Undo link left behind
    stepRoute(f.rt, t, { page: 'home' }, 'redo');
    expect(String(notifier.get().status?.text)).toBe('redo.done {"what":"Wall"}');
  });
});
