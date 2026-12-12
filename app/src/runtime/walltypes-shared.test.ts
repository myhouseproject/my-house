// One owner of wall types (owner rule 2026-12-12): a storey above reads the wall types of the plan below, so a type
// changed on the ground floor changes the walls of every storey; the copy a storey keeps for its commands gives way.
import { describe, expect, it } from 'vitest';
import { createEngine } from '../engine';
import { MemoryDraftStore } from '../commands/drafts';
import { createBuiltinRegistry } from '../sdk/catalog';
import { MemoryBlobStore } from '../store/browser';
import { MemoryStore } from '../store/versioned';
import { createRuntime } from './runtime';
import { storeyLinkCommands } from '../sdk/storeys';
import { contracts } from '../contracts';

describe('wall types shared by the storeys', () => {
  it('the first floor reads the ground floor types: one edit changes both storeys', async () => {
    const registry = createBuiltinRegistry();
    const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry, engine: createEngine(), drafts: new MemoryDraftStore(), clock: () => new Date(Date.UTC(2026, 1, 1)).toISOString() });
    await rt.ready;
    await registry.get('myhouse.floorplan')!.loadCommands?.();
    const ws = await rt.createWorkspace({ name: 'T' });
    rt.transact('gf', [{ type: 'core.createComponent', target: `${ws}/`, payload: { id: 'gf', type: 'myhouse.floorplan', name: 'Ground floor' } }] as never);
    const st = rt.getSnapshot().current!;
    rt.transact('ff', [{ type: 'core.createComponent', target: `${ws}/`, payload: { id: 'ff', type: 'myhouse.floorplan', name: 'First floor', settings: { level: 'L1', elevation: 3000 } } }, ...storeyLinkCommands(st, 'myhouse.floorplan', 'ff', ws)] as never);
    for (const p of ['gf', 'ff']) rt.transact('wall', [{ type: 'floorplan.addWall', target: `${ws}/${p}`, payload: { id: 'W1', kind: 'structural', type: 'WN-SIL18', a: [0, 0], b: [4000, 0] } }] as never);
    await rt.idle();
    expect(rt.getSnapshot().current!.components.ff.component.connectors.find(k => k.target.port === 'wallTypes')?.source).toEqual({ component: 'gf', port: 'types' });
    const out = () => rt.getSnapshot().outputs as Record<string, Record<string, { walls?: { id: string; thickness_mm?: number; rect?: number[] }[]; wallTypes?: { id: string; priority?: number }[] }>>;
    const thick = (p: string) => { const r = out()[p].level.walls!.find(w => w.id === 'W1')!.rect!; return Math.min(Math.abs(r[2] - r[0]), Math.abs(r[3] - r[1])); };
    expect(contracts.resolve('TypeLibrary@1.2.0')!.schema.safeParse(out().gf.types).success).toBe(true);
    expect(out().gf.types.wallTypes!.find(t => t.id === 'WN-SIL18')!.priority).toBe(20);
    expect(thick('gf')).toBe(thick('ff'));
    const before = thick('gf');
    rt.transact('type', [{ type: 'floorplan.upsertWallType', target: `${ws}/gf`, payload: { type: { id: 'WN-SIL18', name: 'Silikat 24', priority: 20, layers: [{ name: 'tynk', material: 'tynk', thickness: 15, fn: 'finish' }, { name: 'mur', material: 'silikat', thickness: 240, fn: 'core' }, { name: 'tynk', material: 'tynk', thickness: 15, fn: 'finish' }] } } }] as never);
    await rt.idle();
    expect(thick('gf')).toBe(before + 60);
    expect(thick('ff')).toBe(before + 60);   // the first floor's own copy of WN-SIL18 gives way to the ground floor's
  });
});
