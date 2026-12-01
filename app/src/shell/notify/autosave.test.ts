import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAutosaver } from './autosave';
import { createSaveStatus } from './notify';

const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

describe('autosave controller (spec §7)', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  function setup(results: ('ok' | 'fail' | 'hold')[]) {
    const status = createSaveStatus();
    const calls: { resolve(): void; reject(e: Error): void }[] = [];
    const save = vi.fn(() => new Promise<void>((resolve, reject) => {
      const r = results[calls.length] ?? 'ok';
      calls.push({ resolve, reject });
      if (r === 'ok') resolve(); else if (r === 'fail') reject(new Error('quota'));
    }));
    const persistent = vi.fn(), recovered = vi.fn();
    let dirty = true;
    const a = createAutosaver({ save, canSave: () => dirty, status, onPersistentFailure: persistent, onRecovered: recovered });
    return { a, save, status, persistent, recovered, calls, setDirty: (v: boolean) => { dirty = v; } };
  }

  it('debounces edits by 2.5 s – also after failures', async () => {
    const s = setup(['fail', 'ok']);
    s.a.edited(); vi.advanceTimersByTime(2499); expect(s.save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1); await flush(); expect(s.save).toHaveBeenCalledTimes(1);
    expect(s.status.get().failures).toBe(1);
    s.a.edited(); vi.advanceTimersByTime(100); await flush();
    expect(s.save).toHaveBeenCalledTimes(1);                     // an edit after a failure still waits the debounce
  });

  it('retries with back-off through one timer, raises the notice from the 3rd failure, recovers on success', async () => {
    const s = setup(['fail', 'fail', 'fail', 'ok']);
    s.a.edited(); vi.advanceTimersByTime(2500); await flush();
    expect(s.a.state.retryScheduled).toBe(true);
    vi.advanceTimersByTime(4999); await flush(); expect(s.save).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1); await flush(); expect(s.save).toHaveBeenCalledTimes(2);     // retry after 5 s
    vi.advanceTimersByTime(10000); await flush(); expect(s.save).toHaveBeenCalledTimes(3); // then 10 s
    expect(s.persistent).toHaveBeenCalledWith(3);
    vi.advanceTimersByTime(20000); await flush(); expect(s.save).toHaveBeenCalledTimes(4); // then 20 s → ok
    expect(s.recovered).toHaveBeenCalledTimes(1);
    expect(s.status.get().failures).toBe(0);
    expect(s.a.state.retryScheduled).toBe(false);
    vi.advanceTimersByTime(120000); await flush(); expect(s.save).toHaveBeenCalledTimes(4); // no stray timers
  });

  it('a manual retry cancels the scheduled one and saves now', async () => {
    const s = setup(['fail', 'ok']);
    s.a.edited(); vi.advanceTimersByTime(2500); await flush();
    s.a.retryNow(); await flush();
    expect(s.save).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(60000); await flush();
    expect(s.save).toHaveBeenCalledTimes(2);
  });

  it('runs one save at a time; an edit during a save saves once more afterwards', async () => {
    const s = setup(['hold', 'ok']);
    s.a.edited(); vi.advanceTimersByTime(2500); await flush();
    expect(s.a.state.inFlight).toBe(true);
    s.a.retryNow(); s.a.edited(); vi.advanceTimersByTime(2500); await flush();
    expect(s.save).toHaveBeenCalledTimes(1);
    s.calls[0].resolve(); await flush();
    expect(s.save).toHaveBeenCalledTimes(2);
  });

  it('does nothing when there is nothing to save, and stops after dispose', async () => {
    const s = setup(['fail']);
    s.setDirty(false); s.a.edited(); vi.advanceTimersByTime(2500); await flush();
    expect(s.save).not.toHaveBeenCalled();
    s.setDirty(true); s.a.edited(); vi.advanceTimersByTime(2500); await flush();
    s.a.dispose();
    vi.advanceTimersByTime(120000); await flush();
    expect(s.save).toHaveBeenCalledTimes(1);
  });
});
