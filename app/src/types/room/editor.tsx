// Room sheet editor (E18-F01-S01..S04): sheet tab (areas, surfaces with corners, openings, finishes, services,
// owned metadata + checklist), plan tab and wall-unfolding tab (true-scale previews of the Drawing2D outputs), and
// "room sheets for all rooms" (E18-F01-S02) when the shell offers the transact host extra.
import { useMemo, useState } from 'react';
import type { EditorProps, Json } from '../../sdk';
import { fmtMm, frameOf, hostExtras, inputPayloads, readPart } from '../../sdk';
import { L, ProvenanceGlyph } from '../../sdk/ui';
import { drawingPage, pageToSvg, type Drawing } from '../../sdk/drawing';
import { planRoomSheets, type TransactHost } from './bulk';
import { ROOM, type RoomPart, type RoomSet, type RoomSheet } from './model';
import './room.css';

type Tab = 'sheet' | 'plan' | 'unfold' | 'floor' | 'ceiling';

function Preview({ d, scale, label, onPick }: { d: Drawing | undefined; scale: number; label: string; onPick?: (urn: string) => void }) {
  const svg = useMemo(() => (d && d.items.length ? pageToSvg(drawingPage(d, scale), { picks: true, idPrefix: label.replace(/\W/g, '') }) : ''), [d, scale, label]);
  if (!svg) return <p className="meta">—</p>;
  return <div className="rm-draw" role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: svg }}
    onClick={e => { const p = (e.target as Element).closest?.('[data-pick]')?.getAttribute('data-pick'); if (p && onPick) onPick(p); }} />;
}

