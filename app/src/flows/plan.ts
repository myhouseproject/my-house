// Planners that turn workflow actions into ONE changeset (pass `commands` to runtime.transact):
//  - planCreateForTask: "Utwórz składnik dla zadania" – create a recommended component, assign it to the task and wire
//    the task's suggested connections (upstream sources it can read from, downstream consumers with an empty input);
//  - planApplyFlow: add a flow to the workspace (new / replace / append), optionally pre-creating its starter components
//    (this is how the R1 workspace templates live on);
//  - deriveFlowFromWorkspace: "Zapisz jako przepływ" – a task flow derived from the user's own components and lineage,
//    so the user's arrangement becomes a reusable template.
// Pure: reads ProjectState + registry, never touches the runtime. Wiring is resolved from the manifests (contracts),
// skips anything that would form a cycle and is always optional – the flow never gates creation.
import type { ComponentId, Json, LoadedComponent, ProjectState } from '../core/model';
import type { TypeRegistry } from '../sdk/plugin';
import { contractsCompatible } from '../shell/canvas/graph';
import { dependsOnInput } from '../engine/graph';
import {
  kindInfo, loc, slugify, taskColumns, topoOrder, uniqueId,
  type Localized, type SuggestedConnection, type TaskKind, type WorkflowDefinition, type WorkflowTask,
} from './model';
import { feedsInto } from './library';
import { readWorkflows, workflowOps, workflowsCommand, type PlainCommand, type WorkflowInstance, type WorkflowSettings } from './settings';

type Locale = 'pl' | 'en';

export interface WireResult { from: ComponentId; to: ComponentId; port: string }
export interface FlowPlan {
  label: string;
  commands: PlainCommand[];
  created: ComponentId[];
  wired: WireResult[];
  flowId: string;
}

const live = (state: ProjectState) => Object.values(state.components).filter(c => !c.component.lifecycle.deleted);

/** Ancestors of a task in the flow (transitive predecessors). */
export function ancestors(def: Pick<WorkflowDefinition, 'edges'>, task: string): Set<string> {
  const out = new Set<string>();
  const walk = (t: string) => { for (const e of def.edges) if (e.to === t && !out.has(e.from)) { out.add(e.from); walk(e.from); } };
  walk(task);
  return out;
}
export function descendants(def: Pick<WorkflowDefinition, 'edges'>, task: string): Set<string> {
  const out = new Set<string>();
  const walk = (t: string) => { for (const e of def.edges) if (e.from === t && !out.has(e.to)) { out.add(e.to); walk(e.to); } };
  walk(task);
  return out;
}

// ---------- wiring ----------
interface Draft { id: ComponentId; type: string; connectors: { id: string; port: string; source: string; sourcePort: string }[] }

