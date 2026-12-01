// Schedule – definition part and private shapes of SemanticModel@1 / RoomSet@1 (consumed) and Table@1 (produced).
import { z } from 'zod';
import type { ReadingStatus } from '../../sdk';
import type * as Contract from '../../contracts';

export const SCHEDULE = 'schedule.yaml';
export const ICON = 'M4 4h16v16H4zM4 9h16M4 14h16M10 4v16';

export const TEMPLATES = ['rooms', 'openings', 'walls', 'surfaces', 'layers', 'levels'] as const;
export type Template = typeof TEMPLATES[number];

/** A calculated field: an expression of the measure language evaluated on each row of the template's table
 *  (e.g. on Rooms: "sum(Surfaces.netArea_m2 where kind = 'wall' and height_mm > 1200)"), or a standard measure
 *  evaluated at the row's room / level grain. */
export const ScheduleColumn = z.object({
  id: z.string().min(1).max(40).regex(/^[A-Za-z_][A-Za-z0-9_]*$/),
  label: z.object({ pl: z.string().min(1).max(80), en: z.string().min(1).max(80) }),
  expr: z.string().max(2000).optional(),
  measure: z.string().max(80).optional(),
  unit: z.string().max(10).optional(),
  digits: z.number().int().min(0).max(4).optional(),
  total: z.enum(['sum', 'none']).default('sum'),
}).refine(c => !!c.expr !== !!c.measure, { message: 'expr or measure (exactly one)' });
export type ScheduleColumn = z.infer<typeof ScheduleColumn>;

/** schedule.yaml v2 – the schedule's definition (E26-F01-S02). */
export const SchedulePart = z.object({
  title: z.string(),
  template: z.enum(TEMPLATES),
  sort: z.object({ column: z.string(), dir: z.enum(['asc', 'desc']) }),
  filter: z.string().max(2000).default(''),
  columns: z.array(ScheduleColumn).max(30).default([]),
  hidden: z.array(z.string()).default([]),
  totals: z.boolean().default(true),
});
export type SchedulePart = z.infer<typeof SchedulePart>;
/** v1 { sort: 'number' | 'area', title } → v2. */
export const migrateSchedulePart = {
  1: (old: unknown) => {
    const o = old as { sort?: string; title?: string };
    return { title: o.title ?? 'Zestawienie', template: 'rooms', sort: o.sort === 'area' ? { column: 'area_m2', dir: 'desc' } : { column: 'number', dir: 'asc' }, filter: '', columns: [], hidden: [], totals: true };
  },
};
export const emptySchedule = (): SchedulePart => ({ title: 'Zestawienie powierzchni', template: 'rooms', sort: { column: 'number', dir: 'asc' }, filter: '', columns: [], hidden: [], totals: true });

export interface RoomSet {
  rooms: { urn: string; id: string; number: number; name: string; level: string; area_m2: number; perimeter_mm: number; clearHeight_mm: number;
    openings: { urn: string; id?: string; type?: string; width_mm: number; height_mm?: number; sill_mm?: number; head_mm?: number }[]; status: ReadingStatus }[];
}
/** SemanticModel@1: tables of rows (the kernel's semantic tables); only what a schedule reads is typed. */
export interface SemanticModel { tables: Record<string, Record<string, unknown>[]>; status?: ReadingStatus }

export type Cell = string | number | null;
/** Table@1.1 payload: typed columns (PL/EN labels), rows { id (element URN), cells, status }, totals by column id. */
export interface Table {
  title: string;
  columns: { id: string; label: { pl: string; en: string }; type: 'string' | 'number'; unit?: string; digits?: number }[];
  rows: { id: string; cells: Record<string, Cell>; status?: ReadingStatus }[];
  totals: Record<string, Cell>;
  status?: ReadingStatus;
}
type Assert<T extends true> = T;
export type _TableFitsContract = Assert<Table extends Contract.Table ? true : false>;
