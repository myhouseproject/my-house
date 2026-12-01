// Workflows stored in the workspace: `workspace.settings.workflows` = { active, flows: [instance…] }.
// An instance is an editable copy of a definition plus the component → task assignments (one task per component per
// flow, like Fabric's "one item per task per canvas") and the tasks the user ticked as done. Every change is ONE
// core.updateWorkspace command (undoable, versioned with the workspace). A workspace may hold none, one or several flows.
import type { ComponentId, Json, ProjectState, Workspace } from '../core/model';
import {
  findCycle, kindInfo, loc, parseWorkflow, slugify, uniqueId,
  type Localized, type TaskKind, type WorkflowDefinition, type WorkflowTask,
} from './model';
import { feedsInto } from './library';

export interface WorkflowInstance {
  /** Unique within the workspace. */
  id: string;
  def: WorkflowDefinition;
  /** Library id the flow was created from (informative). */
  source?: string;
  assignments: Record<ComponentId, string>;
  done: string[];
}
export interface WorkflowSettings { active?: string; flows: WorkflowInstance[] }

export const SETTINGS_KEY = 'workflows';
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Read the workflows of a workspace; malformed entries are skipped, never thrown. */
export function readWorkflows(ws: Pick<Workspace, 'settings'> | undefined): WorkflowSettings {
  const raw = ws?.settings?.[SETTINGS_KEY];
  if (!isObj(raw) || !Array.isArray(raw.flows)) return { flows: [] };
  const flows: WorkflowInstance[] = [];
  for (const f of raw.flows) {
    if (!isObj(f) || typeof f.id !== 'string') continue;
    let def: WorkflowDefinition;
    try { def = parseWorkflow(f.def); } catch { continue; }
    const taskIds = new Set(def.tasks.map(t => t.id));
    const assignments: Record<string, string> = {};
    if (isObj(f.assignments)) for (const [k, v] of Object.entries(f.assignments)) if (typeof v === 'string' && taskIds.has(v)) assignments[k] = v;
    const done = Array.isArray(f.done) ? f.done.filter((x): x is string => typeof x === 'string' && taskIds.has(x)) : [];
    flows.push({ id: f.id, def, assignments, done, ...(typeof f.source === 'string' ? { source: f.source } : {}) });
  }
  const active = typeof raw.active === 'string' && flows.some(f => f.id === raw.active) ? raw.active : flows[0]?.id;
  return { flows, ...(active ? { active } : {}) };
}

/** New settings object with the workflows replaced (other settings untouched; key removed when empty). */
export function withWorkflows(ws: Pick<Workspace, 'settings'>, wf: WorkflowSettings): Record<string, Json> {
  const next: Record<string, Json> = { ...ws.settings };
  if (wf.flows.length) next[SETTINGS_KEY] = JSON.parse(JSON.stringify({ ...(wf.active ? { active: wf.active } : {}), flows: wf.flows })) as Json;
  else delete next[SETTINGS_KEY];
  return next;
}

export interface PlainCommand { type: string; target: string; payload: Json; label?: string }

/** The core command that stores `wf` in the workspace (dispatch it, or put it last in a transact). */
export function workflowsCommand(ws: Pick<Workspace, 'id' | 'settings'>, wf: WorkflowSettings): PlainCommand {
  return { type: 'core.updateWorkspace', target: `${ws.id}/`, payload: { patch: { settings: withWorkflows(ws, wf) } } as unknown as Json };
}

export const activeFlow = (wf: WorkflowSettings) => wf.flows.find(f => f.id === wf.active) ?? wf.flows[0];

/** The task a component is assigned to in a flow (undefined when unassigned or deleted task). */
export const taskOf = (inst: WorkflowInstance, component: ComponentId) => inst.def.tasks.find(t => t.id === inst.assignments[component]);

