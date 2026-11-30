// Stan edytora: dokument bazowy (z repo), bieżący (po komendach), undo/redo, zaznaczenie,
// oczekująca decyzja o statusie (§5.6) oraz szkic w przeglądarce odporny na przeładowanie (§9 faza 2).
import { useSyncExternalStore } from 'react';
import type { Doc } from './schema';
import { apply, replay, revert, targetParam, type Applied, type Command } from './commands';
import { toFiles } from './yaml';

export type ViewMode = 'split' | 'plan' | '3d';
export type BottomTab = 'impact' | 'problems' | 'history';

export interface Pending { command: Command; reason: string }

export interface State {
  base: Doc | null;
  doc: Doc | null;
  error: string | null;
  selected: string | null;
  hovered: string | null;
  view: ViewMode;
  bottom: BottomTab | null;
  undo: Applied[];
  redo: Applied[];
  pending: Pending | null;
  toast: string | null;
}

const DRAFT_KEY = 'myhouse.draft.v2';

function hash(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
}
export const docHash = (doc: Doc) => hash(Object.values(toFiles(doc)).join('\n'));

class Store {
  private s: State = { base: null, doc: null, error: null, selected: null, hovered: null, view: 'split', bottom: 'impact', undo: [], redo: [], pending: null, toast: null };
  private listeners = new Set<() => void>();
  get = () => this.s;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private set(patch: Partial<State>) { this.s = { ...this.s, ...patch }; this.listeners.forEach(l => l()); }

  load(base: Doc) {
    let doc = base, undo: Applied[] = [], toast: string | null = null;
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) {
        const draft = JSON.parse(raw) as { base: string; commands: { command: Command; on: string }[] };
        if (draft.base === docHash(base) && draft.commands.length) {
          const r = replay(base, draft.commands); doc = r.doc; undo = r.applied;
          toast = `Przywrócono szkic: ${undo.length} zmian (niezapisane w repozytorium).`;
        } else if (draft.commands?.length) toast = 'Projekt w repozytorium zmienił się – starszy szkic odłożono.';
      }
    } catch { /* szkic uszkodzony lub brak localStorage – zaczynamy od bazy */ }
    this.set({ base, doc, undo, redo: [], error: null, toast });
  }
  fail(error: string) { this.set({ error }); }
  select(id: string | null) { if (id !== this.s.selected) this.set({ selected: id, pending: null }); }
  hover(id: string | null) { if (id !== this.s.hovered) this.set({ hovered: id }); }
  setView(view: ViewMode) { this.set({ view }); }
  setBottom(bottom: BottomTab | null) { this.set({ bottom }); }
  toast(msg: string | null) { this.set({ toast: msg }); }

  private persist(undo: Applied[]) {
    try {
      if (!this.s.base) return;
      if (!undo.length) localStorage.removeItem(DRAFT_KEY);
      else localStorage.setItem(DRAFT_KEY, JSON.stringify({ base: docHash(this.s.base), commands: undo.map(a => ({ command: a.command, on: a.on })) }));
    } catch { /* brak miejsca – szkic tylko w pamięci */ }
  }

  /** Wykonanie z regułą statusu: wartość zmierzona stawia opór – edytor pyta o intencję (§5.6). */
  request(command: Command) {
    if (!this.s.doc) return;
    const p = targetParam(this.s.doc, command);
    if (p && 'claim' in command && (p.status === 'measured' || p.status === 'ordered') && !command.claim.intent) {
      this.set({ pending: { command, reason: p.status === 'measured' ? 'Ta wartość jest zmierzona na budowie.' : 'Ta wartość dotyczy zamówionego elementu.' } });
      return;
    }
    this.execute(command);
  }
  resolve(choice: 'correction' | 'change' | 'unlock' | 'cancel') {
    const pending = this.s.pending;
    if (!pending) return;
    if (choice === 'cancel') { this.set({ pending: null }); return; }
    const status = choice === 'correction' ? 'measured' : 'assumed';
    const note = choice === 'correction' ? 'Pomiar poprawiony przez właściciela' : choice === 'change' ? 'Planowana zmiana względem stanu zmierzonego' : 'Pomiar odblokowany jako założenie – do sprawdzenia';
    this.set({ pending: null });
    if ('claim' in pending.command) this.execute({ ...pending.command, claim: { ...pending.command.claim, status, intent: choice, note } } as Command);
  }
  execute(command: Command) {
    if (!this.s.doc) return;
    try {
      const r = apply(this.s.doc, command);
      const undo = [...this.s.undo, r.applied];
      this.set({ doc: r.doc, undo, redo: [] });
      this.persist(undo);
    } catch (e) { this.set({ toast: (e as Error).message }); }
  }
  undoLast() {
    const last = this.s.undo.at(-1);
    if (!last || !this.s.doc) return;
    const undo = this.s.undo.slice(0, -1);
    this.set({ doc: revert(this.s.doc, last), undo, redo: [...this.s.redo, last] });
    this.persist(undo);
  }
  redoLast() {
    const next = this.s.redo.at(-1);
    if (!next || !this.s.doc) return;
    const r = apply(this.s.doc, next.command, next.on), undo = [...this.s.undo, r.applied];
    this.set({ doc: r.doc, undo, redo: this.s.redo.slice(0, -1) });
    this.persist(undo);
  }
  discard() { if (this.s.base) { this.set({ doc: this.s.base, undo: [], redo: [] }); this.persist([]); } }
  markSaved(doc: Doc) { this.set({ base: doc, doc, undo: [], redo: [] }); try { localStorage.removeItem(DRAFT_KEY); } catch { /* */ } }
}

export const store = new Store();
export function useStore<T>(sel: (s: State) => T): T { return useSyncExternalStore(store.subscribe, () => sel(store.get())); }
