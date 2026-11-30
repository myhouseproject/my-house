// Stan aplikacji: dokument + zaznaczenie + historia komend (undo/redo).
// Każda zmiana dokumentu przechodzi przez komendę – z tego korzystają UI, a później asystent AI.
import { useSyncExternalStore } from 'react';
import type { HouseDocument } from './schema';

export interface Command {
  label: string;
  apply(doc: HouseDocument): HouseDocument;   // zwraca nowy dokument (niemutowalnie)
  revert(doc: HouseDocument): HouseDocument;
}

export type ViewMode = 'split' | 'plan' | '3d';

export interface AppState {
  doc: HouseDocument | null;
  error: string | null;
  selected: string | null;
  hovered: string | null;
  view: ViewMode;
  undo: Command[];
  redo: Command[];
}

type Listener = () => void;

export class Store {
  private state: AppState = { doc: null, error: null, selected: null, hovered: null, view: 'split', undo: [], redo: [] };
  private listeners = new Set<Listener>();

  get = () => this.state;
  subscribe = (fn: Listener) => { this.listeners.add(fn); return () => this.listeners.delete(fn); };
  private set(patch: Partial<AppState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach(l => l()); }

  load(doc: HouseDocument) { this.set({ doc, error: null, undo: [], redo: [] }); }
  fail(error: string) { this.set({ error }); }
  select(id: string | null) { if (id !== this.state.selected) this.set({ selected: id }); }
  hover(id: string | null) { if (id !== this.state.hovered) this.set({ hovered: id }); }
  setView(view: ViewMode) { this.set({ view }); }

  execute(command: Command) {
    if (!this.state.doc) return;
    this.set({ doc: command.apply(this.state.doc), undo: [...this.state.undo, command], redo: [] });
  }
  undoLast() {
    const command = this.state.undo.at(-1);
    if (!command || !this.state.doc) return;
    this.set({ doc: command.revert(this.state.doc), undo: this.state.undo.slice(0, -1), redo: [...this.state.redo, command] });
  }
  redoLast() {
    const command = this.state.redo.at(-1);
    if (!command || !this.state.doc) return;
    this.set({ doc: command.apply(this.state.doc), redo: this.state.redo.slice(0, -1), undo: [...this.state.undo, command] });
  }
}

export const store = new Store();

export function useStore<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(store.subscribe, () => selector(store.get()));
}