// ---------- pure operations (return a new WorkflowSettings; throw Error with a readable message) ----------
const mapFlow = (wf: WorkflowSettings, id: string, fn: (f: WorkflowInstance) => WorkflowInstance): WorkflowSettings => {
  if (!wf.flows.some(f => f.id === id)) throw new Error(`Nie ma przepływu ${id}`);
  return { ...wf, flows: wf.flows.map(f => (f.id === id ? fn(f) : f)) };
};
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Merge `src` tasks into `dst`, renaming clashing ids and names; returns the merged definition and the id map. */
function appendTasks(dst: WorkflowDefinition, src: WorkflowDefinition): { def: WorkflowDefinition; ids: Record<string, string> } {
  const ids: Record<string, string> = {};
  const taken = new Set(dst.tasks.map(t => t.id));
  const names = new Set(dst.tasks.map(t => t.name.pl.toLowerCase()));
  const tasks = [...dst.tasks];
  for (const t of src.tasks) {
    const id = uniqueId(t.id, taken); taken.add(id); ids[t.id] = id;
    let name = t.name;
    for (let i = 2; names.has(name.pl.toLowerCase()); i++) name = { pl: `${t.name.pl} ${i}`, en: `${t.name.en} ${i}` };
    names.add(name.pl.toLowerCase());
    tasks.push({ ...clone(t), id, name });
  }
  const edges = [...dst.edges, ...src.edges.map(e => ({ from: ids[e.from], to: ids[e.to] }))];
  return { def: { ...dst, tasks, edges }, ids };
}

