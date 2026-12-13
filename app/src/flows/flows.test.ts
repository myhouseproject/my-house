import { describe, expect, it } from 'vitest';
import { createBuiltinRegistry } from '../sdk/catalog';
import { applyChangeset } from '../commands/bus';
import type { ComponentStatus, ProjectState } from '../core/model';
import {
  TASK_KINDS, WORKFLOWS, findCycle, flowForTemplate, parseWorkflow, topoOrder, validateWorkflow, workflowById,
  taskColumns, type WorkflowDefinition,
} from './index';
import { readWorkflows, workflowOps, withWorkflows, type WorkflowSettings } from './settings';
import { computeTaskStatuses, flowProgress, nextStep } from './status';
import { deriveFlowFromWorkspace, planApplyFlow, planCreateForTask, planEdit, planSaveAsFlow } from './plan';
import { exportWorkflow, importWorkflow } from './io';
import { buildGraph, wouldCycleIn } from '../engine/graph';
import { TEMPLATES } from '../shell/templates';

const registry = createBuiltinRegistry();
const empty = (id = 'demo'): ProjectState => ({ workspace: { schema: 'myhouse.workspace/1', id, name: 'Demo', kind: 'house', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders: [], settings: {}, roles: [] }, components: {} });
let n = 0;
function run(st: ProjectState, plan: { label: string; commands: { type: string; target: string; payload: unknown }[] }): ProjectState {
  const at = `2026-01-01T00:00:${String(n++ % 60).padStart(2, '0')}Z`;
  const cs = { id: `cs${n}`, label: plan.label, author: 'owner', at, commands: plan.commands.map((c, i) => ({ ...c, id: `c${n}-${i}`, author: 'owner', at })) };
  return applyChangeset(st, cs as never, { registry }).state;
}

