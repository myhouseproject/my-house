// The shared mark of a workspace (feature 9), read by the editor host – small, in the shell chunk.
import type { Json } from '../../core/model';

export interface SharedMark { from?: string; at: string; readOnly?: boolean }
/** The shared mark of a workspace's settings (undefined = not a shared copy). */
export function sharedOf(settings: Record<string, unknown> | undefined): SharedMark | undefined {
  const v = settings?.shared as Record<string, unknown> | undefined;
  return v && typeof v === 'object' && typeof v.at === 'string' ? { at: v.at, ...(typeof v.from === 'string' ? { from: v.from } : {}), ...(v.readOnly === true ? { readOnly: true } : {}) } : undefined;
}
/** "Make it my own": the copy stays marked as shared (who and when) but can be changed. */
export function ownCopyCommand(workspace: { id: string; settings?: Record<string, Json> }): { type: string; target: string; payload: Json } {
  const { readOnly: _r, ...mark } = (workspace.settings?.shared ?? {}) as Record<string, Json>;
  return { type: 'core.updateWorkspace', target: `${workspace.id}/`, payload: { patch: { settings: { ...(workspace.settings ?? {}), shared: mark } } } as unknown as Json };
}
