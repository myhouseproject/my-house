// #864: a workspace's History lists that workspace's saves only, although one store holds every workspace and
// component ids repeat across workspaces (synthetic data).
import { describe, expect, it } from 'vitest';
import { createRuntime } from './runtime';
import { fakeRegistry } from './fakes';
import { MemoryStore } from '../store/versioned';
import { MemoryBlobStore } from '../store/browser';
import { MemoryDraftStore } from '../commands/drafts';
import { createEngine } from '../engine/engine';

async function twoWorkspaces() {
  const store = new MemoryStore();
  const rt = createRuntime({ store, blobs: new MemoryBlobStore(), registry: fakeRegistry(), engine: createEngine({ purityCheck: false }), drafts: new MemoryDraftStore() });
  await rt.ready;
  const mk = async (name: string, saves: string[]) => {
    const ws = await rt.createWorkspace({ name });
    await rt.openWorkspace(ws);
    const c = rt.createComponent({ type: 'test.source', name: 'Plan' });   // the same id in both workspaces
    for (const s of saves) { rt.dispatch({ type: 'source.addNote', target: `${ws}/${c}`, payload: { text: s } }); await rt.idle(); await rt.save(s); }
    return { ws, c };
  };
  const a = await mk('Kitchen test', ['Kitchen run A']);
  const b = await mk('Other test', ['Room R01 Bedroom', "Template 'Bathroom fit-out'"]);
  return { rt, store, a, b };
}

describe('History is scoped to the workspace (#864)', () => {
  it('shows only the open workspace\'s saves, in the change list and in the saved versions', async () => {
    const { rt, a, b } = await twoWorkspaces();
    expect(a.c).toBe(b.c);
    await rt.openWorkspace(a.ws);
    const titles = (await rt.historyOf()).map(h => h.meta.title);
    expect(titles).toContain('Kitchen run A');
    expect(titles).not.toContain('Room R01 Bedroom');
    expect(titles).not.toContain("Template 'Bathroom fit-out'");
    const versions = (await rt.history(50)).map(h => h.message.split('\n')[0]);
    expect(versions).toContain('Kitchen run A');
    expect(versions).not.toContain('Room R01 Bedroom');
    await rt.openWorkspace(b.ws);
    expect((await rt.historyOf()).map(h => h.meta.title)).toEqual(expect.arrayContaining(['Room R01 Bedroom', "Template 'Bathroom fit-out'"]));
    expect((await rt.historyOf()).map(h => h.meta.title)).not.toContain('Kitchen run A');
  });
  it('places saves made before the workspace trailer by the files they wrote', async () => {
    const { rt, store, a, b } = await twoWorkspaces();
    // an older save of workspace B: component trailer only, files under B
    const head = await store.head('main');
    await store.commit('main', head, { [`workspaces/${b.ws}/components/${b.c}/note.txt`]: new TextEncoder().encode('x') }, `Old save in B\n\nMyhouse-Components: ${b.c}`);
    await rt.openWorkspace(a.ws);
    expect((await rt.historyOf()).map(h => h.meta.title)).not.toContain('Old save in B');
    await rt.openWorkspace(b.ws);
    expect((await rt.historyOf()).map(h => h.meta.title)).toContain('Old save in B');
  });
});