export default function RoomEditor(props: EditorProps) {
  const { component, outputs, inputs, locale, dispatch, project } = props;
  const t = L(locale);
  const frame = frameOf(props);
  const ro = !!frame?.readOnly;
  const part = readPart<RoomPart>(component.parts, ROOM);
  const sheet = outputs.room as RoomSheet | undefined;
  const rooms = inputPayloads<RoomSet>(inputs, 'rooms').flatMap(r => r.rooms);
  const [tab, setTab] = useState<Tab>('sheet');
  const [scale, setScale] = useState(50);
  const [check, setCheck] = useState('');
  const [bulk, setBulk] = useState<ReturnType<typeof planRoomSheets> | null>(null);
  const n = (v: number, d = 2) => v.toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
  const x = sheet?.room;
  const host = hostExtras(props) as ReturnType<typeof hostExtras> & TransactHost;
  const finishSource = component.component.connectors.find(k => k.target.port === 'finishes')?.source.component;
  const openFinish = (urn: string) => {
    const surface = urn.includes('#') ? urn.split('#').slice(0, 2).join('#') : urn;
    if (finishSource && props.openComponent) props.openComponent(String(finishSource), [surface]);
    else props.select([surface]);
  };
  const startBulk = () => {
    if (!project) return;
    const k = component.component.connectors.find(c => c.target.port === 'rooms');
    const all = (k && host.sourcePayload ? (host.sourcePayload(k.id) as RoomSet | undefined)?.rooms : undefined) ?? rooms;
    setBulk(planRoomSheets(project, component.component, locale, all));
  };
  const applyBulk = () => {
    if (!bulk || !host.transact) return;
    host.transact(t(`Karty pomieszczeń: ${bulk.create.length}`, `Room sheets: ${bulk.create.length}`), bulk.commands);
    frame?.notify(t(`Utworzono ${bulk.create.length} kart pomieszczeń`, `Created ${bulk.create.length} room sheets`), 'success');
    setBulk(null);
  };

  if (!sheet || !x) return <div className="page"><div className="card empty">{rooms.length ? <>
    <p>{t('Którego pomieszczenia dotyczy karta? Wybierz:', 'Which room is this sheet for? Choose:')}</p>
    <div className="rm-pick" role="group" aria-label={t('Pomieszczenia', 'Rooms')}>{rooms.map(r => { const id = r.id ?? r.urn.split('#').pop()!; return <button key={r.urn} className="btn sm" disabled={ro} onClick={() => dispatch('room.selectRoom', { room: id })}>{id} · {r.name}</button>; })}</div>
  </> : <p>{t('Brak pomieszczenia. Podłącz zestaw pomieszczeń (model budynku lub rzut).', 'No room. Connect a room set (building model or floor plan).')}</p>}</div></div>;
  const u = part.unfolding ?? { layout: 'cross', start: 0, direction: 'cw' };
  const walls = (sheet.surfaces ?? []).filter(s => s.kind === 'wall');
  return (
    <div className="page rm">
      <div className="ribbon" role="toolbar" aria-label={t('Karta pomieszczenia', 'Room sheet')}>
        <span className="caps">{t('Pomieszczenie', 'Room')}</span>
        {rooms.length > 1 && <select value={x.urn} disabled={ro} onChange={e => dispatch('room.selectRoom', { room: e.target.value })} aria-label={t('Pomieszczenie', 'Room')}>
          {rooms.map(r => <option key={r.urn} value={r.urn}>{r.id} · {r.name}</option>)}</select>}
        <div className="rm-tabs" role="tablist">
          {([['sheet', t('Karta', 'Sheet')], ['plan', t('Rzut', 'Plan')], ['unfold', t('Rozwinięcie ścian', 'Wall unfolding')], ['floor', t('Posadzka', 'Floor finishes')], ['ceiling', t('Sufit (widok odbity)', 'Reflected ceiling')]] as [Tab, string][]).map(([id, label]) =>
            <button key={id} role="tab" aria-selected={tab === id} className={`btn sm${tab === id ? ' on' : ''}`} onClick={() => setTab(id)}>{label}</button>)}
        </div>
        <span className="grow" />
        {tab !== 'sheet' && <label className="meta">{t('Skala', 'Scale')} <select value={scale} onChange={e => setScale(Number(e.target.value))}>{[20, 25, 50, 100].map(s => <option key={s} value={s}>1:{s}</option>)}</select></label>}
        <label className="meta">{t('Jednostki', 'Units')} <select value={part.units ?? 'cm'} disabled={ro} onChange={e => dispatch('room.setUnits', { units: e.target.value })}><option value="cm">cm</option><option value="mm">mm</option></select></label>
        <button className="btn sm" disabled={ro || !project} onClick={startBulk}>{t('Karty dla wszystkich pomieszczeń…', 'Sheets for all rooms…')}</button>
      </div>
      {bulk && <div className="card rm-bulk" role="dialog" aria-label={t('Karty dla wszystkich pomieszczeń', 'Sheets for all rooms')}>
        <p><b>{t(`Utworzyć ${bulk.create.length} kart pomieszczeń?`, `Create ${bulk.create.length} room sheets?`)}</b> {bulk.skipped.length ? t(`Pominięte (mają już kartę): ${bulk.skipped.join(', ')}.`, `Skipped (already have a sheet): ${bulk.skipped.join(', ')}.`) : ''}</p>
        <p className="meta">{bulk.create.map(c => c.name).join(' · ') || t('Nic do utworzenia.', 'Nothing to create.')}</p>
        {!host.transact && <p className="meta">{t('Ta wersja powłoki nie udostępnia tworzenia składników z edytora – użyj „Nowy składnik”.', 'This shell does not expose component creation to editors yet – use “New component”.')}</p>}
        <div className="acts"><button className="btn sm" onClick={() => setBulk(null)}>{t('Anuluj', 'Cancel')}</button>
          <button className="btn sm primary" disabled={!bulk.create.length || !host.transact} onClick={applyBulk}>{t('Utwórz (jedna zmiana)', 'Create (one change)')}</button></div>
      </div>}
      <div className="kpis">
        <div className="card kpi"><span className="meta">{t('Podłoga', 'Floor')}</span><b>{n(x.area_m2)} m²</b></div>
        <div className="card kpi"><span className="meta">{t('Ściany brutto / netto', 'Walls gross / net')}</span><b>{n(x.grossWall_m2, 1)} / {n(x.netWall_m2, 1)} m²</b></div>
        <div className="card kpi"><span className="meta">{t('Obwód', 'Perimeter')}</span><b>{n(x.perimeter_m)} m</b></div>
        <div className="card kpi"><span className="meta">{t('Wysokość', 'Height')}</span><b>{fmtMm(x.clearHeight_mm, locale)}</b></div>
      </div>
      {tab === 'plan' && <section className="card rm-view"><h2>{x.id} · {x.name} – {t('rzut', 'plan')} <span className="meta">1:{scale} · {t('wymiary od lica wykończenia', 'dimensions from finished faces')}</span></h2>
        <Preview d={outputs.view as Drawing | undefined} scale={scale} label={t('Rzut pomieszczenia', 'Room plan')} onPick={urn => props.select([urn])} /></section>}
      {(tab === 'floor' || tab === 'ceiling') && <section className="card rm-view"><h2>{x.id} · {x.name} – {tab === 'floor' ? t('rzut posadzki: wykończenia, kierunek układania, przejścia', 'floor finishes, laying direction, transitions') : t('rzut sufitu (widok odbity): strefy, wysokości, oświetlenie', 'reflected ceiling plan: zones, heights, lights')}</h2>
        <Preview d={outputs[tab] as Drawing | undefined} scale={scale} label={tab === 'floor' ? t('Rzut posadzki', 'Floor plan') : t('Rzut sufitu', 'Ceiling plan')} onPick={openFinish} /></section>}
      {tab === 'unfold' && <section className="card rm-view">
        <div className="rm-opts">
          <label>{t('Układ', 'Layout')} <select value={u.layout} disabled={ro} onChange={e => dispatch('room.setUnfolding', { layout: e.target.value })}><option value="cross">{t('krzyżowy (podłoga w środku)', 'cross (floor centred)')}</option><option value="strip">{t('pasmowy', 'strip')}</option></select></label>
          {u.layout === 'strip' && <>
            <label>{t('Ściana początkowa', 'Start wall')} <select value={u.start} disabled={ro} onChange={e => dispatch('room.setUnfolding', { start: Number(e.target.value) })}>{walls.map((w, i) => <option key={w.urn} value={i}>{w.label}{w.corners ? ` (${w.corners[0]}–${w.corners[1]})` : ''}</option>)}</select></label>
            <label>{t('Kierunek', 'Direction')} <select value={u.direction} disabled={ro} onChange={e => dispatch('room.setUnfolding', { direction: e.target.value })}><option value="cw">{t('zgodnie z ruchem wskazówek', 'clockwise')}</option><option value="ccw">{t('przeciwnie', 'counter-clockwise')}</option></select></label>
          </>}
          <span className="meta">{t('Kliknij płytkę lub ścianę, aby otworzyć okładzinę z tą powierzchnią.', 'Click a tile or wall to open the cladding with that surface.')}</span>
        </div>
        <Preview d={outputs.unfolding as Drawing | undefined} scale={scale} label={t('Rozwinięcie ścian', 'Wall unfolding')} onPick={openFinish} />
      </section>}
      {tab === 'sheet' && <div className="room-grid">
        <section className="card">
          <h2>{x.id} · {x.name} {sheet.status && <ProvenanceGlyph status={sheet.status} locale={locale} />}</h2>
          <Preview d={outputs.view as Drawing | undefined} scale={100} label={t('Rzut pomieszczenia', 'Room plan')} onPick={urn => props.select([urn])} />
          <div className="rm-meta">
            <label>{t('Funkcja', 'Function')} <input type="text" defaultValue={part.function ?? ''} disabled={ro} onBlur={e => e.target.value !== (part.function ?? '') && dispatch('room.setMeta', { function: e.target.value })} /></label>
            <label>{t('Wymagane wykończenia (po przecinku)', 'Required finishes (comma separated)')} <input type="text" defaultValue={(part.requiredFinishes ?? []).join(', ')} disabled={ro} onBlur={e => dispatch('room.setMeta', { requiredFinishes: e.target.value.split(',').map(s => s.trim()).filter(Boolean) as unknown as Json })} /></label>
            <label>{t('Notatki', 'Notes')} <textarea defaultValue={part.notes ?? ''} disabled={ro} rows={3} onBlur={e => e.target.value !== (part.notes ?? '') && dispatch('room.setMeta', { notes: e.target.value })} /></label>
            <div className="rm-check"><span className="caps">{t('Lista kontrolna', 'Checklist')}</span>
              {(part.checklist ?? []).map(c => <div key={c.id} className="row"><label className="chk"><input type="checkbox" checked={c.done} disabled={ro} onChange={e => dispatch('room.toggleCheck', { id: c.id, done: e.target.checked })} />{c.text}</label>
                <button className="mini" aria-label={t('Usuń', 'Remove')} disabled={ro} onClick={() => dispatch('room.removeCheck', { id: c.id })}>×</button></div>)}
              <form onSubmit={e => { e.preventDefault(); if (check.trim()) { dispatch('room.addCheck', { text: check.trim() }); setCheck(''); } }} className="row">
                <input type="text" value={check} disabled={ro} onChange={e => setCheck(e.target.value)} placeholder={t('Nowa pozycja…', 'New item…')} aria-label={t('Nowa pozycja listy', 'New checklist item')} />
                <button className="btn sm" disabled={ro || !check.trim()}>{t('Dodaj', 'Add')}</button></form>
            </div>
          </div>
        </section>
        <section className="card table-wrap">
          {((outputs.finishes as { rows?: { id: string; cells: Record<string, string | number> }[] } | undefined)?.rows ?? []).length > 0 && <table className="items"><caption className="caps">{t('Zestawienie wykończeń', 'Finishes schedule')}</caption>
            <thead><tr><th>{t('Element', 'Element')}</th><th>{t('Wykończenie', 'Finish')}</th><th>{t('Produkt', 'Product')}</th><th>{t('Kolor', 'Colour')}</th><th className="r">{t('Ilość', 'Qty')}</th></tr></thead>
            <tbody>{(outputs.finishes as { rows: { id: string; cells: Record<string, string | number> }[] }).rows.map(r => <tr key={r.id}><td>{r.cells.group}</td><td>{r.cells.kind}</td><td className="dim">{r.cells.product}</td><td className="dim">{r.cells.colour}</td><td className="r num">{n(Number(r.cells.area))}</td></tr>)}</tbody></table>}
          {walls.length > 0 && <table className="items"><thead><tr><th>{t('Powierzchnia', 'Surface')}</th><th>{t('Narożniki', 'Corners')}</th><th className="r">{t('Szer. × wys.', 'W × H')}</th><th className="r">{t('Netto', 'Net')}</th><th>{t('Wykończenie', 'Finish')}</th></tr></thead>
            <tbody>{(sheet.surfaces ?? []).filter(s => s.kind !== 'reveal').map(s => <tr key={s.urn}><td><button className="link" onClick={() => openFinish(s.urn)}>{s.label}</button> <ProvenanceGlyph status={s.status} locale={locale} /></td><td>{s.corners ? `${s.corners[0]}–${s.corners[1]}` : s.kind === 'floor' ? t('podłoga', 'floor') : t('sufit', 'ceiling')}</td>
              <td className="r num">{Math.round(s.width_mm)} × {Math.round(s.height_mm)}</td><td className="r num">{n(s.net_m2)} m²</td><td className="dim">{s.finish ?? '—'}</td></tr>)}</tbody></table>}
          {!walls.length && <table className="items"><thead><tr><th>{t('Ściana', 'Wall')}</th><th className="r">{t('Długość', 'Length')}</th><th className="r">{t('Powierzchnia brutto', 'Gross area')}</th></tr></thead>
            <tbody>{sheet.walls.map(w => <tr key={w.index}><td>{t('Ściana', 'Wall')} {w.index}</td><td className="r num">{fmtMm(Math.round(w.length_mm), locale)}</td><td className="r num">{n(w.gross_m2)} m²</td></tr>)}</tbody></table>}
          <table className="items"><thead><tr><th>{t('Otwór', 'Opening')}</th><th>{t('Typ', 'Type')}</th><th className="r">{t('Szer. × wys.', 'W × H')}</th><th className="r">{t('Parapet', 'Sill')}</th></tr></thead>
            <tbody>{sheet.openings.map(o => <tr key={o.urn}><td>{o.id}</td><td className="dim">{o.type === 'window' ? t('okno', 'window') : o.type === 'door' ? t('drzwi', 'door') : t('przejście', 'passage')}</td>
              <td className="r num">{Math.round(o.width_mm)} × {Math.round(o.height_mm)}</td><td className="r num">{Math.round(o.sill_mm)}</td></tr>)}</tbody></table>
          {(sheet.services ?? []).length > 0 && <table className="items"><thead><tr><th>{t('Punkt', 'Point')}</th><th>{t('Rodzaj', 'Kind')}</th><th className="r">{t('Wysokość', 'Height')}</th></tr></thead>
            <tbody>{sheet.services!.map(s => <tr key={s.urn}><td>{s.urn.split('#').pop()}</td><td className="dim">{s.kind}</td><td className="r num">{fmtMm(s.height_mm, locale)} <ProvenanceGlyph status={s.status} locale={locale} /></td></tr>)}</tbody></table>}
          {(sheet.fixtures ?? []).length > 0 && <table className="items"><thead><tr><th>{t('Wyposażenie', 'Fixture')}</th><th>{t('Produkt', 'Product')}</th></tr></thead>
            <tbody>{sheet.fixtures!.map(f => <tr key={f.urn}><td>{f.urn.split('#').pop()}</td><td className="dim">{f.product.split('#').pop()}</td></tr>)}</tbody></table>}
          {(sheet.photos ?? []).length > 0 && <div className="rm-photos"><span className="caps">{t('Zdjęcia', 'Photos')}</span>
            <ul>{sheet.photos!.map(p => <li key={p.urn}><img src={props.blobUrl(p.blob)} alt={p.caption ?? p.name} loading="lazy" />
              <span>{p.caption ?? p.name}</span><span className="meta">{p.takenAt?.slice(0, 10) ?? ''} {p.status === 'measured' ? '● ' + t('pomiar', 'measured') : ''}</span></li>)}</ul></div>}
          {sheet.readings.length > 0 && (
            <table className="items"><thead><tr><th>{t('Pomiar', 'Reading')}</th><th className="r">{t('Wartość', 'Value')}</th><th>{t('Status', 'Status')}</th></tr></thead>
              <tbody>{sheet.readings.map(m => <tr key={m.key}><td>{m.label}<div className="meta">{m.expression ? `„${m.expression}”` : m.key}</div></td><td className="r num">{fmtMm(m.value_mm, locale)}</td><td><ProvenanceGlyph status={m.status} locale={locale} /></td></tr>)}</tbody></table>)}
        </section>
      </div>}
    </div>);
}
