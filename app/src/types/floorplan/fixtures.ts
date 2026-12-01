// Synthetic, anonymised two-room plan (owner decision 2026-12-01: no real house data in the repository).
// 9 × 6 m axis rectangle, 300 mm exterior walls, a 120 mm partition with a door, two windows.
import type { ComponentTypePlugin, FixtureSet, Json, LoadedComponent, Parts } from '../../sdk';
import { param, partRefs } from '../../sdk';
import type { LevelsPart, Opening, OpeningsPart, Room, RoomsPart, Wall, WallsPart } from './model';

const prov = { status: 'project' as const, note: 'Dane syntetyczne do testów' };
const wall = (id: string, axis: 'x' | 'y', line: number, thickness: number, start: Wall['start'], end: Wall['end'], kind: Wall['kind'] = 'wall_core', measured = false): Wall => ({
  id, group: id.split('.')[0], kind, level: 'L0', axis,
  line: measured ? param(line, 'measured', { expression: `${line / 10}cm`, on: '2026-01-12' }, 'centerline') : param(line, 'project', {}, 'centerline'),
  thickness: param(thickness, 'project', {}, 'core'), start, end, z_bottom_mm: 0, z_top_mm: 2700, provenance: prov,
});
const opening = (id: string, type: Opening['type'], host: string, along: number, width: number, sill: number, head: number, rooms: number[]): Opening => ({
  id, type, level: 'L0', host, along: param(along, 'project'), width: param(width, 'project'), sill: param(sill, 'project'), head: param(head, 'project'), rooms, provenance: prov,
});
const room = (id: string, number: number, name: string, x0: number, y0: number, x1: number, y1: number, binds: [string, -1 | 1][]): Room => ({
  id, number, name, level: 'L0', clear_height_mm: 2600, provenance: prov,
  edges: [
    { axis: 'x', c: x0, bind: { wall: binds[0][0], side: binds[0][1] } }, { axis: 'y', c: y0, bind: { wall: binds[1][0], side: binds[1][1] } },
    { axis: 'x', c: x1, bind: { wall: binds[2][0], side: binds[2][1] } }, { axis: 'y', c: y1, bind: { wall: binds[3][0], side: binds[3][1] } },
  ],
  vertices_mm: [[x0, y1], [x0, y0], [x1, y0], [x1, y1]],
});

export const DEMO_WALLS: WallsPart = {
  walls: [
    wall('N', 'x', 0, 300, { at: -150 }, { at: 9150 }, 'wall_core', true),
    wall('S', 'x', 6000, 300, { at: -150 }, { at: 9150 }),
    wall('W', 'y', 0, 300, { attach: { wall: 'N', side: 1 } }, { attach: { wall: 'S', side: -1 } }),
    wall('E', 'y', 9000, 300, { attach: { wall: 'N', side: 1 } }, { attach: { wall: 'S', side: -1 } }),
    wall('P1', 'y', 5000, 120, { attach: { wall: 'N', side: 1 } }, { attach: { wall: 'S', side: -1 } }, 'partition'),
  ],
  frozen_walls: [],
};
export const DEMO_OPENINGS: OpeningsPart = {
  openings: [
    opening('D1', 'door', 'P1', 2500, 900, 0, 2050, [1, 2]),
    opening('O1', 'window', 'S', 1500, 1200, 900, 2100, [1]),
    opening('O2', 'window', 'E', 2000, 1500, 900, 2100, [2]),
  ],
};
export const DEMO_ROOMS: RoomsPart = {
  rooms: [
    { ...room('R01', 1, 'Pokój dzienny', 150, 150, 4940, 5850, [['W', 1], ['N', 1], ['P1', -1], ['S', -1]]), reported_area_m2: 27.3 },
    room('R02', 2, 'Sypialnia', 5060, 150, 8850, 5850, [['P1', 1], ['N', 1], ['E', -1], ['S', -1]]),
  ],
};
export const DEMO_LEVELS: LevelsPart = { levels: [{ id: 'L0', name: 'Parter', elevation_mm: 0, ceiling_mm: 2600, wall_top_mm: 2700, slab_thickness_mm: 250 }] };

export const demoParts = (): Parts => ({
  'walls.yaml': DEMO_WALLS as unknown as Json, 'openings.yaml': DEMO_OPENINGS as unknown as Json,
  'rooms.yaml': DEMO_ROOMS as unknown as Json, 'levels.yaml': DEMO_LEVELS as unknown as Json,
  'issues.yaml': { issues: [{ id: 'I1', topic: 'Wysokość nadproża D1 do pomiaru', priority: 'low' }] },
});

export const demoComponent = (plugin: ComponentTypePlugin, id = 'plan-l0', parts: Parts = demoParts()): LoadedComponent => ({
  component: {
    schema: 'myhouse.component/1', id, workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Rzut parteru',
    parts: partRefs(plugin), settings: { level: 'L0' }, connectors: [],
    lifecycle: { created: { at: '2026-01-12T09:00:00Z', by: 'owner' }, modified: { at: '2026-01-12T09:00:00Z', by: 'owner' } },
  },
  parts,
});

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [{ name: 'two rooms, door and windows', component: demoComponent(plugin), inputs: {} }],
});
