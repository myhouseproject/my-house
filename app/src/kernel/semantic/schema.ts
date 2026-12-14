// The semantic model schema (E11-F05-S01): entity tables, their typed columns and named relationships.
// The frozen `SemanticTables` (kernel/api.ts) is the core; this module declares the columns R1 adds on top (all
// additive, see docs/dev/INTERFACE_REQUESTS.md "R1 – B kernel-building") and is what the measure language
// type-checks against.
import type { SemanticTables, Status } from '../api';

export type ColumnType = 'number' | 'string' | 'list' | 'status';
export interface TableSchema { key: string; columns: Record<string, ColumnType>; label: { en: string; pl: string } }
/** A navigation from a row of `from` to the rows of `to` whose `toColumn` equals (or, for lists, contains / is
 *  contained in) the row's `fromColumn`. `many` = the navigation yields a set of rows (1:n or n:n). */
export interface Relationship { name: string; from: string; to: string; fromColumn: string; toColumn: string; many: boolean; cardinality: '1:n' | 'n:1' | 'n:n' }

type Row<T> = T & { status: Status };
/** Tables published by the Building model: the frozen core plus additive columns and two extra tables. */
export interface SemanticTablesEx {
  Levels: (SemanticTables['Levels'][number] & { ceiling_mm: number; wallTop_mm: number; slab_mm: number })[];
  Rooms: (SemanticTables['Rooms'][number] & { area_h220_m2: number; area_h140_220_m2: number; area_h0_140_m2: number })[];
  Walls: (SemanticTables['Walls'][number] & { group: string; volume_m3: number; stage: string })[];
  Surfaces: (SemanticTables['Surfaces'][number] & { level: string; wall: string; side: number })[];
  Openings: (SemanticTables['Openings'][number] & { level: string; head_mm: number; label: string; stage: string })[];
  Slabs: (SemanticTables['Slabs'][number] & { id: string; thickness_mm: number; holes: number; stage: string })[];
  Roofs: (SemanticTables['Roofs'][number] & { id: string; level: string; kind: string; area_m2: number; ridge_mm: number; stage: string })[];
  RoofPlanes: Row<{ urn: string; id: string; roof: string; level: string; kind: string; area_m2: number; slopeArea_m2: number; pitchDeg: number; buildup_mm: number; stage: string }>[];
  WallLayers: Row<{ urn: string; wall: string; level: string; name: string; material: string; fn: string; thickness_mm: number; length_m: number; height_m: number; area_m2: number; volume_m3: number; stage: string }>[];
  Stairs: Row<{ urn: string; id: string; level: string; to: string; kind: string; risers: number; riser_mm: number; going_mm: number; width_mm: number; stage: string }>[];
}
export type TableNameEx = keyof SemanticTablesEx;

const n = 'number' as const, s = 'string' as const, l = 'list' as const, st = 'status' as const;
export const TABLES: Record<TableNameEx, TableSchema> = {
  Levels: { key: 'id', label: { en: 'Levels', pl: 'Kondygnacje' }, columns: { id: s, name: s, elevation_mm: n, ceiling_mm: n, wallTop_mm: n, slab_mm: n, status: st } },
  Rooms: { key: 'urn', label: { en: 'Rooms', pl: 'Pomieszczenia' }, columns: { urn: s, id: s, number: n, name: s, level: s, area_m2: n, perimeter_m: n, clearHeight_mm: n, volume_m3: n, area_h220_m2: n, area_h140_220_m2: n, area_h0_140_m2: n, status: st } },
  Walls: { key: 'urn', label: { en: 'Walls', pl: 'Ściany' }, columns: { urn: s, id: s, group: s, level: s, type: s, kind: s, length_m: n, height_m: n, thickness_mm: n, grossArea_m2: n, netArea_m2: n, volume_m3: n, stage: s, status: st } },
  Surfaces: { key: 'urn', label: { en: 'Surfaces', pl: 'Powierzchnie' }, columns: { urn: s, room: s, level: s, kind: s, wall: s, side: n, grossArea_m2: n, netArea_m2: n, openingsArea_m2: n, perimeter_m: n, width_mm: n, height_mm: n, status: st } },
  Openings: { key: 'urn', label: { en: 'Openings', pl: 'Otwory' }, columns: { urn: s, id: s, kind: s, host: s, level: s, label: s, width_mm: n, height_mm: n, sill_mm: n, head_mm: n, area_m2: n, rooms: l, stage: s, status: st } },
  Slabs: { key: 'urn', label: { en: 'Slabs', pl: 'Stropy' }, columns: { urn: s, id: s, level: s, thickness_mm: n, holes: n, area_m2: n, volume_m3: n, stage: s, status: st } },
  Roofs: { key: 'urn', label: { en: 'Roofs', pl: 'Dachy' }, columns: { urn: s, id: s, level: s, kind: s, area_m2: n, slopeArea_m2: n, pitchDeg: n, ridge_mm: n, stage: s, status: st } },
  RoofPlanes: { key: 'urn', label: { en: 'Roof planes', pl: 'Połacie dachu' }, columns: { urn: s, id: s, roof: s, level: s, kind: s, area_m2: n, slopeArea_m2: n, pitchDeg: n, buildup_mm: n, stage: s, status: st } },
  WallLayers: { key: 'urn', label: { en: 'Wall layers', pl: 'Warstwy ścian' }, columns: { urn: s, wall: s, level: s, name: s, material: s, fn: s, thickness_mm: n, length_m: n, height_m: n, area_m2: n, volume_m3: n, stage: s, status: st } },
  Stairs: { key: 'urn', label: { en: 'Stairs', pl: 'Schody' }, columns: { urn: s, id: s, level: s, to: s, kind: s, risers: n, riser_mm: n, going_mm: n, width_mm: n, stage: s, status: st } },
};

