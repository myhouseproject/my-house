// Usability round 2: "Room by size" – the typed width × length is the room's INSIDE, for any wall type.
import { describe, expect, it } from 'vitest';
import { applyCommand, type LoadedComponent } from '../test-utils';
import floorplan from '../index';
import { solveParts } from '../plan-model';
import { WALL_TYPES } from './presets';
import { roomBySizeCommands } from './roomsize';

const meta = { schema: 'myhouse.component/1' as const, workspace: 'w', settings: {}, connectors: [], lifecycle: { created: { at: 'x', by: 'owner' as const }, modified: { at: 'x', by: 'owner' as const } } };
function empty(): LoadedComponent {
  const parts = floorplan.definition.create({ workspace: 'w', componentId: 'rzut', locale: 'en' } as never, {});
  return { component: { ...meta, id: 'rzut', type: { id: floorplan.manifest.id, version: floorplan.manifest.version }, name: 'rzut', parts: Object.keys(parts).map(path => ({ path, schema: path })) } as never, parts };
}

describe('Room by size', () => {
  for (const kind of ['exterior', 'partition'] as const) {
    it(`2.40 × 3.00 m inside with ${kind} walls gives 7.20 m² and one named room`, () => {
      let c = empty();
      const wallType = WALL_TYPES.find(t => t.kind === kind)!;
      const cmds = roomBySizeCommands(solveParts(c.parts, {}).solution, { width: 2400, length: 3000, name: 'Bathroom', wallType });
      expect(cmds.map(x => x.type)).toEqual(['floorplan.addWall', 'floorplan.addWall', 'floorplan.addWall', 'floorplan.addWall', 'floorplan.addRoom']);
      for (const x of cmds) c = { ...c, parts: applyCommand(floorplan, c, x.type, x.payload as never) };
      const sol = solveParts(c.parts, {}).solution;
      expect(sol.walls).toHaveLength(4);
      expect(sol.rooms).toHaveLength(1);
      expect(sol.rooms[0].name).toBe('Bathroom');
      expect(sol.rooms[0].area_m2.v).toBeCloseTo(7.2, 2);
    });
  }
});

describe('wall numbering stays put when the first door goes in (usability round 4)', () => {
  it('S1 is the same wall face before and after adding a door to another wall', () => {
    let c = empty();
    const wallType = WALL_TYPES.find(t => t.kind === 'partition')!;
    for (const x of roomBySizeCommands(solveParts(c.parts, {}).solution, { width: 2400, length: 1800, name: 'Bathroom', wallType })) c = { ...c, parts: applyCommand(floorplan, c, x.type, x.payload as never) };
    const faces = () => Object.fromEntries(solveParts(c.parts, {}).solution.surfaces.filter(s => s.kind === 'wall').map(s => [s.urn, `${s.face!.wall}:${s.face!.side}`]));
    const before = faces();
    const s1wall = before['R01.S1'].split(':')[0];
    const other = solveParts(c.parts, {}).solution.walls.map(w => w.id).find(id => id !== s1wall)!;
    c = { ...c, parts: applyCommand(floorplan, c, 'floorplan.addOpening', { kind: 'door', host: other, along: 900, width: 800, sill: 0, head: 2050 } as never) };
    expect(faces()).toEqual(before);
  });
});

describe('rooms are numbered per storey (usability round 6)', () => {
  it('the first room on storey L1 is 101 / R101', () => {
    const c = empty();
    const sol = solveParts(c.parts, { level: 'L1' }).solution;
    const cmds = roomBySizeCommands({ ...sol, level: { ...sol.level, id: 'L1' } }, { width: 3000, length: 3000, name: 'Bedroom', wallType: WALL_TYPES.find(t => t.kind === 'partition')! });
    expect(cmds.at(-1)!.payload).toMatchObject({ id: 'R101', number: 101 });
  });
});

describe('#958: Move along a wall of a room by size keeps the corners', () => {
  it('6.00 × 4.00 m inside, separator in the middle, W1 moved 500 mm along itself: nothing changes', () => {
    let c = empty();
    const wallType = WALL_TYPES.find(t => t.kind === 'exterior')!;
    for (const x of roomBySizeCommands(solveParts(c.parts, {}).solution, { width: 6000, length: 4000, name: 'Room', wallType })) c = { ...c, parts: applyCommand(floorplan, c, x.type, x.payload as never) };
    c = { ...c, parts: applyCommand(floorplan, c, 'floorplan.addSeparator', { a: [3000, 0], b: [3000, 4000] } as never) };
    const s0 = solveParts(c.parts, {}).solution;
    expect(s0.rooms).toHaveLength(2);
    const top = s0.walls.find(w => w.id === 'W1')!;
    c = { ...c, parts: applyCommand(floorplan, c, 'floorplan.transform', { ids: ['W1'], op: 'move', dx: 500, dy: 0 } as never) };
    const s1 = solveParts(c.parts, {}).solution;
    expect(s1.rooms.map(r => r.area_m2.v)).toEqual(s0.rooms.map(r => r.area_m2.v));
    expect(s1.walls.map(w => w.length.v)).toEqual(s0.walls.map(w => w.length.v));
    expect(top).toBeDefined();
  });
});

describe('#955: changing a wall layer keeps a room by size closed', () => {
  const sizes = [[2500, 2200]];
  for (const [w, l] of sizes) for (const wallType of WALL_TYPES) for (const side of [-1, 1] as const) for (const v of [0, 5, 30]) {
    it(`${wallType.id} ${w}×${l}: W2 finish:${side} → ${v} mm`, () => {
      let c = empty();
      for (const x of roomBySizeCommands(solveParts(c.parts, {}).solution, { width: w, length: l, name: 'Room', wallType })) c = { ...c, parts: applyCommand(floorplan, c, x.type, x.payload as never) };
      const s0 = solveParts(c.parts, {}).solution;
      c = { ...c, parts: applyCommand(floorplan, c, 'floorplan.setLayer', { wall: 'W2', key: `finish:${side}`, value: v } as never) };
      const s1 = solveParts(c.parts, {}).solution;
      expect(s1.problems.filter(p => p.severity === 'error').map(p => p.code)).toEqual([]);
      expect(s1.rooms[0].area_m2.v).toBeGreaterThan(s0.rooms[0].area_m2.v * 0.9);
      expect(s1.walls.find(x => x.id === 'W4')!.length.v).toBeCloseTo(s0.walls.find(x => x.id === 'W4')!.length.v, 0);
    });
  }
});