class Wiring {
  private comps = new Map<ComponentId, Draft>();
  readonly commands: PlainCommand[] = [];
  readonly wired: WireResult[] = [];
  constructor(state: ProjectState, private registry: TypeRegistry, private ws: string) {
    for (const lc of live(state)) this.comps.set(lc.component.id, {
      id: lc.component.id, type: lc.component.type.id,
      connectors: lc.component.connectors.map(k => ({ id: k.id, port: k.target.port, source: String(k.source.component), sourcePort: k.source.port })),
    });
  }
  add(id: ComponentId, type: string) { this.comps.set(id, { id, type, connectors: [] }); }
  categoryOf(id: ComponentId): string | undefined { const c = this.comps.get(id); return c && this.registry.get(c.type)?.manifest.category; }
  /** Outputs of `comp` that read its input `port` (undeclared dependsOn = every input), as in the engine's port graph. */
  private dependents(comp: ComponentId, port: string): string[] {
    const pl = this.registry.get(this.comps.get(comp)?.type ?? '');
    return pl ? pl.manifest.ports.outputs.filter(o => dependsOnInput(pl.outputs[o.name], port)).map(o => o.name) : [];
  }
  /** Would from.out → to.port close a loop? Port level, like the engine's cycle check (engine/graph wouldCycleIn), so
   *  two-way pairs whose outputs do not depend on each other (model.surfaces → cladding, cladding.layout → model.finishes)
   *  are allowed. */
  private closesLoop(from: ComponentId, out: string, to: ComponentId, port: string): boolean {
    const target = `${from}.${out}`;
    const stack = this.dependents(to, port).map(o => `${to}.${o}`);
    const seen = new Set(stack);
    while (stack.length) {
      const n = stack.pop()!;
      if (n === target) return true;
      const dot = n.lastIndexOf('.'); const c = n.slice(0, dot), o = n.slice(dot + 1);
      for (const d of this.comps.values()) for (const k of d.connectors) {
        if (k.source !== c || k.sourcePort !== o) continue;
        for (const x of this.dependents(d.id, k.port)) { const id = `${d.id}.${x}`; if (!seen.has(id)) { seen.add(id); stack.push(id); } }
      }
    }
    return false;
  }
  /** Wire `from` into EVERY free compatible input of `to` (a source may feed several inputs: a plan gives plumbing both
   *  its rooms and its level). Returns false when nothing fits. */
  wire(from: ComponentId, to: ComponentId): boolean {
    const f = this.comps.get(from), t = this.comps.get(to);
    if (!f || !t || from === to) return false;
    if (t.connectors.some(k => k.source === from)) return false;            // already connected
    const fm = this.registry.get(f.type)?.manifest, tm = this.registry.get(t.type)?.manifest;
    if (!fm || !tm) return false;
    let any = false;
    // 'pinned' inputs are planned without a pin: core accepts a pending pin and the runtime pins the source's current
    // output right after the changeset commits
    for (const inp of tm.ports.inputs) {
      const single = inp.cardinality === '1' || inp.cardinality === '0..1';
      if (single && t.connectors.some(k => k.port === inp.name)) continue;
      const out = fm.ports.outputs.find(o => contractsCompatible(o.contract, inp.contract) && !this.closesLoop(from, o.name, to, inp.name));
      if (!out) continue;
      const taken = new Set(t.connectors.map(k => k.id));
      const kid = uniqueId(`c-${inp.name}`, taken);
      t.connectors.push({ id: kid, port: inp.name, source: from, sourcePort: out.name });
      this.commands.push({ type: 'core.connect', target: `${this.ws}/${to}`, payload: { connector: { id: kid, target: { port: inp.name }, source: { component: from, port: out.name }, policy: inp.defaultPolicy } as unknown as Json } });
      this.wired.push({ from, to, port: inp.name });
      any = true;
    }
    return any;
  }
  /** Is a compatible input of `to` for `from` still empty? */
  hasFreeInput(from: ComponentId, to: ComponentId): boolean {
    const f = this.comps.get(from), t = this.comps.get(to);
    const fm = f && this.registry.get(f.type)?.manifest, tm = t && this.registry.get(t.type)?.manifest;
    if (!fm || !tm || !t) return false;
    return tm.ports.inputs.some(inp => !t.connectors.some(k => k.port === inp.name) && fm.ports.outputs.some(o => contractsCompatible(o.contract, inp.contract)));
  }
}

/** All suggested connections of a flow (task-level suggestions, de-duplicated). */
const flowSuggestions = (def: WorkflowDefinition): SuggestedConnection[] => {
  const seen = new Set<string>(); const out: SuggestedConnection[] = [];
  for (const t of def.tasks) for (const s of t.suggestedConnections) { const k = `${s.from}>${s.to}`; if (!seen.has(k)) { seen.add(k); out.push(s); } }
  return out;
};

/** Rank candidate sources for a component created in `task`: upstream task > same task > elsewhere in the flow > unassigned; then newest. */
function rankSources(cands: LoadedComponent[], inst: WorkflowInstance | undefined, task: string | undefined): LoadedComponent[] {
  const up = inst && task ? ancestors(inst.def, task) : new Set<string>();
  // never read from a task that comes after this one in the flow (a drawing sheet does not feed the design it documents)
  const down = inst && task ? descendants(inst.def, task) : new Set<string>();
  cands = cands.filter(lc => { const a = inst?.assignments[lc.component.id]; return !a || !down.has(a); });
  const score = (lc: LoadedComponent) => {
    const a = inst?.assignments[lc.component.id];
    return a && up.has(a) ? 0 : a && a === task ? 1 : a ? 2 : 3;
  };
  return [...cands].sort((x, y) => score(x) - score(y) || y.component.lifecycle.modified.at.localeCompare(x.component.lifecycle.modified.at));
}

