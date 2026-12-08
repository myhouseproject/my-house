// React glue for workflows: reads the open workspace's flows, computes task statuses and wraps every action as ONE
// undoable runtime call (dispatch for settings edits, transact for create-for-task / apply-flow).
import { useMemo } from 'react';
import type { ComponentId, LoadedComponent } from '../../core/model';
import type { ProjectRuntime } from '../../core/runtime';
import type { TypeRegistry } from '../../sdk/plugin';
import { useToast } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { bindUndo } from '../undoBind';
import { makeT } from '../i18n';
import {
  computeTaskStatuses, nextStep, planApplyFlow, planCreateForTask, planEdit, planSaveAsFlow, readWorkflows,
  type ApplyFlowInput, type FlowPlan, type TaskStatus, type WorkflowDefinition, type WorkflowInstance, type WorkflowSettings,
} from '../../flows';

export type Locale = 'pl' | 'en';

/** Polish/English copy of the workflow UI (kept here so the feature is self-contained; F may move it into i18n.ts). */
export const COPY = {
  flow: { pl: 'Przepływ pracy', en: 'Workflow' },
  flows: { pl: 'Przepływy pracy', en: 'Workflows' },
  task: { pl: 'Zadanie', en: 'Task' },
  tasks: { pl: 'Zadania', en: 'Tasks' },
  none: { pl: 'Bez przepływu', en: 'No workflow' },
  noneLead: { pl: 'Zacznij od pustego obszaru – składniki tworzysz i łączysz dowolnie.', en: 'Start with an empty workspace – create and wire components freely.' },
  optional: { pl: 'Przepływ pracy jest opcjonalny: podpowiada zadania i składniki, niczego nie blokuje.', en: 'A workflow is optional: it suggests tasks and components and never blocks anything.' },
  add: { pl: 'Dodaj przepływ pracy', en: 'Add workflow' },
  choose: { pl: 'Wybierz przepływ pracy', en: 'Choose a workflow' },
  replace: { pl: 'Zastąp bieżący', en: 'Replace current' },
  append: { pl: 'Dołącz do bieżącego', en: 'Append to current' },
  asNew: { pl: 'Jako nowy przepływ', en: 'As a new workflow' },
  starters: { pl: 'Od razu utwórz składniki startowe', en: 'Create starter components now' },
  saveAs: { pl: 'Zapisz jako przepływ', en: 'Save as workflow' },
  saveAsLead: { pl: 'Twoje składniki i połączenia staną się przepływem pracy, który możesz eksportować i użyć w innym obszarze.', en: 'Your components and connections become a workflow you can export and reuse in another workspace.' },
  addTask: { pl: 'Dodaj zadanie', en: 'Add task' },
  createFor: { pl: 'Utwórz składnik dla zadania', en: 'Create component for task' },
  create: { pl: 'Utwórz', en: 'Create' },
  assign: { pl: 'Przypisz do zadania', en: 'Assign to task' },
  assignExisting: { pl: 'Przypisz istniejący składnik', en: 'Assign an existing component' },
  unassign: { pl: 'Odepnij od zadania', en: 'Remove from task' },
  recommended: { pl: 'Zalecane składniki', en: 'Recommended components' },
  deliverables: { pl: 'Rezultaty', en: 'Deliverables' },
  checks: { pl: 'Kontrole', en: 'Checks' },
  assigned: { pl: 'Przypisane składniki', en: 'Assigned components' },
  noAssigned: { pl: 'Brak składników w tym zadaniu.', en: 'No components in this task yet.' },
  arrows: { pl: 'Strzałki (kolejność zalecana, nie wymuszana)', en: 'Arrows (suggested order, never enforced)' },
  after: { pl: 'Po zadaniu', en: 'After' },
  before: { pl: 'Przed zadaniem', en: 'Before' },
  connectTo: { pl: 'Dodaj strzałkę do…', en: 'Add arrow to…' },
  markDone: { pl: 'Oznacz jako gotowe', en: 'Mark as done' },
  unmarkDone: { pl: 'Cofnij „gotowe”', en: 'Undo “done”' },
  deleteTask: { pl: 'Usuń zadanie', en: 'Delete task' },
  deleteTaskHint: { pl: 'Składniki zostają – usuwane jest tylko zadanie i przypisania.', en: 'Components stay – only the task and its assignments go.' },
  name: { pl: 'Nazwa', en: 'Name' },
  description: { pl: 'Opis', en: 'Description' },
  kind: { pl: 'Rodzaj zadania', en: 'Task kind' },
  rename: { pl: 'Zmień nazwę przepływu', en: 'Rename workflow' },
  remove: { pl: 'Usuń przepływ', en: 'Remove workflow' },
  removeHint: { pl: 'Składniki zostają – usuwany jest tylko przepływ i przypisania.', en: 'Components stay – only the workflow and its assignments go.' },
  exportYaml: { pl: 'Eksportuj YAML', en: 'Export YAML' },
  exportJson: { pl: 'Eksportuj JSON', en: 'Export JSON' },
  import: { pl: 'Importuj z pliku…', en: 'Import from file…' },
  imported: { pl: 'Zaimportowano przepływ', en: 'Workflow imported' },
  collapse: { pl: 'Zwiń przepływ', en: 'Collapse workflow' },
  expand: { pl: 'Pokaż przepływ pracy', en: 'Show workflow' },
  next: { pl: 'Następny krok', en: 'Next step' },
  nextCreate: { pl: 'utwórz „{type}” w zadaniu „{task}”', en: 'create “{type}” in task “{task}”' },
  nextCreateAny: { pl: 'dodaj składnik do zadania „{task}”', en: 'add a component to task “{task}”' },
  nextAssign: { pl: 'przypisz „{c}” do zadania „{task}”', en: 'assign “{c}” to task “{task}”' },
  assignNow: { pl: 'Przypisz', en: 'Assign' },
  matchHint: { pl: 'Pasuje: {list} – przypisz', en: 'Fits: {list} – assign' },
  matchAssign: { pl: 'Przypisz „{c}” do zadania „{task}”', en: 'Assign “{c}” to task “{task}”' },
  nextFix: { pl: 'rozwiąż problemy w „{c}” (zadanie „{task}”)', en: 'resolve problems in “{c}” (task “{task}”)' },
  nextUpdate: { pl: 'zaktualizuj „{c}” (zadanie „{task}”)', en: 'update “{c}” (task “{task}”)' },
  nextFinish: { pl: 'zadanie „{task}” jest aktualne – oznacz jako gotowe', en: 'task “{task}” is up to date – mark it done' },
  complete: { pl: 'Wszystkie zadania gotowe.', en: 'All tasks done.' },
  emptyFlow: { pl: 'Ten przepływ nie ma jeszcze zadań. Dodaj pierwsze zadanie.', en: 'This workflow has no tasks yet. Add the first task.' },
  open: { pl: 'Otwórz', en: 'Open' },
  filterHint: { pl: 'Lista pokazuje składniki zadania „{task}”.', en: 'The list shows components of task “{task}”.' },
  clear: { pl: 'Pokaż wszystkie', en: 'Show all' },
  dropHere: { pl: 'Upuść tutaj, aby przypisać', en: 'Drop here to assign' },
  created: { pl: 'Utworzono „{name}”', en: 'Created “{name}”' },
  wiredWith: { pl: 'połączono z: {list}', en: 'connected to: {list}' },
  undo: { pl: 'Cofnij', en: 'Undo' },
  close: { pl: 'Zamknij', en: 'Close' },
  cancel: { pl: 'Anuluj', en: 'Cancel' },
  save: { pl: 'Zapisz', en: 'Save' },
  more: { pl: 'Więcej działań przepływu', en: 'More workflow actions' },
  moveUp: { pl: 'Przesuń wyżej', en: 'Move up' },
  moveDown: { pl: 'Przesuń niżej', en: 'Move down' },
  components: { pl: '{n} skł.', en: '{n} comp.' },
  newWorkspace: { pl: 'Nowy obszar roboczy', en: 'New workspace' },
  wsName: { pl: 'Nazwa obszaru', en: 'Workspace name' },
  createWs: { pl: 'Utwórz obszar', en: 'Create workspace' },
  preview: { pl: 'Podgląd przepływu', en: 'Workflow preview' },
  taskCount: { pl: '{n} zadań', en: '{n} tasks' },
  onCanvas: { pl: 'Zadania na kanwie', en: 'Tasks on the canvas' },
  soon: { pl: 'Wkrótce', en: 'Coming soon' },
  soonSuffix: { pl: '(wkrótce)', en: '(coming soon)' },
  soonTip: { pl: 'Ten typ składnika jest w przygotowaniu – na razie można tylko zobaczyć jego zapowiedź.', en: 'This component type is in preparation – for now only a preview is available.' },
  soonTask: { pl: 'Składniki tego zadania są w przygotowaniu.', en: 'The components for this task are in preparation.' },
} as const;
export type CopyKey = keyof typeof COPY;
export const tr = (locale: Locale, k: CopyKey, vars?: Record<string, string | number>) =>
  COPY[k][locale].replace(/\{(\w+)\}/g, (_, v) => String(vars?.[v] ?? ''));

