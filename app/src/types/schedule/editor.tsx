// Schedule editor (E26-F01-S02..S06), Power-BI-like: a field list (show/hide, drag or ↑↓ to reorder, base-table fields
// to add), "Grupuj wg" up to three levels (Level ▸ Room) with subtotals, field filters, the expression filter,
// calculated fields with live syntax + units checks (inline errors at the character), templates (rooms, doors, windows,
// finishes, tiles…). Every cell is consumed and read-only: ● marks assumed / to-verify values, hover shows the
// derivation chain, double-click opens the owning component with the element selected ("Edytuj u źródła").
import { Fragment, useMemo, useState, type DragEvent } from 'react';
import type { EditorProps } from '../../sdk';
import { frameOf, readPart } from '../../sdk';
import { Icon, ICONS, L, ProvenanceGlyph } from '../../sdk/ui';
import { checkFilter, checkRow } from '../../kernel/measure/measure';
import { SCHEDULE, TEMPLATES, type SchedulePart, type FieldFilter, type Table, type Template } from './model';
import { TEMPLATE_DEFS, availableFields, columnUnit, normalizeDef, toCsv } from './compute';
import { toXlsx } from './xlsx';
import { checkUnits, formatUnit } from './units';
import { compileVirtual } from './virtual';
import './schedule.css';