function newIds(state: ProjectState, names: string[]): ComponentId[] {
  const taken = new Set(Object.keys(state.components));
  return names.map(n => { const id = uniqueId(slugify(n, 'skladnik'), taken); taken.add(id); return id; });
}

/** Default name of a component created for a task: the type name, numbered when taken ("Rzut kondygnacji 2"). */
export function defaultName(state: ProjectState, registry: TypeRegistry, type: string, locale: Locale): string {
  const base = registry.get(type)?.manifest.name[locale] ?? type;
  const names = new Set(live(state).map(c => c.component.name.toLowerCase()));
  let n = base;
  for (let i = 2; names.has(n.toLowerCase()); i++) n = `${base} ${i}`;
  return n;
}

function createCommand(ws: string, id: ComponentId, type: string, name: string, registry: TypeRegistry, folder?: string): PlainCommand {
  return { type: 'core.createComponent', target: `${ws}/`, payload: { id, type, name, ...(folder ? { folder } : {}), ...(!registry.get(type) ? { planned: true } : {}) } };
}

/**
 * Create a component of `type` wired from the given sources (each source's first compatible output into the first free
 * compatible input) – the create-with-inputs core shared by "Użyj w nowym składniku". No workflow assignment here.
 */
export function createConnected(state: ProjectState, registry: TypeRegistry, input: { type: string; name?: string; folder?: string; locale: Locale; from: ComponentId[] }): { id: ComponentId; name: string; commands: PlainCommand[]; created: ComponentId[]; wired: WireResult[] } {
  const ws = state.workspace.id;
  const name = input.name?.trim() || defaultName(state, registry, input.type, input.locale);
  const [id] = newIds(state, [name]);
  const w = new Wiring(state, registry, ws);
  w.add(id, input.type);
  for (const src of input.from) w.wire(src, id);
  return { id, name, commands: [createCommand(ws, id, input.type, name, registry, input.folder), ...w.commands], created: [id], wired: w.wired };
}

export interface CreateForTaskInput { flowId: string; taskId: string; type: string; name?: string; folder?: string; locale: Locale; wire?: boolean }

/** "Utwórz składnik dla zadania": create + assign + wire (one changeset). */
export function planCreateForTask(state: ProjectState, registry: TypeRegistry, input: CreateForTaskInput): FlowPlan & { id: ComponentId } {
  const ws = state.workspace.id;
  const wf = readWorkflows(state.workspace);
  const inst = wf.flows.find(f => f.id === input.flowId);
  if (!inst) throw new Error(`Nie ma przepływu ${input.flowId}`);
  const task = inst.def.tasks.find(t => t.id === input.taskId);
  if (!task) throw new Error(`Nie ma zadania ${input.taskId}`);
  const name = input.name?.trim() || defaultName(state, registry, input.type, input.locale);
  const [id] = newIds(state, [name]);
  const w = new Wiring(state, registry, ws);
  const commands: PlainCommand[] = [createCommand(ws, id, input.type, name, registry, input.folder)];
  w.add(id, input.type);
  if (input.wire !== false) wireNew(w, state, registry, inst, [{ id, type: input.type, task: task.id }]);
  commands.push(...w.commands);
  commands.push(workflowsCommand(state.workspace, workflowOps.assign(wf, inst.id, [id], task.id)));
  return {
    id, created: [id], wired: w.wired, flowId: inst.id, commands,
    label: input.locale === 'pl' ? `Nowy składnik „${name}” w zadaniu „${task.name.pl}”` : `New component “${name}” in task “${task.name.en}”`,
  };
}

