import { describe, expect, it } from 'vitest';
import { createBuiltinRegistry } from '../sdk/catalog';
import { applyChangeset } from '../commands/bus';
import type { ProjectState } from '../core/model';
import { WORKFLOWS } from './library';
import { readWorkflows } from './settings';
import { computeTaskStatuses, nextStep } from './status';
import { planApplyFlow } from './plan';
import { amendCreateCommands, autoAssignTask, consumerCandidates, planAutoAssign, planCreateConsumer, unassignedMatches } from './assign';

const registry = createBuiltinRegistry();
const empty = (): ProjectState => ({ workspace: { schema: 'myhouse.workspace/1', id: 'demo', name: 'Demo', kind: 'house', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders: [], settings: {}, roles: [] }, components: {} });
let n = 0;
function run(st: ProjectState, commands: { type: string; target: string; payload: unknown }[]): ProjectState {
  const at = `2026-01-01T00:00:${String(n++ % 60).padStart(2, '0')}Z`;
  const cs = { id: `cs${n}`, label: 'x', author: 'owner', at, commands: commands.map((c, i) => ({ ...c, id: `c${n}-${i}`, author: 'owner', at })) };
  return applyChangeset(st, cs as never, { registry }).state;
}
const full = WORKFLOWS.find(w => w.id === 'pelny-projekt')!;
const withFlow = () => run(empty(), planApplyFlow(empty(), registry, full, { locale: 'pl' }).commands);
const create = (id: string, type: string, name = id) => ({ type: 'core.createComponent', target: 'demo/', payload: { id, type, name } });
const flowOf = (st: ProjectState) => readWorkflows(st.workspace).flows[0];

describe('auto-assign of components created outside the workflow', () => {
  it('one task recommends the type and is empty → assigned in the same batch', () => {
    const st = withFlow();
    const cmds = [create('rzut', 'myhouse.floorplan', 'Rzut kondygnacji')];
    const r = amendCreateCommands(st, cmds)!;
    expect(r.assigned).toEqual([{ component: 'rzut', flow: flowOf(st).id, task: 'rzut', taskName: { pl: 'Rzut kondygnacji', en: 'Floor plan' } }]);
    const after = run(st, [...cmds, r.command]);
    expect(flowOf(after).assignments).toEqual({ rzut: 'rzut' });
    const status = computeTaskStatuses(flowOf(after), after, {});
    expect(status.rzut.state).not.toBe('empty');
  });
  it('several tasks recommend the type → no auto-assign, the tasks list it as a fitting unassigned component', () => {
    const st = run(withFlow(), [create('karta', 'myhouse.room', 'Karta pomieszczenia')]);
    const inst = flowOf(st);
    expect(autoAssignTask(inst, st, 'myhouse.room')).toBeUndefined();          // Wnętrza + Dokumentacja
    expect(amendCreateCommands(st, [create('karta-2', 'myhouse.room')])).toBeUndefined();
    expect(unassignedMatches(inst, st, 'wnetrza').map(c => c.component.id)).toEqual(['karta']);
    expect(unassignedMatches(inst, st, 'dokumentacja').map(c => c.component.id)).toEqual(['karta']);
    expect(unassignedMatches(inst, st, 'rzut')).toEqual([]);
  });
  it('the task already has a component → the second one stays unassigned; two in one batch → only the first', () => {
    const st = withFlow();
    const r = planAutoAssign(st, [{ id: 'a', type: 'myhouse.floorplan' }, { id: 'b', type: 'myhouse.floorplan' }])!;
    expect(r.assigned.map(a => a.component)).toEqual(['a']);
    const after = run(st, [create('a', 'myhouse.floorplan'), create('b', 'myhouse.floorplan'), r.command]);
    expect(planAutoAssign(after, [{ id: 'c', type: 'myhouse.floorplan' }])).toBeUndefined();
  });
  it('batches that already edit the workspace (apply flow, create for task) are left alone; no workflow → nothing', () => {
    const st = withFlow();
    expect(amendCreateCommands(st, [create('x', 'myhouse.floorplan'), { type: 'core.updateWorkspace', target: 'demo/', payload: { patch: {} } }])).toBeUndefined();
    expect(amendCreateCommands(empty(), [create('x', 'myhouse.floorplan')])).toBeUndefined();
  });
});

