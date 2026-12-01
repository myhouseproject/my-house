// Schedule editor (ported from ui/editors.tsx ScheduleEditor): KPIs, sortable table, CSV export.
import type { EditorProps } from '../../sdk';
import { readPart } from '../../sdk';
import { Icon, ICONS, L } from '../../sdk/ui';
import { SCHEDULE, type SchedulePart, type Table } from './model';
import { toCsv } from './compute';

export default function ScheduleEditor({ component, outputs, locale, dispatch }: EditorProps) {
  const t = L(locale);
  const settings = readPart<SchedulePart>(component.parts, SCHEDULE);
  const table = outputs.table as Table | undefined;
  const num = (v: unknown, d = 2) => (typeof v === 'number' ? v.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { minimumFractionDigits: d, maximumFractionDigits: d }) : String(v ?? ''));
  const csv = () => {
    if (!table) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + toCsv(table, locale)], { type: 'text/csv;charset=utf-8' }));
    a.download = (settings.title || 'zestawienie').replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase() + '.csv'; a.click();
  };
  if (!table || !table.rows.length) return (
    <div className="page"><div className="card empty"><p>{t('Brak danych. Podłącz model budynku (model semantyczny) albo zestaw pomieszczeń.', 'No data. Connect a building model (semantic model) or a room set.')}</p></div></div>);
  const tot = table.totals;
  return (
    <div className="page">
      <div className="ribbon"><span className="caps">{settings.title}</span>
        <div className="seg2" role="group" aria-label={t('Sortowanie', 'Sorting')}>
          <button className={settings.sort === 'number' ? 'on' : ''} onClick={() => dispatch('schedule.setSort', { sort: 'number' })}>{t('Wg numeru', 'By number')}</button>
          <button className={settings.sort === 'area' ? 'on' : ''} onClick={() => dispatch('schedule.setSort', { sort: 'area' })}>{t('Wg pola', 'By area')}</button></div>
        <span className="grow" /><button className="btn" onClick={csv}><Icon d={ICONS.download} size={16} />{t('Eksport CSV', 'Export CSV')}</button></div>
      <div className="kpis">
        <div className="card kpi"><span className="meta">{t('Powierzchnia pomieszczeń', 'Room area')}</span><b>{num(tot.area_m2)} m²</b></div>
        <div className="card kpi"><span className="meta">{t('Ściany do wykończenia (netto)', 'Walls to finish (net)')}</span><b>{num(tot.netWall_m2)} m²</b></div>
        <div className="card kpi"><span className="meta">{t('Obwód pomieszczeń (listwy)', 'Room perimeter (skirting)')}</span><b>{num(tot.perimeter_m, 1)} m</b></div>
        <div className="card kpi"><span className="meta">{t('Pomieszczenia · otwory', 'Rooms · openings')}</span><b>{table.rows.length} · {num(tot.openings, 0)}</b></div>
      </div>
      <section className="card table-wrap">
        <table className="items">
          <thead><tr>{table.columns.filter(c => c.id !== 'name').map(c => <th key={c.id} className={c.type === 'number' ? 'r' : ''}>{c.label[locale]}</th>)}</tr></thead>
          <tbody>{table.rows.map(({ id, cells: r }) => (
            <tr key={id}>{table.columns.filter(c => c.id !== 'name').map(c => (
              <td key={c.id} className={c.type === 'number' ? 'r num' : ''}>{c.id === 'room' ? `${r.room} · ${r.name}` : c.type === 'number' ? `${num(r[c.id], c.digits)}${c.unit ? ' ' + c.unit : ''}` : String(r[c.id] ?? '')}</td>))}</tr>))}</tbody>
          <tfoot><tr><td>{t('Razem', 'Total')}</td><td className="r num">{num(tot.area_m2)} m²</td><td className="r num">{num(tot.perimeter_m)} m</td><td /><td className="r num">{num(tot.netWall_m2)} m²</td><td className="r num">{num(tot.openings, 0)}</td></tr></tfoot>
        </table>
      </section>
      <p className="hint">{t('Liczone na żywo z modelu budynku (rdzeń ścian, bez tynku). Ściany netto = obwód × wysokość − otwory.', 'Computed live from the building model (wall cores, no plaster). Net walls = perimeter × height − openings.')}</p>
    </div>);
}