export const workflowOps = {
  /** Add a definition: as a new flow (default), replacing the flow `into`, or appended to the flow `into`. */
  add(wf: WorkflowSettings, def: WorkflowDefinition, opts: { mode?: 'new' | 'replace' | 'append'; into?: string; name?: string } = {}): { wf: WorkflowSettings; id: string; taskIds: Record<string, string> } {
    const mode = opts.mode ?? 'new';
    const identity = Object.fromEntries(def.tasks.map(t => [t.id, t.id]));
    if (mode === 'append' && opts.into) {
      let ids: Record<string, string> = {};
      const next = mapFlow(wf, opts.into, f => { const r = appendTasks(f.def, def); ids = r.ids; return { ...f, def: r.def }; });
      return { wf: next, id: opts.into, taskIds: ids };
    }
    if (mode === 'replace' && opts.into) {
      const next = mapFlow(wf, opts.into, f => ({ ...f, def: clone({ ...def, starters: undefined }), source: def.id, assignments: {}, done: [] }));
      return { wf: { ...next, active: opts.into }, id: opts.into, taskIds: identity };
    }
    const id = uniqueId(def.id, wf.flows.map(f => f.id));
    const { starters: _s, ...rest } = clone(def);
    const name = opts.name ? loc(opts.name) : rest.name;
    const inst: WorkflowInstance = { id, def: { ...rest, id, name }, source: def.id, assignments: {}, done: [] };
    return { wf: { active: id, flows: [...wf.flows, inst] }, id, taskIds: identity };
  },
  remove(wf: WorkflowSettings, id: string): WorkflowSettings {
    const flows = wf.flows.filter(f => f.id !== id);
    const active = wf.active === id ? flows[0]?.id : wf.active;
    return { flows, ...(active ? { active } : {}) };
  },
  setActive: (wf: WorkflowSettings, id: string): WorkflowSettings => (wf.flows.some(f => f.id === id) ? { ...wf, active: id } : wf),
  rename: (wf: WorkflowSettings, id: string, name: string, description?: string) =>
    mapFlow(wf, id, f => ({ ...f, def: { ...f.def, name: { pl: name, en: name }, ...(description !== undefined ? { description: loc(description) } : {}) } })),

  addTask(wf: WorkflowSettings, flowId: string, kind: TaskKind, name?: string): { wf: WorkflowSettings; taskId: string } {
    let taskId = '';
    const next = mapFlow(wf, flowId, f => {
      const k = kindInfo(kind);
      let nm: Localized = name?.trim() ? loc(name.trim()) : k.label;
      const names = new Set(f.def.tasks.map(t => t.name.pl.toLowerCase()));
      const base = nm;
      for (let i = 2; names.has(nm.pl.toLowerCase()); i++) nm = { pl: `${base.pl} ${i}`, en: `${base.en} ${i}` };
      taskId = uniqueId(slugify(nm.pl), f.def.tasks.map(t => t.id));
      const task: WorkflowTask = { id: taskId, name: nm, kind, description: k.description, recommendedTypes: [...k.recommendedTypes], suggestedConnections: feedsInto(k.recommendedTypes), deliverables: [] };
      return { ...f, def: { ...f.def, tasks: [...f.def.tasks, task] } };
    });
    return { wf: next, taskId };
  },
  updateTask(wf: WorkflowSettings, flowId: string, taskId: string, patch: Partial<Pick<WorkflowTask, 'name' | 'description' | 'kind' | 'recommendedTypes' | 'deliverables' | 'checks'>>): WorkflowSettings {
    return mapFlow(wf, flowId, f => {
      if (patch.name && f.def.tasks.some(t => t.id !== taskId && t.name.pl.trim().toLowerCase() === patch.name!.pl.trim().toLowerCase())) throw new Error(`Zadanie o nazwie „${patch.name.pl}” już istnieje`);
      return { ...f, def: { ...f.def, tasks: f.def.tasks.map(t => {
        if (t.id !== taskId) return t;
        const n = { ...t, ...patch };
        if (patch.recommendedTypes) n.suggestedConnections = feedsInto(patch.recommendedTypes);
        return n;
      }) } };
    });
  },
  /** Remove a task: its arrows and assignments go, components stay (Fabric: deleting a task never deletes items). */
  removeTask: (wf: WorkflowSettings, flowId: string, taskId: string) => mapFlow(wf, flowId, f => ({
    ...f,
    def: { ...f.def, tasks: f.def.tasks.filter(t => t.id !== taskId), edges: f.def.edges.filter(e => e.from !== taskId && e.to !== taskId) },
    assignments: Object.fromEntries(Object.entries(f.assignments).filter(([, v]) => v !== taskId)),
    done: f.done.filter(d => d !== taskId),
  })),
  moveTask: (wf: WorkflowSettings, flowId: string, taskId: string, delta: -1 | 1) => mapFlow(wf, flowId, f => {
    const i = f.def.tasks.findIndex(t => t.id === taskId), j = i + delta;
    if (i < 0 || j < 0 || j >= f.def.tasks.length) return f;
    const tasks = [...f.def.tasks]; [tasks[i], tasks[j]] = [tasks[j], tasks[i]];
    return { ...f, def: { ...f.def, tasks } };
  }),
  connect: (wf: WorkflowSettings, flowId: string, from: string, to: string) => mapFlow(wf, flowId, f => {
    if (from === to) throw new Error('Strzałka nie może łączyć zadania z nim samym');
    if (!f.def.tasks.some(t => t.id === from) || !f.def.tasks.some(t => t.id === to)) throw new Error('Nieznane zadanie');
    if (f.def.edges.some(e => e.from === from && e.to === to)) return f;
    const edges = [...f.def.edges, { from, to }];
    const cyc = findCycle(f.def.tasks.map(t => t.id), edges);
    if (cyc) throw new Error(`Ta strzałka utworzy pętlę: ${cyc.map(id => f.def.tasks.find(t => t.id === id)?.name.pl ?? id).join(' → ')}`);
    return { ...f, def: { ...f.def, edges } };
  }),
  disconnect: (wf: WorkflowSettings, flowId: string, from: string, to: string) =>
    mapFlow(wf, flowId, f => ({ ...f, def: { ...f.def, edges: f.def.edges.filter(e => !(e.from === from && e.to === to)) } })),
  swap(wf: WorkflowSettings, flowId: string, from: string, to: string): WorkflowSettings {
    return workflowOps.connect(workflowOps.disconnect(wf, flowId, from, to), flowId, to, from);
  },
  /** Assign components to a task (null = unassign). One task per component per flow. */
  assign: (wf: WorkflowSettings, flowId: string, components: ComponentId[], taskId: string | null) => mapFlow(wf, flowId, f => {
    if (taskId && !f.def.tasks.some(t => t.id === taskId)) throw new Error(`Nie ma zadania ${taskId}`);
    const assignments = { ...f.assignments };
    for (const c of components) { if (taskId) assignments[c] = taskId; else delete assignments[c]; }
    return { ...f, assignments };
  }),
  setDone: (wf: WorkflowSettings, flowId: string, taskId: string, done: boolean) => mapFlow(wf, flowId, f => ({
    ...f, done: done ? [...new Set([...f.done, taskId])] : f.done.filter(d => d !== taskId),
  })),
  /** Drop assignments of components that no longer exist (purged). Soft-deleted ones are kept so restore keeps them. */
  prune(wf: WorkflowSettings, state: Pick<ProjectState, 'components'>): WorkflowSettings {
    return { ...wf, flows: wf.flows.map(f => ({ ...f, assignments: Object.fromEntries(Object.entries(f.assignments).filter(([c]) => !!state.components[c])) })) };
  },
};
