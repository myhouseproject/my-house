// Synthetic test data for the mapping dialog and the R01 replay (an invented bathroom, NOT the real house):
// a 5 m wide plan, exterior walls Z1/Z2/Z4, 100 mm partition P2 and 120 mm partition P3 (south, towards a corridor); bathroom R01 (core 2510 × 3980 mm) west of P2, door D1 in P2 –
// so S1 (the side with the entrance door) lies on P2 and N1 is its north end.
import type { Json, Parts } from '../../core/model';
import { loadParts, param, type ComponentTypePlugin } from '../../sdk';
import type { ReadingLike } from './match';

const prov = { status: 'project' as const, note: 'Dane syntetyczne do testów' };
type End = { at: number } | { attach: { wall: string; side: -1 | 1 } };
const wall = (id: string, axis: 'x' | 'y', line: number, thickness: number, start: End, end: End, kind = 'wall_core') => ({
  id, group: id.split('.')[0], kind, level: 'L0', axis, line: param(line, 'project', {}, 'centerline'), thickness: param(thickness, 'project', {}, 'core'),
  start, end, z_bottom_mm: 0, z_top_mm: 2700, provenance: prov,
});
const top = { attach: { wall: 'Z1', side: 1 as const } }, bottom = { attach: { wall: 'P3', side: -1 as const } };

export const R01_PLAN_PARTS = (): Parts => ({
  'walls.yaml': { walls: [
    wall('Z1', 'x', 0, 300, { at: -150 }, { at: 5150 }), wall('P3', 'x', 4190, 120, { at: -150 }, { at: 5150 }, 'partition'),
    wall('Z2', 'y', 0, 300, top, bottom), wall('Z4', 'y', 5000, 300, top, bottom),
    wall('P2', 'y', 2710, 100, top, bottom, 'partition'),
  ], frozen_walls: [] } as unknown as Json,
  'openings.yaml': { openings: [
    { id: 'D1', type: 'door', level: 'L0', host: 'P2', along: param(800, 'project'), width: param(800, 'project'), sill: param(0, 'project'), head: param(2050, 'project'), rooms: [1, 2], provenance: prov },
  ] } as unknown as Json,
  'rooms.yaml': { rooms: [
    { id: 'R01', number: 1, name: 'Łazienka', level: 'L0', clear_height_mm: 2600, provenance: prov,
      edges: [{ axis: 'y', c: 150, bind: { wall: 'Z1', side: 1 } }, { axis: 'x', c: 2660, bind: { wall: 'P2', side: -1 } }, { axis: 'y', c: 4130, bind: { wall: 'P3', side: -1 } }, { axis: 'x', c: 150, bind: { wall: 'Z2', side: 1 } }],
      vertices_mm: [[150, 150], [2660, 150], [2660, 4130], [150, 4130]] },
    { id: 'R02', number: 2, name: 'Pokój', level: 'L0', clear_height_mm: 2600, provenance: prov,
      edges: [{ axis: 'y', c: 150, bind: { wall: 'Z1', side: 1 } }, { axis: 'x', c: 4850, bind: { wall: 'Z4', side: -1 } }, { axis: 'y', c: 4130, bind: { wall: 'P3', side: -1 } }, { axis: 'x', c: 2760, bind: { wall: 'P2', side: 1 } }],
      vertices_mm: [[2760, 150], [4850, 150], [4850, 4130], [2760, 4130]] },
  ] } as unknown as Json,
  'levels.yaml': { levels: [{ id: 'L0', name: 'Parter', elevation_mm: 0, ceiling_mm: 2600, wall_top_mm: 2700, slab_thickness_mm: 200 }] } as unknown as Json,
  'issues.yaml': { issues: [] } as unknown as Json,
  'annotations.yaml': { annotations: [] } as unknown as Json,
});

/** v1 (document/2) parts → current floor plan parts through the plugin's own migrations (no type import). */
export function migratePlanParts(plugin: ComponentTypePlugin, v1: Parts): Parts {
  const refs = Object.keys(plugin.definition.parts).map(path => ({ path, schema: ['walls.yaml', 'openings.yaml', 'rooms.yaml'].includes(path) ? `${path}/1` : `${path}/${plugin.definition.parts[path].version}` }));
  const r = loadParts(plugin, { component: { schema: 'myhouse.component/1', id: 'x', workspace: 'x', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'x', parts: refs, settings: {}, connectors: [], lifecycle: { created: { at: 'x', by: 'owner' }, modified: { at: 'x', by: 'owner' } } }, parts: v1 });
  if (r.errors.length) throw new Error(r.errors.join('; '));
  return r.parts;
}

/** R01 replay readings, as phone Capture records them (target hints) – the synthetic twin of the R07 scenario. */
export const R01_CAPTURE: ReadingLike[] = [
  { key: 'm1', label: 'R01 S1 na gotowo', value_mm: 3950, status: 'measured', datum: 'finished', expression: '70+250+75cm', method: 'laser', room: 'R01', target: { element: 'R01.S1', quantity: 'length' } },
  { key: 'm2', label: 'R01 S2 na gotowo', value_mm: 2480, status: 'measured', datum: 'finished', expression: '248cm', method: 'laser', room: 'R01', target: { element: 'R01.S2', quantity: 'length' } },
  { key: 'm3', label: 'R01 S4 na gotowo', value_mm: 2480, status: 'measured', datum: 'finished', expression: '248cm', method: 'laser', room: 'R01', target: { element: 'R01.S4', quantity: 'length' } },
  { key: 'm4', label: 'D1 od narożnika N1', value_mm: 700, status: 'measured', datum: 'finished', expression: '700mm', method: 'tape', room: 'R01', target: { element: 'D1', quantity: 'offset', from: 'R01.N1' } },
  { key: 'm5', label: 'Ścianka P2 rdzeń', value_mm: 120, status: 'measured', datum: 'core', expression: '120mm', method: 'tape', room: 'R01', target: { element: 'P2', quantity: 'thickness' } },
  { key: 'm6', label: 'R01 przekątna N1–N3', value_mm: 4682, status: 'measured', datum: 'finished', method: 'laser', room: 'R01', target: { element: 'R01', quantity: 'diagonal', from: 'R01.N1', to: 'R01.N3' } },
];

/** The same survey typed by hand on desktop, without hints – auto-match must work from the names. */
export const R01_TYPED: ReadingLike[] = [
  { key: 's1_finished_mm', label: 'Ściana S1 (z drzwiami) na gotowo', value_mm: 3950, status: 'measured', expression: '70+250+75cm' },
  { key: 's2_s4_finished_mm', label: 'Ściany S2 i S4 na gotowo', value_mm: 2480, status: 'measured', expression: '248cm' },
  { key: 'd1_from_n1_mm', label: 'Od narożnika N1 do otworu D1', value_mm: 700, status: 'measured', expression: '70cm' },
  { key: 'd1_width_mm', label: 'Otwór drzwi D1', value_mm: 800, status: 'measured', expression: '80cm' },
  { key: 'p2_core_thickness_mm', label: 'Rdzeń ścianki P2', value_mm: 120, status: 'measured' },
  { key: 'ceiling_mm', label: 'Od wylewki do sufitu', value_mm: 2580, status: 'measured', expression: '258cm' },
  { key: 'niche_mm', label: 'Wnęka – szerokość', value_mm: 600, status: 'measured' },
  { key: 'misc', label: 'Coś innego', value_mm: 123, status: 'to_verify' },
];
