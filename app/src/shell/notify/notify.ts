// Notification service (ux-v2 spec §7, plan S1b, E04-F01-S01/S04). One entry point – notify(Notice) – routes each
// message to its place:
//   result, refreshed → the status bar (the editor host registers itself as the status owner, S2); while no status
//                       bar is mounted they fall back to the single message slot
//   decision          → Notifications (top bar, count badge) and a banner on the affected part (PartBanner)
//   error             → a page banner with the technical text in a collapsed "Details"
//   transient         → the single message slot: one at a time, a new one replaces the old; identical repeats merge
//                       into one with a counter
// Pure state (no React, no DOM): the hosts in NoticeHost.tsx / NotificationsMenu.tsx / PartBanner.tsx render it.
// Legacy toast({ text, tone, action }) calls are reclassified by classifyToast() (the kit ToastProvider sink).
import type { ComponentId } from '../../core/model';
import type { Text } from '../../sdk/i18n';

export interface NoticeAction { label: Text; run(): void; primary?: boolean }
export type Notice =
  | { kind: 'result'; text: Text; undo?: () => void }
  | { kind: 'refreshed'; text: Text; action?: { label: Text; run(): void } }
  | { kind: 'decision'; id: string; part?: ComponentId; title: Text; body: Text; actions: NoticeAction[] }
  | { kind: 'error'; text: Text; details?: string; action?: { label: Text; run(): void } }
  | { kind: 'transient'; text: Text; action?: { label: Text; run(): void } };

/** What the single message slot shows (a transient, or a result/refresh while no status bar is mounted). */
export interface Shown {
  seq: number;
  kind: 'transient' | 'result' | 'refreshed';
  text: Text;
  /** Undo (result) or the refresh action. */
  action?: { label: Text; run(): void };
  /** Undo shortcut for results with undo. */
  undo?: boolean;
  /** Identical messages in a row are merged: "Wall placed (×3)". */
  count: number;
}
export interface Decision { id: string; part?: ComponentId; title: Text; body: Text; actions: NoticeAction[]; at: number }
export interface ShownError { seq: number; text: Text; details?: string; action?: { label: Text; run(): void } }
export interface NotifyState {
  /** The single message slot (one at a time). */
  message: Shown | null;
  /** Latest status-bar message (result/refreshed), for the status owner. */
  status: Shown | null;
  /** Open decisions, newest first. */
  decisions: Decision[];
  error: ShownError | null;
}

/** Labels the service needs itself (the shell passes them from its string table). */
export interface NotifyLabels { undo: Text }

