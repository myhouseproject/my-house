// React bindings for the ProjectRuntime (useSyncExternalStore).
import { createContext, createElement, useContext, useSyncExternalStore, type ReactNode } from 'react';
import type { ProjectRuntime, RuntimeSnapshot } from '../core/runtime';

const RuntimeContext = createContext<ProjectRuntime | null>(null);

export function RuntimeProvider({ runtime, children }: { runtime: ProjectRuntime; children?: ReactNode }) {
  return createElement(RuntimeContext.Provider, { value: runtime }, children);
}

/** The runtime facade (commands, save, import/export). */
export function useRuntimeApi(): ProjectRuntime {
  const r = useContext(RuntimeContext);
  if (!r) throw new Error('useRuntime: wrap the app in <RuntimeProvider runtime={…}>');
  return r;
}

/** The current snapshot; re-renders on every runtime change. Pass a runtime to use it without the provider. */
export function useRuntime(runtime?: ProjectRuntime): RuntimeSnapshot {
  const ctx = useContext(RuntimeContext);
  const r = runtime ?? ctx;
  if (!r) throw new Error('useRuntime: wrap the app in <RuntimeProvider runtime={…}>');
  return useSyncExternalStore(r.subscribe, r.getSnapshot, r.getSnapshot);
}

/** A slice of the snapshot (selector must return a stable value for unchanged input, e.g. a field). */
export function useRuntimeSelector<T>(select: (s: RuntimeSnapshot) => T, runtime?: ProjectRuntime): T {
  const ctx = useContext(RuntimeContext);
  const r = runtime ?? ctx;
  if (!r) throw new Error('useRuntimeSelector: wrap the app in <RuntimeProvider runtime={…}>');
  return useSyncExternalStore(r.subscribe, () => select(r.getSnapshot()), () => select(r.getSnapshot()));
}