function download(name: string, data: BlobPart, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function ExprError({ error, locale }: { error: { pl: string; en: string; at: number } | null; locale: 'pl' | 'en' }) {
  if (!error) return null;
  return <p className="sc-err" role="alert">{error[locale]}{error.at ? ` · ${locale === 'pl' ? 'znak' : 'char'} ${error.at + 1}` : ''}</p>;
}

const STATUS_LABEL: Record<string, { pl: string; en: string }> = {
  measured: { pl: 'pomiar', en: 'measured' }, ordered: { pl: 'zamówienie', en: 'ordered' }, project: { pl: 'projekt', en: 'design' },
  assumed: { pl: 'założenie', en: 'assumed' }, to_verify: { pl: 'do sprawdzenia', en: 'to verify' }, derived: { pl: 'wyliczone', en: 'derived' },
};
const INPUT_OF: Record<string, string> = { semantic: 'semantic', finishes: 'finishes', tiles: 'finishes' };

export default function ScheduleEditor(props: EditorProps) {
  const { component, outputs, locale, dispatch, select, openComponent, project } = props;
  const t = L(locale);
  const ro = !!frameOf(props)?.readOnly;
  const def = normalizeDef(readPart<SchedulePart>(component.parts, SCHEDULE));
  const tpl = TEMPLATE_DEFS[def.template];
  const virtual = !!tpl.source && tpl.source !== 'semantic';
  const table = outputs.table as Table | undefined;
  const [filter, setFilter] = useState(def.filter);
  const [colLabel, setColLabel] = useState('');
  const [colExpr, setColExpr] = useState('');
  const [colUnit, setColUnit] = useState('');
  const [drag, setDrag] = useState<string | null>(null);
  const [nf, setNf] = useState<FieldFilter>({ column: tpl.columns[0].id, op: '=', value: '' });
  const run = (type: string, payload: unknown) => { if (!ro) dispatch(type, payload as never); };
  const filterCheck = useMemo(() => (!filter.trim() || virtual ? { ok: true as const } : checkFilter(filter, tpl.table)), [filter, tpl.table, virtual]);
  const colCheck = useMemo(() => {
    if (!colExpr.trim()) return null;
    if (virtual) { try { compileVirtual(colExpr, tpl.columns.map(c => c.expr!)); } catch (e) { const err = (e as { error?: { pl: string; en: string; at: number } }).error; if (err) return { ok: false as const, error: err }; } }
    else { const c = checkRow(colExpr, tpl.table); if (!c.ok) return c; }
    return checkUnits(colExpr, columnUnit(tpl), colUnit.trim() || undefined);
  }, [colExpr, colUnit, tpl, virtual]);
  const num = (v: unknown, d = 2) => (typeof v === 'number' ? v.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { minimumFractionDigits: d, maximumFractionDigits: d }) : String(v ?? ''));
  const fileName = (ext: string) => (def.title || 'zestawienie').replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase() + '.' + ext;
  const sortBy = (column: string) => run('schedule.sortBy', { column, dir: def.sort.column === column && def.sort.dir === 'asc' ? 'desc' : 'asc' });

  // all columns of the schedule in field-list order (visible and hidden)
  const allCols = [...tpl.columns.map(c => ({ id: c.id, label: c.label, custom: false })), ...def.columns.filter(c => !tpl.columns.some(x => x.id === c.id)).map(c => ({ id: c.id, label: c.label, custom: true }))];
  const rank = (id: string) => { const i = def.order.indexOf(id); return i < 0 ? def.order.length + allCols.findIndex(c => c.id === id) : i; };
  const ordered = [...allCols].sort((a, b) => rank(a.id) - rank(b.id));
  const move = (id: string, to: number) => {
    const ids = ordered.map(c => c.id).filter(x => x !== id);
    ids.splice(Math.max(0, Math.min(ids.length, to)), 0, id);
    run('schedule.setOrder', { order: ids });
  };
  const onDrop = (e: DragEvent, target: string) => { e.preventDefault(); if (drag && drag !== target) move(drag, ordered.findIndex(c => c.id === target)); setDrag(null); };
  const usedExprs = new Set([...tpl.columns.map(c => c.expr), ...def.columns.map(c => c.expr)]);
  const extraFields = availableFields(tpl).filter(f => !usedExprs.has(f.id) && !allCols.some(c => c.id === f.id));

  // 'Edit at source': the row's owner, else the component connected to the template's input
  const inputSource = component.component.connectors.find(k => k.target.port === INPUT_OF[tpl.source ?? 'semantic'])?.source.component;
  const sourceOf = (r: Table['rows'][number]) => r.source ?? (inputSource ? { component: String(inputSource).split('/').pop()!, element: r.id } : undefined);
  const nameOf = (id: string) => project.components[id]?.component.name ?? id;
  const chain = (r: Table['rows'][number], colId: string) => {
    const c = [...tpl.columns, ...def.columns].find(x => x.id === colId) as { expr?: string; measure?: string; unit?: string } | undefined;
    const s = sourceOf(r), st = r.cellStatus?.[colId] ?? r.status;
    return [
      `${t('Kolumna', 'Column')}: ${c?.expr ?? c?.measure ?? colId}${c?.unit ? ` [${c.unit}]` : ''}`,
      `${t('Wiersz', 'Row')}: ${tpl.table} ${r.id.split('#').pop()}`,
      s ? `${t('Źródło', 'Source')}: ${nameOf(s.component)} → ${s.element.split('#').pop()}` : '',
      st ? `${t('Status', 'Status')}: ${STATUS_LABEL[st]?.[locale] ?? st}` : '',
      t('Dwuklik: edytuj u źródła', 'Double-click: edit at source'),
    ].filter(Boolean).join('\n');
  };
  const editAtSource = (r: Table['rows'][number]) => { const s = sourceOf(r); if (s && openComponent) openComponent(s.component, [s.element]); };

  const addColumn = (label: string, expr: string, unit?: string) => {
    const id = 'c_' + label.normalize('NFD').replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase().slice(0, 30);
    run('schedule.addColumn', { id, label: { pl: label, en: label }, expr, ...(unit ? { unit } : {}), digits: 2, total: 'sum' });
  };
  const cols = table?.columns ?? [];
  const totals = table?.totals ?? {};
  const groupsAfter = (rowId: string) => (table?.groups ?? []).filter(g => g.rows[g.rows.length - 1] === rowId).sort((a, b) => b.depth - a.depth);
  const groupsBefore = (rowId: string) => (table?.groups ?? []).filter(g => g.rows[0] === rowId).sort((a, b) => a.depth - b.depth);
  const weak = (s?: string) => s === 'assumed' || s === 'to_verify';

  return (
    <div className="sc">
      <aside className="sc-fields" aria-label={t('Lista pól', 'Field list')}>
        <label className="sc-lab">{t('Szablon', 'Template')}
          <select value={def.template} disabled={ro} onChange={e => run('schedule.setTemplate', { template: e.target.value as Template })}>
            {TEMPLATES.map(k => <option key={k} value={k}>{TEMPLATE_DEFS[k].label[locale]}</option>)}
          </select></label>
        <h3>{t('Kolumny', 'Columns')}</h3>
        <ul className="sc-list">{ordered.map((c, i) => (
          <li key={c.id} draggable={!ro} onDragStart={() => setDrag(c.id)} onDragOver={e => e.preventDefault()} onDrop={e => onDrop(e, c.id)} className={drag === c.id ? 'drag' : ''}>
            <span className="sc-grip" aria-hidden>⋮⋮</span>
            <label><input type="checkbox" disabled={ro} checked={!def.hidden.includes(c.id)} onChange={e => run('schedule.showColumn', { id: c.id, visible: e.target.checked })} /> {c.label[locale]}{c.custom ? ' ƒ' : ''}</label>
            <button className="sc-mini" disabled={ro || i === 0} aria-label={t(`Przesuń w górę: ${c.label.pl}`, `Move up: ${c.label.en}`)} onClick={() => move(c.id, i - 1)}>↑</button>
            <button className="sc-mini" disabled={ro || i === ordered.length - 1} aria-label={t(`Przesuń w dół: ${c.label.pl}`, `Move down: ${c.label.en}`)} onClick={() => move(c.id, i + 1)}>↓</button>
            {c.custom && <button className="sc-mini" disabled={ro} aria-label={t(`Usuń kolumnę ${c.label.pl}`, `Remove column ${c.label.en}`)} onClick={() => run('schedule.removeColumn', { id: c.id })}>✕</button>}
          </li>))}</ul>
        {extraFields.length > 0 && !ro && <label className="sc-lab">{t('Dodaj pole tabeli', 'Add table field')} ({tpl.table})
          <select value="" onChange={e => e.target.value && addColumn(e.target.value, e.target.value, (() => { const u = columnUnit(tpl)(e.target.value); return u ? formatUnit(u) : undefined; })())}>
            <option value="">…</option>{extraFields.map(f => <option key={f.id} value={f.id}>{f.id}</option>)}</select></label>}

        <h3>{t('Grupuj wg', 'Group by')}</h3>
        {[0, 1, 2].map(level => (level === 0 || def.groupBy[level - 1]) && (
          <select key={level} disabled={ro} value={def.groupBy[level] ?? ''} aria-label={t(`Poziom grupowania ${level + 1}`, `Group level ${level + 1}`)}
            onChange={e => run('schedule.setGroupBy', { columns: [...def.groupBy.slice(0, level), ...(e.target.value ? [e.target.value] : [])] })}>
            <option value="">{level === 0 ? t('bez grupowania', 'no grouping') : '–'}</option>
            {allCols.map(c => <option key={c.id} value={c.id}>{c.label[locale]}</option>)}
          </select>))}

        <h3>{t('Filtry pól', 'Field filters')}</h3>
        {def.filters.map((f, i) => <div key={i} className="sc-filter"><span>{allCols.find(c => c.id === f.column)?.label[locale] ?? f.column} {f.op} {String(f.value)}</span>
          {!ro && <button className="sc-mini" aria-label={t('Usuń filtr', 'Remove filter')} onClick={() => run('schedule.setFieldFilters', { filters: def.filters.filter((_, j) => j !== i) })}>✕</button>}</div>)}
        {!ro && <form className="sc-filter-new" onSubmit={e => { e.preventDefault(); const v = typeof nf.value === 'string' && nf.value.trim() !== '' && Number.isFinite(Number(nf.value.replace(',', '.'))) ? Number(nf.value.replace(',', '.')) : nf.value; run('schedule.setFieldFilters', { filters: [...def.filters, { ...nf, value: v }] }); setNf({ ...nf, value: '' }); }}>
          <select value={nf.column} onChange={e => setNf({ ...nf, column: e.target.value })} aria-label={t('Kolumna', 'Column')}>{allCols.map(c => <option key={c.id} value={c.id}>{c.label[locale]}</option>)}</select>
          <select value={nf.op} onChange={e => setNf({ ...nf, op: e.target.value as FieldFilter['op'] })} aria-label={t('Warunek', 'Condition')}>{(['=', '!=', '<', '<=', '>', '>=', 'contains'] as const).map(o => <option key={o} value={o}>{o === 'contains' ? t('zawiera', 'contains') : o}</option>)}</select>
          <input value={String(nf.value)} onChange={e => setNf({ ...nf, value: e.target.value })} aria-label={t('Wartość', 'Value')} />
          <button className="sc-btn" type="submit">{t('Dodaj', 'Add')}</button>
        </form>}
        {virtual && <label className="sc-lab">{t('Opcja układu', 'Layout option')}
          <input defaultValue={def.option ?? ''} placeholder={t('aktywna', 'active')} disabled={ro} onBlur={e => { const v = e.target.value.trim(); if (v !== (def.option ?? '')) run('schedule.setOption', { option: v || null }); }} /></label>}
        <label className="sc-check"><input type="checkbox" disabled={ro} checked={def.totals} onChange={e => run('schedule.setTotals', { on: e.target.checked })} /> {t('Sumy', 'Totals')}</label>
      </aside>

      <main className="sc-main">
        <div className="sc-bar">
          <span className="sc-title">{def.title}</span>
          <button className="sc-btn" disabled={!table?.rows.length} onClick={() => table && download(fileName('csv'), '﻿' + toCsv(table, locale), 'text/csv;charset=utf-8')}><Icon d={ICONS.download} size={16} />CSV</button>
          <button className="sc-btn" disabled={!table?.rows.length} onClick={() => table && download(fileName('xlsx'), toXlsx(table, locale) as BlobPart, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')}><Icon d={ICONS.download} size={16} />XLSX</button>
        </div>
        {!virtual && <form className="sc-exprf" onSubmit={e => { e.preventDefault(); if (filterCheck.ok) run('schedule.setFilter', { filter }); }}>
          <label htmlFor="sched-filter" className="meta">{t('Filtr wierszy (np. ', 'Row filter (e.g. ')}<code>{def.template === 'rooms' ? "level = 'L0' and area_m2 > 5" : "width_mm > 800"}</code>)</label>
          <div className="sc-row"><input id="sched-filter" value={filter} onChange={e => setFilter(e.target.value)} aria-invalid={!filterCheck.ok} spellCheck={false} disabled={ro} />
            <button className="sc-btn" type="submit" disabled={ro || !filterCheck.ok || filter === def.filter}>{t('Zastosuj', 'Apply')}</button></div>
          <ExprError error={filterCheck.ok ? null : filterCheck.error} locale={locale} />
        </form>}

        {!table || !table.rows.length ? (
          <div className="sc-empty">{virtual ? t('Brak danych. Podłącz okładziny (układ wykończeń) i bibliotekę produktów – albo zmień filtry.', 'No data. Connect the cladding (finish layout) and the product library – or change the filters.')
            : t('Brak danych. Podłącz model budynku (model semantyczny) albo zestaw pomieszczeń – albo zmień filtr.', 'No data. Connect a building model (semantic model) or a room set – or change the filter.')}</div>
        ) : (
          <div className="sc-table-wrap">
            <table className="sc-table">
              <caption className="meta">{tpl.label[locale]} · {table.rows.length} · {t('komórki tylko do odczytu – dwuklik otwiera źródło', 'cells are read-only – double-click opens the source')}</caption>
              <thead><tr>
                <th scope="col"><span className="sc-sr">{t('Status', 'Status')}</span></th>
                {cols.map(c => (
                  <th key={c.id} scope="col" className={c.type === 'number' ? 'r' : ''} aria-sort={def.sort.column === c.id ? (def.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    <button className="sc-link" onClick={() => sortBy(c.id)}>{c.label[locale]}{c.unit ? ` [${c.unit}]` : ''}{def.sort.column === c.id ? (def.sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</button>
                  </th>))}
              </tr></thead>
              <tbody>{table.rows.map(r => (
                <Fragment key={r.id}>
                  {groupsBefore(r.id).map(g => <tr key={'h' + g.key} className={`sc-group d${g.depth}`}><th colSpan={cols.length + 1} scope="rowgroup">{g.key}</th></tr>)}
                  <tr onClick={() => select([r.id])} onDoubleClick={() => editAtSource(r)}>
                    <td>{r.status && <ProvenanceGlyph status={r.status} locale={locale} variant="dot" />}</td>
                    {cols.map(c => {
                      const st = r.cellStatus?.[c.id] ?? r.status;
                      return <td key={c.id} className={(c.type === 'number' ? 'r num' : '') + (weak(st) ? ' sc-assumed' : '')} title={chain(r, c.id)} aria-readonly="true">
                        {weak(st) && <span className="sc-dot" aria-label={STATUS_LABEL[st!][locale]}>●</span>}{c.type === 'number' ? num(r.cells[c.id], c.digits) : String(r.cells[c.id] ?? '')}</td>;
                    })}
                  </tr>
                  {groupsAfter(r.id).map(g => <tr key={'t' + g.key} className={`sc-sub d${g.depth}`}><td />{cols.map((c, i) => <td key={c.id} className={c.type === 'number' ? 'r num' : ''}>{typeof g.totals[c.id] === 'number' ? num(g.totals[c.id], c.digits) : i === 0 ? `${t('Razem', 'Total')} ${g.label}` : ''}</td>)}</tr>)}
                </Fragment>))}</tbody>
              {def.totals && <tfoot><tr><td />{cols.map((c, i) => <td key={c.id} className={c.type === 'number' ? 'r num' : ''}>{typeof totals[c.id] === 'number' ? num(totals[c.id], c.digits) : i === 0 ? t('Razem', 'Total') : ''}</td>)}</tr></tfoot>}
            </table>
          </div>
        )}

        {!ro && <form className="sc-calc" onSubmit={e => { e.preventDefault(); if (colCheck?.ok && colLabel.trim()) { addColumn(colLabel.trim(), colExpr.trim(), colUnit.trim() || undefined); setColLabel(''); setColExpr(''); setColUnit(''); } }}>
          <h2>{t('Pole obliczeniowe', 'Calculated field')}</h2>
          <div className="sc-row">
            <label>{t('Nazwa', 'Name')}<input value={colLabel} onChange={e => setColLabel(e.target.value)} maxLength={80} /></label>
            <label>{t('Jednostka', 'Unit')}<input value={colUnit} onChange={e => setColUnit(e.target.value)} placeholder="m², mm, zł, %" size={6} /></label>
          </div>
          <label htmlFor="col-expr" className="meta">{t('Wyrażenie dla wiersza ', 'Expression per row of ')}{tpl.table} ({t('np. ', 'e.g. ')}<code>{virtual ? 'buy_m2 - area_m2' : def.template === 'rooms' ? "sum(Surfaces.netArea_m2 where kind = 'wall') * 1.1" : 'width_mm * height_mm / 1000000'}</code>)</label>
          <div className="sc-row"><input id="col-expr" value={colExpr} onChange={e => setColExpr(e.target.value)} aria-invalid={colCheck ? !colCheck.ok : undefined} spellCheck={false} />
            <button className="sc-btn" type="submit" disabled={!colCheck?.ok || !colLabel.trim()}>{t('Dodaj', 'Add')}</button></div>
          {colCheck?.ok && 'unit' in colCheck && colCheck.unit && <p className="meta">{t('Wynik w', 'Result in')} {formatUnit(colCheck.unit, locale)}</p>}
          <ExprError error={colCheck && !colCheck.ok ? colCheck.error : null} locale={locale} />
        </form>}
        <p className="meta">{t('Liczone na żywo ze źródeł. Status wiersza = najsłabsze źródło (pomiar > zamówienie > projekt > założenie); pole obliczeniowe dziedziczy najsłabszy status.', 'Computed live from the sources. Row status = weakest source (measured > ordered > design > assumed); calculated fields inherit the weakest status.')}</p>
      </main>
    </div>);
}
