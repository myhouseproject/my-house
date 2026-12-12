import { afterEach, describe, expect, it } from 'vitest';
import { editMode, hasUnsaved, revertSession } from './editMode';

/** A tiny undo/redo stack standing in for the runtime (ids only; dirty = differs from the saved list). */
function fakeRuntime(saved: string[], blockUndo = false) {
  let undo = [...saved], redo: string[] = [], discarded = false;
  const snap = () => ({ undo: undo.map(id => ({ id })), redo: redo.map(id => ({ id })), dirty: undo.join() !== saved.join() });
  return {
    getSnapshot: snap as never,
    undo() { if (blockUndo || !undo.length) return; redo = [...redo, undo.at(-1)!]; undo = undo.slice(0, -1); },
    redo() { if (!redo.length) return; undo = [...undo, redo.at(-1)!]; redo = redo.slice(0, -1); },
    discardDraft() { undo = [...saved]; redo = []; discarded = true; },
    save: async () => ({ version: 'v' }),
    edit(id: string) { undo = [...undo, id]; redo = []; },
    get ids() { return undo; },
    get discarded() { return discarded; },
  };
}

afterEach(() => editMode.end());

describe('edit sessions (View / Edit mode)', () => {
  it('tracks which item is being edited', () => {

    editMode.begin('ws', 'plan', ['a']);
    expect(editMode.isEditing('ws', 'plan')).toBe(true);
    expect(editMode.isEditing('ws', 'model')).toBe(false);

    editMode.end();
    expect(editMode.get()).toBeNull();
  });

  it("Don't save undoes only the session's own changes", () => {
    const rt = fakeRuntime(['a', 'b']);
    editMode.begin('ws', 'plan', rt.ids);
    rt.edit('c'); rt.edit('d');
    expect(hasUnsaved(rt as never)).toBe(true);
    expect(revertSession(rt as never)).toBe(true);
    expect(rt.ids).toEqual(['a', 'b']);
    expect(rt.discarded).toBe(false);
  });

  it("Don't save brings back a saved change the session undid", () => {
    const rt = fakeRuntime(['a', 'b']);
    editMode.begin('ws', 'plan', rt.ids);
    rt.undo();             // b undone in the session, nothing new
    expect(revertSession(rt as never)).toBe(true);
    expect(rt.ids).toEqual(['a', 'b']);
  });

  it("Don't save falls back to the saved version when a new change dropped an undone saved one from redo", () => {
    const rt = fakeRuntime(['a', 'b']);
    editMode.begin('ws', 'plan', rt.ids);
    rt.undo();             // b undone…
    rt.edit('c');          // …and a new change clears redo: b cannot be redone step by step
    expect(revertSession(rt as never)).toBe(false);
    expect(rt.discarded).toBe(true);
    expect(rt.ids).toEqual(['a', 'b']);
  });

  it('falls back to discarding the draft when a step is refused', () => {
    const rt = fakeRuntime(['a'], true);
    editMode.begin('ws', 'plan', rt.ids);
    rt.edit('x');
    expect(revertSession(rt as never)).toBe(false);
    expect(rt.discarded).toBe(true);
    expect(rt.ids).toEqual(['a']);
  });

  it('after a Save in the session, Don\'t save reverts only what came after it', () => {
    const rt = fakeRuntime(['a']);
    editMode.begin('ws', 'plan', rt.ids);
    rt.edit('b');
    editMode.rebase(rt.ids);   // Save
    rt.edit('c');
    revertSession(rt as never);
    expect(rt.ids).toEqual(['a', 'b']);
  });

  it('nothing is unsaved outside a session', () => {
    const rt = fakeRuntime(['a']);
    rt.edit('b');
    expect(hasUnsaved(rt as never)).toBe(false);
  });
});
