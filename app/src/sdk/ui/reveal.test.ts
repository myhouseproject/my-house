import { describe, it, expect, vi, afterEach } from 'vitest';
import { revealInPane } from './reveal';

const rect = (top: number, height: number) => () => ({ top, bottom: top + height, height });
afterEach(() => vi.unstubAllGlobals());

describe('revealInPane', () => {
  it('scrolls only the scrolling pane, never the overflow:hidden shell, and focuses without scrolling', () => {
    const shell: any = { parentElement: null, scrollTop: 0, scrollHeight: 2000, clientHeight: 800, style: 'hidden' };
    const pane: any = { parentElement: shell, scrollTop: 0, scrollHeight: 1000, clientHeight: 200, style: 'auto', getBoundingClientRect: rect(100, 200) };
    const field: any = { parentElement: pane, getBoundingClientRect: rect(700, 20), focus: vi.fn() };
    vi.stubGlobal('getComputedStyle', (e: any) => ({ overflowY: e.style }));
    revealInPane(field, { block: 'center' });
    expect(pane.scrollTop).toBe(600 - 90);
    expect(shell.scrollTop).toBe(0);
    expect(field.focus).toHaveBeenCalledWith({ preventScroll: true });
  });
  it('nearest leaves a visible field where it is', () => {
    const pane: any = { parentElement: null, scrollTop: 40, scrollHeight: 1000, clientHeight: 200, style: 'auto', getBoundingClientRect: rect(100, 200) };
    const field: any = { parentElement: pane, getBoundingClientRect: rect(150, 20), focus: vi.fn() };
    vi.stubGlobal('getComputedStyle', (e: any) => ({ overflowY: e.style }));
    revealInPane(field, { block: 'nearest' });
    expect(pane.scrollTop).toBe(40);
  });
});
