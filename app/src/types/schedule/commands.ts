// Schedule commands – the catalogue (type, schema, describe, examples). Expressions are checked against the semantic
// model schema when a command applies (the bodies in commands.impl.ts, a lazy chunk – boot budget), so an invalid one
// never gets stored.
import { z } from 'zod';
import type { Parts } from '../../sdk';
import { defineCommand, lazyCommandBodies, readPart, withPart } from '../../sdk';
import { TEMPLATE_DEFS, normalizeDef } from './compute';
import { FieldFilter, SCHEDULE, SchedulePart, ScheduleColumn, TEMPLATES, type Template } from './model';

export const bodies = lazyCommandBodies('Schedule commands', () => import('./commands.impl'));
export const part = (parts: Readonly<Parts>): SchedulePart => normalizeDef(readPart<SchedulePart>(parts, SCHEDULE));
export const put = (parts: Readonly<Parts>, p: SchedulePart): Parts => withPart(parts, SCHEDULE, p);
const tplLabel = (t: Template, l: 'pl' | 'en') => TEMPLATE_DEFS[t].label[l];

export const setTitle = defineCommand<{ title: string }>({
  type: 'schedule.setTitle',
  schema: z.object({ title: z.string().min(1).max(200) }),
  apply: bodies.apply('schedule.setTitle'),
  describe: (p, l) => (l === 'pl' ? `Tytuł: ${p.title}` : `Title: ${p.title}`),
  examples: () => [{ title: 'Zestawienie powierzchni – parter' }],
});

/** Legacy (R0) sort switch, kept for old command logs. */
export const setSort = defineCommand<{ sort: 'number' | 'area' }>({
  type: 'schedule.setSort',
  schema: z.object({ sort: z.enum(['number', 'area']) }),
  apply: bodies.apply('schedule.setSort'),
  describe: (p, l) => (l === 'pl' ? `Sortuj wg ${p.sort === 'area' ? 'pola' : 'numeru'}` : `Sort by ${p.sort}`),
  examples: () => [{ sort: 'area' as const }, { sort: 'number' as const }],
});

export const sortBy = defineCommand<{ column: string; dir: 'asc' | 'desc' }>({
  type: 'schedule.sortBy',
  schema: z.object({ column: z.string().min(1).max(40), dir: z.enum(['asc', 'desc']) }),
  apply: bodies.apply('schedule.sortBy'),
  describe: (p, l) => (l === 'pl' ? `Sortuj wg ${p.column} ${p.dir === 'asc' ? 'rosnąco' : 'malejąco'}` : `Sort by ${p.column} ${p.dir === 'asc' ? 'ascending' : 'descending'}`),
  examples: () => [{ column: 'area_m2', dir: 'desc' as const }, { column: 'name', dir: 'asc' as const }],
});

export const setTemplate = defineCommand<{ template: Template }>({
  type: 'schedule.setTemplate',
  schema: z.object({ template: z.enum(TEMPLATES) }),
  apply: bodies.apply('schedule.setTemplate'),
  describe: (p, l) => (l === 'pl' ? `Szablon zestawienia: ${tplLabel(p.template, l)}` : `Schedule template: ${tplLabel(p.template, l)}`),
  examples: () => [{ template: 'openings' as const }, { template: 'rooms' as const }, { template: 'levels' as const }, { template: 'doors' as const }, { template: 'tiles' as const }],
});

export const setFilter = defineCommand<{ filter: string }>({
  type: 'schedule.setFilter',
  schema: z.object({ filter: z.string().max(2000) }),
  apply: bodies.apply('schedule.setFilter'),
  describe: (p, l) => (p.filter.trim() ? (l === 'pl' ? `Filtr: ${p.filter}` : `Filter: ${p.filter}`) : l === 'pl' ? 'Bez filtra' : 'No filter'),
  examples: parts => (part(parts).template === 'rooms' ? [{ filter: 'area_m2 > 10' }, { filter: '' }] : [{ filter: '' }]),
});

export const addColumn = defineCommand<z.input<typeof ScheduleColumn>>({
  type: 'schedule.addColumn',
  schema: ScheduleColumn,
  apply: bodies.apply('schedule.addColumn'),
  touches: p => [p.id],
  describe: (p, l) => (l === 'pl' ? `Kolumna obliczeniowa ${p.label.pl}: ${p.expr ?? p.measure}` : `Calculated column ${p.label.en}: ${p.expr ?? p.measure}`),
  examples: parts => (part(parts).template === 'rooms' ? [
    { id: 'tiles_m2', label: { pl: 'Płytki nad 1,2 m', en: 'Tiles above 1.2 m' }, expr: "sum(Surfaces.netArea_m2 where kind = 'wall') - perimeter_m * 1.2", unit: 'm²', digits: 2, total: 'sum' as const },
    { id: 'attic_m2', label: { pl: 'Pow. z regułą wysokości', en: 'Area, headroom rule' }, measure: 'room.areaAttic', unit: 'm²', digits: 2, total: 'sum' as const },
  ] : []),
});

export const removeColumn = defineCommand<{ id: string }>({
  type: 'schedule.removeColumn',
  schema: z.object({ id: z.string().min(1).max(40) }),
  apply: bodies.apply('schedule.removeColumn'),
  describe: (p, l) => (l === 'pl' ? `Usuń kolumnę ${p.id}` : `Remove column ${p.id}`),
  examples: parts => part(parts).columns.map(c => ({ id: c.id })),
});

