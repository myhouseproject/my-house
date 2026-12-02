// Mount points for agent H's workflows (INTERFACE_REQUESTS "R2 – H workflows", H-01). The new-workspace dialog with the
// flow picker loads lazily (only when opened); the workspace page / canvas / row menu use shell/flows directly.
import { Suspense, lazy, useEffect } from 'react';
import { useShell } from './context';
import { ext } from './rt';
import { amendCreateCommands } from '../flows/assign';
import { startingPointAmender } from '../flows/stages';

const NewWorkspaceFlowDialog = lazy(() => import('./flows').then(m => ({ default: m.NewWorkspaceFlowDialog })));

export function NewWorkspaceHost() {
  const { overlays } = useShell();
  if (!overlays.newWorkspace) return null;
  return <Suspense fallback={null}><NewWorkspaceFlowDialog open onClose={() => overlays.setNewWorkspace(false)} /></Suspense>;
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
