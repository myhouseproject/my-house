import { describe, expect, it } from 'vitest';
import { isLifecycleOf, issueOf, scopedStep, OUT_OF_SCOPE_KEY } from './undoScope';
import type { Changeset } from '../core/model';
import type { StepCheck, StepTarget } from '../runtime/partUndo';

const cs = (id: string, label: string, ...commands: { type: string; target: string; payload?: unknown }[]) =>
  ({ id, label, author: 'owner', at: '', commands: commands.map((c, i) => ({ id: String(i), author: 'owner', at: '', payload: null, ...c })) }) as unknown as Changeset;
const names = (id: string) => ({ plan: 'Floor plan', roof: 'Roof', '': 'project settings' } as Record<string, string>)[id] ?? id;

describe('editor undo scope (per-part undo)', () => {
  it('the creation of the open part is not undone from its own editor', () => {
    const create = cs('c1', 'Create', { type: 'core.createComponent', target: 'w/', payload: { id: 'plan' } }, { type: 'core.connect', target: 'w/plan' });
    expect(isLifecycleOf(create, 'plan')).toBe(true);
    expect(isLifecycleOf(create, 'other')).toBe(false);
    expect(issueOf({ ok: true, changeset: create }, 'undo', 'plan', names)).toEqual({ key: OUT_OF_SCOPE_KEY });
    expect(issueOf({ ok: true, changeset: create }, 'undo', undefined, names)).toBeNull();
  });
  it('words empty, blocked and invalid steps', () => {
    expect(issueOf({ ok: false, code: 'empty' }, 'undo', 'plan', names)).toEqual({ key: 'ed2.nothingToUndo' });
    expect(issueOf({ ok: false, code: 'empty' }, 'redo', 'plan', names)).toEqual({ key: 'ed2.nothingToRedo' });
    expect(issueOf({ ok: false, code: 'empty' }, 'undo', undefined, names)).toBeNull();
    const blocked: StepCheck = { ok: false, code: 'blocked', changeset: cs('x', 'Both'), blockedBy: { changeset: cs('y', 'Pitch 45°'), part: 'roof' } };
    expect(issueOf(blocked, 'undo', 'plan', names)).toEqual({ key: 'undo.blocked', params: { change: 'Pitch 45°', part: 'Roof' } });
    expect(issueOf(blocked, 'redo', 'plan', names)).toEqual({ key: 'redo.blocked', params: { change: 'Pitch 45°', part: 'Roof' } });
    expect(issueOf({ ok: false, code: 'invalid', changeset: cs('x', 'Wall') }, 'undo', 'plan', names)).toEqual({ key: 'undo.invalid', params: { what: 'Wall' } });
  });
  it('steps per part inside an editor, project-wide elsewhere, exactly one changeset when asked', () => {
    const calls: [string, StepTarget][] = [];
    const rt = {
      getSnapshot: () => ({ undo: [], redo: [] }), undo: () => undefined, redo: () => undefined,
      canUndo: () => ({ ok: true, changeset: cs('a', 'Wall', { type: 'fp.wall', target: 'w/plan' }) }),
      canRedo: () => ({ ok: false, code: 'empty' as const }),
      undoStep: (t: StepTarget = {}) => { calls.push(['undo', t]); return { ok: true }; },
      redoStep: (t: StepTarget = {}) => { calls.push(['redo', t]); return { ok: true }; },
    };
    expect(scopedStep(rt, { page: 'component', ws: 'w', id: 'plan' }, 'undo', names)).toBeNull();
    expect(scopedStep(rt, { page: 'home' }, 'undo', names)).toBeNull();
    expect(scopedStep(rt, { page: 'component', ws: 'w', id: 'plan' }, 'undo', names, 'a')).toBeNull();
    expect(scopedStep(rt, { page: 'component', ws: 'w', id: 'plan' }, 'redo', names)).toEqual({ key: 'ed2.nothingToRedo' });
    expect(calls).toEqual([['undo', { part: 'plan' }], ['undo', {}], ['undo', { changeset: 'a' }]]);
  });
  it('older runtimes without per-part undo: only the top of the one stack, when it is the part\'s', () => {
    let undone = 0;
    const rt = { getSnapshot: () => ({ undo: [cs('a', 'Roof', { type: 'm.roof', target: 'w/roof' })], redo: [] }), undo: () => { undone++; }, redo: () => undefined };
    expect(scopedStep(rt, { page: 'component', ws: 'w', id: 'plan' }, 'undo', names)).toEqual({ key: 'ed2.nothingToUndo' });
    expect(scopedStep(rt, { page: 'component', ws: 'w', id: 'roof' }, 'undo', names)).toBeNull();
    expect(undone).toBe(1);
  });
});
