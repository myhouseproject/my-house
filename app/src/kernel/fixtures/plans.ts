// Synthetic kernel fixtures (no real house data). Used by kernel tests, the floor plan plugin and – after
// integration – by the building model, editors and 3D view.
//   twoRoomPlan: the plan of types/floorplan/fixtures.ts – 9 × 6 m axis rectangle, 300 mm exterior walls,
//                a 120 mm partition at x = 5000 with door D1, windows O1 (south) and O2 (east).
//   lShapedPlan: an L-shaped house with three rooms, a corridor separator, plastered layered walls, a niche,
//                a driving dimension, a slab, a roof and a stair.
import type { KWall, PlanModel, PValue, Status, WallType } from '../api';

const P = (value: number, status: Status = 'project'): PValue => ({ value, status });
const core = (id: string, t: number, priority: number): WallType => ({ id, name: `core ${t}`, priority, layers: [{ name: 'core', material: 'masonry', thickness: P(t), fn: 'core' }] });
const level = (ceiling = 2600) => ({ id: 'L0', name: 'Parter', elevation: P(0), ceiling: P(ceiling), wallTop: P(2700), slab: P(250) });
const ax = (id: string, kind: KWall['kind'], type: string, axis: 'x' | 'y', line: number | PValue, start: KWall['start'], end: KWall['end']): KWall => ({
  id, group: id.split('.')[0], kind, type, axis, line: typeof line === 'number' ? P(line) : line, reference: 'axis', start, end, base: P(0), top: P(2700),
});
const at = (v: number): KWall['start'] => ({ at: P(v) });
const att = (wall: string, side: -1 | 1): KWall['start'] => ({ attach: { wall, side, face: 'core' } });

/** The synthetic two-room plan, as a migrated document/2 plan (single-core types, attach ends). */
export function twoRoomPlan(): PlanModel {
  return {
    level: level(),
    types: [core('RDZEN-MUR-300', 300, 20), core('RDZEN-DZ-120', 120, 10)],
    nodes: [],
    walls: [
      ax('N', 'exterior', 'RDZEN-MUR-300', 'x', P(0, 'measured'), at(-150), at(9150)),
      ax('S', 'exterior', 'RDZEN-MUR-300', 'x', 6000, at(-150), at(9150)),
      ax('W', 'exterior', 'RDZEN-MUR-300', 'y', 0, att('N', 1), att('S', -1)),
      ax('E', 'exterior', 'RDZEN-MUR-300', 'y', 9000, att('N', 1), att('S', -1)),
      ax('P1', 'partition', 'RDZEN-DZ-120', 'y', 5000, att('N', 1), att('S', -1)),
    ],
    openings: [
      { id: 'D1', host: 'P1', kind: 'door', from: { along: P(2350) }, width: P(900), sill: P(0), head: P(2050), swing: 'L', side: 1 },
      { id: 'O1', host: 'S', kind: 'window', from: { along: P(1650) }, width: P(1200), sill: P(900), head: P(2100) },
      { id: 'O2', host: 'E', kind: 'window', from: { along: P(1850) }, width: P(1500), sill: P(900), head: P(2100) },
    ],
    rooms: [
      { id: 'R01', number: 1, name: 'Pokój dzienny', seed: [2500, 3000], clearHeight: P(2600), evidence: { polygon: [[150, 5850], [150, 150], [4940, 150], [4940, 5850]], area_m2: 27.3 } },
      { id: 'R02', number: 2, name: 'Sypialnia', seed: [7000, 3000], clearHeight: P(2600), evidence: { polygon: [[5060, 5850], [5060, 150], [8850, 150], [8850, 5850]] } },
    ],
    separators: [], dimensions: [], slabs: [], roofs: [], stairs: [], frozen: [],
  };
}

