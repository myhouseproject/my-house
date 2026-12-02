import { describe, expect, it } from 'vitest';
import { inEditorScope, markRouted } from './undoScope';
import type { Changeset } from '../core/model';

const cs = (...commands: { type: string; target: string; payload?: unknown }[]) =>
  ({ id: 'c', label: 'x', author: { kind: 'user', id: 'u' }, at: '', commands: commands.map((c, i) => ({ id: String(i), author: { kind: 'user', id: 'u' }, at: '', payload: null, ...c })) }) as unknown as Changeset;
const scope = { ws: 'w', id: 'plan' };

describe('editor undo scope', () => {
  it('allows edits of the open component', () => {
    expect(inEditorScope(cs({ type: 'floorplan.addWall', target: 'w/plan' }), scope)).toBe(true);
  });
  it('blocks the creation of the open component, even when it carries settings', () => {
    expect(inEditorScope(cs({ type: 'core.createComponent', target: 'w/', payload: { id: 'plan' } }, { type: 'core.connect', target: 'w/plan' }), scope)).toBe(false);
  });
  it('blocks changes that do not touch the open component', () => {
    expect(inEditorScope(cs({ type: 'core.createComponent', target: 'w/', payload: { id: 'other' } }), scope)).toBe(false);
    expect(inEditorScope(cs({ type: 'room.rename', target: 'w/other' }), scope)).toBe(false);
  });
  it('allows changes this editor routed to another part (dispatchTo / transact of a façade, ux-v2 S6a)', () => {
    const routedCs = { ...cs({ type: 'furnishing.place', target: 'w/furniture' }), id: 'routed-1' } as Changeset;
    expect(inEditorScope(routedCs, { ws: 'w', id: 'bath' })).toBe(false);
    markRouted('routed-1', { ws: 'w', id: 'bath' });
    expect(inEditorScope(routedCs, { ws: 'w', id: 'bath' })).toBe(true);
    expect(inEditorScope(routedCs, scope)).toBe(false);
  });
  it('blocks an empty stack', () => { expect(inEditorScope(undefined, scope)).toBe(false); });
});
