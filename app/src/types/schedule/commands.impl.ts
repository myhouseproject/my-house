// Schedule commands – bodies (update) of the commands in commands.ts (the catalogue). A lazy chunk (boot budget): the
// editor imports it statically, the runtime loads it right after a workspace opens.
import { checkFilter, checkRow } from '../../kernel/measure/measure';
import { standardMeasures } from '../../kernel/measure';
import { body } from '../../sdk';
import { TEMPLATE_DEFS, columnUnit } from './compute';
import { checkUnits } from './units';
import { compileVirtual } from './virtual';
import { ScheduleColumn } from './model';
import { allColumnIds, bodies, part, put } from './commands';
import type * as C from './commands';

type P<K extends keyof typeof C> = (typeof C)[K] extends { apply: (c: never, p: never, payload: infer X) => unknown } ? X : never;

const impl = {
  'schedule.setTitle': body<P<'setTitle'>>({ update: (_ctx, parts, p) => put(parts, { ...part(parts), title: p.title }) }),
  'schedule.setSort': body<P<'setSort'>>({ update: (_ctx, parts, p) => put(parts, { ...part(parts), sort: p.sort === 'area' ? { column: 'area_m2', dir: 'desc' } : { column: 'number', dir: 'asc' } }) }),
  'schedule.sortBy': body<P<'sortBy'>>({ update: (_ctx, parts, p) => put(parts, { ...part(parts), sort: { column: p.column, dir: p.dir } }) }),
  'schedule.setTemplate': body<P<'setTemplate'>>({ update: (_ctx, parts, p) => {
    const m = part(parts), d = TEMPLATE_DEFS[p.template];
    // E26-F01-S06: a template creates a pre-configured schedule (columns, grouping, sort, hidden helper columns)
    return put(parts, { ...m, template: p.template, title: d.title.en, sort: d.sort ?? (p.template === 'rooms' ? { column: 'number', dir: 'asc' } : { column: d.columns[0].id, dir: 'asc' }),
      filter: '', columns: [], hidden: [...(d.hidden ?? [])], groupBy: [...(d.groupBy ?? [])], filters: [], order: [] });
  } }),
  'schedule.setFilter': body<P<'setFilter'>>({ update: (_ctx, parts, p) => {
    const m = part(parts), d = TEMPLATE_DEFS[m.template];
    if (p.filter.trim() && d.source && d.source !== 'semantic') throw new Error('W tym zestawieniu użyj filtrów pól');
    if (p.filter.trim()) { const c = checkFilter(p.filter, d.table); if (!c.ok) throw new Error(`${c.error.pl} (znak ${c.error.at + 1})`); }
    return put(parts, { ...m, filter: p.filter.trim() });
  } }),
  'schedule.addColumn': body<P<'addColumn'>>({ update: (_ctx, parts, p) => {
    const m = part(parts), tpl = TEMPLATE_DEFS[m.template];
    if (p.expr && tpl.source && tpl.source !== 'semantic') {
      try { compileVirtual(p.expr, tpl.columns.map(c => c.expr!)); } catch (e) { const err = (e as { error?: { pl: string; at: number } }).error; throw new Error(err ? `${err.pl} (znak ${err.at + 1})` : (e as Error).message); }
    } else if (p.expr) { const c = checkRow(p.expr, tpl.table); if (!c.ok) throw new Error(`${c.error.pl} (znak ${c.error.at + 1})`); }
    if (p.expr) { const u = checkUnits(p.expr, columnUnit(tpl), p.unit); if (!u.ok) throw new Error(`${u.error.pl}${u.error.at ? ` (znak ${u.error.at + 1})` : ''}`); }
    if (p.measure && !standardMeasures().some(x => x.id === p.measure)) throw new Error(`Nieznana miara ${p.measure}`);
    if (tpl.columns.some(c => c.id === p.id)) throw new Error(`Kolumna ${p.id} jest już w szablonie`);
    const col = ScheduleColumn.parse(p);
    return put(parts, { ...m, columns: m.columns.some(c => c.id === p.id) ? m.columns.map(c => (c.id === p.id ? col : c)) : [...m.columns, col] });
  } }),
  'schedule.removeColumn': body<P<'removeColumn'>>({ update: (_ctx, parts, p) => {
    const m = part(parts);
    if (!m.columns.some(c => c.id === p.id)) throw new Error(`Brak kolumny ${p.id}`);
    return put(parts, { ...m, columns: m.columns.filter(c => c.id !== p.id) });
  } }),
  'schedule.showColumn': body<P<'showColumn'>>({ update: (_ctx, parts, p) => {
    const m = part(parts), hidden = new Set(m.hidden);
    if (p.visible) hidden.delete(p.id); else hidden.add(p.id);
    return put(parts, { ...m, hidden: [...hidden].sort() });
  } }),
  'schedule.setTotals': body<P<'setTotals'>>({ update: (_ctx, parts, p) => put(parts, { ...part(parts), totals: p.on }) }),
  'schedule.setTotalsTop': body<P<'setTotalsTop'>>({ update: (_ctx, parts, p) => put(parts, { ...part(parts), totalsTop: p.top }) }),
  'schedule.setGroupBy': body<P<'setGroupBy'>>({ update: (_ctx, parts, p) => {
    const m = part(parts), ids = allColumnIds(m);
    const bad = p.columns.find(c => !ids.includes(c));
    if (bad) throw new Error(`Brak kolumny ${bad}`);
    return put(parts, { ...m, groupBy: [...new Set(p.columns)] });
  } }),
  'schedule.setFieldFilters': body<P<'setFieldFilters'>>({ update: (_ctx, parts, p) => {
    const m = part(parts), ids = allColumnIds(m);
    const bad = p.filters.find(f => !ids.includes(f.column));
    if (bad) throw new Error(`Brak kolumny ${bad.column}`);
    return put(parts, { ...m, filters: p.filters });
  } }),
  'schedule.setOrder': body<P<'setOrder'>>({ update: (_ctx, parts, p) => { const m = part(parts), ids = allColumnIds(m); return put(parts, { ...m, order: [...new Set(p.order.filter(id => ids.includes(id)))] }); } }),
  'schedule.setOption': body<P<'setOption'>>({ update: (_ctx, parts, p) => { const m = part(parts); const { option: _o, ...rest } = m; return put(parts, p.option ? { ...rest, option: p.option } : rest); } }),
};
bodies.install(impl);