export interface WorkflowActions {
  wf: WorkflowSettings;
  statuses: Record<string, Record<string, TaskStatus>>;
  edit(label: string, fn: (wf: WorkflowSettings) => WorkflowSettings): boolean;
  createForTask(flowId: string, taskId: string, type: string, name?: string): FlowPlan & { id: ComponentId } | undefined;
  applyFlow(def: WorkflowDefinition, opts: Omit<ApplyFlowInput, 'locale'>): FlowPlan | undefined;
  saveAsFlow(name: string, only?: ComponentId[]): FlowPlan | undefined;
  next(inst: WorkflowInstance): ReturnType<typeof nextStep>;
}

/** Non-React action helpers (also used by the new-workspace flow before the page mounts). */
export function workflowRunner(runtime: ProjectRuntime, registry: TypeRegistry, locale: Locale) {
  const cur = () => { const s = runtime.getSnapshot().current; if (!s) throw new Error('Brak otwartego obszaru roboczego'); return s; };
  return {
    edit(label: string, fn: (wf: WorkflowSettings) => WorkflowSettings) {
      const cmd = planEdit(cur(), fn);
      runtime.dispatch({ ...cmd, label } as never);
    },
    createForTask(flowId: string, taskId: string, type: string, name?: string) {
      const plan = planCreateForTask(cur(), registry, { flowId, taskId, type, name, locale });
      runtime.transact(plan.label, plan.commands as never);
      return plan;
    },
    applyFlow(def: WorkflowDefinition, opts: Omit<ApplyFlowInput, 'locale'>) {
      const plan = planApplyFlow(cur(), registry, def, { ...opts, locale });
      runtime.transact(plan.label, plan.commands as never);
      return plan;
    },
    saveAsFlow(name: string, only?: ComponentId[]) {
      const plan = planSaveAsFlow(cur(), registry, { name, locale, only });
      runtime.transact(plan.label, plan.commands as never);
      return plan;
    },
  };
}