export const showColumn = defineCommand<{ id: string; visible: boolean }>({
  type: 'schedule.showColumn',
  schema: z.object({ id: z.string().min(1).max(40), visible: z.boolean() }),
  apply: bodies.apply('schedule.showColumn'),
  describe: (p, l) => (l === 'pl' ? `${p.visible ? 'Pokaż' : 'Ukryj'} kolumnę ${p.id}` : `${p.visible ? 'Show' : 'Hide'} column ${p.id}`),
  examples: () => [{ id: 'volume_m3', visible: false }, { id: 'volume_m3', visible: true }],
});

export const setTotals = defineCommand<{ on: boolean }>({
  type: 'schedule.setTotals',
  schema: z.object({ on: z.boolean() }),
  apply: bodies.apply('schedule.setTotals'),
  describe: (p, l) => (l === 'pl' ? (p.on ? 'Pokaż sumy' : 'Bez sum') : p.on ? 'Show totals' : 'No totals'),
  examples: () => [{ on: false }, { on: true }],
});

/** OUT-SCHED-010: totals and subtotals above (top) or below the rows. */
export const setTotalsTop = defineCommand<{ top: boolean }>({
  type: 'schedule.setTotalsTop',
  schema: z.object({ top: z.boolean() }),
  apply: bodies.apply('schedule.setTotalsTop'),
  describe: (p, l) => (l === 'pl' ? (p.top ? 'Sumy nad wierszami' : 'Sumy pod wierszami') : p.top ? 'Totals above the rows' : 'Totals below the rows'),
  examples: () => [{ top: true }, { top: false }],
});

export const allColumnIds = (m: SchedulePart) => [...TEMPLATE_DEFS[m.template].columns.map(c => c.id), ...m.columns.map(c => c.id)];

/** E26-F01-S03: group by up to three columns (Level ▸ Room); subtotals per group. */
export const setGroupBy = defineCommand<{ columns: string[] }>({
  type: 'schedule.setGroupBy',
  schema: z.object({ columns: z.array(z.string().min(1).max(40)).max(3) }),
  apply: bodies.apply('schedule.setGroupBy'),
  describe: (p, l) => (p.columns.length ? (l === 'pl' ? `Grupuj wg ${p.columns.join(' ▸ ')}` : `Group by ${p.columns.join(' ▸ ')}`) : l === 'pl' ? 'Bez grupowania' : 'No grouping'),
  examples: parts => (part(parts).template === 'rooms' ? [{ columns: ['level', 'room'] }, { columns: [] }] : [{ columns: [] }]),
  fuzz: (parts, rng) => { const ids = allColumnIds(part(parts)); return [{ columns: rng.bool(0.3) ? [] : [rng.pick(ids), ...(rng.bool() ? [rng.pick(ids)] : [])] }]; },
});

/** Field-list filters (replace all). */
export const setFieldFilters = defineCommand<{ filters: z.infer<typeof FieldFilter>[] }>({
  type: 'schedule.setFieldFilters',
  schema: z.object({ filters: z.array(FieldFilter).max(20) }),
  apply: bodies.apply('schedule.setFieldFilters'),
  describe: (p, l) => (p.filters.length ? (l === 'pl' ? 'Filtry: ' : 'Filters: ') + p.filters.map(f => `${f.column} ${f.op} ${f.value}`).join(', ') : l === 'pl' ? 'Bez filtrów pól' : 'No field filters'),
  examples: parts => (part(parts).template === 'rooms' ? [{ filters: [{ column: 'area_m2', op: '>' as const, value: 10 }] }, { filters: [] }] : [{ filters: [] }]),
  fuzz: (parts, rng) => { const ids = allColumnIds(part(parts)); return [{ filters: rng.bool(0.3) ? [] : [{ column: rng.pick(ids), op: rng.pick(['=', '!=', '<', '>', 'contains'] as const), value: rng.bool() ? rng.int(0, 50) : rng.pick(['R01', 'L0', 'okno', '']) }] }]; },
});

/** Column order from the field list (drag, or the up/down buttons as the non-drag alternative). */
export const setOrder = defineCommand<{ order: string[] }>({
  type: 'schedule.setOrder',
  schema: z.object({ order: z.array(z.string().min(1).max(40)).max(60) }),
  apply: bodies.apply('schedule.setOrder'),
  describe: (_p, l) => (l === 'pl' ? 'Kolejność kolumn' : 'Column order'),
  examples: parts => [{ order: [...allColumnIds(part(parts))].reverse() }, { order: [] }],
});

/** Finishes / tiles: which FinishLayout option (A/B/C); null = the active one. */
export const setOption = defineCommand<{ option: string | null }>({
  type: 'schedule.setOption',
  schema: z.object({ option: z.string().min(1).max(40).nullable() }),
  apply: bodies.apply('schedule.setOption'),
  describe: (p, l) => (p.option ? (l === 'pl' ? `Opcja ${p.option}` : `Option ${p.option}`) : l === 'pl' ? 'Opcja aktywna' : 'Active option'),
  examples: () => [{ option: 'B' }, { option: null }],
});

export const commands = [setTitle, setSort, sortBy, setTemplate, setFilter, addColumn, removeColumn, showColumn, setTotals, setTotalsTop, setGroupBy, setFieldFilters, setOrder, setOption];
