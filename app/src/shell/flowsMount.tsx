// Mount points for agent H's workflows (INTERFACE_REQUESTS "R2 – H workflows", H-01). The new-workspace dialog with the
// flow picker loads lazily (only when opened); the workspace page / canvas / row menu use shell/flows directly.
import { Suspense, lazy, useEffect, useRef } from 'react';
import { useShell } from './context';
import { ext } from './rt';
import { amendCreateCommands } from '../flows/assign';
import { startingPointAmender } from '../flows/stages';

const NewWorkspaceDialog = lazy(() => import('./pages/newWorkspace').then(m => ({ default: m.NewWorkspaceDialog })));

export function NewWorkspaceHost() {
  const { overlays } = useShell();
  if (!overlays.newWorkspace) return null;
  return <Suspense fallback={null}><NewWorkspaceDialog onClose={() => overlays.setNewWorkspace(false)} /></Suspense>;
}

/**
 * A component created by any path (Nowy składnik, canvas, templates, editors) in a workspace with a workflow is assigned
 * to the task that recommends its type – when exactly one task recommends it and that task is still empty. The
 * assignment joins the create's changeset (one undo step); a toast says where it went.
 */
export function WorkflowAutoAssign() {
  const { runtime } = useShell();
  useEffect(() => {
    const add = ext(runtime).amendChangesets;
    if (!add) return;
    return add((state, cmds) => {
      const r = amendCreateCommands(state, cmds);
      if (!r) return undefined;
      // S5: custom workflows are off the project page – the assignment is kept silently (no toast about a hidden task)
      return [r.command as never];
    });
  }, [runtime]);
  return null;
}

/** S5: the first edit of a project without a stored starting point records the inferred one (flows/stages.ts), so its
 *  stage set never flips later. Mounted next to WorkflowAutoAssign (both are changeset amenders). */
export function StartingPointRecorder() {
  const { runtime } = useShell();
  useEffect(() => {
    const add = ext(runtime).amendChangesets;
    if (!add) return;
    return add((state, cmds) => startingPointAmender(state, cmds as never) as never);
  }, [runtime]);
  return null;
}

/**
 * Type upgrades (Land split, 2026-12-10): when a workspace opens, every type may bring it up to date across components
 * (ComponentTypePlugin.upgrade – e.g. the Plot hands its terrain, surroundings, garden and base maps to new Land items).
 * Runs once per workspace and session, as ONE changeset with an Undo toast; never on a library or while loading.
 */
export function TypeUpgrades() {
  const { runtime, registry, snap } = useShell();
  const done = useRef(new Set<string>());
  const state = snap.current, ws = state?.workspace.id;
  useEffect(() => {
    if (!state || !ws || snap.loading || done.current.has(ws) || state.workspace.kind === 'library') return;
    done.current.add(ws);
    void (async () => {
      for (const pl of registry.list()) {
        if (!pl.upgrade) continue;
        try {
          const now = runtime.getSnapshot().current;   // the upgrade may load lazily: plan on the state as it is now
          if (!now || now.workspace.id !== ws) return;
          const plan = await pl.upgrade(now);
          const after = runtime.getSnapshot().current;
          if (!plan?.commands.length || after?.workspace.id !== ws) continue;
          runtime.transact(plan.label, plan.commands as never);
        } catch (e) {
          console.warn(`Could not bring ${pl.manifest.id} up to date in this workspace`, e);   // never blocks opening it
        }
      }
    })();
  }, [ws, snap.loading]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
