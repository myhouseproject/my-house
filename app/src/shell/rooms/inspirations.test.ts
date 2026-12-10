// Inspiration rooms (feature 7) through the REAL runtime: each one builds walls, furniture or kitchen runs, the style
// and the lock in one changeset; everything lands on a wall of its own room, nothing clashes; unlock clears the lock.
import { describe, expect, it } from 'vitest';
import { createEngine } from '../../engine';
import { MemoryDraftStore } from '../../commands/drafts';
import { createBuiltinRegistry } from '../../sdk/catalog';
import { MemoryBlobStore } from '../../store/browser';
import { MemoryStore } from '../../store/versioned';
import { createRuntime } from '../../runtime/runtime';
import { roomKind } from './kinds';
import { INSPIRATIONS, inspirationCommands, inspirationSpec } from './inspirations';
import { lockedName, lockedTo, planNewRoom, roomSettingsOf, unlockCommand } from './plan';
import { validateSpec } from './shapes';
import { BUILTIN } from '../../types/furnishing/model';

const sizes = Object.fromEntries(BUILTIN.map(c => [c.key, c.size]));
async function setup() {
  const registry = createBuiltinRegistry();
  const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry, engine: createEngine(), drafts: new MemoryDraftStore(), clock: () => new Date(Date.UTC(2026, 1, 1)).toISOString() });
  await rt.ready;
  for (const t of ['myhouse.floorplan', 'myhouse.furnishing', 'myhouse.kitchen']) await registry.get(t)!.loadCommands?.();
  const ws = await rt.createWorkspace({ name: 'T' });
  return { rt, registry, ws };
}

describe('inspiration rooms', () => {
  it('every inspiration has a buildable spec', () => {
    for (const x of INSPIRATIONS) expect(validateSpec(inspirationSpec(x, 'X')), x.id).toEqual({});
  });
  for (const x of INSPIRATIONS) it(`${x.id}: one changeset builds a furnished, styled, locked room with no clashes`, async () => {
    const { rt, registry, ws } = await setup();
    const kind = roomKind(x.kind)!;
    const p = planNewRoom(rt.getSnapshot().current!, registry, kind, { room: x.kind, walls: '{room} · walls', label: 'New {room}' });
    rt.transact(p.label, p.commands as never);
    const lc = rt.getSnapshot().current!.components[p.tool];
    rt.transact('Inspiration', inspirationCommands(x, { ws, plan: p.plan, tool: p.tool, toolType: kind.tool, name: x.kind, settings: roomSettingsOf(lc.component.settings)!, sizes }) as never);
    await rt.idle();
    const snap = rt.getSnapshot();
    const tool = snap.current!.components[p.tool];
    expect(lockedTo(tool.component.settings)).toBe(x.id);
    expect(lockedName(tool.component.settings, 'en')).toBe(x.name.en);
    const probs = snap.problems.filter(q => q.component === p.tool && (q.severity === 'error' || q.severity === 'warning'));
    expect(probs.map(q => q.message), x.id).toEqual([]);
    expect(snap.problems.filter(q => q.component === p.tool && /not in the inputs|brak pomieszczenia/.test(JSON.stringify(q.message))), 'all on their walls').toEqual([]);
    if (kind.tool === 'myhouse.furnishing') {
      const part = tool.parts['furnishing.yaml'] as { items: unknown[]; settings: { style?: string } };
      expect(part.items.length).toBe(x.items!.length);
      expect(part.settings.style).toBe(x.style);
      const placed = ((snap.outputs as Record<string, Record<string, { placements?: { room?: string }[] }>>)[p.tool].placements?.placements ?? []).filter(q => q.room);
      expect(placed.length, 'all placed in the room').toBe(x.items!.length);
    } else {
      const part = tool.parts['kitchen.yaml'] as { runs: { base: unknown[] }[]; settings: { style?: string } };
      expect(part.runs.length).toBe(x.runs!.length);
      expect(part.settings.style).toBe(x.style);
    }
    rt.transact('Unlock', [unlockCommand(ws, p.tool, tool.component.settings)] as never);
    const after = rt.getSnapshot().current!.components[p.tool].component.settings;
    expect(lockedTo(after)).toBeUndefined();
    expect(roomSettingsOf(after)).toEqual(roomSettingsOf(tool.component.settings));
  });
});
