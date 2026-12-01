// Headless end-to-end check of EditorProps.transact (R2): B's documents "Użyj jako…", C's "room sheets for all rooms"
// and D's bathroom fit-out applied through the REAL runtime as one changeset each, on synthetic data.
import { describe, expect, it } from 'vitest';
import { createRuntime } from '../../runtime/runtime';
import { MemoryStore } from '../../store/versioned';
import { MemoryBlobStore } from '../../store/browser';
import { MemoryDraftStore } from '../../commands/drafts';
import { createEngine } from '../../engine/engine';
import { createBuiltinRegistry } from '../../sdk/catalog';
import { demoParts } from '../../types/floorplan/fixtures';
import documents from '../../types/documents/index';
import { planUseAs } from '../../types/documents/useas';
import { planRoomSheets } from '../../types/room/bulk';
import bathroom from '../../types/bathroom/index';
import type { Json } from '../../core/model';
import { normalizeEditorCommands, unfilteredSource, type EditorCommand } from './transact';

let t = 0;
async function setup() {
  const registry = createBuiltinRegistry();
  const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry, engine: createEngine({ purityCheck: false }), drafts: new MemoryDraftStore(),
    clock: () => new Date(Date.UTC(2026, 2, 1, 0, 0, t++)).toISOString() });
  await rt.ready;
  const ws = await rt.createWorkspace({ name: 'Synthetic' });
  const plan = rt.createComponent({ type: 'myhouse.floorplan', name: 'Rzut parteru' });
  rt.dispatch({ type: 'core.replaceDefinition', target: `${ws}/${plan}`, payload: { parts: demoParts() as Json } });
  await rt.idle();
  // editor-side transact exactly as EditorHost builds it
  const transact = (self: string) => (label: string, cmds: EditorCommand[]) => rt.transact(label, normalizeEditorCommands(ws, self, cmds));
  return { registry, rt, ws, plan, transact };
}

describe('EditorProps.transact end to end (R2)', () => {
  it('room sheets for all rooms: one changeset, sourcePayload gives the unfiltered room list', async () => {
    const { rt, ws, plan, transact } = await setup();
    const rooms0 = (rt.getSnapshot().outputs[plan].rooms as { rooms: { urn: string }[] }).rooms;
    expect(rooms0.length).toBeGreaterThan(1);
    const sheet = rt.createComponent({ type: 'myhouse.room', name: 'Karta R01', connect: [{ target: { component: '', port: 'rooms' }, source: { component: plan, port: 'rooms' }, filter: { kind: 'elements', urns: [rooms0[0].urn] } }] });
    await rt.idle();
    const self = rt.component(sheet)!.component;
    const all = (unfilteredSource(self.connectors, rt.getSnapshot().outputs, self.connectors[0].id) as { rooms: { urn: string; id?: string; name: string }[] }).rooms;
    expect(all.length).toBe(rooms0.length);
    const p = planRoomSheets(rt.getSnapshot().current!, self, 'pl', all);
    expect(p.create.length).toBe(rooms0.length - 1);
    const before = rt.getSnapshot().undo.length;
    transact(sheet)(p.label ?? 'Karty', p.commands as EditorCommand[]);
    await rt.idle();
    expect(rt.getSnapshot().undo.length).toBe(before + 1);
    for (const c of p.create) expect(rt.component(c.id)?.component.type.id).toBe('myhouse.room');
    rt.undo();
    for (const c of p.create) expect(rt.component(c.id)).toBeUndefined();
  });

  it('bathroom fit-out: the template plan creates and wires the set in one undo step; template is listed on the plugin', async () => {
    const { rt, plan, registry, transact } = await setup();
    const tpl = (registry.get('myhouse.bathroom') ?? bathroom).templates?.[0];
    expect(tpl?.id).toBe('bathroom-fit-out');
    const room = (rt.getSnapshot().outputs[plan].rooms as { rooms: { urn: string }[] }).rooms[0].urn;
    const p = tpl!.plan(rt.getSnapshot().current!, { room: room.split('#')[1], roomUrn: room, rooms: { component: plan, port: 'rooms' }, level: { component: plan, port: 'level' } }, registry);
    const before = rt.getSnapshot().undo.length;
    transact(plan)(p.label, p.commands);
    await rt.idle();
    expect(rt.getSnapshot().undo.length).toBe(before + 1);
    expect(rt.component(p.focus)?.component.type.id).toBe('myhouse.bathroom');
    const broken = rt.getSnapshot().problems.filter(x => /:broken:/.test(x.id));
    expect(broken, broken.map(b => b.message).join('\n')).toEqual([]);
  });

  it('documents "Użyj jako → podkład": component + filtered connector + pages in one changeset', async () => {
    const { rt, ws, transact } = await setup();
    const fx = (await documents.fixtures!()).cases[0].component;
    const docs = rt.createComponent({ type: 'myhouse.documents', name: 'Dokumenty' });
    rt.dispatch({ type: 'core.replaceDefinition', target: `${ws}/${docs}`, payload: { parts: fx.parts as Json } });
    await rt.idle();
    const file = (rt.component(docs)!.parts['files.yaml'] as { files: { path: string }[] }).files[0];
    const p = planUseAs(rt.getSnapshot().current!, docs, file as never, 'underlay');
    const before = rt.getSnapshot().undo.length;
    transact(docs)(p.label, p.commands as EditorCommand[]);
    await rt.idle();
    expect(rt.getSnapshot().undo.length).toBe(before + 1);
    const u = rt.component(p.component)!;
    expect(u.component.type.id).toBe('myhouse.underlay');
    expect(u.component.connectors[0].filter?.kind).toBe('elements');
  });
});
