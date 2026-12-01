// Synthetic, anonymised two-storey house (no real data): 10.4 × 8.4 m outer finish box, 400 mm layered exterior
// walls, a 120 mm partition, ground floor + attic with a 1.2 m knee wall under a 40° gable roof, straight stair.
// Typed against the frozen PlanSolution so the building kernel can be developed before the plan solver lands.
import type { PlanSolution } from '../api';
import type { AuthoredBuilding } from './assemble';
import { planFromRects, type RectLayer, type RectPlanSpec } from './plan';

const EXT_IN_LOW: RectLayer[] = [
  { name: 'Tynk wewnętrzny', material: 'plaster', fn: 'finish', t: 15 },
  { name: 'Mur', material: 'masonry', fn: 'core', t: 250 },
  { name: 'Styropian', material: 'eps', fn: 'insulation', t: 130 },
  { name: 'Tynk zewnętrzny', material: 'render', fn: 'finish', t: 5 },
];
const EXT_IN_HIGH = [...EXT_IN_LOW].reverse();
const PARTITION: RectLayer[] = [
  { name: 'Tynk', material: 'plaster', fn: 'finish', t: 10 }, { name: 'Ścianka', material: 'brick', fn: 'core', t: 100 }, { name: 'Tynk', material: 'plaster', fn: 'finish', t: 10 },
];

function storey(id: string, name: string, elevation: number, ceiling: number, wallTop: number, n: number, extra: Partial<RectPlanSpec> = {}): RectPlanSpec {
  const r = (k: number) => `R${n}${k}`;
  return {
    level: { id, name, elevation, ceiling, wallTop, slab: 250, status: 'project' },
    walls: [
      { id: `${id}.S`, kind: 'exterior', type: 'EXT-400', axis: 'x', rect: [0, 0, 10400, 400], layers: EXT_IN_HIGH, status: 'project' },
      { id: `${id}.N`, kind: 'exterior', type: 'EXT-400', axis: 'x', rect: [0, 8000, 10400, 8400], layers: EXT_IN_LOW, status: 'measured' },
      { id: `${id}.W`, kind: 'exterior', type: 'EXT-400', axis: 'y', rect: [0, 400, 400, 8000], layers: EXT_IN_HIGH, status: 'project' },
      { id: `${id}.E`, kind: 'exterior', type: 'EXT-400', axis: 'y', rect: [10000, 400, 10400, 8000], layers: EXT_IN_LOW, status: 'project' },
      { id: `${id}.P1`, kind: 'partition', type: 'PART-120', axis: 'y', rect: [5000, 400, 5120, 8000], layers: PARTITION, top: ceiling, status: 'project' },
    ],
    openings: [],
    rooms: [
      { id: r(1), number: n * 10 + 1, name: n ? 'Pokój na poddaszu' : 'Salon', polygon: [[400, 8000], [400, 400], [5000, 400], [5000, 8000]], clearHeight: ceiling, status: 'project' },
      { id: r(2), number: n * 10 + 2, name: n ? 'Sypialnia na poddaszu' : 'Kuchnia', polygon: [[5120, 8000], [5120, 400], [10000, 400], [10000, 8000]], clearHeight: ceiling, status: 'project' },
    ],
    ...extra,
  };
}

export const GROUND_SPEC: RectPlanSpec = {
  ...storey('L0', 'Parter', 0, 2600, 2800, 0),
  openings: [
    { id: 'W1', host: 'L0.S', kind: 'window', along: 1500, width: 1200, sill: 900, head: 2100, rooms: ['R01'], status: 'project' },
    { id: 'W2', host: 'L0.S', kind: 'window', along: 7000, width: 1500, sill: 900, head: 2100, rooms: ['R02'], status: 'ordered' },
    { id: 'W3', host: 'L0.E', kind: 'window', along: 3000, width: 1200, sill: 900, head: 2100, rooms: ['R02'], status: 'project' },
    { id: 'D0', host: 'L0.N', kind: 'door', along: 2000, width: 1000, sill: 0, head: 2100, rooms: ['R01'], status: 'measured' },
    { id: 'D1', host: 'L0.P1', kind: 'door', along: 3000, width: 900, sill: 0, head: 2050, rooms: ['R01', 'R02'], status: 'assumed' },
  ],
};
export const ATTIC_SPEC: RectPlanSpec = {
  ...storey('L1', 'Poddasze', 3050, 2500, 1200, 1),
  openings: [
    { id: 'W11', host: 'L1.W', kind: 'window', along: 3000, width: 900, sill: 300, head: 1100, rooms: ['R11'], status: 'project' },
    { id: 'D11', host: 'L1.P1', kind: 'door', along: 5000, width: 800, sill: 0, head: 2000, rooms: ['R11', 'R12'], status: 'project' },
  ],
};

export const groundFloor = (): PlanSolution => planFromRects(GROUND_SPEC);
export const attic = (): PlanSolution => planFromRects(ATTIC_SPEC);
export const twoStoreys = (): PlanSolution[] => [attic(), groundFloor()];          // deliberately unsorted

export const AUTHORED: AuthoredBuilding = {
  roofs: [{ id: 'RF1', level: 'L1', kind: 'gable', pitchDeg: { value: 40, status: 'project' }, overhang: { value: 500, status: 'project' }, ridgeAxis: 'x' }],
  stairs: [{ id: 'ST1', from: 'L0', to: 'L1', kind: 'straight', path: [[1000, 1500], [1000, 5660]], width: { value: 900, status: 'project' }, going: { value: 260, status: 'project' } }],
};
