// Synthetic, anonymised fixture house "demo-house" – CODE ONLY (owner decision 2026-12-01: the repository holds
// no real address, prices, photos or project files). All numbers are invented; prices are round placeholders.
//
// Plan (mm, ground level L0):          y
//   R03 bathroom  0..2650 × 4000..6400  ↑   ┌──────┬──────────┐ 8000
//   R04 bedroom   2650..7000 × 5000..8000   │ R03  │   R04    │
//   R01 hall      0..2000 × 0..4000         ├──┬───┤──────────┤ 5000
//   R02 living    2000..7000 × 0..5000      │R1│   R02        │
//                                           └──┴──────────────┘ 0 → x
// The bathroom width was surveyed as "75+100+90cm" = 2650 mm; it has two windows and a door.
import { SITE_DEMO } from './site';
import type { Budget, Decision, Drawing2D, FileSet, GeometryBuilding, GeometryLevel, ImagePayload, LevelDefs, Measurements,
  PatternLibrary, PdfDocumentPayload, PdfPageSet, PlacementSet, ProductRef, Quantities, RoomRecord, RoomSet, RoomSheet, ScaledUnderlay,
  Scene3D, SemanticModel, ServicePointSet, SurfaceSet, Table, TypeLibrary, VariantSet } from '../index';
import type { FinishLayout } from '../r2';
import { polygonAreaMm2, polygonPerimeterMm } from '../building';

export const DEMO_WS = 'demo-house';
const u = (component: string, el: string) => `${DEMO_WS}/${component}#${el}`;
const fakeSha = (c: string) => c.repeat(64).slice(0, 64);
type P = [number, number];