/** Wire freshly created components: upstream suggestions from existing/new components, then downstream into empty inputs. */
function wireNew(w: Wiring, state: ProjectState, registry: TypeRegistry, inst: WorkflowInstance, created: { id: ComponentId; type: string; task: string }[]) {
  const sugg = flowSuggestions(inst.def);
  const existing = live(state);
  const assigned = (cid: string) => inst.assignments[cid] ?? created.find(c => c.id === cid)?.task;
  for (const c of created) {
    const task = inst.def.tasks.find(t => t.id === c.task);
    let ownSugg = [...(task?.suggestedConnections ?? []), ...sugg].filter(s => s.to === c.type);
    // documentation / presentation outputs never feed a design component, unless they are its only producers
    const isDoc = (type: string) => registry.get(type)?.manifest.category === 'deliverables';
    if (!isDoc(c.type) && ownSugg.some(s => !isDoc(s.from))) ownSugg = ownSugg.filter(s => !isDoc(s.from));
    const doneFrom = new Set<string>();
    for (const s of ownSugg) {
      if (doneFrom.has(s.from)) continue;
      doneFrom.add(s.from);
      // newly created siblings first (starter chains), then existing components ranked by the flow
      const sib = created.filter(x => x.type === s.from && x.id !== c.id).map(x => x.id);
      const ranked = rankSources(existing.filter(lc => lc.component.type.id === s.from), inst, c.task).map(lc => lc.component.id);
      for (const src of [...sib, ...ranked]) if (w.wire(src, c.id)) break;
    }
    // downstream: components of this flow that would read from the new one and still have an empty compatible input
    const down = sugg.filter(s => s.from === c.type).map(s => s.to);
    for (const lc of existing) {
      const a = assigned(lc.component.id);
      if (!a || !down.includes(lc.component.type.id)) continue;
      if (w.hasFreeInput(c.id, lc.component.id)) w.wire(c.id, lc.component.id);
    }
  }
}

export interface ApplyFlowInput { mode?: 'new' | 'replace' | 'append'; into?: string; starters?: boolean; name?: string; locale: Locale; folder?: string }

/** Add a flow to the workspace; with `starters`, also create its starter components (assigned + wired). One changeset. */
export function planApplyFlow(state: ProjectState, registry: TypeRegistry, def: WorkflowDefinition, input: ApplyFlowInput): FlowPlan {
  const ws = state.workspace.id;
  const wf0 = readWorkflows(state.workspace);
  const r = workflowOps.add(wf0, def, { mode: input.mode, into: input.into, name: input.name });
  let wf: WorkflowSettings = r.wf;
  const inst = wf.flows.find(f => f.id === r.id)!;
  const commands: PlainCommand[] = [];
  const created: ComponentId[] = [];
  let wired: WireResult[] = [];
  const starters = input.starters ? def.starters ?? [] : [];
  if (starters.length) {
    const ids = newIds(state, starters.map(s => s.name[input.locale]));
    const w = new Wiring(state, registry, ws);
    const list = starters.map((s, i) => ({ id: ids[i], type: s.type, task: r.taskIds[s.task] ?? s.task }));
    starters.forEach((s, i) => { commands.push(createCommand(ws, ids[i], s.type, s.name[input.locale], registry, input.folder)); w.add(ids[i], s.type); created.push(ids[i]); });
    wireNew(w, state, registry, inst, list);
    commands.push(...w.commands);
    wired = w.wired;
    for (const s of list) wf = workflowOps.assign(wf, inst.id, [s.id], s.task);
  }
  commands.push(workflowsCommand(state.workspace, wf));
  const nm = inst.def.name[input.locale];
  return { label: input.locale === 'pl' ? `Przepływ pracy „${nm}”` : `Workflow “${nm}”`, commands, created, wired, flowId: inst.id };
}

/** Plain workflow edit (rename, add task, assign …) as one command: `planEdit(state, wf => workflowOps.x(wf, …))`. */
export function planEdit(state: ProjectState, fn: (wf: WorkflowSettings) => WorkflowSettings): PlainCommand {
  return workflowsCommand(state.workspace, fn(readWorkflows(state.workspace)));
}

// ---------- "Zapisz jako przepływ" ----------
const CATEGORY_KIND: Record<string, TaskKind> = {
  sources: 'pozyskaj', building: 'zaprojektuj', interiors: 'wykończ', services: 'zainstaluj', site: 'zaprojektuj',
  money: 'wyceń', deliverables: 'udokumentuj', assistant: 'sprawdź', library: 'pozyskaj',
};
const TYPE_KIND: Record<string, TaskKind> = {
  'myhouse.survey': 'zmierz', 'myhouse.photos': 'zmierz', 'myhouse.render': 'wizualizuj', 'myhouse.decision': 'zatwierdź',
  'myhouse.garden': 'wykończ',
};

