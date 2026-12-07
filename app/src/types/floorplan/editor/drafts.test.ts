import { describe, expect, it } from 'vitest';
import { KeyCrosshair, NameDraft } from './drafts';
import floorplan from '../index';
import { demoComponent } from '../fixtures';
import { applyCommand } from '../test-utils';
import { objectActions } from './objectActions';
import { solvePlanView } from './fromLegacy';
import type { Emitted } from '../../../sdk/ui';

describe('room name field (NameDraft)', () => {
  it('rename, undo, blur → no command (the stale name is never re-sent)', () => {
    const d = new NameDraft('Living');
    d.focus(); d.change('Studio');
    expect(d.commit('Living', false)).toBe('Studio');     // Enter saves, focus stays
    d.sync('Living');                                     // undo elsewhere restores the stored name
    expect(d.value).toBe('Living');
    expect(d.commit('Living')).toBeNull();                // blur without typing: nothing
  });
  it('follows a change made elsewhere while not focused, keeps what the user is typing', () => {
    const d = new NameDraft('A');
    d.sync('B'); expect(d.value).toBe('B');
    d.focus(); d.change('C'); d.sync('D'); expect(d.value).toBe('C');
    expect(d.commit('D')).toBe('C');
  });
  it('focus and blur without typing (another tab, a fix) saves nothing; Esc reverts', () => {
    const d = new NameDraft('A');
    d.focus(); expect(d.commit('A2')).toBeNull(); expect(d.value).toBe('A2');
    d.focus(); d.change('X'); d.revert('A2'); expect(d.commit('A2')).toBeNull();
  });
});

describe('keyboard crosshair (KeyCrosshair)', () => {
  it('starts at the view centre, Enter places once, then re-seeds from the chain anchor', () => {
    const k = new KeyCrosshair();
    expect(k.move(1, 0, 100, undefined, [1000, 1000])).toEqual([1100, 1000]);
    expect(k.move(1, 0, 100, undefined, [0, 0])).toEqual([1200, 1000]);   // active: keeps moving from itself
    expect(k.place()).toEqual([1200, 1000]);
    expect(k.place()).toBeNull();
    // the wall tool's anchor is the end of the last typed wall – not where the crosshair was
    expect(k.move(0, 1, 100, [5200, 1000], [0, 0])).toEqual([5200, 1100]);
  });
  it('after the chain ends (no anchor) it continues from the last point', () => {
    const k = new KeyCrosshair();
    k.move(1, 0, 100, [0, 0], [9, 9]); k.place();
    expect(k.move(1, 0, 100, undefined, [9, 9])).toEqual([200, 0]);
  });
  it('a mouse click deactivates it: Enter after mouse clicks places nothing', () => {
    const k = new KeyCrosshair();
    k.move(1, 0, 100, undefined, [0, 0]);
    k.pointer();
    expect(k.active).toBe(false);
    expect(k.place()).toBeNull();
    expect(k.move(0, 1, 100, [3000, 3000], [0, 0])).toEqual([3000, 3100]);   // re-seeded from the anchor
  });
});

describe('Flip side toggles', () => {
  it('the on-object "Flip side" sends a plain flip; twice returns the opening to its side', () => {
    const c = demoComponent(floorplan);
    const sent: Emitted[] = [];
    const sol = solvePlanView(c.parts, { level: 'L0' });
    const flip = objectActions(['D1'], { sol, readOnly: false, label: x => x, tool: () => undefined, focusField: () => undefined, emit: e => sent.push(e), select: () => undefined, fitSelection: () => undefined, split: () => undefined })
      .all.find(x => x.id === 'floorplan.obj.flip')!;
    flip.run!(); flip.run!();
    expect(sent[0]).toEqual({ type: 'floorplan.flipOpening', payload: { opening: 'D1' } });
    const sideOf = (parts: typeof c.parts) => solvePlanView(parts, { level: 'L0' }).openings.find(o => o.id === 'D1')!.side ?? 1;
    const once = { ...c, parts: applyCommand(floorplan, c, 'floorplan.flipOpening', sent[0].payload as never) };
    const twice = { ...once, parts: applyCommand(floorplan, once, 'floorplan.flipOpening', sent[1].payload as never) };
    expect(sideOf(once.parts)).not.toBe(sideOf(c.parts));
    expect(sideOf(twice.parts)).toBe(sideOf(c.parts));
  });
});

describe('keys on controls inside the drawing (acceptance-5 review)', () => {
  it('Enter on the decision bar Cancel is the button\'s, not a tool\'s; on the surface it is a tool key', async () => {
    const { keyBelongsToControl } = await import('./drafts');
    const surface = { closest: () => null };
    // the decision bar: <div class="fp-decision"><button>Cancel</button></div> inside the surface
    const cancel = { closest: (s: string) => (s.split(',').includes('button') ? cancel : null) };
    const alert = { closest: (s: string) => (s.includes('[role=alertdialog]') ? alert : null) };
    const plainChild = { closest: () => null };
    expect(keyBelongsToControl(cancel, surface)).toBe(true);
    expect(keyBelongsToControl(alert, surface)).toBe(true);
    expect(keyBelongsToControl(surface, surface)).toBe(false);
    expect(keyBelongsToControl(plainChild, surface)).toBe(false);
  });
});
