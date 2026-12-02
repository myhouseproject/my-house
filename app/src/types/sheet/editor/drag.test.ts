import { describe, expect, it } from 'vitest';
import { ViewDrag } from './drag';

describe('dragging a drawing on the sheet (review S4c #3)', () => {
  it('pointer up commits one move; a small jitter commits nothing', () => {
    const d = new ViewDrag();
    d.start('V01', 100, 100, 50, 60);
    expect(d.move(101, 100, 2)).toBeNull();                 // under the 3 px threshold
    expect(d.move(120, 110, 2)).toEqual({ id: 'V01', x: 60, y: 65 });
    expect(d.end()).toEqual({ id: 'V01', x: 60, y: 65 });
    expect(d.active).toBe(false);
    d.start('V01', 0, 0, 10, 10); d.move(1, 1, 2);
    expect(d.end()).toBeNull();
  });
  it('pointercancel / lostpointercapture drop the gesture: no ghost, nothing to dispatch, later moves are ignored', () => {
    const d = new ViewDrag();
    d.start('V01', 100, 100, 50, 60);
    d.move(140, 100, 2);
    expect(d.ghost).not.toBeNull();
    expect(d.cancel()).toBe(true);
    expect(d.ghost).toBeNull();
    expect(d.move(200, 200, 2)).toBeNull();
    expect(d.end()).toBeNull();
    expect(d.cancel()).toBe(false);                          // the lostpointercapture after a pointer up: no second end
  });
});
