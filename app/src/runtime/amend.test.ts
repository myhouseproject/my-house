import { describe, expect, it } from 'vitest';
import { createRuntime } from './runtime';
import { fakeRegistry, FakeEngine } from './fakes';
import { MemoryStore } from '../store/versioned';
import { MemoryBlobStore } from '../store/browser';
import { MemoryDraftStore } from '../commands/drafts';
import { amendCreateCommands, readWorkflows, workflowOps, workflowsCommand, type WorkflowDefinition } from '../flows';

const def: WorkflowDefinition = {
  id: 'test-flow', name: { pl: 'Test', en: 'Test' }, description: { pl: '', en: '' },
  tasks: [
    { id: 'zbierz', name: { pl: 'Zbierz', en: 'Collect' }, kind: 'pozyskaj', description: { pl: '', en: '' }, recommendedTypes: ['test.source'], suggestedConnections: [], deliverables: [] },
    { id: 'policz', name: { pl: 'Policz', en: 'Sum' }, kind: 'wyceń', description: { pl: '', en: '' }, recommendedTypes: ['test.sink'], suggestedConnections: [], deliverables: [] },
    { id: 'sprawdz', name: { pl: 'Sprawdź', en: 'Check' }, kind: 'sprawdź', description: { pl: '', en: '' }, recommendedTypes: ['test.sink'], suggestedConnections: [], deliverables: [] },
  ],
  edges: [{ from: 'zbierz', to: 'policz' }],
};

async function setup() {
  let t = 0;
  const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry: fakeRegistry(), engine: new FakeEngine(), drafts: new MemoryDraftStore(), clock: () => new Date(Date.UTC(2026, 1, 1, 0, 0, t++)).toISOString() });
  await rt.ready;
  await rt.createWorkspace({ name: 'Dom' });
  const ws = rt.getSnapshot().current!.workspace;
  rt.dispatch(workflowsCommand(ws, workflowOps.add(readWorkflows(ws), def).wf) as never);
  rt.amendChangesets((state, cmds) => { const r = amendCreateCommands(state, cmds); return r ? [r.command as never] : undefined; });
  return rt;
}
const assignments = (rt: Awaited<ReturnType<typeof setup>>) => readWorkflows(rt.getSnapshot().current!.workspace).flows[0].assignments;

describe('runtime changeset amenders (workflow auto-assign)', () => {
  it('createComponent: the assignment joins the create changeset; one undo reverts both, redo restores both', async () => {
    const rt = await setup();
    const before = rt.getSnapshot().undo.length;
    const id = rt.createComponent({ type: 'test.source', name: 'Pomiar' });
    const snap = rt.getSnapshot();
    expect(snap.undo.length).toBe(before + 1);
    expect(snap.undo.at(-1)!.commands.map(c => c.type)).toEqual(['core.createComponent', 'core.updateWorkspace']);
    expect(assignments(rt)).toEqual({ [id]: 'zbierz' });
    rt.undo();
    expect(rt.getSnapshot().current!.components[id]).toBeUndefined();
    expect(assignments(rt)).toEqual({});
    rt.redo();
    expect(assignments(rt)).toEqual({ [id]: 'zbierz' });
    await rt.idle();
  });
  it('a type recommended by two tasks is not assigned; plain dispatches stay single commands', async () => {
    const rt = await setup();
    const id = rt.createComponent({ type: 'test.sink', name: 'Suma' });
    expect(rt.getSnapshot().undo.at(-1)!.commands.map(c => c.type)).toEqual(['core.createComponent']);
    expect(assignments(rt)).toEqual({});
    rt.renameComponent(id, 'Suma 2');
    expect(rt.getSnapshot().undo.at(-1)!.commands.map(c => c.type)).toEqual(['core.renameComponent']);
    await rt.idle();
  });
  it('a dispatched create is amended too; a throwing amender never blocks the change; unregister works', async () => {
    const rt = await setup();
    const off = rt.amendChangesets(() => { throw new Error('boom'); });
    rt.dispatch({ type: 'core.createComponent', target: 'dom/', payload: { id: 'a', type: 'test.source', name: 'A' } });
    expect(rt.getSnapshot().undo.at(-1)!.commands.map(c => c.type)).toEqual(['core.createComponent', 'core.updateWorkspace']);
    expect(assignments(rt)).toEqual({ a: 'zbierz' });
    off();
    await rt.idle();
  });
});
