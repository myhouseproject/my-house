// Quick fixes on problems (core Problem.fix): a check proposes ONE command of its own component; the shell's problems
// panel shows it as a button and dispatches it (one undo step). The envelope fields the runtime fills (id, at, author)
// are placeholders here – the panel strips them before dispatching.
import type { ComponentId, Json, Problem, WorkspaceId } from '../core/model';

export function problemFix(label: string, workspace: WorkspaceId, component: ComponentId, type: string, payload: Json): NonNullable<Problem['fix']> {
  return { label, command: { id: '', at: '', author: 'owner', type, target: `${workspace}/${component}`, payload, label } };
}

/** The dispatchable part of a quick fix (without the placeholder envelope fields). */
export function fixCommand(fix: NonNullable<Problem['fix']>): { type: string; target: string; payload: Json; label?: string } {
  const { type, target, payload, label } = fix.command;
  return { type, target, payload, ...(label ? { label } : {}) };
}
