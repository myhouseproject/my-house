// Per-task status from the assigned components' statuses (Fabric task flows show no status; we add it as guidance):
//   empty     – no component assigned yet
//   problems  – an assigned component has an error, is blocked or reports problems
//   progress  – something is stale, pinned behind, computing, to verify, incomplete or still a placeholder
//   fresh     – every assigned component is up to date
//   done      – fresh AND ticked as done by the user (a later upstream change drops it back to progress/problems)
// An empty task whose recommended types are all still planned placeholders is flagged `soon` ("Wkrótce").
// plus the next suggested step for the whole flow. Pure.
import type { ComponentId, ComponentStatus, Freshness, ProjectState } from '../core/model';
import type { Localized } from './model';
import { topoOrder } from './model';
import type { WorkflowInstance } from './settings';

export type TaskState = 'empty' | 'progress' | 'problems' | 'fresh' | 'done';

export const TASK_STATE: Record<TaskState, { label: Localized; glyph: string; tone: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' }> = {
  empty: { label: { pl: 'Brak składników', en: 'No components' }, glyph: '○', tone: 'neutral' },
  progress: { label: { pl: 'W toku', en: 'In progress' }, glyph: '◐', tone: 'warning' },
  problems: { label: { pl: 'Problemy', en: 'Problems' }, glyph: '⚠', tone: 'danger' },
  fresh: { label: { pl: 'Aktualne', en: 'Up to date' }, glyph: '✓', tone: 'success' },
  done: { label: { pl: 'Gotowe', en: 'Done' }, glyph: '✔', tone: 'success' },
};

export interface TaskStatus {
  task: string;
  state: TaskState;
  components: ComponentId[];
  counts: { fresh: number; progress: number; problems: number };
  /** Recommended types without any assigned component of that type. */
  missingTypes: string[];
  /** The user ticked the task as done (even if it is not fresh any more). */
  markedDone: boolean;
  /** Recommended types that are still placeholders (maturity 'planned') – offered as "(wkrótce)", never suggested. */
  plannedTypes: string[];
  /** "Wkrótce": no component yet and every recommended type is planned – the card is muted and nextStep skips it. */
  soon: boolean;
}

const PROBLEM: Freshness[] = ['error', 'blocked'];

export function computeTaskStatuses(inst: WorkflowInstance, state: Pick<ProjectState, 'components'>, statuses: Record<ComponentId, ComponentStatus | undefined>, isPlanned: (type: string) => boolean = () => false): Record<string, TaskStatus> {
  const out: Record<string, TaskStatus> = {};
  for (const t of inst.def.tasks) {
    const comps = Object.entries(inst.assignments)
      .filter(([c, tid]) => tid === t.id && state.components[c] && !state.components[c].component.lifecycle.deleted)
      .map(([c]) => c).sort();
    const counts = { fresh: 0, progress: 0, problems: 0 };
    for (const c of comps) {
      const s = statuses[c];
      const f: Freshness = s?.freshness ?? (state.components[c].component.lifecycle.planned ? 'planned' : 'fresh');
      if (PROBLEM.includes(f) || (s?.problems ?? 0) > 0) counts.problems++;
      else if (f === 'fresh') counts.fresh++;
      else counts.progress++;
    }
    const markedDone = inst.done.includes(t.id);
    const state_: TaskState = !comps.length ? (markedDone ? 'done' : 'empty')
      : counts.problems ? 'problems' : counts.progress ? 'progress' : markedDone ? 'done' : 'fresh';
    const present = new Set(comps.map(c => state.components[c].component.type.id));
    const plannedTypes = t.recommendedTypes.filter(isPlanned);
    const soon = !comps.length && !markedDone && t.recommendedTypes.length > 0 && plannedTypes.length === t.recommendedTypes.length;
    out[t.id] = { task: t.id, state: state_, components: comps, counts, missingTypes: t.recommendedTypes.filter(x => !present.has(x)), markedDone, plannedTypes, soon };
  }
  return out;
}

export type NextAction =
  | { kind: 'create'; task: string; type?: string }
  /** An existing component of a recommended type is not assigned to any task yet – assign it instead of creating. */
  | { kind: 'assign'; task: string; component: ComponentId }
  | { kind: 'fix'; task: string; component: ComponentId }
  | { kind: 'update'; task: string; component: ComponentId }
  | { kind: 'finish'; task: string }
  | { kind: 'complete' }
  | { kind: 'none' };

/**
 * The next suggested step: first task (in flow order) with problems, then empty, then in progress, then not ticked.
 * With `state`, components made outside the workflow count: before suggesting a new component, the first empty task
 * with a matching UNASSIGNED component (right type, in no task of this flow) suggests assigning it.
 */
export function nextStep(inst: WorkflowInstance, st: Record<string, TaskStatus>, statuses: Record<ComponentId, ComponentStatus | undefined>, state?: Pick<ProjectState, 'components'>): NextAction {
  if (!inst.def.tasks.length) return { kind: 'none' };
  const order = topoOrder(inst.def);
  // "Wkrótce" tasks (only planned types, nothing assigned) are never the next step
  const first = (s: TaskState) => order.find(id => st[id]?.state === s && !st[id]?.soon);
  const p = first('problems');
  if (p) {
    const c = st[p].components.find(x => PROBLEM.includes(statuses[x]?.freshness as Freshness) || (statuses[x]?.problems ?? 0) > 0) ?? st[p].components[0];
    return { kind: 'fix', task: p, component: c };
  }
  const e = first('empty');
  if (e) {
    if (state) {
      // an unassigned component that fits an empty task is the cheapest step: assign it (first such task in flow order)
      for (const id of order) {
        if (st[id]?.state !== 'empty' || st[id]?.soon) continue;
        const task = inst.def.tasks.find(t => t.id === id)!;
        const m = Object.values(state.components)
          .filter(lc => !lc.component.lifecycle.deleted && !inst.assignments[lc.component.id] && task.recommendedTypes.includes(lc.component.type.id))
          .sort((a, b) => task.recommendedTypes.indexOf(a.component.type.id) - task.recommendedTypes.indexOf(b.component.type.id) || a.component.name.localeCompare(b.component.name, 'pl'))[0];
        if (m) return { kind: 'assign', task: id, component: m.component.id };
      }
    }
    const planned = new Set(st[e].plannedTypes ?? []);
    return { kind: 'create', task: e, type: inst.def.tasks.find(t => t.id === e)!.recommendedTypes.find(ty => !planned.has(ty)) };
  }
  const g = first('progress');
  if (g) return { kind: 'update', task: g, component: st[g].components.find(x => statuses[x]?.freshness !== 'fresh') ?? st[g].components[0] };
  const f = first('fresh');
  if (f) return { kind: 'finish', task: f };
  return { kind: 'complete' };
}

/** Progress summary for a flow card: done+fresh tasks over all tasks. */
export function flowProgress(st: Record<string, TaskStatus>): { done: number; total: number } {
  const all = Object.values(st).filter(s => !s.soon);
  return { done: all.filter(s => s.state === 'done' || s.state === 'fresh').length, total: all.length };
}
