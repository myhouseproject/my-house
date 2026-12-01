// INTERIORS KIT fixture – SYNTHETIC two-room storey solved by the real kernel (no real house data). Copied verbatim
// into lighting, plumbing, kitchen and bathroom (kit.test.ts checks the copies).
//   0..6000 × 0..3000 axis box, 300 mm exterior walls, 120 mm partition P1 at x = 2600 with door DR11 (800 mm,
//   hinge at its start, leaf into the bathroom). Clear height 2850 mm (the D-CEILING case: a 2900 mm unit).
//   R01 'Łazienka' x 150…2540, y 150…2850 – S1 is the partition face with DR11 (u 1500…2300), clockwise S2 (south),
//   S3 (west), S4 (north). R02 'Sypialnia' x 2660…5850.
import type { KWall, PlanModel, PValue, Status, WallType } from '../../kernel/api';
import { solvePlan } from '../../kernel/solve';
import type { ResolvedInputs } from '../../sdk';

const P = (value: number, status: Status = 'project'): PValue => ({ value, status });
const core = (id: string, t: number, priority: number): WallType => ({ id, name: `core ${t}`, priority, layers: [{ name: 'core', material: 'masonry', thickness: P(t), fn: 'core' }] });
const ax = (id: string, kind: KWall['kind'], type: string, axis: 'x' | 'y', line: number, start: KWall['start'], end: KWall['end']): KWall => ({
  id, group: id, kind, type, axis, line: P(line), reference: 'axis', start, end, base: P(0), top: P(3000),
});
const at = (v: number): KWall['start'] => ({ at: P(v) });
const att = (wall: string, side: -1 | 1): KWall['start'] => ({ attach: { wall, side, face: 'core' } });

export function fixturePlan(ceiling = 2850): PlanModel {
  return {
    level: { id: 'L0', name: 'Parter', elevation: P(0), ceiling: P(ceiling), wallTop: P(3000), slab: P(250) },
    types: [core('EXT-300', 300, 20), core('PART-120', 120, 10)],
    nodes: [],
    walls: [
      ax('N', 'exterior', 'EXT-300', 'x', 0, at(-150), at(6150)),
      ax('S', 'exterior', 'EXT-300', 'x', 3000, at(-150), at(6150)),
      ax('W', 'exterior', 'EXT-300', 'y', 0, att('N', 1), att('S', -1)),
      ax('E', 'exterior', 'EXT-300', 'y', 6000, att('N', 1), att('S', -1)),
      ax('P1', 'partition', 'PART-120', 'y', 2600, att('N', 1), att('S', -1)),
    ],
    openings: [
      { id: 'D1', host: 'P1', kind: 'door', from: { along: P(1500) }, width: P(800), sill: P(0), head: P(2050), swing: 'L', side: -1, label: 'DR11' },
      { id: 'O1', host: 'E', kind: 'window', from: { along: P(900) }, width: P(1200), sill: P(900), head: P(2100), label: 'W1' },
    ],
    rooms: [
      { id: 'R01', number: 1, name: 'Łazienka', seed: [1300, 1500], clearHeight: P(ceiling) },
      { id: 'R02', number: 2, name: 'Sypialnia', seed: [4200, 1500], clearHeight: P(ceiling) },
    ],
    separators: [], dimensions: [], slabs: [], roofs: [], stairs: [], frozen: [],
  };
}

type P2 = [number, number];
/** Geometry.Level 1.2 and RoomSet 1.1 payloads for the fixture (shaped like the floor plan's outputs). */
export function fixtureHouse(ceiling = 2850, ws = 'demo', comp = 'plan-l0') {
  const plan = fixturePlan(ceiling);
  const s = solvePlan(plan);
  const urn = (id: string) => `${ws}/${comp}#${id}`;
  const level = {
    level: { id: 'L0', name: 'Parter', elevation_mm: 0, ceiling_mm: ceiling, wall_top_mm: 3000, slab_mm: 250 },
    walls: s.walls.map(w => ({ urn: urn(w.id), id: w.id, kind: w.kind === 'partition' ? 'partition' as const : 'wall_core' as const, axis: plan.walls.find(x => x.id === w.id)?.axis, footprint: w.outline as P2[], thickness_mm: w.thickness.v, length_mm: w.length.v, z_bottom_mm: w.base.v, z_top_mm: w.top.v, status: w.status })),
    openings: s.openings.map(o => ({ urn: urn(o.id), id: o.id, type: o.kind === 'window' ? 'window' as const : 'door' as const, host: o.host, footprint: o.gap as P2[], along_mm: o.along.v, width_mm: o.width.v, sill_mm: o.sill.v, head_mm: o.head.v, rooms: o.rooms.map((r): number => (r === 'R01' ? 1 : 2)), ...(o.label ? { label: o.label } : {}), status: o.status })),
    rooms: s.rooms.map(r => ({ urn: urn(r.id), id: r.id, number: r.number, name: r.name, polygon: r.polygon as P2[], area_m2: r.area_m2.v, perimeter_mm: Math.round(r.perimeter_m.v * 1000), clearHeight_mm: r.clearHeight.v, status: r.status })),
    slabs: [], status: 'project' as const,
    solution: JSON.parse(JSON.stringify(s)) as Record<string, unknown>,
  };
  const rooms = {
    rooms: level.rooms.map(r => ({
      urn: r.urn, id: r.id, number: r.number, name: r.name, level: 'L0', polygon: r.polygon, area_m2: r.area_m2, perimeter_mm: r.perimeter_mm, clearHeight_mm: r.clearHeight_mm,
      openings: level.openings.filter(o => o.rooms.includes(r.number)).map(o => ({ urn: o.urn, id: o.id, type: o.type, width_mm: o.width_mm, height_mm: o.head_mm - o.sill_mm, sill_mm: o.sill_mm, ...(o.label ? { label: o.label } : {}) })),
      status: r.status,
    })),
    status: 'project' as const,
  };
  return { level, rooms };
}

/** ResolvedInputs for the ports `rooms` and `level` (connector ids c-rooms / c-level). */
export function fixtureInputs(ceiling = 2850, opts: { roomsOnly?: boolean } = {}): ResolvedInputs {
  const h = fixtureHouse(ceiling);
  return { rooms: [{ connectorId: 'c-rooms', payload: h.rooms }], ...(opts.roomsOnly ? {} : { level: [{ connectorId: 'c-level', payload: h.level }] }) };
}
export const fixtureConnectors = (roomsOnly = false) => [
  { id: 'c-rooms', target: { port: 'rooms' }, source: { component: 'model', port: 'rooms' }, policy: 'live' as const },
  ...(roomsOnly ? [] : [{ id: 'c-level', target: { port: 'level' }, source: { component: 'plan-l0', port: 'level' }, policy: 'live' as const }]),
];
