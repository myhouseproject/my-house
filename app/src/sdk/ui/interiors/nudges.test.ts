// Deferred nudges (bathroom façade): summed per element, sent once after the pause, before switching element, on
// flush (Esc / blur / unmount) – never lost, never doubled.
import { describe, expect, it } from 'vitest';
import { NudgeBuffer } from './nudges';

function fakeTimers() {
  let next: (() => void) | null = null;
  return { t: { set: (fn: () => void) => { next = fn; return 1; }, clear: () => { next = null; } }, fire: () => { const f = next; next = null; f?.(); } };
}
describe('NudgeBuffer', () => {
  it('sums presses and sends once after the pause', () => {
    const sent: unknown[] = [], ft = fakeTimers(), b = new NudgeBuffer((id, d) => sent.push([id, d]), undefined, 700, ft.t);
    b.add('a', [10, 0]); b.add('a', [10, 0]); b.add('a', [0, 100]);
    expect(sent).toEqual([]); expect(b.current).toEqual({ id: 'a', d: [20, 100] });
    ft.fire(); expect(sent).toEqual([['a', [20, 100]]]);
    ft.fire(); b.flush(); expect(sent).toHaveLength(1);
  });
  it('switching element sends the previous one first; flush (unmount) sends the rest exactly once', () => {
    const sent: unknown[] = [], ft = fakeTimers(), b = new NudgeBuffer((id, d) => sent.push([id, d]), undefined, 700, ft.t);
    b.add('a', [10, 0]); b.add('b', [0, 10]);
    expect(sent).toEqual([['a', [10, 0]]]);
    b.flush(); b.flush(); ft.fire();
    expect(sent).toEqual([['a', [10, 0]], ['b', [0, 10]]]);
  });
  it('presses that cancel out send nothing', () => {
    const sent: unknown[] = [], ft = fakeTimers(), b = new NudgeBuffer((id, d) => sent.push([id, d]), undefined, 700, ft.t);
    b.add('a', [10, 0]); b.add('a', [-10, 0]); ft.fire();
    expect(sent).toEqual([]);
  });
});