/**
 * Create a workspace and (optionally) apply a workflow to it – the "Nowy obszar roboczy → wybierz przepływ pracy" path.
 * `flow` null = no workflow (the default). Returns the workspace id.
 */
export async function createWorkspaceWithFlow(runtime: ProjectRuntime, registry: TypeRegistry, input: { name: string; kind?: 'house' | 'library' | 'sandbox'; flow: WorkflowDefinition | null; starters?: boolean; locale: Locale }): Promise<{ ws: string; plan?: FlowPlan }> {
  const ws = await runtime.createWorkspace({ name: input.name, kind: input.kind });
  if (runtime.getSnapshot().current?.workspace.id !== ws) await runtime.openWorkspace(ws);
  if (!input.flow) return { ws };
  const plan = workflowRunner(runtime, registry, input.locale).applyFlow(input.flow, { starters: input.starters });
  return { ws, plan };
}

export function useWorkflows(): WorkflowActions {
  const { snap, runtime, registry, locale } = useShell();
  const toast = useToast();
  const wf = useMemo(() => readWorkflows(snap.current?.workspace), [snap.current?.workspace]);
  const isPlanned = (type: string) => registry.get(type)?.manifest.maturity === 'planned';
  const statuses = useMemo(() => {
    const out: Record<string, Record<string, TaskStatus>> = {};
    if (snap.current) for (const f of wf.flows) out[f.id] = computeTaskStatuses(f, snap.current, snap.statuses, isPlanned);
    return out;
  }, [wf, snap.current, snap.statuses]);
  const run = useMemo(() => workflowRunner(runtime, registry, locale), [runtime, registry, locale]);
  const guard = <R,>(fn: () => R): R | undefined => {
    try { return fn(); } catch (e) { toast({ text: (e as Error).message, tone: 'danger' }); return undefined; }
  };
  return {
    wf, statuses,
    edit: (label, fn) => guard(() => { run.edit(label, fn); return true; }) ?? false,
    createForTask: (flowId, taskId, type, name) => guard(() => {
      const plan = run.createForTask(flowId, taskId, type, name);
      const cur = runtime.getSnapshot().current;
      const nm = (id: string) => cur?.components[id]?.component.name ?? id;
      const wired = [...new Set(plan.wired.map(w => (w.to === plan.id ? w.from : w.to)))].map(nm);
      toast({ text: `${tr(locale, 'created', { name: nm(plan.id) })}${wired.length ? ` – ${tr(locale, 'wiredWith', { list: wired.join(', ') })}` : ''}.`, tone: 'success', action: { label: tr(locale, 'undo'), onClick: bindUndo(runtime, makeT(locale === 'pl' ? 'pl' : 'en')) } });
      return plan;
    }),
    applyFlow: (def, opts) => guard(() => run.applyFlow(def, opts)),
    saveAsFlow: (name, only) => guard(() => run.saveAsFlow(name, only)),
    next: inst => nextStep(inst, statuses[inst.id] ?? {}, snap.statuses, snap.current ?? undefined),
  };
}

/** Components of a task (for list filtering): ids assigned to `task` in `flow`, deleted ones excluded. */
export function componentsOfTask(wf: WorkflowSettings, flowId: string, taskId: string, comps: LoadedComponent[]): LoadedComponent[] {
  const f = wf.flows.find(x => x.id === flowId);
  return f ? comps.filter(c => f.assignments[c.component.id] === taskId && !c.component.lifecycle.deleted) : [];
}

/** Drag payload for assigning a component by drag and drop (the components list rows can set it). */
export const DRAG_MIME = 'application/x-myhouse-component';
export function setComponentDrag(e: React.DragEvent, id: ComponentId) {
  e.dataTransfer.setData(DRAG_MIME, id);
  e.dataTransfer.setData('text/plain', `myhouse-component:${id}`);
  e.dataTransfer.effectAllowed = 'link';
}
export function readComponentDrag(e: React.DragEvent): ComponentId | undefined {
  const id = e.dataTransfer.getData(DRAG_MIME);
  if (id) return id;
  const t = e.dataTransfer.getData('text/plain');
  return t.startsWith('myhouse-component:') ? t.slice('myhouse-component:'.length) : undefined;
}