export function createNotifier(labels: NotifyLabels = { undo: 'Undo' }, now: () => number = () => Date.now()) {
  let state: NotifyState = { message: null, status: null, decisions: [], error: null };
  let seq = 0;
  let statusOwners = 0;
  const subs = new Set<() => void>();
  const set = (p: Partial<NotifyState>) => { state = { ...state, ...p }; subs.forEach(f => f()); };
  const same = (a: Text, b: Text) => (typeof a === 'string' ? a : a.en) === (typeof b === 'string' ? b : b.en);

  /** Put a message in the single slot (replacing what was there; identical text bumps the counter). */
  const show = (m: Omit<Shown, 'seq' | 'count'>): Shown => {
    const prev = state.message;
    const count = prev && prev.kind === m.kind && same(prev.text, m.text) ? prev.count + 1 : 1;
    return { ...m, seq: ++seq, count };
  };

  function notify(n: Notice): void {
    switch (n.kind) {
      case 'transient': set({ message: show({ kind: 'transient', text: n.text, ...(n.action ? { action: n.action } : {}) }) }); return;
      case 'result':
      case 'refreshed': {
        const action = n.kind === 'result' ? (n.undo ? { label: labels.undo, run: n.undo } : undefined) : n.action;
        const m = show({ kind: n.kind, text: n.text, action, undo: n.kind === 'result' && !!n.undo });
        // the status bar shows it when one is mounted; otherwise it takes the single slot (still one at a time)
        set(statusOwners > 0 ? { status: m } : { status: m, message: m });
        return;
      }
      case 'decision': {
        const d: Decision = { id: n.id, part: n.part, title: n.title, body: n.body, actions: n.actions, at: now() };
        set({ decisions: [d, ...state.decisions.filter(x => x.id !== n.id)].slice(0, 50) });
        return;
      }
      case 'error': set({ error: { seq: ++seq, text: n.text, details: n.details, action: n.action } }); return;
    }
  }

  return {
    notify,
    get: () => state,
    subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
    /** Close the single slot (only if it still shows `seq`, so a newer message is never closed by an old timer). */
    dismissMessage(seqOf?: number) { if (state.message && (seqOf === undefined || state.message.seq === seqOf)) set({ message: null }); },
    clearStatus(seqOf?: number) { if (state.status && (seqOf === undefined || state.status.seq === seqOf)) set({ status: null }); },
    dismissError() { if (state.error) set({ error: null }); },
    /** Remove a decision (after its action ran, or when it no longer applies). */
    dismiss(id: string) { if (state.decisions.some(d => d.id === id)) set({ decisions: state.decisions.filter(d => d.id !== id) }); },
    has: (id: string) => state.decisions.some(d => d.id === id),
    /** The status bar (S2 editor host) calls this while it is mounted; results then stop using the message slot. */
    claimStatus(): () => void {
      statusOwners++;
      // a result shown in the single slot before the status bar mounted moves to the status bar: one place, never both
      if (state.message && state.status && state.message.seq === state.status.seq) set({ message: null });
      let done = false;
      return () => { if (!done) { done = true; statusOwners = Math.max(0, statusOwners - 1); } };
    },
    hasStatusOwner: () => statusOwners > 0,
    /** Test helper. */
    reset() { state = { message: null, status: null, decisions: [], error: null }; statusOwners = 0; subs.forEach(f => f()); },
  };
}
export type Notifier = ReturnType<typeof createNotifier>;

/** The shell's notifier (one per page). */
export const notifier = createNotifier();
/** Route a notice (spec §7). */
export const notify = (n: Notice) => notifier.notify(n);

/** Auto-dismiss time of the single slot: 5 s; 8 s with Undo or another action (E04-F01-S03). */
export const messageDuration = (m: Pick<Shown, 'action'>) => (m.action ? 8000 : 5000);

// ---------- legacy toast → notice ----------
export interface LegacyToast { text: string; tone?: 'neutral' | 'danger' | 'success' | 'warning'; action?: { label: string; onClick(): void } }
/** Plan S1b: action present or tone success/neutral/warning → result (status bar); tone danger → error (banner). */
export function classifyToast(t: LegacyToast): Notice {
  if (t.tone === 'danger') return { kind: 'error', text: t.text, action: t.action ? { label: t.action.label, run: t.action.onClick } : undefined };
  if (t.action) {
    const a = t.action;
    // an Undo action stays an undo; any other action is a refresh-style message with that action
    if (/^(undo|cofnij)$/i.test(a.label.trim())) return { kind: 'result', text: t.text, undo: a.onClick };
    return { kind: 'refreshed', text: t.text, action: { label: a.label, run: a.onClick } };
  }
  return { kind: 'result', text: t.text };
}

// ---------- save state (top bar; no toasts – spec §7) ----------
export interface SaveStatus { failures: number; savedAt?: string; lastError?: string }
export function createSaveStatus() {
  let state: SaveStatus = { failures: 0 };
  const subs = new Set<() => void>();
  const set = (p: Partial<SaveStatus>) => { state = { ...state, ...p }; subs.forEach(f => f()); };
  return {
    get: () => state,
    subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
    saved(at = new Date().toISOString()) { set({ failures: 0, savedAt: at, lastError: undefined }); },
    failed(error: string) { set({ failures: state.failures + 1, lastError: error }); return state.failures; },
    reset() { state = { failures: 0 }; subs.forEach(f => f()); },
  };
}
export const saveStatus = createSaveStatus();
/** Autosave: after this many failures in a row a decision notice is raised (spec §7). */
export const AUTOSAVE_NOTIFY_AFTER = 3;
/** Retry delay after the n-th failure (5 s, 10 s, 20 s … max 60 s). */
export const retryDelay = (failures: number) => Math.min(60000, 5000 * 2 ** Math.max(0, failures - 1));
