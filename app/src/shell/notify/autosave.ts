// Autosave controller (spec §7; plan S1b). Pure timing logic, no React:
//   - every edit (re)starts a 2.5 s debounce – failures never shorten it;
//   - one save() at a time: an edit or retry during a save marks it pending and saves once more afterwards;
//   - a failure schedules ONE retry with back-off (retryDelay) – the timer is kept and cleared on success, on a
//     manual retry and on dispose; the n-th failure in a row ≥ AUTOSAVE_NOTIFY_AFTER calls onPersistentFailure.
import { AUTOSAVE_NOTIFY_AFTER, retryDelay, type createSaveStatus } from './notify';

type SaveStatusStore = Pick<ReturnType<typeof createSaveStatus>, 'saved' | 'failed'>;
export interface AutosaverDeps {
  save(): Promise<unknown>;
  /** Is there something to save, and may it be saved now (a draft, no load in progress, no conflicts)? */
  canSave(): boolean;
  status: SaveStatusStore;
  onPersistentFailure(failures: number): void;
  onRecovered(): void;
  debounceMs?: number;
  timers?: { set(f: () => void, ms: number): unknown; clear(h: unknown): void };
}

export function createAutosaver(d: AutosaverDeps) {
  const timers = d.timers ?? { set: (f: () => void, ms: number) => setTimeout(f, ms), clear: (h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>) };
  const debounceMs = d.debounceMs ?? 2500;
  let debounce: unknown, retry: unknown, inFlight = false, pending = false, disposed = false;
  const clearDebounce = () => { if (debounce !== undefined) { timers.clear(debounce); debounce = undefined; } };
  const clearRetry = () => { if (retry !== undefined) { timers.clear(retry); retry = undefined; } };

  function run(): void {
    if (disposed) return;
    if (inFlight) { pending = true; return; }
    if (!d.canSave()) return;
    inFlight = true;
    clearRetry();
    d.save().then(() => {
      clearRetry();
      d.status.saved();
      d.onRecovered();
    }, e => {
      const n = d.status.failed(String((e as Error)?.message ?? e));
      if (n >= AUTOSAVE_NOTIFY_AFTER) d.onPersistentFailure(n);
      clearRetry();
      if (!disposed) retry = timers.set(() => { retry = undefined; run(); }, retryDelay(n));
    }).finally(() => {
      inFlight = false;
      if (pending) { pending = false; run(); }
    });
  }

  return {
    /** An edit happened: save after the debounce. */
    edited() { if (disposed) return; clearDebounce(); debounce = timers.set(() => { debounce = undefined; run(); }, debounceMs); },
    /** "Try again now": cancel the scheduled retry and save immediately (or right after the save in flight). */
    retryNow() { clearRetry(); run(); },
    dispose() { disposed = true; clearDebounce(); clearRetry(); },
    /** For tests. */
    get state() { return { inFlight, pending, retryScheduled: retry !== undefined, debounceScheduled: debounce !== undefined }; },
  };
}
