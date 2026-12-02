import { describe, expect, it, vi } from 'vitest';
import { AUTOSAVE_NOTIFY_AFTER, classifyToast, createNotifier, createSaveStatus, messageDuration, retryDelay } from './notify';

describe('notify service (spec §7, E04-F01-S04)', () => {
  it('m-m: a result shown before the status bar mounted moves there – never in two places', () => {
    const n = createNotifier();
    n.notify({ kind: 'result', text: 'Created "Finishes"', undo: () => undefined });
    expect(n.get().message?.text).toBe('Created "Finishes"');
    n.claimStatus();
    expect(n.get().message).toBeNull();
    expect(n.get().status?.text).toBe('Created "Finishes"');
    // a transient stays in the single slot
    n.notify({ kind: 'transient', text: 'Link copied' });
    n.claimStatus();
    expect(n.get().message?.text).toBe('Link copied');
  });
  it('routes each kind to its place', () => {
    const n = createNotifier();
    n.notify({ kind: 'transient', text: 'Link copied' });
    expect(n.get().message?.kind).toBe('transient');
    n.notify({ kind: 'decision', id: 'd1', part: 'sheet', title: 'Check the sheet', body: 'The floor plan changed.', actions: [] });
    expect(n.get().decisions.map(d => d.id)).toEqual(['d1']);
    expect(n.get().message?.text).toBe('Link copied');            // a decision never takes the message slot
    n.notify({ kind: 'error', text: 'Could not open the file.', details: 'TypeError: x' });
    expect(n.get().error).toMatchObject({ text: 'Could not open the file.', details: 'TypeError: x' });
    expect(n.get().message?.text).toBe('Link copied');
  });

  it('shows one message at a time: a new one replaces the old, identical repeats merge with a counter', () => {
    const n = createNotifier();
    n.notify({ kind: 'transient', text: 'Wall placed' });
    n.notify({ kind: 'transient', text: 'Wall placed' });
    n.notify({ kind: 'transient', text: 'Wall placed' });
    expect(n.get().message).toMatchObject({ text: 'Wall placed', count: 3 });
    n.notify({ kind: 'transient', text: 'Window placed' });
    expect(n.get().message).toMatchObject({ text: 'Window placed', count: 1 });
  });

  it('a stale timer never closes a newer message', () => {
    const n = createNotifier();
    n.notify({ kind: 'transient', text: 'A' });
    const old = n.get().message!.seq;
    n.notify({ kind: 'transient', text: 'B' });
    n.dismissMessage(old);
    expect(n.get().message?.text).toBe('B');
    n.dismissMessage(n.get().message!.seq);
    expect(n.get().message).toBeNull();
  });

  it('results go to the status bar when one is mounted, else to the single slot with Undo', () => {
    const n = createNotifier({ undo: 'Undo' });
    const undo = vi.fn();
    n.notify({ kind: 'result', text: 'Window O2 enlarged', undo });
    expect(n.get().message).toMatchObject({ kind: 'result', undo: true, action: { label: 'Undo' } });
    n.get().message!.action!.run();
    expect(undo).toHaveBeenCalledOnce();
    n.dismissMessage();
    const release = n.claimStatus();
    n.notify({ kind: 'refreshed', text: 'Refreshed 5 linked parts' });
    expect(n.get().status?.text).toBe('Refreshed 5 linked parts');
    expect(n.get().message).toBeNull();
    release(); release();                                           // idempotent
    expect(n.hasStatusOwner()).toBe(false);
  });

  it('decisions are deduplicated by id, newest first, at most 50, and dismissable', () => {
    const n = createNotifier();
    for (let i = 0; i < 55; i++) n.notify({ kind: 'decision', id: `d${i}`, title: 't', body: 'b', actions: [] });
    expect(n.get().decisions).toHaveLength(50);
    expect(n.get().decisions[0].id).toBe('d54');
    n.notify({ kind: 'decision', id: 'd10', title: 'again', body: 'b', actions: [] });
    expect(n.get().decisions.filter(d => d.id === 'd10')).toHaveLength(1);
    expect(n.get().decisions[0].title).toBe('again');
    n.dismiss('d10');
    expect(n.has('d10')).toBe(false);
  });

  it('notifies subscribers', () => {
    const n = createNotifier();
    const f = vi.fn();
    const off = n.subscribe(f);
    n.notify({ kind: 'transient', text: 'x' });
    off();
    n.notify({ kind: 'transient', text: 'y' });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('keeps a message with an action longer (Undo reachable for 8 s)', () => {
    expect(messageDuration({})).toBe(5000);
    expect(messageDuration({ action: { label: 'Undo', run: () => undefined } })).toBe(8000);
  });
});

describe('legacy toast reclassification (plan S1b)', () => {
  it('danger → error; Undo action → result with undo; other action → refreshed; plain → result', () => {
    const fn = () => undefined;
    expect(classifyToast({ text: 'x', tone: 'danger' }).kind).toBe('error');
    expect(classifyToast({ text: 'x', action: { label: 'Undo', onClick: fn } })).toMatchObject({ kind: 'result', undo: fn });
    expect(classifyToast({ text: 'x', action: { label: 'Show', onClick: fn } })).toMatchObject({ kind: 'refreshed', action: { label: 'Show' } });
    expect(classifyToast({ text: 'x', tone: 'success' })).toEqual({ kind: 'result', text: 'x' });
    expect(classifyToast({ text: 'x', tone: 'warning' }).kind).toBe('result');
    expect(classifyToast({ text: 'x' }).kind).toBe('result');
  });
});

describe('save state and autosave policy (spec §7)', () => {
  it('counts failures in a row; a success resets them and records the time', () => {
    const s = createSaveStatus();
    expect(s.failed('quota')).toBe(1);
    expect(s.failed('quota')).toBe(2);
    expect(s.failed('quota')).toBe(AUTOSAVE_NOTIFY_AFTER);
    s.saved('2026-12-01T19:42:00Z');
    expect(s.get()).toEqual({ failures: 0, savedAt: '2026-12-01T19:42:00Z', lastError: undefined });
  });
  it('raises the notification on the third failure and retries with back-off', () => {
    expect(AUTOSAVE_NOTIFY_AFTER).toBe(3);
    expect([1, 2, 3, 4, 5, 9].map(retryDelay)).toEqual([5000, 10000, 20000, 40000, 60000, 60000]);
  });
});
