// Schedule commands: the definition (template, sort, filter, calculated columns, totals). Expressions are checked
// against the semantic model schema on apply, so an invalid one never gets stored.
import { z } from 'zod';
import { checkFilter, checkRow } from '../../kernel/measure/measure';
import { standardMeasures } from '../../kernel/measure';
import type { Parts } from '../../sdk';
import { defineCommand, readPart, withPart } from '../../sdk';
import { TEMPLATE_DEFS } from './compute';
import { SCHEDULE, SchedulePart, ScheduleColumn, TEMPLATES, type Template } from './model';

const part = (parts: Readonly<Parts>): SchedulePart => SchedulePart.parse(readPart<SchedulePart>(parts, SCHEDULE));
const put = (parts: Readonly<Parts>, p: SchedulePart): Parts => withPart(parts, SCHEDULE, p);
const tplLabel = (t: Template, l: 'pl' | 'en') => TEMPLATE_DEFS[t].label[l];

export const setTitle = defineCommand<{ title: string }>({
  type: 'schedule.setTitle',
  schema: z.object({ title: z.string().min(1).max(200) }),
  update: (_ctx, parts, p) => put(parts, { ...part(parts), title: p.title }),
  describe: (p, l) => (l === 'pl' ? `Tytuł: ${p.title}` : `Title: ${p.title}`),
  examples: () => [{ title: 'Zestawienie powierzchni – parter' }],
});

/** Legacy (R0) sort switch, kept for old command logs. */
export const setSort = defineCommand<{ sort: 'number' | 'area' }>({
  type: 'schedule.setSort',
  schema: z.object({ sort: z.enum(['number', 'area']) }),
  update: (_ctx, parts, p) => put(parts, { ...part(parts), sort: p.sort === 'area' ? { column: 'area_m2', dir: 'desc' } : { column: 'number', dir: 'asc' } }),
  describe: (p, l) => (l === 'pl' ? `Sortuj wg ${p.sort === 'area' ? 'pola' : 'numeru'}` : `Sort by ${p.sort}`),
  examples: () => [{ sort: 'area' as const }, { sort: 'number' as const }],
});

export const sortBy = defineCommand<{ column: string; dir: 'asc' | 'desc' }>({
  type: 'schedule.sortBy',
  schema: z.object({ column: z.string().min(1).max(40), dir: z.enum(['asc', 'desc']) }),
  update: (_ctx, parts, p) => put(parts, { ...part(parts), sort: { column: p.column, dir: p.dir } }),
  describe: (p, l) => (l === 'pl' ? `Sortuj wg ${p.column} ${p.dir === 'asc' ? 'rosnąco' : 'malejąco'}` : `Sort by ${p.column} ${p.dir === 'asc' ? 'ascending' : 'descending'}`),
  examples: () => [{ column: 'area_m2', dir: 'desc' as const }, { column: 'name', dir: 'asc' as const }],
});

export const setTemplate = defineCommand<{ template: Template }>({
  type: 'schedule.setTemplate',
  schema: z.object({ template: z.enum(TEMPLATES) }),
  update: (_ctx, parts, p) => {
    const m = part(parts);
    return put(parts, { ...m, template: p.template, title: TEMPLATE_DEFS[p.template].title.pl, sort: p.template === 'rooms' ? { column: 'number', dir: 'asc' } : { column: TEMPLATE_DEFS[p.template].columns[0].id, dir: 'asc' }, filter: '', columns: [], hidden: [] });
  },
  describe: (p, l) => (l === 'pl' ? `Szablon zestawienia: ${tplLabel(p.template, l)}` : `Schedule template: ${tplLabel(p.template, l)}`),
  examples: () => [{ template: 'openings' as const }, { template: 'rooms' as const }, { template: 'levels' as const }],
});

export const setFilter = defineCommand<{ filter: string }>({
  type: 'schedule.setFilter',
  schema: z.object({ filter: z.string().max(2000) }),
  update: (_ctx, parts, p) => {
    const m = part(parts);
    if (p.filter.trim()) { const c = checkFilter(p.filter, TEMPLATE_DEFS[m.template].table); if (!c.ok) throw new Error(`${c.error.pl} (znak ${c.error.at + 1})`); }
    return put(parts, { ...m, filter: p.filter.trim() });
  },
  describe: (p, l) => (p.filter.trim() ? (l === 'pl' ? `Filtr: ${p.filter}` : `Filter: ${p.filter}`) : l === 'pl' ? 'Bez filtra' : 'No filter'),
  examples: parts => (part(parts).template === 'rooms' ? [{ filter: 'area_m2 > 10' }, { filter: '' }] : [{ filter: '' }]),
});