describe('predefined workflow library', () => {
  it('has the flows the owner asked for', () => {
    const ids = WORKFLOWS.map(w => w.id);
    for (const id of ['rzut-2d', 'model-3d', 'rzut-2d-3d', 'projekt-wnetrz', 'projekt-lazienki', 'projekt-kuchni', 'wykonczenia', 'ogrod', 'elektryka', 'wod-kan', 'ogrzewanie', 'pelny-projekt', 'inwentaryzacja', 'remont', 'pozwolenie', 'kosztorys', 'wizualizacje', 'pusty']) expect(ids).toContain(id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it.each(WORKFLOWS.map(w => [w.id, w] as const))('%s is valid: schema, acyclic, every recommended/suggested type is registered', (_id, w) => {
    expect(validateWorkflow(w)).toEqual([]);
    expect(parseWorkflow(JSON.parse(JSON.stringify(w)))).toEqual(w);
    expect(findCycle(w.tasks.map(t => t.id), w.edges)).toBeNull();
    for (const t of w.tasks) {
      expect(TASK_KINDS.map(k => k.id)).toContain(t.kind);
      if (t.kind !== 'ogólne') expect(t.recommendedTypes.length, `${w.id}/${t.id}`).toBeGreaterThan(0);
      for (const ty of t.recommendedTypes) expect(registry.get(ty), `${w.id}/${t.id}: ${ty}`).toBeDefined();
      for (const s of t.suggestedConnections) { expect(registry.get(s.from), s.from).toBeDefined(); expect(registry.get(s.to), s.to).toBeDefined(); }
      expect(t.name.pl && t.name.en && t.description.pl && t.description.en).toBeTruthy();
    }
    if (w.id !== 'pusty') expect(w.tasks.length).toBeGreaterThanOrEqual(4);
    // every task reachable in the lane layout and order covers all tasks once
    expect(new Set(topoOrder(w)).size).toBe(w.tasks.length);
    expect(Object.keys(taskColumns(w))).toHaveLength(w.tasks.length);
  });
  it('every suggested connection can actually be wired by the manifests (contract-compatible)', async () => {
    const { contractsCompatible } = await import('../shell/canvas/graph');
    for (const w of WORKFLOWS) for (const t of w.tasks) for (const s of t.suggestedConnections) {
      const fm = registry.get(s.from)!.manifest, tm = registry.get(s.to)!.manifest;
      const ok = tm.ports.inputs.some(i => fm.ports.outputs.some(o => contractsCompatible(o.contract, i.contract)));
      expect(ok, `${s.from} → ${s.to}`).toBe(true);
    }
  });
  it('kind defaults point at registered types', () => {
    for (const k of TASK_KINDS) for (const ty of k.recommendedTypes) expect(registry.get(ty), ty).toBeDefined();
  });
  it('rejects invalid definitions with readable messages', () => {
    const bad = { id: 'x', name: 'X', tasks: [{ id: 'a', name: 'A', kind: 'zmierz' }, { id: 'b', name: 'B', kind: 'zmierz' }], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }] };
    expect(() => parseWorkflow(bad)).toThrow(/cycle/);
    expect(() => parseWorkflow({ id: 'Bad Id', name: 'X', tasks: [] })).toThrow(/id/);
    expect(() => parseWorkflow({ id: 'x', name: 'X', tasks: [{ id: 'a', name: 'A' }], edges: [{ from: 'a', to: 'zz' }] })).toThrow(/unknown task/);
    // unknown kind falls back to a general task instead of failing an import
    expect(parseWorkflow({ id: 'x', name: 'X', tasks: [{ id: 'a', name: 'A', kind: 'teleport' }] }).tasks[0].kind).toBe('ogólne');
  });
});

describe('YAML / JSON import-export', () => {
  it.each(WORKFLOWS.map(w => [w.id, w] as const))('%s round-trips through YAML and JSON', (_id, w) => {
    expect(importWorkflow(exportWorkflow(w, 'yaml'))).toEqual(w);
    expect(importWorkflow(exportWorkflow(w, 'json'))).toEqual(w);
  });
  it('accepts short hand-written YAML (plain-string names) and rejects foreign files', () => {
    const def = importWorkflow('id: moj\nname: Mój przepływ\ntasks:\n  - id: pomiar\n    name: Pomiar\n    kind: zmierz\n    recommendedTypes: [myhouse.survey]\n  - id: rzut\n    name: Rzut\n    kind: zaprojektuj\nedges:\n  - { from: pomiar, to: rzut }\n');
    expect(def.name).toEqual({ pl: 'Mój przepływ', en: 'Mój przepływ' });
    expect(def.tasks.map(t => t.id)).toEqual(['pomiar', 'rzut']);
    expect(() => importWorkflow('schema: other/1\nid: x\nname: X\ntasks: []')).toThrow(/wersja/);
    expect(() => importWorkflow('{ nope')).toThrow(/YAML/);
  });
});

describe('workflow settings operations', () => {
  const wnetrza = workflowById('projekt-wnetrz')!;
  it('add / append / replace / remove keep ids unique and active flow sane', () => {
    let wf: WorkflowSettings = { flows: [] };
    const a = workflowOps.add(wf, wnetrza); wf = a.wf;
    const b = workflowOps.add(wf, wnetrza); wf = b.wf;
    expect([a.id, b.id]).toEqual(['projekt-wnetrz', 'projekt-wnetrz-2']);
    expect(wf.active).toBe('projekt-wnetrz-2');
    const ap = workflowOps.add(wf, workflowById('elektryka')!, { mode: 'append', into: a.id });
    const merged = ap.wf.flows.find(f => f.id === a.id)!.def;
    expect(merged.tasks.length).toBe(wnetrza.tasks.length + workflowById('elektryka')!.tasks.length);
    expect(validateWorkflow(merged)).toEqual([]);
    const rp = workflowOps.add(ap.wf, workflowById('rzut-2d')!, { mode: 'replace', into: a.id });
    expect(rp.wf.flows.find(f => f.id === a.id)!.def.tasks.map(t => t.id)).toEqual(workflowById('rzut-2d')!.tasks.map(t => t.id));
    const rm = workflowOps.remove(rp.wf, a.id);
    expect(rm.flows.map(f => f.id)).toEqual(['projekt-wnetrz-2']);
    expect(workflowOps.remove(rm, 'projekt-wnetrz-2')).toEqual({ flows: [] });
  });
  it('custom editing: add, rename, connect (no loops), remove task drops arrows and assignments', () => {
    let wf = workflowOps.add({ flows: [] }, workflowById('pusty')!).wf;
    const id = wf.active!;
    const t1 = workflowOps.addTask(wf, id, 'zmierz'); wf = t1.wf;
    const t2 = workflowOps.addTask(wf, id, 'zaprojektuj', 'Rzut parteru'); wf = t2.wf;
    const t3 = workflowOps.addTask(wf, id, 'zmierz'); wf = t3.wf;
    expect(wf.flows[0].def.tasks.map(t => t.name.pl)).toEqual(['Zmierz', 'Rzut parteru', 'Zmierz 2']);
    wf = workflowOps.connect(wf, id, t1.taskId, t2.taskId);
    expect(() => workflowOps.connect(wf, id, t2.taskId, t1.taskId)).toThrow(/pętlę/);
    expect(() => workflowOps.updateTask(wf, id, t3.taskId, { name: { pl: 'Rzut parteru', en: 'x' } })).toThrow(/już istnieje/);
    wf = workflowOps.updateTask(wf, id, t3.taskId, { name: { pl: 'Zdjęcia', en: 'Photos' }, recommendedTypes: ['myhouse.photos'] });
    expect(wf.flows[0].def.tasks[2].suggestedConnections.every(s => s.to === 'myhouse.photos')).toBe(true);
    wf = workflowOps.assign(wf, id, ['a', 'b'], t1.taskId);
    wf = workflowOps.setDone(wf, id, t1.taskId, true);
    wf = workflowOps.removeTask(wf, id, t1.taskId);
    expect(wf.flows[0].def.edges).toEqual([]);
    expect(wf.flows[0].assignments).toEqual({});
    expect(wf.flows[0].done).toEqual([]);
  });
  it('stores in workspace settings without touching other settings and reads back robustly', () => {
    const ws = { settings: { impactThresholdPLN: 300, workflows: { flows: [{ id: 'junk' }, 'x'] } } } as never;
    expect(readWorkflows(ws)).toEqual({ flows: [] });
    const wf = workflowOps.add({ flows: [] }, wnetrza).wf;
    const settings = withWorkflows({ settings: { impactThresholdPLN: 300 } }, wf);
    expect(settings.impactThresholdPLN).toBe(300);
    expect(readWorkflows({ settings })).toEqual(wf);
    expect(withWorkflows({ settings }, { flows: [] })).toEqual({ impactThresholdPLN: 300 });
  });
});

describe('planners (one changeset each)', () => {
  it('a workspace can have no flow at all – nothing is created implicitly', () => {
    expect(readWorkflows(empty().workspace).flows).toEqual([]);
  });

  it('"Projekt wnętrz": create components from tasks – assigned and auto-wired', () => {
    let st = empty();
    const apply = planApplyFlow(st, registry, workflowById('projekt-wnetrz')!, { locale: 'pl' });
    expect(apply.commands).toHaveLength(1);
    st = run(st, apply);
    const flow = apply.flowId;
    const mk = (taskId: string, type: string) => { const p = planCreateForTask(st, registry, { flowId: flow, taskId, type, locale: 'pl' }); st = run(st, p); return p; };
    const plan = mk('uklad', 'myhouse.floorplan');
    expect(plan.wired).toEqual([]);
    const model = mk('uklad', 'myhouse.model');
    expect(model.wired).toEqual([{ from: plan.id, to: model.id, port: 'levels' }]);
    const clad = mk('wykonczenia', 'myhouse.cladding');
    // two-way pairing: model.surfaces → cladding and cladding.layout → model.finishes (UX batch 3, 3c)
    expect(clad.wired.map(w => `${w.from}→${w.to}.${w.port}`)).toEqual([`${model.id}→${clad.id}.surfaces`, `${clad.id}→${model.id}.finishes`]);
    const room = mk('dokumentacja', 'myhouse.room');
    expect(room.wired.map(w => `${w.from}.${w.port}`)).toEqual([`${plan.id}.rooms`, `${plan.id}.level`, `${model.id}.surfaces`, `${clad.id}.finishes`]);
    const wf = readWorkflows(st.workspace);
    expect(wf.flows[0].assignments).toEqual({ [plan.id]: 'uklad', [model.id]: 'uklad', [clad.id]: 'wykonczenia', [room.id]: 'dokumentacja' });
    expect(st.components[room.id].component.connectors).toHaveLength(4);
    // a source created later wires DOWNSTREAM into an existing flow component with a free input (library → cladding)
    const lib = mk('wykonczenia', 'myhouse.library');
    expect(lib.wired.some(w => w.from === lib.id && w.to === clad.id)).toBe(true);
    // names never clash
    const plan2 = mk('uklad', 'myhouse.floorplan');
    expect(st.components[plan2.id].component.name).toBe('Rzut kondygnacji 2');
  });

  it('plumbing: the plan feeds every compatible input (rooms AND level); documentation never feeds it', () => {
    let st = empty();
    st = run(st, planApplyFlow(st, registry, workflowById('wod-kan')!, { locale: 'pl' }));
    const flow = readWorkflows(st.workspace).active!;
    const mk = (taskId: string, type: string) => { const p = planCreateForTask(st, registry, { flowId: flow, taskId, type, locale: 'pl' }); st = run(st, p); return p; };
    const plan = mk('podklad', 'myhouse.floorplan');
    mk('dokumentacja', 'myhouse.sheet');
    const pl = mk('punkty', 'myhouse.plumbing');
    const into = pl.wired.filter(w => w.to === pl.id);
    expect(into.filter(w => w.from === plan.id).map(w => w.port).sort()).toEqual(['level', 'rooms']);
    expect(into.every(w => st.components[w.from].component.type.id !== 'myhouse.sheet')).toBe(true);
  });

  it('wires the model ⇄ Wykończenia pair (port graph stays acyclic) and can be told not to wire at all', () => {
    let st = empty();
    st = run(st, planApplyFlow(st, registry, workflowById('projekt-wnetrz')!, { locale: 'en' }));
    const flow = readWorkflows(st.workspace).active!;
    const p1 = planCreateForTask(st, registry, { flowId: flow, taskId: 'uklad', type: 'myhouse.model', locale: 'en', wire: false });
    expect(p1.wired).toEqual([]);
    st = run(st, p1);
    const p2 = planCreateForTask(st, registry, { flowId: flow, taskId: 'wykonczenia', type: 'myhouse.cladding', locale: 'en' });
    st = run(st, p2);
    // model.surfaces does not read model.finishes, so cladding.layout → model.finishes closes no loop in the engine
    expect(p2.wired.map(w => `${w.from}→${w.to}.${w.port}`)).toEqual([`${p1.id}→${p2.id}.surfaces`, `${p2.id}→${p1.id}.finishes`]);
    expect(buildGraph(st, registry).cyclic.size).toBe(0);
    // a real loop is still a loop: cladding.layout → model.levels would feed the surfaces the layout is made from
    expect(wouldCycleIn(buildGraph(st, registry), st, registry, { component: p2.id, port: 'layout' }, { component: p1.id, port: 'levels' }).ok).toBe(false);
  });

  it.each(TEMPLATES.map(t => [t.id] as const))('R1 template %s lives on as a flow with starters (same components, wired)', (tid) => {
    const def = flowForTemplate(tid)!;
    expect(def).toBeDefined();
    const tpl = TEMPLATES.find(t => t.id === tid)!;
    expect(def.starters!.map(s => s.type)).toEqual(tpl.nodes.map(x => x.type));
    let st = empty();
    const plan = planApplyFlow(st, registry, def, { locale: 'pl', starters: true });
    st = run(st, plan);
    expect(Object.keys(st.components)).toHaveLength(tpl.nodes.length);
    const wf = readWorkflows(st.workspace);
    expect(Object.keys(wf.flows[0].assignments).sort()).toEqual(Object.keys(st.components).sort());
    // every template edge is also wired by the flow
    for (const [a, b] of tpl.edges) {
      const ta = tpl.nodes.find(x => x.key === a)!.type, tb = tpl.nodes.find(x => x.key === b)!.type;
      const ca = Object.values(st.components).find(c => c.component.type.id === ta)!, cb = Object.values(st.components).find(c => c.component.type.id === tb)!;
      expect(cb.component.connectors.some(k => k.source.component === ca.component.id), `${a}→${b}`).toBe(true);
    }
  });

  it('planEdit wraps any op as one undoable command', () => {
    let st = empty();
    st = run(st, planApplyFlow(st, registry, workflowById('rzut-2d')!, { locale: 'pl' }));
    const id = readWorkflows(st.workspace).active!;
    st = run(st, { label: 'rename', commands: [planEdit(st, wf => workflowOps.rename(wf, id, 'Parter'))] });
    expect(readWorkflows(st.workspace).flows[0].def.name.pl).toBe('Parter');
  });

  it('"Zapisz jako przepływ" derives tasks and arrows from the user\'s own lineage and reuses it as a template', () => {
    let st = empty();
    st = run(st, planApplyFlow(st, registry, flowForTemplate('existing-pdf')!, { locale: 'pl', starters: true }));
    st = { ...st, workspace: { ...st.workspace, settings: {} } };      // forget the flow: only the user's arrangement
    const d = deriveFlowFromWorkspace(st, registry, { name: 'Mój układ', locale: 'pl' });
    expect(validateWorkflow(d.def)).toEqual([]);
    expect(d.def.tasks.map(t => t.kind)).toEqual(['pozyskaj', 'zaprojektuj', 'udokumentuj']);
    expect(d.def.edges).toEqual([{ from: 'pozyskaj-dane', to: 'zaprojektuj' }, { from: 'zaprojektuj', to: 'udokumentuj' }]);
    st = run(st, planSaveAsFlow(st, registry, { name: 'Mój układ', locale: 'pl' }));
    const saved = readWorkflows(st.workspace).flows[0];
    expect(Object.keys(saved.assignments)).toHaveLength(5);
    // reuse in another workspace: the starters recreate the same wired arrangement
    let other = empty('inny');
    other = run(other, planApplyFlow(other, registry, importWorkflow(exportWorkflow(saved.def)), { locale: 'pl', starters: true }));
    expect(Object.values(other.components).map(c => c.component.type.id).sort()).toEqual(Object.values(st.components).map(c => c.component.type.id).sort());
    expect(Object.values(other.components).reduce((s, c) => s + c.component.connectors.length, 0)).toBeGreaterThanOrEqual(4);
  });
});

describe('task status and next step', () => {
  const def: WorkflowDefinition = workflowById('rzut-2d')!;
  const st = empty();
  const comp = (id: string, type: string) => ({ component: { schema: 'myhouse.component/1', id, workspace: 'demo', type: { id: type, version: '1' }, name: id, parts: [], settings: {}, connectors: [], lifecycle: { created: { at: 'a', by: 'o' }, modified: { at: 'a', by: 'o' } } }, parts: {} });
  Object.assign(st.components, { s: comp('s', 'myhouse.survey'), p: comp('p', 'myhouse.floorplan'), x: comp('x', 'myhouse.schedule') });
  const status = (c: string, freshness: ComponentStatus['freshness'], problems = 0): ComponentStatus => ({ component: c, freshness, ports: [], problems });
  it('computes empty / progress / problems / fresh / done and the next step', () => {
    const inst = { id: 'f', def, assignments: { s: 'pomiar', p: 'rzut', x: 'dokumentacja' }, done: ['pomiar'] };
    let sts: Record<string, ComponentStatus> = { s: status('s', 'fresh'), p: status('p', 'stale'), x: status('x', 'error') };
    let r = computeTaskStatuses(inst, st, sts);
    expect(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.state]))).toEqual({ zrodla: 'empty', pomiar: 'done', rzut: 'progress', dokumentacja: 'problems' });
    expect(r.zrodla.missingTypes).toEqual(['myhouse.documents', 'myhouse.underlay']);
    expect(nextStep(inst, r, sts)).toEqual({ kind: 'fix', task: 'dokumentacja', component: 'x' });
    sts = { ...sts, x: status('x', 'fresh') };
    r = computeTaskStatuses(inst, st, sts);
    expect(nextStep(inst, r, sts)).toEqual({ kind: 'create', task: 'zrodla', type: 'myhouse.documents' });
    // problems counted from problem count too; deleted components are ignored
    sts = { ...sts, p: status('p', 'fresh', 2) };
    expect(computeTaskStatuses(inst, st, sts).rzut.state).toBe('problems');
    const st2 = { components: { ...st.components, p: { ...st.components.p, component: { ...st.components.p.component, lifecycle: { ...st.components.p.component.lifecycle, deleted: { at: 'b', by: 'o' } } } } } };
    expect(computeTaskStatuses(inst, st2, sts).rzut.state).toBe('empty');
  });
  it('a done task drops back when a component goes stale; all done → complete', () => {
    const inst = { id: 'f', def: { ...def, tasks: def.tasks.slice(1, 2), edges: [] }, assignments: { s: 'pomiar' }, done: ['pomiar'] };
    expect(computeTaskStatuses(inst, st, { s: status('s', 'stale') }).pomiar.state).toBe('progress');
    const ok = computeTaskStatuses(inst, st, { s: status('s', 'fresh') });
    expect(nextStep(inst, ok, {})).toEqual({ kind: 'complete' });
  });
});