describe('next step counts unassigned matching components', () => {
  it('suggests assigning an existing unassigned component before creating a new one', () => {
    // created before the flow existed → unassigned
    let st = run(empty(), [create('moj-rzut', 'myhouse.floorplan', 'Mój rzut')]);
    st = run(st, planApplyFlow(st, registry, full, { locale: 'pl' }).commands);
    const inst = flowOf(st);
    const status = computeTaskStatuses(inst, st, {});
    expect(nextStep(inst, status, {})).toEqual({ kind: 'create', task: 'zrodla', type: 'myhouse.documents' });   // without state: as before
    expect(nextStep(inst, status, {}, st)).toEqual({ kind: 'assign', task: 'rzut', component: 'moj-rzut' });
    // after assigning, the flow moves on to creating
    st = run(st, [planAutoAssign(st, [{ id: 'moj-rzut', type: 'myhouse.floorplan' }])!.command]);
    const inst2 = flowOf(st);
    expect(nextStep(inst2, computeTaskStatuses(inst2, st, {}), {}, st).kind).toBe('create');
  });
  it('deleted components do not count', () => {
    let st = run(withFlow(), [create('r', 'myhouse.floorplan')]);
    st = run(st, [{ type: 'core.updateWorkspace', target: 'demo/', payload: { patch: { settings: { ...st.workspace.settings, workflows: { ...(st.workspace.settings.workflows as object), flows: (st.workspace.settings.workflows as { flows: { assignments: object }[] }).flows.map(f => ({ ...f, assignments: {} })) } } } } }]);
    st = run(st, [{ type: 'core.deleteComponent', target: 'demo/r', payload: {} }]);
    const inst = flowOf(st);
    expect(nextStep(inst, computeTaskStatuses(inst, st, {}), {}, st).kind).toBe('create');
  });
});

describe('"Użyj w nowym składniku" (create a consumer connected to this component)', () => {
  it('candidates come from the port contracts: a floor plan feeds the model, sections, rooms, schedules …', () => {
    const c = consumerCandidates(registry, 'myhouse.floorplan');
    const types = c.map(x => x.type);
    for (const t of ['myhouse.model', 'myhouse.room', 'myhouse.schedule']) expect(types, t).toContain(t);
    expect(types).not.toContain('myhouse.floorplan');
    expect(types).not.toContain('myhouse.documents');             // no input accepts a floor plan output
    // every candidate really is wireable
    for (const x of c) {
      expect(registry.get(x.type)!.manifest.ports.inputs.some(i => i.name === x.input)).toBe(true);
      expect(registry.get('myhouse.floorplan')!.manifest.ports.outputs.some(o => o.name === x.output)).toBe(true);
    }
    expect(consumerCandidates(registry, 'nope.type')).toEqual([]);
  });
  it('creates the chosen type connected to the source and assigned to the matching task, in one changeset', () => {
    let st = withFlow();
    st = run(st, [create('rzut', 'myhouse.floorplan', 'Rzut kondygnacji'), amendCreateCommands(st, [create('rzut', 'myhouse.floorplan')])!.command]);
    const plan = planCreateConsumer(st, registry, { source: 'rzut', type: 'myhouse.model', locale: 'pl' });
    expect(plan.commands[0]).toMatchObject({ type: 'core.createComponent', payload: { type: 'myhouse.model', name: 'Model budynku' } });
    expect(plan.wired).toEqual([expect.objectContaining({ from: 'rzut', to: plan.id })]);
    // the model is recommended by two tasks (Model budynku, Wizualizacje) → connected but not assigned
    expect(plan.assigned).toEqual([]);
    expect(plan.commands.some(c => c.type === 'core.updateWorkspace')).toBe(false);
    const after = run(st, plan.commands);
    expect(after.components[plan.id].component.connectors.map(k => String(k.source.component))).toEqual(['rzut']);
    // a section from the model: only "Przekroje" recommends it → connected AND assigned in the same changeset
    const sec = planCreateConsumer(after, registry, { source: plan.id, type: 'myhouse.section', locale: 'pl' });
    expect(sec.assigned.map(a => a.task)).toEqual(['przekroje']);
    expect(sec.commands.at(-1)!.type).toBe('core.updateWorkspace');
    const after2 = run(after, sec.commands);
    expect(after2.components[sec.id].component.connectors.map(k => String(k.source.component))).toEqual([plan.id]);
    expect(flowOf(after2).assignments[sec.id]).toBe('przekroje');
    expect(() => planCreateConsumer(after, registry, { source: 'missing', type: 'myhouse.model', locale: 'pl' })).toThrow(/Nie ma/);
  });
});
