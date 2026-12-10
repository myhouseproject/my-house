// Synthetic, anonymised fixtures (owner decision 2026-12-01: no real house data in the repository).
//   'two rooms (document/2 parts)': 9 × 6 m axis rectangle, 300 mm exterior walls, a 120 mm partition with a
//     door, two windows – stored in the R0 v1 shapes and migrated on load (exercises the v1 → v2 migration);
//   'two rooms': the same plan in the v2 shape (migrated), with a driving dimension (R01 clear width);
//   'L-shaped layered plan': kernel/fixtures lShapedPlan – layered walls, L joins, node walls, separator, niche,
//     (its slab, roof and stair are ignored here: the building model owns them).
import type { ComponentTypePlugin, FixtureSet, Json, LoadedComponent, Param, Parts, PartRef } from '../../sdk';
import { param, partRefs } from '../../sdk';
import type { PlanModel, PValue } from '../../kernel';
import { lShapedPlan } from '../../kernel/fixtures';
import { migrateOpenings1to2, migrateRooms1to2, migrateWalls1to2 } from './migrate';
import type { LevelsPart, Opening, OpeningsPart, Room, RoomsPart, Wall, Wall2, WallsPart, WallsPart2 } from './model';
import { ANNOTATIONS, ISSUES, LEVELS, OPENINGS, ROOMS, WALLS } from './model';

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

/** document/2 (v1) parts of the synthetic two-room plan. */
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
    opening('O1', 'window', 'S', 1800, 2900, 900, 2100, [1]),   // sized to pass WT daylight 1:8 (nightly treats "To fix" as a finding)
    opening('O2', 'window', 'E', 2000, 2300, 900, 2100, [2]),
  ],
};
export const DEMO_ROOMS: RoomsPart = {
  rooms: [
    { ...room('R01', 1, 'Pokój dzienny', 150, 150, 4940, 5850, [['W', 1], ['N', 1], ['P1', -1], ['S', -1]]), reported_area_m2: 27.3 },
    room('R02', 2, 'Sypialnia', 5060, 150, 8850, 5850, [['P1', 1], ['N', 1], ['E', -1], ['S', -1]]),
  ],
};
export const DEMO_LEVELS: LevelsPart = { levels: [{ id: 'L0', name: 'Parter', elevation_mm: 0, ceiling_mm: 2600, wall_top_mm: 2700, slab_thickness_mm: 250 }] };
const ISSUES_DEMO = { issues: [{ id: 'I1', topic: 'Wysokość nadproża D1 do pomiaru', priority: 'low' }] };
const EMPTY_ANN = { annotations: [] };

/** The two-room plan in the document/2 shape (v1 walls/openings/rooms). */
export const legacyParts = (): Parts => ({
  [WALLS]: DEMO_WALLS as unknown as Json, [OPENINGS]: DEMO_OPENINGS as unknown as Json, [ROOMS]: DEMO_ROOMS as unknown as Json,
  [LEVELS]: DEMO_LEVELS as unknown as Json, [ISSUES]: ISSUES_DEMO, [ANNOTATIONS]: EMPTY_ANN,
});

/** The two-room plan in the v2 shape: migrated, plus a measured clear width (driving dimension). */
export const demoParts = (): Parts => {
  const walls = migrateWalls1to2(DEMO_WALLS as unknown as Json) as unknown as WallsPart2;
  // R01 clear width measured between finished faces (consistent with the geometry: residual 0, drives P1)
  walls.dimensions = [{ id: 'WYM1', a: { wall: 'W', side: 1, face: 'finish' }, b: { wall: 'P1', side: -1, face: 'finish' }, axis: 'x', target: param(4790, 'measured', { expression: '479cm', on: '2026-01-12' }) }];
  return {
    [WALLS]: walls as unknown as Json, [OPENINGS]: migrateOpenings1to2(DEMO_OPENINGS as unknown as Json), [ROOMS]: migrateRooms1to2(DEMO_ROOMS as unknown as Json),
    [LEVELS]: DEMO_LEVELS as unknown as Json, [ISSUES]: ISSUES_DEMO, [ANNOTATIONS]: EMPTY_ANN,
  };
};

