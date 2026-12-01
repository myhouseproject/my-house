// Access to runtime capabilities beyond the frozen ProjectRuntime (runtime/runtime.ts `Runtime`). The demo's fake
// runtime lacks them, so the shell checks each one before use and degrades gracefully.
import type { ProjectRuntime } from '../core/runtime';
import type { Runtime, RuntimeSnapshotEx } from '../runtime/runtime';

export type RuntimeExtras = Partial<Omit<Runtime, keyof ProjectRuntime | 'ready' | 'idle' | 'dispose'>> & Partial<Pick<Runtime, 'conflicts'>>;
export const ext = (rt: ProjectRuntime): RuntimeExtras & { save: Runtime['save'] } => rt as unknown as RuntimeExtras & { save: Runtime['save'] };
export const snapEx = (s: ReturnType<ProjectRuntime['getSnapshot']>) => s as RuntimeSnapshotEx;
/** Changesets not saved yet (undo survives autosave; older runtimes clear undo on save). */
export const unsavedOf = (s: ReturnType<ProjectRuntime['getSnapshot']>) => s.undo.slice((s as RuntimeSnapshotEx).saved ?? 0);