export interface DerivedFlow { def: WorkflowDefinition; assignments: Record<ComponentId, string> }

/**
 * A task flow derived from the workspace's own components and connections: one task per task kind present (Pomiar,
 * Projekt, Wykończenia …), recommended types = the types used, arrows = the lineage between tasks (cycles dropped),
 * starters = the components themselves, so applying the flow elsewhere recreates the arrangement.
 * `only` limits it to some components (e.g. the visible canvas).
 */
export function deriveFlowFromWorkspace(state: ProjectState, registry: TypeRegistry, opts: { name: string; locale: Locale; only?: ComponentId[] }): DerivedFlow {
  const comps = live(state).filter(lc => !opts.only || opts.only.includes(lc.component.id));
  const kindOf = (type: string): TaskKind => TYPE_KIND[type] ?? CATEGORY_KIND[registry.get(type)?.manifest.category ?? ''] ?? 'ogólne';
  const byKind = new Map<TaskKind, LoadedComponent[]>();
  for (const lc of comps) { const k = kindOf(lc.component.type.id); byKind.set(k, [...(byKind.get(k) ?? []), lc]); }
  const tasks: WorkflowTask[] = [];
  const assignments: Record<string, string> = {};
  for (const [kind, list] of byKind) {
    const info = kindInfo(kind);
    const id = uniqueId(slugify(info.label.pl), tasks.map(t => t.id));
    const types = [...new Set(list.map(lc => lc.component.type.id))];
    tasks.push({ id, kind, name: info.label, description: info.description, recommendedTypes: types, suggestedConnections: feedsInto(types), deliverables: [] });
    for (const lc of list) assignments[lc.component.id] = id;
  }
  const edges: { from: string; to: string }[] = [];
  for (const lc of comps) for (const k of lc.component.connectors) {
    const from = assignments[String(k.source.component)], to = assignments[lc.component.id];
    if (!from || !to || from === to || edges.some(e => e.from === from && e.to === to)) continue;
    const next = [...edges, { from, to }];
    // keep the flow acyclic (lineage between kinds can go both ways, e.g. model ⇄ finishes)
    const order = topoOrder({ tasks, edges: next });
    const pos = Object.fromEntries(order.map((t, i) => [t, i]));
    if (next.every(e => pos[e.from] < pos[e.to])) edges.push({ from, to });
  }
  // order tasks by their lineage depth so the lane reads left to right
  const col = taskColumns({ tasks, edges });
  tasks.sort((a, b) => col[a.id] - col[b.id]);
  const name: Localized = loc(opts.name.trim() || (opts.locale === 'pl' ? 'Mój przepływ' : 'My workflow'));
  const def: WorkflowDefinition = {
    id: slugify(name.pl, 'moj-przeplyw'), group: 'custom', name,
    description: loc(opts.locale === 'pl' ? `Zapisany z obszaru „${state.workspace.name}” (${comps.length} składników).` : `Saved from workspace “${state.workspace.name}” (${comps.length} components).`),
    tasks, edges,
    starters: comps.map(lc => ({ key: slugify(lc.component.id, 'skladnik'), task: assignments[lc.component.id], type: lc.component.type.id, name: loc(lc.component.name) })),
  };
  return { def, assignments };
}

/** Save the derived flow into this workspace with the existing components already assigned. */
export function planSaveAsFlow(state: ProjectState, registry: TypeRegistry, opts: { name: string; locale: Locale; only?: ComponentId[] }): FlowPlan {
  const d = deriveFlowFromWorkspace(state, registry, opts);
  const r = workflowOps.add(readWorkflows(state.workspace), d.def, { mode: 'new' });
  let wf = r.wf;
  for (const [c, t] of Object.entries(d.assignments)) wf = workflowOps.assign(wf, r.id, [c], t);
  // keep the starters in the stored copy so the flow can be exported and reused as a template
  wf = { ...wf, flows: wf.flows.map(f => (f.id === r.id ? { ...f, def: { ...f.def, starters: d.def.starters } } : f)) };
  return {
    label: opts.locale === 'pl' ? `Zapisz jako przepływ „${d.def.name.pl}”` : `Save as workflow “${d.def.name.en}”`,
    commands: [workflowsCommand(state.workspace, wf)], created: [], wired: [], flowId: r.id,
  };
}