describe('check ids', () => {
  it('every check used by the library has a readable label', async () => {
    const { CHECK_LABELS } = await import('./model');
    for (const w of WORKFLOWS) for (const t of w.tasks) for (const c of t.checks ?? []) expect(CHECK_LABELS[c], c).toBeDefined();
  });
});

describe('planned ("wkrótce") types in workflow tasks', () => {
  const isPlanned = (ty: string) => registry.get(ty)?.manifest.maturity === 'planned';
  it('a task whose recommended types are all planned is "soon", skipped by nextStep and by the progress total', () => {
    const def = workflowById('pelny-projekt')!;
    const inst = { id: 'f', def, assignments: {}, done: [] };
    const r = computeTaskStatuses(inst, { components: {} }, {}, isPlanned);
    expect(r.teren.soon).toBe(false);           // Ogród – a Land item since the Land split (2026-12-10)
    expect(r.warianty.soon).toBe(true);         // Warianty i decyzje
    expect(r.wycena.soon).toBe(false);          // costs and schedule ready
    expect(r.wycena.plannedTypes).toEqual([]);
    expect(r.rzut.soon).toBe(false);
    // only the soon tasks left empty → nextStep never suggests them
    const allButSoon = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.soon ? v : { ...v, state: 'done' as const }]));
    expect(nextStep(inst, allButSoon, {})).toEqual({ kind: 'complete' });
    expect(flowProgress(allButSoon).total).toBe(Object.values(r).filter(v => !v.soon).length);
    // the costs task suggests its first READY type (the Cost estimate since it has an editor)
    const onlyCosts = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, k === 'wycena' ? v : v.soon ? v : { ...v, state: 'done' as const }]));
    expect(nextStep(inst, onlyCosts, {})).toEqual({ kind: 'create', task: 'wycena', type: 'myhouse.costs' });
  });
});
