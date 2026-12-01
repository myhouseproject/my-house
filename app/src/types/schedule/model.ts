// Schedule – settings part and private shapes of SemanticModel@1 / RoomSet@1 (consumed) and Table@1 (produced).
import { z } from 'zod';
import type { ReadingStatus } from '../../sdk';
import type * as Contract from '../../contracts';

export const SCHEDULE = 'schedule.yaml';
export const ICON = 'M4 4h16v16H4zM4 9h16M4 14h16M10 4v16';

export const SchedulePart = z.object({ sort: z.enum(['number', 'area']), title: z.string() });
export type SchedulePart = z.infer<typeof SchedulePart>;

export interface RoomSet {
  rooms: { urn: string; id: string; number: number; name: string; level: string; area_m2: number; perimeter_mm: number; clearHeight_mm: number;
    openings: { urn: string; width_mm: number; height_mm?: number; sill_mm?: number; head_mm?: number }[]; status: ReadingStatus }[];
}
export interface SemanticModel {
  tables: {
    Rooms: { urn: string; number: number; name: string; level: string; area_m2: number; perimeter_m: number; clearHeight_mm: number; status: ReadingStatus }[];
    Surfaces: { urn: string; room: string; kind: string; grossArea_m2: number; netArea_m2: number }[];
    Openings: { urn: string; rooms: string[] }[];
  };
}

export type Cell = string | number;
/** Table@1.1 payload: typed columns (PL/EN labels), rows { id (room URN), cells, status }, totals by column id. */
export interface Table {
  title: string;
  columns: { id: string; label: { pl: string; en: string }; type: 'string' | 'number'; unit?: string; digits?: number }[];
  rows: { id: string; cells: Record<string, Cell>; status?: ReadingStatus }[];
  totals: Record<string, Cell>;
  status?: ReadingStatus;
}
type Assert<T extends true> = T;
export type _TableFitsContract = Assert<Table extends Contract.Table ? true : false>;