const LAYERED: WallType[] = [
  { id: 'EXT', name: 'exterior 250 + 150 insulation', priority: 30, layers: [
    { name: 'plaster', material: 'gypsum plaster', thickness: P(15), fn: 'finish' },
    { name: 'masonry', material: 'ceramic block', thickness: P(250), fn: 'core' },
    { name: 'insulation', material: 'EPS', thickness: P(150), fn: 'insulation' },
    { name: 'render', material: 'thin render', thickness: P(5), fn: 'finish' },
  ] },
  { id: 'PART', name: 'partition 120', priority: 10, layers: [
    { name: 'plaster', material: 'gypsum plaster', thickness: P(15), fn: 'finish' },
    { name: 'masonry', material: 'sand-lime brick', thickness: P(120), fn: 'core' },
    { name: 'plaster', material: 'gypsum plaster', thickness: P(15), fn: 'finish' },
  ] },
];

/**
 * L-shaped plan (core axes): outer loop (0,0) → (12000,0) → (12000,5000) → (6000,5000) → (6000,9000) → (0,9000).
 * Exterior walls run along the loop (drawn clockwise = interior on their left = side +1), reference = the
 * inner core face on the node line; the type is mirrored ('EXT~') so the plaster faces the inside. They
 * meet in L joins at the shared nodes.
 * Rooms: R01 living (west wing south part), R02 kitchen (east wing), R03 hall (west wing north part, open to
 * R01 through separator X1), partition P1 at x = 7000 (living | kitchen) with door D1.
 */
export function lShapedPlan(): PlanModel {
  const n = (id: string, x: number, y: number) => ({ id, at: [P(x), P(y)] as [PValue, PValue] });
  const gw = (id: string, type: string, a: string, b: string, kind: KWall['kind'] = 'exterior'): KWall => ({
    id, group: id, kind, type, reference: 'core:1', start: { node: a }, end: { node: b }, base: P(0), top: P(2700),
  });
  return {
    level: level(2650),
    types: LAYERED,
    nodes: [n('A', 0, 0), n('B', 12000, 0), n('C', 12000, 5000), n('D', 6000, 5000), n('E', 6000, 9000), n('F', 0, 9000)],
    walls: [
      gw('Z1', 'EXT~', 'A', 'B'), gw('Z2', 'EXT~', 'B', 'C'), gw('Z3', 'EXT~', 'C', 'D'),
      gw('Z4', 'EXT~', 'D', 'E'), gw('Z5', 'EXT~', 'E', 'F'), gw('Z6', 'EXT~', 'F', 'A'),
      { id: 'P1', group: 'P1', kind: 'partition', type: 'PART', axis: 'y', line: P(7000), reference: 'axis', start: { attach: { wall: 'Z1', side: 1, face: 'core' } }, end: { attach: { wall: 'Z3', side: 1, face: 'core' } }, base: P(0), top: P(2700) },
    ],
    openings: [
      { id: 'D1', host: 'P1', kind: 'door', from: { along: P(2000) }, width: P(900), sill: P(0), head: P(2050), swing: 'R' },
      { id: 'W1', host: 'Z6', kind: 'window', from: { along: P(2000) }, width: P(1500), sill: P(850), head: P(2150) },
      { id: 'W2', host: 'Z2', kind: 'window', from: { along: P(1500) }, width: P(1200), sill: P(900), head: P(2100) },
      { id: 'N1', host: 'Z5', kind: 'niche', from: { along: P(1000) }, width: P(800), sill: P(900), head: P(1800), depth: P(120) },
    ],
    rooms: [
      { id: 'R01', number: 1, name: 'Salon', seed: [3000, 2500] },
      { id: 'R02', number: 2, name: 'Kuchnia', seed: [9000, 2500] },
      { id: 'R03', number: 3, name: 'Hol', seed: [3000, 7000] },
    ],
    separators: [{ id: 'X1', a: [0, 5000], b: [6000, 5000] }],
    dimensions: [],
    slabs: [{ id: 'SL1', thickness: P(200), boundary: { follow: 'outer-core' } }],
    roofs: [{ id: 'RF1', kind: 'gable', pitchDeg: P(35), overhang: P(500) }],
    stairs: [{ id: 'ST1', to: 'L1', kind: 'L', path: [[700, 5300], [700, 8400], [2500, 8400]], width: P(900), going: P(270) }],
    frozen: [],
  };
}
