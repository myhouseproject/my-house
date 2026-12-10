// Wall table (feature 1): lengths and angles make any shape (custom), the last wall closes the room; per-wall height
// and thickness reach the floor plan through the REAL runtime; YAML keeps all of it.
import { describe, expect, it } from 'vitest';
import { dump as yamlDump, load as yamlLoad } from 'js-yaml';
import { createEngine } from '../../engine';
import { MemoryDraftStore } from '../../commands/drafts';
import { createBuiltinRegistry } from '../../sdk/catalog';
import { MemoryBlobStore } from '../../store/browser';
import { MemoryStore } from '../../store/versioned';
import { createRuntime } from '../../runtime/runtime';
import { roomKind } from './kinds';
import { planNewRoom } from './plan';
import { area_m2, defaultSpec, docToSpec, outline, setTurn, specCommands, specToDoc, toCustom, turnsOf, validateSpec, wallsOf } from './shapes';

describe('wall table', () => {
  it('turnsOf reads lengths and inside angles of the library shapes', () => {
    expect(turnsOf(defaultSpec('X', 'rect', [4000, 3000])).map(t => [t.len, t.angle])).toEqual([[4000, 90], [3000, 90], [4000, 90], [3000, 90]]);
    const L = turnsOf(defaultSpec('X', 'L', [4000, 3000]));
    expect(L.map(t => t.angle).sort()).toEqual([270, 90, 90, 90, 90, 90]);
    expect(turnsOf(defaultSpec('X', 'cut', [4000, 3000])).some(t => t.angle === 135)).toBe(true);
  });
  it('a library shape turned custom keeps its outline and area', () => {
    for (const sh of ['rect', 'L', 'U', 'T', 'cut'] as const) {
      const s = defaultSpec('X', sh, [4000, 3500]), c = toCustom(s);
      expect(c.shape).toBe('custom');
      expect(area_m2(c)).toBeCloseTo(area_m2(s), 2);
      expect(validateSpec(c), sh).toEqual({});
    }
  });
  it('changing a length makes the room custom; the last wall closes it', () => {
    const s = setTurn(defaultSpec('X', 'rect', [4000, 3000]), 1, { len: 3500 });
    expect(s.shape).toBe('custom');
    expect(wallsOf(s).map(w => w.length)).toEqual([4000, 3500, 4000, 3500]);
    expect(s.length).toBe(3500);
    expect(validateSpec(s)).toEqual({});
  });
  it('a 135° corner makes a five-sided room that still closes', () => {
    const s = setTurn(setTurn(defaultSpec('X', 'rect', [4000, 3000]), 0, { angle: 135 }), 1, { len: Math.round(Math.SQRT2 * 1000) });
    // A → corner turns 45°, wall B runs diagonally; the closing wall D follows
    expect(outline(s).length).toBe(4);
    const five = { ...toCustom(defaultSpec('X', 'cut', [4000, 3000])) };
    expect(outline(five).length).toBe(5);
    expect(validateSpec(five)).toEqual({});
  });
  it('walls that cross or run backwards are refused', () => {
    expect(validateSpec(setTurn(defaultSpec('X', 'rect', [4000, 3000]), 1, { len: 100 })).turns).toBe('room.err.walls');
    expect(validateSpec(setTurn(defaultSpec('X', 'rect', [4000, 3000]), 0, { angle: 300 })).turns).toBe('room.err.close');
  });
  it('wall height and thickness are checked', () => {
    expect(validateSpec({ ...defaultSpec('X', 'rect', [4000, 3000]), wallProps: [{ thickness: 20 }] }).wallProps).toBe('room.err.wallProps');
    expect(validateSpec({ ...defaultSpec('X', 'rect', [4000, 3000]), wallProps: [null, { height: 1200, thickness: 250 }] })).toEqual({});
  });
  it('YAML round-trips a custom room with wall heights and thicknesses', () => {
    const s = { ...setTurn(defaultSpec('X', 'rect', [4000, 3000]), 1, { len: 3500 }), wallProps: [null, { height: 1200 }, null, { thickness: 250 }] };
    const back = docToSpec(yamlLoad(yamlDump(specToDoc(s))), defaultSpec('X', 'rect', [1000, 1000]));
    expect(back.shape).toBe('custom');
    expect(wallsOf(back).map(w => w.length)).toEqual(wallsOf(s).map(w => w.length));
    expect(back.wallProps).toEqual(s.wallProps);
  });
  it('per-wall thickness and height land on the floor plan walls', async () => {
    const registry = createBuiltinRegistry();
    const rt = createRuntime({ store: new MemoryStore(), blobs: new MemoryBlobStore(), registry, engine: createEngine(), drafts: new MemoryDraftStore(), clock: () => new Date(Date.UTC(2026, 1, 1)).toISOString() });
    await rt.ready; await registry.get('myhouse.floorplan')!.loadCommands?.();
    const ws = await rt.createWorkspace({ name: 'T' });
    const p = planNewRoom(rt.getSnapshot().current!, registry, roomKind('bedroom')!, { room: 'Bed', walls: '{room} · walls', label: 'x' });
    rt.transact('room', p.commands as never);
    const s = { ...setTurn(defaultSpec('Bed', 'rect', [4000, 3000]), 1, { len: 3500 }), wallProps: [null, { height: 1200 }, null, { thickness: 250 }] };
    rt.transact('shape', specCommands(s, `${ws}/${p.plan}`) as never);
    await rt.idle();
    const walls = (rt.getSnapshot().current!.components[p.plan].parts['walls.yaml'] as { walls: { id: string; layers?: { core?: { value: number } }; top: { value: number } }[] }).walls;
    expect(walls.find(w => w.id === 'W4')!.layers?.core?.value).toBe(220);
    expect(walls.find(w => w.id === 'W2')!.top.value).toBe(1200);
    const rooms = (rt.getSnapshot().outputs as Record<string, Record<string, { rooms?: { area_m2?: number; area?: unknown }[] }>>)[p.plan];
    expect(Object.keys(rooms).length).toBeGreaterThan(0);
  });
});

describe('review fixes', () => {
  it('a corner lying on another wall is refused', () => {
    const s = { ...defaultSpec('X', 'rect', [4000, 3000]), shape: 'custom' as const };
    const touching = { ...s, turns: [{ len: 4000, angle: 90 }, { len: 3000, angle: 90 }, { len: 2000, angle: 90 }, { len: 2000, angle: 270 }, { len: 1000, angle: 135 }, { len: 1414.2, angle: 90 }, { len: 3000, angle: 90 }] };
    expect(validateSpec(touching).turns).toBe('room.err.close');
  });
});
