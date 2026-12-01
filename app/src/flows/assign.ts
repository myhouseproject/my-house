// Linking components to workflow tasks outside the workflow UI, and "Użyj w nowym składniku":
//  - autoAssignTask / planAutoAssign: a component created by ANY path (Nowy składnik, canvas, templates, editor) in a
//    workspace with a workflow is assigned to the task that recommends its type – only when exactly one task of the flow
//    recommends that type and that task has no component yet (otherwise the task cards show a hint instead);
//  - amendCreateCommands: the same rule applied to a batch of commands about to become one changeset (the runtime calls
//    it before committing, so undo reverts the create and the assignment together);
//  - unassignedMatches: components of the right type not assigned in the flow ("Pasuje: … – przypisz");
//  - consumerCandidates / planCreateConsumer: types whose inputs accept one of a component's outputs (port contracts),
//    and one changeset that creates the chosen type already connected (and assigned, when the rule above applies).
// Pure: reads ProjectState + registry, never touches the runtime.
import type { ComponentId, LoadedComponent, ProjectState } from '../core/model';
import type { TypeRegistry } from '../sdk/plugin';
import { contractsCompatible } from '../shell/canvas/graph';
import type { Localized } from './model';
import { readWorkflows, workflowOps, workflowsCommand, type PlainCommand, type WorkflowInstance, type WorkflowSettings } from './settings';
import { createConnected, type FlowPlan } from './plan';

type Locale = 'pl' | 'en';
type Comps = Pick<ProjectState, 'components'>;

const isLive = (st: Comps, id: string) => !!st.components[id] && !st.components[id].component.lifecycle.deleted;

/** Tasks of a flow that recommend a component type. */
export const tasksSuggesting = (inst: WorkflowInstance, type: string) => inst.def.tasks.filter(t => t.recommendedTypes.includes(type));

/** Live components assigned to a task. */
export const assignedTo = (inst: WorkflowInstance, st: Comps, taskId: string): ComponentId[] =>
  Object.entries(inst.assignments).filter(([c, t]) => t === taskId && isLive(st, c)).map(([c]) => c);

/**
 * The task a new component of `type` should be assigned to in `inst`: the ONLY task recommending that type, and only
 * while it has no live component. `taken` = tasks already filled earlier in the same batch.
 */
export function autoAssignTask(inst: WorkflowInstance, st: Comps, type: string, taken: ReadonlySet<string> = new Set()): string | undefined {
  const match = tasksSuggesting(inst, type);
  if (match.length !== 1) return undefined;
  const t = match[0];
  return taken.has(t.id) || assignedTo(inst, st, t.id).length ? undefined : t.id;
}

export interface AutoAssigned { component: ComponentId; flow: string; task: string; taskName: Localized }

/** Assignment of freshly created components (one settings command for all flows), or undefined when nothing applies. */
export function planAutoAssign(state: ProjectState, created: { id: ComponentId; type: string }[]): { command: PlainCommand; assigned: AutoAssigned[]; wf: WorkflowSettings } | undefined {
  let wf = readWorkflows(state.workspace);
  if (!wf.flows.length || !created.length) return undefined;
  const assigned: AutoAssigned[] = [];
  for (const inst of wf.flows) {
    const taken = new Set<string>();
    for (const c of created) {
      if (inst.assignments[c.id]) continue;
      const task = autoAssignTask(inst, state, c.type, taken);
      if (!task) continue;
      taken.add(task);
      wf = workflowOps.assign(wf, inst.id, [c.id], task);
      assigned.push({ component: c.id, flow: inst.id, task, taskName: inst.def.tasks.find(t => t.id === task)!.name });
    }
  }
  return assigned.length ? { command: workflowsCommand(state.workspace, wf), assigned, wf } : undefined;
}

interface CmdLike { type: string; target: string; payload: unknown }

/**
 * Called with the commands of a changeset about to be committed: the extra assignment command for the components the
 * batch creates. Batches that already edit the workspace (apply a flow, create-for-task …) are left alone.
 */
export function amendCreateCommands(state: ProjectState, cmds: readonly CmdLike[]): ReturnType<typeof planAutoAssign> {
  if (cmds.some(c => c.type === 'core.updateWorkspace')) return undefined;
  const created = cmds.filter(c => c.type === 'core.createComponent').map(c => c.payload as { id?: unknown; type?: unknown })
    .filter((p): p is { id: string; type: string } => typeof p?.id === 'string' && typeof p.type === 'string')
    .map(p => ({ id: p.id, type: p.type }));
  return created.length ? planAutoAssign(state, created) : undefined;
}

/** Live components that are not assigned to any task of the flow and whose type the task recommends. */
export function unassignedMatches(inst: WorkflowInstance, st: Comps, taskId: string): LoadedComponent[] {
  const t = inst.def.tasks.find(x => x.id === taskId);
  if (!t || !t.recommendedTypes.length) return [];
  return Object.values(st.components)
    .filter(lc => !lc.component.lifecycle.deleted && !inst.assignments[lc.component.id] && t.recommendedTypes.includes(lc.component.type.id))
    .sort((a, b) => a.component.name.localeCompare(b.component.name, 'pl'));
}

// ---------- "Użyj w nowym składniku" ----------
export interface ConsumerCandidate { type: string; input: string; output: string }

/** Types with an input port accepting one of `sourceType`'s outputs (registry port contracts), catalogue order. */
export function consumerCandidates(registry: TypeRegistry, sourceType: string): ConsumerCandidate[] {
  const src = registry.get(sourceType)?.manifest;
  if (!src?.ports.outputs.length) return [];
  const out: ConsumerCandidate[] = [];
  for (const p of registry.list()) {
    const m = p.manifest;
    if (m.id === sourceType || m.maturity === 'planned') continue;
    let hit: ConsumerCandidate | undefined;
    for (const inp of m.ports.inputs) {
      const o = src.ports.outputs.find(x => contractsCompatible(x.contract, inp.contract));
      if (o) { hit = { type: m.id, input: inp.name, output: o.name }; break; }
    }
    if (hit) out.push(hit);
  }
  return out;
}

export interface CreateConsumerInput { source: ComponentId; type: string; name?: string; folder?: string; locale: Locale }

/** Create `type` connected to `source` (+ assigned to a workflow task when the auto-assign rule applies). One changeset. */
export function planCreateConsumer(state: ProjectState, registry: TypeRegistry, input: CreateConsumerInput): FlowPlan & { id: ComponentId; name: string; assigned: AutoAssigned[] } {
  const src = state.components[input.source];
  if (!src || src.component.lifecycle.deleted) throw new Error(input.locale === 'pl' ? `Nie ma składnika ${input.source}` : `No component ${input.source}`);
  const plan = createConnected(state, registry, { type: input.type, name: input.name, folder: input.folder, locale: input.locale, from: [input.source] });
  if (!plan.wired.length) throw new Error(input.locale === 'pl' ? 'Nie da się połączyć tych składników' : 'These components cannot be connected');
  const auto = planAutoAssign(state, [{ id: plan.id, type: input.type }]);
  const commands = auto ? [...plan.commands, auto.command] : plan.commands;
  const srcName = src.component.name;
  return {
    id: plan.id, name: plan.name, created: plan.created, wired: plan.wired, commands, assigned: auto?.assigned ?? [], flowId: auto?.assigned[0]?.flow ?? '',
    label: input.locale === 'pl' ? `Nowy składnik „${plan.name}” z „${srcName}”` : `New component “${plan.name}” from “${srcName}”`,
  };
}