const toParam = (p: PValue): Param => param(p.value, p.status);
/** v2 parts from a kernel PlanModel (fixtures, tests). */
export function partsFromModel(m: PlanModel): Parts {
  const end = (e: PlanModel['walls'][number]['start']): Wall2['start'] => ('at' in e ? { at: toParam(e.at) } : 'pt' in e ? { pt: [toParam(e.pt[0]), toParam(e.pt[1])] } : 'node' in e ? { node: e.node } : { attach: e.attach });
  const walls: WallsPart2 = {
    types: m.types.map(t => ({ id: t.id, name: t.name, priority: t.priority, layers: t.layers.map(l => ({ name: l.name, material: l.material, fn: l.fn, thickness: toParam(l.thickness) })) })),
    nodes: m.nodes.map(n => ({ id: n.id, at: [toParam(n.at[0]), toParam(n.at[1])] })),
    walls: m.walls.map(w => ({
      id: w.id, group: w.group, kind: w.kind, level: m.level.id, type: w.type, ...(w.axis ? { axis: w.axis } : {}), ...(w.line ? { line: toParam(w.line) } : {}),
      reference: w.reference, start: end(w.start), end: end(w.end), base: toParam(w.base), top: toParam(w.top),
      ...(w.layerOverrides ? { layers: Object.fromEntries(Object.entries(w.layerOverrides).map(([k, v]) => [k, toParam(v)])) } : {}), provenance: prov,
    })),
    frozen_walls: m.frozen.map(f => ({ id: f.id, group: f.id, kind: f.kind, level: m.level.id, footprint_mm: f.footprint, z_bottom_mm: f.base, z_top_mm: f.top, reason: f.reason, provenance: { status: f.status } })),
    dimensions: m.dimensions.map(d => ({ id: d.id, a: d.a, b: d.b, axis: d.axis, target: toParam(d.target), ...(d.drives ? { drives: d.drives } : {}) })),
  };
  return {
    [WALLS]: walls as unknown as Json,
    [OPENINGS]: { openings: m.openings.map(o => ({
      id: o.id, kind: o.kind, level: m.level.id, host: o.host, ...('along' in o.from ? { along: toParam(o.from.along) } : { corner: { corner: o.from.corner, offset: toParam(o.from.offset) } }),
      width: toParam(o.width), sill: toParam(o.sill), head: toParam(o.head), ...(o.depth ? { depth: toParam(o.depth) } : {}), ...(o.swing ? { swing: o.swing } : {}), ...(o.side ? { side: o.side } : {}), provenance: prov,
    })) } as unknown as Json,
    [ROOMS]: { rooms: m.rooms.map(r => ({ id: r.id, number: r.number, name: r.name, level: m.level.id, seed: r.seed, ...(r.clearHeight ? { clear_height: toParam(r.clearHeight) } : {}), ...(r.s1 ? { s1: r.s1 } : {}), provenance: prov })), separators: m.separators } as unknown as Json,
    [LEVELS]: { levels: [{ id: m.level.id, name: m.level.name, elevation_mm: m.level.elevation.value, ceiling_mm: m.level.ceiling.value, wall_top_mm: m.level.wallTop.value, slab_thickness_mm: m.level.slab.value }] },
    [ISSUES]: { issues: [] },
    [ANNOTATIONS]: { annotations: [] },
  };
}

export const demoComponent = (plugin: ComponentTypePlugin, id = 'plan-l0', parts: Parts = demoParts(), refs?: PartRef[]): LoadedComponent => ({
  component: {
    schema: 'myhouse.component/1', id, workspace: 'demo', type: { id: plugin.manifest.id, version: plugin.manifest.version }, name: 'Rzut parteru',
    parts: refs ?? partRefs(plugin), settings: { level: 'L0' }, connectors: [],
    lifecycle: { created: { at: '2026-01-12T09:00:00Z', by: 'owner' }, modified: { at: '2026-01-12T09:00:00Z', by: 'owner' } },
  },
  parts,
});

/** PartRefs of a component stored by R0 (walls/openings/rooms at version 1). */
export const legacyRefs = (plugin: ComponentTypePlugin): PartRef[] => partRefs(plugin).map(r => ([WALLS, OPENINGS, ROOMS].includes(r.path) ? { ...r, schema: `${r.path}/1` } : r));

export const fixtures = (plugin: ComponentTypePlugin) => async (): Promise<FixtureSet> => ({
  cases: [
    { name: 'two rooms, door and windows', component: demoComponent(plugin), inputs: {} },
    { name: 'two rooms (document/2 parts, migrated on load)', component: demoComponent(plugin, 'plan-legacy', legacyParts(), legacyRefs(plugin)), inputs: {} },
    { name: 'L-shaped layered plan', component: demoComponent(plugin, 'plan-l', partsFromModel(lShapedPlan())), inputs: {} },
  ],
});
