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