const rel = (name: string, from: TableNameEx, to: TableNameEx, fromColumn: string, toColumn: string, cardinality: Relationship['cardinality']): Relationship =>
  ({ name, from, to, fromColumn, toColumn, cardinality, many: cardinality !== 'n:1' });

export const RELATIONSHIPS: Relationship[] = [
  rel('Rooms', 'Levels', 'Rooms', 'id', 'level', '1:n'), rel('Walls', 'Levels', 'Walls', 'id', 'level', '1:n'),
  rel('Slabs', 'Levels', 'Slabs', 'id', 'level', '1:n'), rel('Roofs', 'Levels', 'Roofs', 'id', 'level', '1:n'),
  rel('Stairs', 'Levels', 'Stairs', 'id', 'level', '1:n'), rel('Openings', 'Levels', 'Openings', 'id', 'level', '1:n'),
  rel('Level', 'Rooms', 'Levels', 'level', 'id', 'n:1'), rel('Surfaces', 'Rooms', 'Surfaces', 'urn', 'room', '1:n'),
  rel('Openings', 'Rooms', 'Openings', 'urn', 'rooms', 'n:n'),
  rel('Room', 'Surfaces', 'Rooms', 'room', 'urn', 'n:1'), rel('Wall', 'Surfaces', 'Walls', 'wall', 'urn', 'n:1'),
  rel('Level', 'Walls', 'Levels', 'level', 'id', 'n:1'), rel('Openings', 'Walls', 'Openings', 'urn', 'host', '1:n'),
  rel('Surfaces', 'Walls', 'Surfaces', 'urn', 'wall', '1:n'), rel('Layers', 'Walls', 'WallLayers', 'urn', 'wall', '1:n'),
  rel('Wall', 'Openings', 'Walls', 'host', 'urn', 'n:1'), rel('Rooms', 'Openings', 'Rooms', 'rooms', 'urn', 'n:n'),
  rel('Level', 'Openings', 'Levels', 'level', 'id', 'n:1'),
  rel('Wall', 'WallLayers', 'Walls', 'wall', 'urn', 'n:1'), rel('Level', 'Slabs', 'Levels', 'level', 'id', 'n:1'),
  rel('Level', 'Roofs', 'Levels', 'level', 'id', 'n:1'), rel('Level', 'Stairs', 'Levels', 'level', 'id', 'n:1'),
  rel('Planes', 'Roofs', 'RoofPlanes', 'urn', 'roof', '1:n'), rel('Roof', 'RoofPlanes', 'Roofs', 'roof', 'urn', 'n:1'), rel('Level', 'RoofPlanes', 'Levels', 'level', 'id', 'n:1'),
];

export const relationship = (from: string, name: string): Relationship | undefined => RELATIONSHIPS.find(r => r.from === from && r.name === name);
export const isTable = (name: string): name is TableNameEx => Object.prototype.hasOwnProperty.call(TABLES, name);

/** Relationship list in the SemanticModel@1.1 contract shape (one entry per declared direction 1:n / n:n). */
export const CONTRACT_RELATIONSHIPS = RELATIONSHIPS.filter(r => r.cardinality !== 'n:1' && !(r.cardinality === 'n:n' && r.from === 'Openings'))
  .map(r => ({ from: r.from, to: r.to, cardinality: (r.cardinality === 'n:n' ? 'n:n' : '1:n') as '1:n' | 'n:n', name: r.name, fromColumn: r.fromColumn, toColumn: r.toColumn }));
