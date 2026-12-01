// Mount points for agent H's workflows (INTERFACE_REQUESTS "R2 – H workflows", H-01). The new-workspace dialog with the
// flow picker loads lazily (only when opened); the workspace page / canvas / row menu use shell/flows directly.
import { Suspense, lazy } from 'react';
import { useShell } from './context';

const NewWorkspaceFlowDialog = lazy(() => import('./flows').then(m => ({ default: m.NewWorkspaceFlowDialog })));

export function NewWorkspaceHost() {
  const { overlays } = useShell();
  if (!overlays.newWorkspace) return null;
  return <Suspense fallback={null}><NewWorkspaceFlowDialog open onClose={() => overlays.setNewWorkspace(false)} /></Suspense>;
}
