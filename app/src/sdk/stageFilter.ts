// The stage slicer (construction stages, 2026-12-12): one view filter for the open workspace, like a slicer on a Power BI
// page. Every view (plan, 3D, schedules, the Stages page) reads it; it is view state, not data – not undoable, kept per
// workspace in this browser. The shell sets the scope when a workspace opens; editors only read.
import { useSyncExternalStore } from 'react';
import { isBuildStage, type StageFilter } from '../contracts/stages';

const KEY = 'myhouse.stageFilter.';
let scope: string | null = null;
let current: StageFilter | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());

function read(ws: string): StageFilter | null {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(KEY + ws) ?? 'null') as Partial<StageFilter> | null;
    return v && isBuildStage(v.stage) && (v.mode === 'upTo' || v.mode === 'only') ? { stage: v.stage, mode: v.mode } : null;
  } catch { return null; }
}
/** The workspace whose slicer is in force (null = none open: no filter). */
export function setStageScope(ws: string | null): void {
  if (ws === scope) return;
  scope = ws; current = ws ? read(ws) : null; emit();
}
export const getStageFilter = (): StageFilter | null => current;
export function setStageFilter(f: StageFilter | null): void {
  current = f;
  if (scope) { try { if (f) globalThis.localStorage?.setItem(KEY + scope, JSON.stringify(f)); else globalThis.localStorage?.removeItem(KEY + scope); } catch { /* private mode: the filter still works for this visit */ } }
  emit();
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
/** React hook: the slicer value; re-renders when it changes. */
export const useStageFilter = (): StageFilter | null => useSyncExternalStore(subscribe, getStageFilter, getStageFilter);
