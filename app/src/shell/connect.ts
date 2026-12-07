// One-step connection (ux-v2 S6e): connect and – for inputs that should be pinned – pin in the same changeset, so the
// Undo offered after "connected" removes the connection (runtime.connect pins in a second changeset). Runtimes
// without connectPinned (dev fakes) fall back to connect().
import type { ConnectRequest, ProjectRuntime } from '../core/runtime';

export async function connectOneStep(runtime: Pick<ProjectRuntime, 'connect' | 'connectPinned'>, req: ConnectRequest, label?: string): Promise<string> {
  return runtime.connectPinned ? runtime.connectPinned(req, label) : runtime.connect(req);
}
