// Schedule editor: template, sortable table with provenance per row, totals, filter and calculated columns written
// in the measure language (checked as you type, errors point at the character), CSV and XLSX export.
import { useMemo, useState } from 'react';
import type { EditorProps } from '../../sdk';
import { readPart } from '../../sdk';
import { Icon, ICONS, L, ProvenanceGlyph } from '../../sdk/ui';
import { checkFilter, checkRow } from '../../kernel/measure/measure';
import { SCHEDULE, SchedulePart, TEMPLATES, type Table, type Template } from './model';
import { TEMPLATE_DEFS, toCsv, toXlsx } from './compute';

function download(name: string, data: BlobPart, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function ExprError({ error, locale }: { error: { pl: string; en: string; at: number } | null; locale: 'pl' | 'en' }) {
  if (!error) return null;
  return <p className="hint" role="alert" style={{ color: 'var(--warn-fg)' }}>{error[locale]} · {locale === 'pl' ? 'znak' : 'char'} {error.at + 1}</p>;
}

export default function ScheduleEditor({ component, outputs, locale, dispatch, select }: EditorProps) {
  const t = L(locale);
  const def = SchedulePart.parse(readPart<SchedulePart>(component.parts, SCHEDULE));
  const tpl = TEMPLATE_DEFS[def.template];
  const table = outputs.table as Table | undefined;
  const [filter, setFilter] = useState(def.filter);
  const [colLabel, setColLabel] = useState('');
  const [colExpr, setColExpr] = useState('');
  const filterCheck = useMemo(() => (filter.trim() ? checkFilter(filter, tpl.table) : { ok: true as const }), [filter, tpl.table]);
  const colCheck = useMemo(() => (colExpr.trim() ? checkRow(colExpr, tpl.table) : null), [colExpr, tpl.table]);
  const num = (v: unknown, d = 2) => (typeof v === 'number' ? v.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { minimumFractionDigits: d, maximumFractionDigits: d }) : String(v ?? ''));
  const fileName = (ext: string) => (def.title || 'zestawienie').replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase() + '.' + ext;
  const sortBy = (column: string) => dispatch('schedule.sortBy', { column, dir: def.sort.column === column && def.sort.dir === 'asc' ? 'desc' : 'asc' });
  const addColumn = () => {
    if (!colCheck?.ok || !colLabel.trim()) return;
    const id = 'c_' + colLabel.normalize('NFD').replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase().slice(0, 30);
    dispatch('schedule.addColumn', { id, label: { pl: colLabel.trim(), en: colLabel.trim() }, expr: colExpr.trim(), digits: 2, total: 'sum' });
    setColLabel(''); setColExpr('');
  };
  const cols = table?.columns ?? [];
  const totals = table?.totals ?? {};
  return (
    <div className="page">
      <div className="ribbon">
        <label className="caps">{t('Szablon', 'Template')}{' '}
          <select value={def.template} onChange={e => dispatch('schedule.setTemplate', { template: e.target.value as Template })}>
            {TEMPLATES.map(k => <option key={k} value={k}>{TEMPLATE_DEFS[k].label[locale]}</option>)}
          </select>
        </label>
        <span className="caps grow">{def.title}</span>
        <label><input type="checkbox" checked={def.totals} onChange={e => dispatch('schedule.setTotals', { on: e.target.checked })} /> {t('Sumy', 'Totals')}</label>
        <button className="btn" disabled={!table?.rows.length} onClick={() => table && download(fileName('csv'), '﻿' + toCsv(table, locale), 'text/csv;charset=utf-8')}><Icon d={ICONS.download} size={16} />CSV</button>
        <button className="btn" disabled={!table?.rows.length} onClick={() => table && download(fileName('xlsx'), toXlsx(table, locale) as BlobPart, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')}><Icon d={ICONS.download} size={16} />XLSX</button>
      </div>

      <form className="card" onSubmit={e => { e.preventDefault(); if (filterCheck.ok) dispatch('schedule.setFilter', { filter }); }}>
        <label htmlFor="sched-filter" className="meta">{t('Filtr wierszy (np. ', 'Row filter (e.g. ')}<code>{def.template === 'rooms' ? "level = 'L0' and area_m2 > 5" : "kind = 'window'"}</code>)</label>
        <div className="row-head">
          <input id="sched-filter" className="grow" value={filter} onChange={e => setFilter(e.target.value)} aria-invalid={!filterCheck.ok} spellCheck={false} />
          <button className="btn" type="submit" disabled={!filterCheck.ok || filter === def.filter}>{t('Zastosuj', 'Apply')}</button>
        </div>
        <ExprError error={filterCheck.ok ? null : filterCheck.error} locale={locale} />
      </form>

      {!table || !table.rows.length ? (
        <div className="card empty"><p>{t('Brak danych. Podłącz model budynku (model semantyczny) albo zestaw pomieszczeń – albo zmień filtr.', 'No data. Connect a building model (semantic model) or a room set – or change the filter.')}</p></div>
      ) : (
        <section className="card table-wrap">
          <table className="items">
            <caption className="meta">{tpl.label[locale]} · {table.rows.length}</caption>
            <thead><tr>
              <th scope="col"><span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>{t('Status', 'Status')}</span></th>
              {cols.map(c => (
                <th key={c.id} scope="col" className={c.type === 'number' ? 'r' : ''} aria-sort={def.sort.column === c.id ? (def.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                  <button className="link" onClick={() => sortBy(c.id)}>{c.label[locale]}{c.unit ? ` [${c.unit}]` : ''}{def.sort.column === c.id ? (def.sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</button>
                  {def.columns.some(x => x.id === c.id)
                    ? <button className="link" aria-label={t(`Usuń kolumnę ${c.label.pl}`, `Remove column ${c.label.en}`)} onClick={() => dispatch('schedule.removeColumn', { id: c.id })}><Icon d={ICONS.close} size={12} /></button>
                    : <button className="link" aria-label={t(`Ukryj kolumnę ${c.label.pl}`, `Hide column ${c.label.en}`)} onClick={() => dispatch('schedule.showColumn', { id: c.id, visible: false })}><Icon d={ICONS.close} size={12} /></button>}
                </th>))}
            </tr></thead>
            <tbody>{table.rows.map(r => (
              <tr key={r.id} onClick={() => select([r.id])}>
                <td>{r.status && <ProvenanceGlyph status={r.status} locale={locale} variant="dot" />}</td>
                {cols.map(c => <td key={c.id} className={c.type === 'number' ? 'r num' : ''}>{c.type === 'number' ? num(r.cells[c.id], c.digits) : String(r.cells[c.id] ?? '')}</td>)}
              </tr>))}</tbody>
            {def.totals && <tfoot><tr><td />{cols.map((c, i) => <td key={c.id} className={c.type === 'number' ? 'r num' : ''}>{typeof totals[c.id] === 'number' ? num(totals[c.id], c.digits) : i === 0 ? t('Razem', 'Total') : ''}</td>)}</tr></tfoot>}
          </table>
        </section>
      )}

      {def.hidden.length > 0 && <p className="meta">{t('Ukryte kolumny:', 'Hidden columns:')} {def.hidden.map(id => (
        <button key={id} className="link" onClick={() => dispatch('schedule.showColumn', { id, visible: true })}>{tpl.columns.find(c => c.id === id)?.label[locale] ?? id}</button>))}</p>}

      <form className="card" onSubmit={e => { e.preventDefault(); addColumn(); }}>
        <h2>{t('Kolumna obliczeniowa', 'Calculated column')}</h2>
        <label htmlFor="col-label" className="meta">{t('Nazwa', 'Name')}</label>
        <input id="col-label" value={colLabel} onChange={e => setColLabel(e.target.value)} maxLength={80} />
        <label htmlFor="col-expr" className="meta">{t('Wyrażenie dla wiersza tabeli ', 'Expression per row of ')}{tpl.table} ({t('np. ', 'e.g. ')}<code>{def.template === 'rooms' ? "sum(Surfaces.netArea_m2 where kind = 'wall')" : 'width_mm * height_mm / 1000000'}</code>)</label>
        <div className="row-head">
          <input id="col-expr" className="grow" value={colExpr} onChange={e => setColExpr(e.target.value)} aria-invalid={colCheck ? !colCheck.ok : undefined} spellCheck={false} />
          <button className="btn" type="submit" disabled={!colCheck?.ok || !colLabel.trim()}>{t('Dodaj', 'Add')}</button>
        </div>
        <ExprError error={colCheck && !colCheck.ok ? colCheck.error : null} locale={locale} />
      </form>
      <p className="hint">{t('Liczone na żywo z modelu budynku. Status wiersza = najsłabsze źródło (pomiar > zamówienie > projekt > założenie).', 'Computed live from the building model. Row status = weakest source (measured > ordered > design > assumed).')}</p>
    </div>);
}