const rect = (x0: number, y0: number, x1: number, y1: number): P[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

export const levelDefs: LevelDefs = {
  levels: [{ id: 'L0', name: 'Ground floor', elevation_mm: 0, ffl_mm: 0, ceiling_mm: 2600, slab_mm: 200 }],
};

/** Survey of the bathroom (spec-r03), shaped like today's doc/schema.ts Spec after measurementsFromSpec. */
export const measurements: Measurements = {
  spec: { id: 'spec-r03', source: 'demo-sketch', note: 'Synthetic survey for tests' },
  readings: [
    { key: 'r03_width_mm', label: 'Bathroom width (finished)', value_mm: 2650, status: 'measured', datum: 'finished', expression: '75+100+90cm', pin: [42, 61] },
    { key: 'r03_depth_mm', label: 'Bathroom depth (finished)', value_mm: 2400, status: 'measured', datum: 'finished', expression: '240cm', pin: [70, 35] },
    { key: 'r03_height_mm', label: 'Clear height', value_mm: 2550, status: 'measured', expression: '2,55m' },
    { key: 'w01_width_mm', label: 'Window W01 width', value_mm: 900, status: 'project' },
    { key: 'w01_sill_mm', label: 'Window W01 sill', value_mm: 1200, status: 'measured', expression: '120cm' },
    { key: 'w02_width_mm', label: 'Window W02 width', value_mm: 600, status: 'project' },
    { key: 'd01_width_mm', label: 'Door D01 width', value_mm: 800, status: 'ordered' },
    { key: 'd01_from_corner_mm', label: 'Door D01 from corner', value_mm: 150, status: 'to_verify', note: 'Check on site', pin: [12, 88] },
  ],
};

/** Measurements without to_verify readings (fresh survey). */
export const measurementsVerified: Measurements = {
  ...measurements,
  readings: measurements.readings.map(r => (r.status === 'to_verify' ? { ...r, status: 'measured' as const } : r)),
};

const roomRec = (id: string, number: number, name: string, polygon: P[], openings: RoomRecord['openings'], clearHeight_mm = 2600,
  status: RoomRecord['status'] = 'project'): RoomRecord => ({
  urn: u('model', id), number, name, level: 'L0', polygon,
  area_m2: polygonAreaMm2(polygon) / 1e6, perimeter_mm: polygonPerimeterMm(polygon), clearHeight_mm, openings, status,
});

export const rooms: RoomSet = {
  rooms: [
    roomRec('R01', 1, 'Hall', rect(0, 0, 2000, 4000), [{ urn: u('model', 'D00'), type: 'door', host: 'W-ext-S', width_mm: 1000, sill_mm: 0, head_mm: 2100 }]),
    roomRec('R02', 2, 'Living room', rect(2000, 0, 7000, 5000), [
      { urn: u('model', 'W10'), type: 'window', host: 'W-ext-E', width_mm: 1800, sill_mm: 850, head_mm: 2250 },
      { urn: u('model', 'P01'), type: 'passage', width_mm: 900 },
    ]),
    roomRec('R03', 3, 'Bathroom', rect(0, 4000, 2650, 6400), [
      { urn: u('model', 'W01'), type: 'window', host: 'W-ext-W', width_mm: 900, sill_mm: 1200, head_mm: 2100, label: 'W01' },
      { urn: u('model', 'W02'), type: 'window', host: 'W-ext-N', width_mm: 600, sill_mm: 1500, head_mm: 2100, label: 'W02' },
      { urn: u('model', 'D01'), type: 'door', host: 'P-int-3', width_mm: 800, sill_mm: 0, head_mm: 2050, label: 'D01' },
    ], 2550, 'measured'),
    roomRec('R04', 4, 'Bedroom', rect(2650, 5000, 7000, 8000), [
      { urn: u('model', 'W11'), type: 'window', host: 'W-ext-N', width_mm: 1500, sill_mm: 900, head_mm: 2250 },
      { urn: u('model', 'D02'), type: 'door', host: 'P-int-4', width_mm: 900, sill_mm: 0, head_mm: 2050 },
    ]),
  ],
};

export const surfaces: SurfaceSet = {
  surfaces: [
    { urn: u('model', 'R03.F'), room: u('model', 'R03'), kind: 'floor', polygon2d: rect(0, 0, 2650, 2400), holes: [], netArea_m2: 6.36, datum: 'finished', status: 'measured' },
    { urn: u('model', 'R03.S1'), room: u('model', 'R03'), kind: 'wall', polygon2d: rect(0, 0, 2650, 2550), holes: [], grossArea_m2: 6.7575, netArea_m2: 6.7575, status: 'measured' },
    { urn: u('model', 'R03.S2'), room: u('model', 'R03'), kind: 'wall', polygon2d: rect(0, 0, 2400, 2550), holes: [rect(750, 1200, 1650, 2100)], grossArea_m2: 6.12, netArea_m2: 5.31, status: 'measured' },
    { urn: u('model', 'R03.S3'), room: u('model', 'R03'), kind: 'wall', polygon2d: rect(0, 0, 2650, 2550), holes: [rect(1000, 1500, 1600, 2100)], grossArea_m2: 6.7575, netArea_m2: 6.3975, status: 'measured' },
    { urn: u('model', 'R03.S4'), room: u('model', 'R03'), kind: 'wall', polygon2d: rect(0, 0, 2400, 2550), holes: [rect(150, 0, 950, 2050)], grossArea_m2: 6.12, netArea_m2: 4.48, status: 'to_verify' },
    { urn: u('model', 'R03.W01.r1'), room: u('model', 'R03'), kind: 'reveal', polygon2d: rect(0, 0, 900, 150), holes: [], netArea_m2: 0.135, status: 'assumed' },
  ],
};

export const geometryLevel: GeometryLevel = {
  level: levelDefs.levels[0],
  walls: [
    { urn: u('plan', 'W-ext-S'), kind: 'wall_core', footprint: rect(-300, -300, 7300, 0), thickness_mm: 300, z_bottom_mm: 0, z_top_mm: 2800, status: 'project' },
    { urn: u('plan', 'W-ext-W'), kind: 'wall_core', footprint: rect(-300, 0, 0, 8000), thickness_mm: 300, z_bottom_mm: 0, z_top_mm: 2800, status: 'project' },
    { urn: u('plan', 'P-int-3'), kind: 'partition', footprint: rect(2650, 4000, 2750, 6400), thickness_mm: 100, z_bottom_mm: 0, z_top_mm: 2600, status: 'measured' },
  ],
  openings: [
    { urn: u('plan', 'W01'), type: 'window', host: u('plan', 'W-ext-W'), footprint: rect(-300, 4750, 0, 5650), width_mm: 900, sill_mm: 1200, head_mm: 2100, label: 'W01', status: 'project' },
    { urn: u('plan', 'D01'), type: 'door', host: u('plan', 'P-int-3'), footprint: rect(2650, 4150, 2750, 4950), width_mm: 800, sill_mm: 0, head_mm: 2050, label: 'D01', status: 'ordered' },
  ],
  rooms: rooms.rooms.map(r => ({ urn: r.urn, polygon: r.polygon, status: r.status })),
  slabs: [{ urn: u('plan', 'S0'), outline: rect(-300, -300, 7300, 8300), thickness_mm: 200, top_mm: 0, status: 'project' }],
};

export const geometryBuilding: GeometryBuilding = {
  levels: [geometryLevel],
  roofs: [{ urn: u('model', 'ROOF1'), outline: rect(-600, -600, 7600, 8600), pitchDeg: 35, ridge_mm: 7200, status: 'project' }],
  stairs: [],
  voids: [],
};

export const semanticModel: SemanticModel = {
  tables: {
    Levels: [{ id: 'L0', name: 'Ground floor', elevation_mm: 0, ffl_mm: 0 }],
    Rooms: rooms.rooms.map(r => ({ urn: r.urn, number: r.number, name: r.name, level: r.level, area_m2: r.area_m2, perimeter_m: r.perimeter_mm / 1000, status: r.status })),
    Surfaces: surfaces.surfaces.map(s => ({ urn: s.urn, room: s.room, kind: s.kind, netArea_m2: s.netArea_m2, status: s.status })),
  },
  relationships: [{ from: 'Rooms.urn', to: 'Surfaces.room', cardinality: '1:n' }],
  measures: [
    { id: 'room.area', label: { en: 'Floor area', pl: 'Powierzchnia podłogi' }, unit: 'm2', expr: 'sum(Rooms.area_m2)', grain: ['house', 'room'] },
    { id: 'room.netWallArea', label: { en: 'Net wall area', pl: 'Powierzchnia ścian netto' }, unit: 'm2', expr: "sum(Surfaces.netArea_m2 where kind = 'wall')", grain: ['room', 'surface'] },
  ],
};

export const fileSet: FileSet = {
  files: [
    { blob: 'blobs/demo/sketch-r03.jpg', name: 'sketch-r03.jpg', mime: 'image/jpeg', size: 123456, sha256: fakeSha('a') },
    { blob: 'blobs/demo/plan.pdf', name: 'plan.pdf', mime: 'application/pdf', size: 654321, sha256: fakeSha('b'), pages: 2 },
  ],
};

export const pdfPages: PdfPageSet = {
  pages: [
    { blob: 'blobs/demo/plan.pdf', page: 1, sizePt: [1190.55, 841.89], vector: true },
    { blob: 'blobs/demo/plan.pdf', page: 2, sizePt: [841.89, 595.28] },
  ],
};

export const underlay: ScaledUnderlay = {
  blob: 'blobs/demo/plan.pdf', page: 1, transform: [10, 0, -500, 0, -10, 9000, 0, 0, 1], crop: [0, 0, 1190, 841], opacity: 0.5,
  calibration: { a: [50, 100], b: [750, 100], distance_mm: 7000, residual_mm: 1.5 }, status: 'project',
};

export const productRef: ProductRef = {
  product: {
    urn: 'library/demo-tiles#T60120', sku: 'DEMO-60120', name: 'Demo porcelain 60×120', nominal: '60×120',
    actual_mm: { w: 598, h: 1198 }, thickness_mm: 9, pack: { pcs: 2, m2: 1.43 },
    prices: [{ amount: 100, currency: 'PLN', unit: 'm2', source: 'placeholder' }], assets: [],
  },
};

export const typeLibrary: TypeLibrary = {
  wallTypes: [
    { id: 'EXT300', name: 'External 300', layers: [{ material: 'plaster', thickness_mm: 15, function: 'finish' }, { material: 'block', thickness_mm: 240, function: 'structure' }, { material: 'render', thickness_mm: 45, function: 'finish' }] },
    { id: 'INT100', name: 'Partition 100', layers: [{ material: 'block', thickness_mm: 100, function: 'structure' }] },
  ],
  slabTypes: [{ id: 'SL200', name: 'Ground slab 200', layers: [{ material: 'concrete', thickness_mm: 200, function: 'structure' }] }],
  openingTypes: [{ id: 'WIN90', kind: 'window', width_mm: 900, height_mm: 900 }, { id: 'DR80', kind: 'door', width_mm: 800, height_mm: 2050 }],
};

export const patternLibrary: PatternLibrary = {
  patterns: [
    { id: 'grid', name: 'Grid', kind: 'grid', joint_mm: 2 },
    { id: 'brick-half', name: 'Brick ½', kind: 'brick', offset: 0.5, joint_mm: 2 },
    { id: 'herringbone', name: 'Herringbone', kind: 'herringbone', angleDeg: 45, joint_mm: 2 },
  ],
};

export const placements: PlacementSet = {
  placements: [
    { urn: u('furnishing-r03', 'WC'), product: 'library/demo-fixtures#WC1', room: u('model', 'R03'), transform: { x_mm: 2200, y_mm: 6000, z_mm: 0, rotDeg: 180 }, clearance_mm: 600, status: 'project' },
    { urn: u('furnishing-r03', 'BASIN'), product: 'library/demo-fixtures#B60', room: u('model', 'R03'), transform: { x_mm: 400, y_mm: 5600, z_mm: 850, rotDeg: 90 }, status: 'assumed' },
  ],
};

export const servicePoints: ServicePointSet = {
  points: [
    { urn: u('plumbing-r03', 'WC-WASTE'), kind: 'waste', room: u('model', 'R03'), surface: u('model', 'R03.S3'), position: [2200, 6400], height_mm: 0, status: 'project' },
    { urn: u('lighting-r03', 'L1'), kind: 'light', room: u('model', 'R03'), position: [1325, 5200], height_mm: 2550, circuit: 'C3', status: 'project' },
    { urn: u('lighting-r03', 'SW1'), kind: 'switch', room: u('model', 'R03'), surface: u('model', 'R03.S4'), position: [2650, 5050], height_mm: 1100, status: 'assumed' },
  ],
};

export const quantities: Quantities = {
  lines: [
    { id: 'tiles-floor', item: 'Floor tiles', product: productRef.product.urn, unit: 'm2', qty: 6.36, waste: 0.1, scope: [u('model', 'R03.F')], status: 'measured', derivation: 'R03.F netArea' },
    { id: 'tiles-walls', item: 'Wall tiles', product: productRef.product.urn, unit: 'm2', qty: 22.95, waste: 0.12, scope: [u('model', 'R03.S1'), u('model', 'R03.S2'), u('model', 'R03.S3'), u('model', 'R03.S4')], status: 'to_verify', derivation: 'sum(R03 walls netArea)' },
  ],
};

export const budget: Budget = {
  lines: [
    { id: 'b-tiles-floor', quantityRef: 'cladding-r03#tiles-floor', price: { amount: 100, unit: 'm2', currency: 'PLN' }, source: 'placeholder', total: 700, status: 'assumed' },
    { id: 'b-tiles-walls', quantityRef: 'cladding-r03#tiles-walls', price: { amount: 100, unit: 'm2', currency: 'PLN' }, source: 'placeholder', total: 2600, status: 'assumed' },
  ],
  totals: { net: 3300, currency: 'PLN' },
};

export const drawing: Drawing2D = {
  units: 'mm',
  layers: [{ id: 'walls', name: 'Walls', visible: true }, { id: 'dims', name: 'Dimensions', visible: true }],
  items: [
    { id: 'r03-outline', layer: 'walls', kind: 'polygon', points: rect(0, 4000, 2650, 6400), pick: u('model', 'R03') },
    { id: 'r03-width', layer: 'dims', kind: 'dimension', points: [[0, 6600], [2650, 6600]], text: '2650' },
  ],
};

export const table: Table = {
  columns: [{ id: 'number', label: 'No.', type: 'number' }, { id: 'name', label: 'Room', type: 'string' }, { id: 'area', label: 'Area', type: 'number', unit: 'm2' }],
  rows: rooms.rooms.map(r => ({ id: r.urn, cells: { number: r.number, name: r.name, area: Math.round(r.area_m2 * 100) / 100 } })),
};

export const scene: Scene3D = {
  units: 'm',
  nodes: [
    { id: 'root', name: 'demo-house' },
    { id: 'r03-floor', parent: 'root', geometry: { kind: 'box', params: { x: 2.65, y: 0.02, z: 2.4 } }, material: 'tile', pick: u('model', 'R03.F') },
  ],
  materials: [{ id: 'tile', color: '#e8e4dc', roughness: 0.4 }],
};

export const variants: VariantSet = {
  options: [
    { id: 'grid', label: 'Grid 60×120', ownerComponent: 'cladding-r03', summary: '18 tiles, 9 cuts', measures: { pieces: 18, cuts: 9 } },
    { id: 'brick-half', label: 'Brick ½', ownerComponent: 'cladding-r03', summary: '20 tiles, 12 cuts', measures: { pieces: 20, cuts: 12 } },
  ],
};

export const decision: Decision = { chosen: 'grid', approvals: [{ by: 'owner', at: '2026-01-01T00:00:00Z' }] };
export const image: ImagePayload = { blob: 'blobs/demo/render-r03.png', mime: 'image/png', width_px: 1920, height_px: 1080, caption: 'Synthetic render' };
export const pdfDocument: PdfDocumentPayload = { blob: 'blobs/demo/sheets-rev-a.pdf', pages: 3, title: 'Demo sheet set', revision: 'A' };

// ---- 1.1.0 examples (additive fields; the 1.0.0 payloads above stay valid for the 1.1.0 schemas too)
const r03 = rooms.rooms.find(r => r.urn.endsWith('#R03'))!;
export const geometryLevelV1_1: GeometryLevel = {
  ...geometryLevel,
  level: { ...geometryLevel.level, wall_top_mm: 2800 },
  walls: geometryLevel.walls.map((w, i) => (i === 0 ? { ...w, id: 'W-ext-S', axis: 'x' as const, rect: [-300, -300, 7300, 0] as [number, number, number, number], length_mm: 7600 } : w)),
  rooms: geometryLevel.rooms.map(r => (r.urn.endsWith('#R03') ? { ...r, id: 'R03', number: 3, name: 'Bathroom', area_m2: 6.36, clearHeight_mm: 2550 } : r)),
  frozen: [{ urn: u('plan', 'F01'), id: 'F01', kind: 'column', footprint: rect(6800, 7800, 7000, 8000), z_bottom_mm: 0, z_top_mm: 2800, status: 'measured' }],
};
export const roomsV1_1: RoomSet = {
  rooms: rooms.rooms.map(r => ({ ...r, id: r.urn.split('#')[1], openings: r.openings.map(o => ({ ...o, id: o.urn.split('#')[1], height_mm: (o.head_mm ?? 0) - (o.sill_mm ?? 0) })) })),
  status: 'project',
};
export const surfacesV1_1: SurfaceSet = {
  surfaces: surfaces.surfaces.map(f => (f.urn.endsWith('R03.S2')
    ? { ...f, openings: [{ urn: u('model', 'W01'), x: 750, y: 1200, w: 900, h: 900 }], perimeter_m: 9.9 }
    : f)),
};
export const tableV1_1: Table = {
  title: { pl: 'Zestawienie pomieszczeń', en: 'Room schedule' },
  columns: [{ id: 'number', label: { pl: 'Nr', en: 'No.' }, type: 'number', digits: 0 }, { id: 'name', label: 'Room', type: 'string' },
    { id: 'area', label: { pl: 'Pole', en: 'Area' }, type: 'number', unit: 'm2', digits: 2 }],
  rows: rooms.rooms.map(r => ({ id: r.urn, cells: { number: r.number, name: r.name, area: Math.round(r.area_m2 * 100) / 100 }, status: r.status })),
  totals: { area: Math.round(rooms.rooms.reduce((a, r) => a + r.area_m2, 0) * 100) / 100 },
};
export const sceneV1_1: Scene3D = {
  units: 'm',
  nodes: [
    { id: 'wall-s', geometry: { kind: 'box', min: [-0.3, -0.3, 0], max: [7.3, 0, 2.8] }, material: 'wall', layer: 'structure', pick: u('plan', 'W-ext-S') },
    { id: 'col', geometry: { kind: 'extrusion', outline: rect(6.8, 7.8, 7, 8), z0: 0, z1: 2.8 }, material: 'wall', layer: 'structure', pick: u('plan', 'F01') },
    { id: 'r03-floor', geometry: { kind: 'polygon', outline: rect(0, 4, 2.65, 6.4), z: 0.002 }, material: 'tile', layer: 'finishes', pick: u('model', 'R03') },
  ],
  materials: [{ id: 'wall', color: '#e9e5dd', roughness: 0.9 }, { id: 'tile', color: '#e8e4dc', roughness: 0.4, opacity: 1 }],
  bounds: [[-0.3, -0.3, 0], [7.3, 8, 2.8]],
  cut: 1.6,
};
export const roomSheet: RoomSheet = {
  room: { urn: r03.urn, id: 'R03', number: 3, name: r03.name, level: 'L0', polygon: r03.polygon, area_m2: r03.area_m2, perimeter_m: 10.1,
    clearHeight_mm: 2550, grossWall_m2: 25.755, netWall_m2: 23.865 },
  walls: r03.polygon.map((a, i) => { const b = r03.polygon[(i + 1) % r03.polygon.length]; const len = Math.hypot(b[0] - a[0], b[1] - a[1]); return { index: i + 1, from: a, to: b, length_mm: len, gross_m2: len * 2550 / 1e6 }; }),
  openings: roomsV1_1.rooms.find(r => r.urn === r03.urn)!.openings,
  readings: measurements.readings.slice(0, 2),
  status: 'measured',
};

/** One valid example payload per contract id at 1.0.0 (contract tests iterate this). */
/** Synthetic: one 2000×2400 wall tiled with 600×300 tiles (grid), one small cut column. */
export const finishLayout: FinishLayout = {
  options: [{ id: 'A', name: 'A', active: true }],
  finishes: [{
    surface: 'plan#R03.S1', room: 'plan#R03', option: 'A', outline: [[0, 0], [2000, 0], [2000, 2400], [0, 2400]], holes: [], startCorner: 'N1',
    bands: [{ id: 'B1', kind: 'tiles', product: 'tile-600x300', from_mm: 0, to_mm: 2400, pattern: 'grid', origin: [0, 0], rotationDeg: 0, joint: { width_mm: 2 } }],
    pieces: [
      { id: 'r0c0', outline: [[0, 0], [600, 0], [600, 300], [0, 300]], full: true, product: 'tile-600x300', rotationDeg: 0 },
      { id: 'r0c3', outline: [[1806, 0], [2000, 0], [2000, 300], [1806, 300]], full: false, product: 'tile-600x300', rotationDeg: 0, cut: { minDim_mm: 194, small: true, kind: 'straight' } },
    ],
    quantities: [{ product: 'tile-600x300', area_m2: 4.8, pieces: 32, fullPieces: 24, cutPieces: 8, smallCuts: 8, boxes: 4, wastePct: 10 }],
    status: 'project',
  }],
  status: 'project',
};

/** Synthetic: one site photo pinned in R03 with a measurement overlay. */
export const photoSet = { photos: [{ id: 'f1', urn: 'demo/photos#f1', blob: 'blobs/demo/f1.jpg', name: 'IMG_0001.jpg', mime: 'image/jpeg', takenAt: '2026-02-10T09:15:00', level: 'L0', pin: [1200, 900] as [number, number], heading_deg: 90, elements: ['plan#R03'], annotations: 1, tags: [], status: 'measured' as const }] };

export const demoHouse: Record<string, unknown> = {
  FileSet: fileSet, PdfPageSet: pdfPages, Measurements: measurements, ScaledUnderlay: underlay, LevelDefs: levelDefs,
  'Geometry.Level': geometryLevel, 'Geometry.Building': geometryBuilding, RoomSet: rooms, SurfaceSet: surfaces,
  SemanticModel: semanticModel, ProductRef: productRef, TypeLibrary: typeLibrary, PatternLibrary: patternLibrary,
  PlacementSet: placements, ServicePointSet: servicePoints, Quantities: quantities, Budget: budget, Drawing2D: drawing,
  Table: table, Scene3D: scene, VariantSet: variants, Decision: decision, Image: image, PdfDocument: pdfDocument,
  RoomSheet: roomSheet, FinishLayout: finishLayout, PhotoSet: photoSet,
  ...SITE_DEMO,
};

/** Examples using the fields added in later 1.x versions (validated against the latest version only). */
export const demoHouseLatest: Record<string, unknown> = {
  'Geometry.Level': geometryLevelV1_1, RoomSet: roomsV1_1, SurfaceSet: surfacesV1_1, Table: tableV1_1, Scene3D: sceneV1_1,
};
