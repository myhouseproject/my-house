// Room sheet editor (ported from ui/editors.tsx RoomEditor).
import type { EditorProps } from '../../sdk';
import { fmtMm, inputPayloads, readPart } from '../../sdk';
import { L, ProvenanceGlyph } from '../../sdk/ui';
import { ROOM, type RoomPart, type RoomSet, type RoomSheet } from './model';

export default function RoomEditor({ component, outputs, inputs, locale, dispatch }: EditorProps) {
  const t = L(locale);
  const part = readPart<RoomPart>(component.parts, ROOM);
  const sheet = outputs.room as RoomSheet | undefined;
  const rooms = inputPayloads<RoomSet>(inputs, 'rooms').flatMap(r => r.rooms);
  const n = (v: number, d = 2) => v.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
  const x = sheet?.room;
  if (!sheet || !x) return <div className="page"><div className="card empty"><p>{t('Brak pomieszczenia. Podłącz zestaw pomieszczeń (model budynku lub rzut).', 'No room. Connect a room set (building model or floor plan).')}</p></div></div>;
  const p = x.polygon, xs = p.map(q => q[0]), ys = p.map(q => q[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const pad = Math.max(maxX - minX, maxY - minY) * 0.12;
  return (
    <div className="page">
      <div className="ribbon"><span className="caps">{t('Pomieszczenie', 'Room')}</span>
        {rooms.length > 1 && <select value={x.urn} onChange={e => dispatch('room.selectRoom', { room: e.target.value })} aria-label={t('Pomieszczenie', 'Room')}>
          {rooms.map(r => <option key={r.urn} value={r.urn}>{r.id} · {r.name}</option>)}</select>}
        {part.room && rooms.length > 1 && <button className="btn sm" onClick={() => dispatch('room.selectRoom', { room: null })}>{t('Domyślne', 'Default')}</button>}
        <span className="grow" /><span className="meta">{t('Rozwinięcia ścian i wykończenia – w kolejnych etapach planu', 'Wall elevations and finishes – later releases')}</span></div>
      <div className="kpis">
        <div className="card kpi"><span className="meta">{t('Podłoga', 'Floor')}</span><b>{n(x.area_m2)} m²</b></div>
        <div className="card kpi"><span className="meta">{t('Ściany brutto / netto', 'Walls gross / net')}</span><b>{n(x.grossWall_m2, 1)} / {n(x.netWall_m2, 1)} m²</b></div>
        <div className="card kpi"><span className="meta">{t('Obwód', 'Perimeter')}</span><b>{n(x.perimeter_m)} m</b></div>
        <div className="card kpi"><span className="meta">{t('Wysokość', 'Height')}</span><b>{fmtMm(x.clearHeight_mm, locale)}</b></div>
      </div>
      <div className="room-grid">
        <section className="card room-plan">
          <h2>{x.id} · {x.name} {sheet.status && <ProvenanceGlyph status={sheet.status} locale={locale} />}</h2>
          <svg viewBox={`${minX - pad} ${minY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad}`} role="img" aria-label={`${t('Obrys', 'Outline')} ${x.name}`}>
            <polygon points={p.map(q => q.join(',')).join(' ')} className="room-poly" />
            {sheet.walls.map(w => (
              <g key={w.index}><circle cx={w.from[0]} cy={w.from[1]} r={pad * 0.08} className="room-v" />
                <text x={(w.from[0] + w.to[0]) / 2} y={(w.from[1] + w.to[1]) / 2} className="room-dim" fontSize={pad * 0.32} textAnchor="middle" dominantBaseline="middle">{w.index}: {Math.round(w.length_mm)}</text></g>))}
          </svg>
          <p className="meta">{t('Wymiary w mm po licu rdzenia ścian. Numery ścian liczone od narożnika przy osi.', 'Dimensions in mm on wall core faces. Walls numbered from the corner at the axis.')}</p>
        </section>
        <section className="card table-wrap">
          <table className="items"><thead><tr><th>{t('Ściana', 'Wall')}</th><th className="r">{t('Długość', 'Length')}</th><th className="r">{t('Powierzchnia brutto', 'Gross area')}</th></tr></thead>
            <tbody>{sheet.walls.map(w => <tr key={w.index}><td>{t('Ściana', 'Wall')} {w.index}</td><td className="r num">{fmtMm(Math.round(w.length_mm), locale)}</td><td className="r num">{n(w.gross_m2)} m²</td></tr>)}</tbody></table>
          <table className="items"><thead><tr><th>{t('Otwór', 'Opening')}</th><th>{t('Typ', 'Type')}</th><th className="r">{t('Szer. × wys.', 'W × H')}</th><th className="r">{t('Parapet', 'Sill')}</th></tr></thead>
            <tbody>{sheet.openings.map(o => <tr key={o.urn}><td>{o.id}</td><td className="dim">{o.type === 'window' ? t('okno', 'window') : o.type === 'door' ? t('drzwi', 'door') : t('przejście', 'passage')}</td>
              <td className="r num">{Math.round(o.width_mm)} × {Math.round(o.height_mm)}</td><td className="r num">{Math.round(o.sill_mm)}</td></tr>)}</tbody></table>
          {sheet.readings.length > 0 && (
            <table className="items"><thead><tr><th>{t('Pomiar', 'Reading')}</th><th className="r">{t('Wartość', 'Value')}</th><th>{t('Status', 'Status')}</th></tr></thead>
              <tbody>{sheet.readings.map(m => <tr key={m.key}><td>{m.label}<div className="meta">{m.expression ? `„${m.expression}”` : m.key}</div></td><td className="r num">{fmtMm(m.value_mm, locale)}</td><td><ProvenanceGlyph status={m.status} locale={locale} /></td></tr>)}</tbody></table>)}
        </section>
      </div>
    </div>);
}