export const addColumn = defineCommand<z.input<typeof ScheduleColumn>>({
  type: 'schedule.addColumn',
  schema: ScheduleColumn,
  update: (_ctx, parts, p) => {
    const m = part(parts), tpl = TEMPLATE_DEFS[m.template];
    if (p.expr) { const c = checkRow(p.expr, tpl.table); if (!c.ok) throw new Error(`${c.error.pl} (znak ${c.error.at + 1})`); }
    if (p.measure && !standardMeasures().some(x => x.id === p.measure)) throw new Error(`Nieznana miara ${p.measure}`);
    if (tpl.columns.some(c => c.id === p.id)) throw new Error(`Kolumna ${p.id} jest już w szablonie`);
    const col = ScheduleColumn.parse(p);
    return put(parts, { ...m, columns: m.columns.some(c => c.id === p.id) ? m.columns.map(c => (c.id === p.id ? col : c)) : [...m.columns, col] });
  },
  touches: p => [p.id],
  describe: (p, l) => (l === 'pl' ? `Kolumna obliczeniowa ${p.label.pl}: ${p.expr ?? p.measure}` : `Calculated column ${p.label.en}: ${p.expr ?? p.measure}`),
  examples: parts => (part(parts).template === 'rooms' ? [
    { id: 'tiles_m2', label: { pl: 'Płytki nad 1,2 m', en: 'Tiles above 1.2 m' }, expr: "sum(Surfaces.netArea_m2 where kind = 'wall') - perimeter_m * 1.2", unit: 'm²', digits: 2, total: 'sum' as const },
    { id: 'attic_m2', label: { pl: 'Pow. użytkowa (poddasze)', en: 'Usable (attic rule)' }, measure: 'room.areaAttic', unit: 'm²', digits: 2, total: 'sum' as const },
  ] : []),
});

export const removeColumn = defineCommand<{ id: string }>({
  type: 'schedule.removeColumn',
  schema: z.object({ id: z.string().min(1).max(40) }),
  update: (_ctx, parts, p) => {
    const m = part(parts);
    if (!m.columns.some(c => c.id === p.id)) throw new Error(`Brak kolumny ${p.id}`);
    return put(parts, { ...m, columns: m.columns.filter(c => c.id !== p.id) });
  },
  describe: (p, l) => (l === 'pl' ? `Usuń kolumnę ${p.id}` : `Remove column ${p.id}`),
  examples: parts => part(parts).columns.map(c => ({ id: c.id })),
});

export const showColumn = defineCommand<{ id: string; visible: boolean }>({
  type: 'schedule.showColumn',
  schema: z.object({ id: z.string().min(1).max(40), visible: z.boolean() }),
  update: (_ctx, parts, p) => {
    const m = part(parts), hidden = new Set(m.hidden);
    if (p.visible) hidden.delete(p.id); else hidden.add(p.id);
    return put(parts, { ...m, hidden: [...hidden].sort() });
  },
  describe: (p, l) => (l === 'pl' ? `${p.visible ? 'Pokaż' : 'Ukryj'} kolumnę ${p.id}` : `${p.visible ? 'Show' : 'Hide'} column ${p.id}`),
  examples: () => [{ id: 'volume_m3', visible: false }, { id: 'volume_m3', visible: true }],
});

export const setTotals = defineCommand<{ on: boolean }>({
  type: 'schedule.setTotals',
  schema: z.object({ on: z.boolean() }),
  update: (_ctx, parts, p) => put(parts, { ...part(parts), totals: p.on }),
  describe: (p, l) => (l === 'pl' ? (p.on ? 'Pokaż sumy' : 'Bez sum') : p.on ? 'Show totals' : 'No totals'),
  examples: () => [{ on: false }, { on: true }],
});

export const commands = [setTitle, setSort, sortBy, setTemplate, setFilter, addColumn, removeColumn, showColumn, setTotals];
