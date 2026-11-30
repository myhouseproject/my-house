// Edytory elementów: nagłówek elementu (jak strona elementu w Fabric) + edytory typów
// Dokumentacja, Inwentaryzacja, Zestawienie powierzchni, Karta pomieszczenia i element w przygotowaniu.
import { useMemo, useRef, useState } from 'react';
import type { Doc, Item, Measurement } from '../doc/schema';
import { derive, polygonArea } from '../doc/derive';
import { store } from '../doc/store';
import { downstream, freshness, upstream, type Manifest } from '../doc/workspace';
import { fmtMm, parseLength } from '../doc/expr';
import { TYPES } from './catalog';
import { blobs } from './blobs';
import { fileUrl, go, I, Icon, Menu, needsUpdate, Pill, rawUrl, refreshFrom, TypeIcon, useBlobs, useConfirm } from './common';
import { RenameDialog } from './pages';
import { stageFiles } from './NewItem';

// ---------- nagłówek elementu ----------
export function ItemHeader({ doc, manifest, item, children }: { doc: Doc; manifest: Manifest; item: Item; children?: React.ReactNode }) {
  const f = useMemo(() => freshness(doc, manifest), [doc, manifest]);
  const [rename, setRename] = useState(false);
  const [confirm, ask] = useConfirm();
  const w = doc.workspaces.find(x => x.id === item.workspace);
  const down = downstream(doc, item.id).filter(id => needsUpdate(f.get(id)));
  const self = needsUpdate(f.get(item.id));
  const up = upstream(doc, item.id).filter(id => (doc.items.find(i => i.id === id)?.inputs ?? []).length === 0 || doc.items.find(i => i.id === item.id)?.inputs?.includes(id));
  const direct = (item.inputs ?? []).map(id => doc.items.find(i => i.id === id)).filter((i): i is Item => !!i);
  const users = doc.items.filter(i => i.inputs?.includes(item.id));
  void up;
  return (
    <>
      <div className="item-head">
        <nav className="crumbs" aria-label="Ścieżka"><a href="#/projects">Projekty</a><span>/</span><a href={'#/ws/' + item.workspace}>{w?.name}</a>{item.folder && <><span>/</span><span>{item.folder}</span></>}</nav>
        <div className="item-title">
          <TypeIcon item={item} size={20} />
          <h1>{item.name}</h1>
          <span className="kind">{TYPES[item.type].label}</span>
          <Pill f={f.get(item.id) ?? 'fresh'} />
          <span className="grow" />
          {children}
          {(self || down.length > 0) && <button className="btn primary" onClick={() => refreshFrom(doc, manifest, item.id)}>Zaktualizuj{down.length ? ` (${down.length + (self ? 1 : 0)})` : ''}</button>}
          <Menu label="Więcej" items={[
            { label: 'Ustawienia (nazwa, opis, oparty na)', onClick: () => setRename(true) },
            { label: 'Powiązania w projekcie', onClick: () => go(`#/ws/${item.workspace}/links?focus=${item.id}`) },
            { label: 'Usuń element', danger: true, onClick: () => ask('Usunąć element?', `„${item.name}” zostanie usunięty. Zmianę można cofnąć do czasu zapisu.`, 'Usuń', () => { store.execute({ type: 'removeItem', id: item.id }); go('#/ws/' + item.workspace); }) },
          ]} />
        </div>
        {item.description && <p className="item-desc">{item.description}</p>}
      </div>
      <div className="lstrip">
        <span className="caps">Oparty na</span>
        {direct.length ? direct.map(i => <a key={i.id} href={'#/item/' + i.id} className={'lchip ' + (needsUpdate(f.get(i.id)) ? 'warn' : '')}><TypeIcon item={i} size={13} />{i.name}</a>) : <span className="meta">—</span>}
        <span className="sep" aria-hidden="true" />
        <span className="caps">Używany przez</span>
        {users.length ? users.map(i => <a key={i.id} href={'#/item/' + i.id} className={'lchip ' + (needsUpdate(f.get(i.id)) ? 'warn' : i.planned ? 'plan' : '')}><TypeIcon item={i} size={13} />{i.name}</a>) : <span className="meta">—</span>}
      </div>
      {rename && <RenameDialog doc={doc} item={item} onClose={() => setRename(false)} />}
      {confirm}
    </>);
}

// ---------- Dokumentacja ----------
const isImg = (p: string) => /\.(jpe?g|png|webp|gif|heic)$/i.test(p);
const isPdf = (p: string) => /\.pdf$/i.test(p);
const size = (b: number) => (b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' kB');

export function DocumentsEditor({ item, manifest }: { item: Item; manifest: Manifest }) {
  useBlobs();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [confirm, ask] = useConfirm();
  const add = async (files: File[]) => { if (files.length) store.execute({ type: 'addFiles', item: item.id, files: await stageFiles(item.workspace, item.id, files) }); };
  const entries = [
    ...(item.sources ?? []).map(id => { const m = manifest[id] ?? {}; return { key: id, path: m.path ?? '', name: m.original_name ?? m.path?.split('/').pop() ?? id, note: m.note, meta: `${m.kind ?? 'źródło'} · status: ${m.status ?? '—'}`, removable: false, local: false }; }),
    ...(item.files ?? []).map(fr => ({ key: fr.path, path: fr.path, name: fr.name, note: undefined as string | undefined, meta: `${size(fr.size)} · przesłano ${fr.added ?? ''}`, removable: true, local: blobs.has(fr.path) })),
  ];
  return (
    <div className="page">
      <div className={'dropzone' + (drag ? ' on' : '')} onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={e => { e.preventDefault(); setDrag(false); add([...e.dataTransfer.files]); }}>
        <Icon d={I.upload} size={22} />
        <div className="grow"><b>Prześlij pliki</b><div className="meta">PDF, zdjęcia, skany, DWG – przeciągnij tutaj albo wybierz. Pliki trafią do repozytorium przy zapisie zmian (PR).</div></div>
        <button className="btn primary" onClick={() => input.current?.click()}>Wybierz pliki</button>
        <input ref={input} type="file" multiple hidden onChange={e => { add([...(e.target.files ?? [])]); e.target.value = ''; }} />
      </div>
      {entries.length ? <div className="src-grid">{entries.map(e => {
        const url = e.path ? (e.local ? fileUrl(e.path) : rawUrl(e.path)) : '';
        return (
          <section key={e.key} className="card src">
            {e.path && isImg(e.path) ? <button className="thumb" onClick={() => setPreview(url)}><img src={url} alt={e.name} loading="lazy" /></button>
              : <div className="thumb doc-thumb"><Icon d={TYPES.documents.icon} size={36} /><span>{isPdf(e.path) ? 'PDF' : e.path ? e.path.split('.').pop()?.toUpperCase() : 'USŁUGA'}</span></div>}
            <div className="src-body">
              <div className="row-head"><b className="grow">{e.name}</b>
                {e.removable && <Menu label={`Akcje: ${e.name}`} items={[{ label: 'Usuń plik', danger: true, onClick: () => ask('Usunąć plik?', `„${e.name}” zostanie usunięty z elementu.`, 'Usuń', () => store.execute({ type: 'removeFile', item: item.id, path: e.path })) }]} />}</div>
              <div className="meta">{e.meta}{e.local ? ' · tylko w tej przeglądarce do zapisu' : ''}</div>
              {e.note && <p className="note">{e.note}</p>}
              {url && <a href={url} target="_blank" rel="noreferrer">Otwórz {isPdf(e.path) ? 'PDF' : 'plik'}</a>}
            </div>
          </section>);
      })}</div> : <div className="card empty"><p>Brak plików. Prześlij pierwszy plik.</p></div>}
      {preview && <div className="lightbox" onClick={() => setPreview(null)} role="dialog" aria-label="Podgląd"><img src={preview} alt="" /></div>}
      {confirm}
    </div>);
}

// ---------- Inwentaryzacja ----------
const M_STATUS: Record<Measurement['status'], string> = { measured: 'Pomiar', project: 'Projekt', ordered: 'Zamówione', assumed: 'Założenie', derived: 'Wyliczone', to_verify: 'Do weryfikacji' };

export function SurveyEditor({ doc, item, manifest }: { doc: Doc; item: Item; manifest: Manifest }) {
  useBlobs();
  const spec = doc.specs.find(s => s.id === item.id);
  const [tab, setTab] = useState<'values' | 'yaml'>('values');
  const [pinFor, setPinFor] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ key: string; text: string } | null>(null);
  const [adding, setAdding] = useState<{ label: string; text: string } | null>(null);
  const [confirm, ask] = useConfirm();
  const yamlText = useMemo(() => (spec ? spec.measurements.map(m => `- key: ${m.key}\n  label: ${m.label}\n  value: ${m.value}\n  status: ${m.status}${m.expression ? `\n  expression: ${m.expression}` : ''}${m.pin ? `\n  pin: [${m.pin.join(', ')}]` : ''}`).join('\n') : ''), [spec]);
  if (!spec) return <div className="page"><p className="muted">Brak danych inwentaryzacji {item.id}.</p></div>;
  const images = doc.items.filter(i => (item.inputs ?? []).includes(i.id) && i.type === 'documents').flatMap(i => [
    ...(i.sources ?? []).map(id => manifest[id]?.path).filter((p): p is string => !!p && isImg(p)),
    ...(i.files ?? []).map(fr => fr.path).filter(isImg),
  ]);
  const src = spec.source ? manifest[spec.source] : undefined;
  const set = (key: string, patch: Partial<Pick<Measurement, 'status' | 'value' | 'pin' | 'expression'>>) => store.execute({ type: 'setMeasurement', spec: spec.id, key, patch });
  const onPhoto = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!pinFor) return;
    const r = e.currentTarget.getBoundingClientRect();
    set(pinFor, { pin: [Math.round(((e.clientX - r.left) / r.width) * 1000) / 10, Math.round(((e.clientY - r.top) / r.height) * 1000) / 10] });
    setPinFor(null);
  };
  const addRow = () => {
    if (!adding) return;
    const p = parseLength(adding.text);
    if (!adding.label.trim() || !p || p.relative) { store.toast('Podaj nazwę odczytu i wartość, np. 265 cm albo 75+100+90cm'); return; }
    const key = 'm' + (spec.measurements.length + 1) + '_' + Date.now().toString(36).slice(-3);
    store.execute({ type: 'addMeasurement', spec: spec.id, measurement: { key, label: adding.label.trim(), value: p.value, status: 'to_verify', ...(p.expression !== String(p.value) ? { expression: p.expression } : {}) } });
    setAdding(null);
  };
  return (
    <div className="page"><div className="spec-grid">
      <section className="card evidence">
        <div className="row-head"><h2 className="grow">Dowód</h2>
          {images.length > 0 && <select aria-label="Zdjęcie dowodu" value={spec.evidence ?? ''} onChange={e => store.execute({ type: 'setEvidence', spec: spec.id, evidence: e.target.value || null })}>
            <option value="">(bez zdjęcia)</option>{images.map(p => <option key={p} value={p}>{p.split('/').pop()}</option>)}</select>}</div>
        <div className="meta">{src ? `${src.original_name ?? spec.source} · status źródła: ${src.status ?? '—'}` : images.length ? 'Wybierz zdjęcie z dokumentacji, na której opiera się ta inwentaryzacja.' : 'Dodaj w „Oparty na” element Dokumentacja ze zdjęciem szkicu.'}</div>
        {spec.evidence && (
          <div className={'photo' + (pinFor ? ' picking' : '')} onClick={onPhoto} role={pinFor ? 'button' : undefined} aria-label={pinFor ? 'Kliknij miejsce na zdjęciu' : undefined}>
            <img src={fileUrl(spec.evidence)} alt="Zdjęcie dowodu" />
            {spec.measurements.map((m, k) => m.pin && <span key={m.key} className={'pin ' + (m.status === 'to_verify' ? 'v' : 'ok')} style={{ left: m.pin[0] + '%', top: m.pin[1] + '%' }}>{k + 1}</span>)}
          </div>)}
        {pinFor && <p className="hint">Kliknij na zdjęciu miejsce odczytu nr {spec.measurements.findIndex(m => m.key === pinFor) + 1}. <button className="link" onClick={() => setPinFor(null)}>Anuluj</button></p>}
        {spec.note && <p className="note">{spec.note}</p>}
      </section>
      <section className="card values">
        <div className="row-head"><h2 className="grow">Odczyty ({spec.measurements.length})</h2>
          <button className="btn sm" onClick={() => setAdding({ label: '', text: '' })}><Icon d={I.create} size={16} />Dodaj odczyt</button>
          <div className="seg2" role="tablist"><button role="tab" aria-selected={tab === 'values'} className={tab === 'values' ? 'on' : ''} onClick={() => setTab('values')}>Wartości</button><button role="tab" aria-selected={tab === 'yaml'} className={tab === 'yaml' ? 'on' : ''} onClick={() => setTab('yaml')}>YAML</button></div></div>
        {adding && (
          <form className="add-row" onSubmit={e => { e.preventDefault(); addRow(); }}>
            <input autoFocus placeholder="Co zmierzono, np. Ściana S3 na gotowo" value={adding.label} onChange={e => setAdding({ ...adding, label: e.target.value })} aria-label="Nazwa odczytu" />
            <input placeholder="Wartość, np. 265 cm" value={adding.text} onChange={e => setAdding({ ...adding, text: e.target.value })} aria-label="Wartość" />
            <button className="btn sm primary">Dodaj</button><button type="button" className="btn sm" onClick={() => setAdding(null)}>Anuluj</button>
          </form>)}
        {tab === 'values' ? (
          <div className="table-wrap"><table className="mtable">
            <thead><tr><th>#</th><th>Odczyt</th><th className="r">Wartość</th><th>Status</th><th /></tr></thead>
            <tbody>{spec.measurements.map((m, k) => (
              <tr key={m.key}>
                <td className="meta">{k + 1}</td>
                <td>{m.label}<div className="meta">{m.expression ? `„${m.expression}”` : m.key}{m.note ? ` · ${m.note}` : ''}</div></td>
                <td className="r num">{edit?.key === m.key ? (
                  <form onSubmit={e => { e.preventDefault(); const p = parseLength(edit.text); if (p && !p.relative) { set(m.key, { value: p.value, expression: p.expression, status: 'to_verify' }); setEdit(null); } }}>
                    <input autoFocus className="cell-input" value={edit.text} onChange={e => setEdit({ key: m.key, text: e.target.value })} onBlur={() => setEdit(null)} aria-label="Nowa wartość" />
                  </form>) : <button className="link num" onClick={() => setEdit({ key: m.key, text: String(m.value) })} title="Popraw odczyt">{fmtMm(m.value)}</button>}</td>
                <td><span className={'pill ' + (m.status === 'to_verify' ? 'warn' : 'ok')}>{M_STATUS[m.status]}</span></td>
                <td className="acts">
                  {m.status === 'to_verify' ? <button className="btn sm primary" onClick={() => set(m.key, { status: 'measured' })}>Zatwierdź</button>
                    : <button className="btn sm" onClick={() => set(m.key, { status: 'to_verify' })}>Do weryfikacji</button>}
                  {spec.evidence && <button className="btn sm" onClick={() => setPinFor(m.key)} aria-label={`Wskaż odczyt ${k + 1} na zdjęciu`} title="Wskaż na zdjęciu">📍</button>}
                  <Menu label={`Akcje odczytu ${k + 1}`} className="icon-btn sm" items={[{ label: 'Usuń odczyt', danger: true, onClick: () => ask('Usunąć odczyt?', `„${m.label}” zostanie usunięty.`, 'Usuń', () => store.execute({ type: 'removeMeasurement', spec: spec.id, key: m.key })) }]} />
                </td>
              </tr>))}</tbody>
          </table></div>) : <pre className="code">{yamlText}</pre>}
        {!spec.measurements.length && !adding && <p className="muted">Brak odczytów. Dodaj pierwszy – wpisz wartość tak, jak zapisał ją wykonawca (np. „75+100+90cm”).</p>}
        <p className="hint">Nowy lub poprawiony odczyt ma status „do weryfikacji”. Zatwierdzona zmiana oznacza elementy, które się na nim opierają, jako „Wymaga aktualizacji”.</p>
      </section>
      {confirm}
    </div></div>);
}

// ---------- Zestawienie powierzchni ----------
function roomRows(doc: Doc) {
  const d = derive(doc);
  return doc.rooms.map(r => {
    const p = d.rooms.get(r.id)!.polygon;
    const perimeter = p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + Math.hypot(b[0] - a[0], b[1] - a[1]); }, 0);
    const h = r.clear_height_mm ?? doc.levels[0].ceiling_mm;
    const openings = doc.openings.filter(o => o.rooms.includes(r.number));
    const openArea = openings.reduce((s, o) => s + o.width.value * (o.head.value - o.sill.value), 0);
    return { r, polygon: p, area: polygonArea(p) / 1e6, perimeter: perimeter / 1000, wall: (perimeter * h - openArea) / 1e6, gross: (perimeter * h) / 1e6, openings, h };
  });
}
const n = (v: number, dgt = 2) => v.toLocaleString('pl-PL', { minimumFractionDigits: dgt, maximumFractionDigits: dgt });

export function ScheduleEditor({ doc }: { doc: Doc }) {
  const rows = useMemo(() => roomRows(doc), [doc]);
  const [sort, setSort] = useState<'id' | 'area'>('id');
  const sorted = [...rows].sort((a, b) => (sort === 'area' ? b.area - a.area : a.r.number - b.r.number));
  const sum = (k: 'area' | 'perimeter' | 'wall') => rows.reduce((s, x) => s + x[k], 0);
  const csv = () => {
    const lines = [['Pomieszczenie', 'Nazwa', 'Pole m2', 'Obwód m', 'Wysokość mm', 'Ściany netto m2', 'Otwory'].join(';'),
      ...sorted.map(x => [x.r.id, x.r.name, n(x.area), n(x.perimeter), x.h, n(x.wall), x.openings.length].join(';'))];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = 'zestawienie-powierzchni.csv'; a.click();
  };
  return (
    <div className="page">
      <div className="ribbon"><span className="caps">Zestawienie</span>
        <div className="seg2" role="group" aria-label="Sortowanie"><button className={sort === 'id' ? 'on' : ''} onClick={() => setSort('id')}>Wg numeru</button><button className={sort === 'area' ? 'on' : ''} onClick={() => setSort('area')}>Wg pola</button></div>
        <span className="grow" /><button className="btn" onClick={csv}>Eksport CSV</button></div>
      <div className="kpis">
        <div className="card kpi"><span className="meta">Powierzchnia pomieszczeń</span><b>{n(sum('area'))} m²</b></div>
        <div className="card kpi"><span className="meta">Ściany do wykończenia (netto)</span><b>{n(sum('wall'))} m²</b></div>
        <div className="card kpi"><span className="meta">Obwód pomieszczeń (listwy)</span><b>{n(sum('perimeter'), 1)} m</b></div>
        <div className="card kpi"><span className="meta">Pomieszczenia · otwory</span><b>{doc.rooms.length} · {doc.openings.length}</b></div>
      </div>
      <section className="card table-wrap">
        <table className="items">
          <thead><tr><th>Pomieszczenie</th><th className="r">Pole</th><th className="r">Obwód</th><th className="r">Wysokość</th><th className="r">Ściany netto</th><th className="r">Otwory</th></tr></thead>
          <tbody>{sorted.map(x => (
            <tr key={x.r.id}><td>{x.r.id} · {x.r.name}</td><td className="r num">{n(x.area)} m²</td><td className="r num">{n(x.perimeter)} m</td>
              <td className="r num">{fmtMm(x.h)}</td><td className="r num">{n(x.wall)} m²</td><td className="r num">{x.openings.length}</td></tr>))}</tbody>
          <tfoot><tr><td>Razem</td><td className="r num">{n(sum('area'))} m²</td><td className="r num">{n(sum('perimeter'))} m</td><td /><td className="r num">{n(sum('wall'))} m²</td><td className="r num">{doc.openings.length}</td></tr></tfoot>
        </table>
      </section>
      <p className="hint">Liczone na żywo z modelu budynku (rdzeń ścian, bez tynku). Ściany netto = obwód × wysokość − otwory.</p>
    </div>);
}

// ---------- Karta pomieszczenia ----------
export function RoomEditor({ doc, item }: { doc: Doc; item: Item }) {
  const rows = useMemo(() => roomRows(doc), [doc]);
  const roomId = String(item.settings?.room ?? doc.rooms[0]?.id);
  const x = rows.find(r => r.r.id === roomId) ?? rows[0];
  if (!x) return <div className="page"><p className="muted">Model nie ma pomieszczeń.</p></div>;
  const p = x.polygon;
  const xs = p.map(q => q[0]), ys = p.map(q => q[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const pad = Math.max(maxX - minX, maxY - minY) * 0.12;
  const walls = p.map((a, i) => { const b = p[(i + 1) % p.length]; return { a, b, len: Math.hypot(b[0] - a[0], b[1] - a[1]) }; });
  return (
    <div className="page">
      <div className="ribbon"><span className="caps">Pomieszczenie</span>
        <select value={roomId} onChange={e => store.execute({ type: 'updateItem', id: item.id, patch: { settings: { ...(item.settings ?? {}), room: e.target.value } } })} aria-label="Pomieszczenie">
          {doc.rooms.map(r => <option key={r.id} value={r.id}>{r.id} · {r.name}</option>)}</select>
        <span className="grow" /><span className="meta">Rozwinięcia ścian i wykończenia – w kolejnych etapach planu</span></div>
      <div className="kpis">
        <div className="card kpi"><span className="meta">Podłoga</span><b>{n(x.area)} m²</b></div>
        <div className="card kpi"><span className="meta">Ściany brutto / netto</span><b>{n(x.gross, 1)} / {n(x.wall, 1)} m²</b></div>
        <div className="card kpi"><span className="meta">Obwód</span><b>{n(x.perimeter)} m</b></div>
        <div className="card kpi"><span className="meta">Wysokość</span><b>{fmtMm(x.h)}</b></div>
      </div>
      <div className="room-grid">
        <section className="card room-plan">
          <h2>{x.r.id} · {x.r.name}</h2>
          <svg viewBox={`${minX - pad} ${minY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad}`} role="img" aria-label={`Obrys ${x.r.name}`}>
            <polygon points={p.map(q => q.join(',')).join(' ')} className="room-poly" />
            {walls.map((w, i) => {
              const mx = (w.a[0] + w.b[0]) / 2, my = (w.a[1] + w.b[1]) / 2;
              return <g key={i}><circle cx={w.a[0]} cy={w.a[1]} r={pad * 0.08} className="room-v" />
                <text x={mx} y={my} className="room-dim" fontSize={pad * 0.32} textAnchor="middle" dominantBaseline="middle">{i + 1}: {Math.round(w.len)}</text></g>;
            })}
          </svg>
          <p className="meta">Wymiary w mm po licu rdzenia ścian. Numery ścian liczone od narożnika przy osi.</p>
        </section>
        <section className="card table-wrap">
          <table className="items"><thead><tr><th>Ściana</th><th className="r">Długość</th><th className="r">Powierzchnia brutto</th></tr></thead>
            <tbody>{walls.map((w, i) => <tr key={i}><td>Ściana {i + 1}</td><td className="r num">{fmtMm(Math.round(w.len))}</td><td className="r num">{n((w.len * x.h) / 1e6)} m²</td></tr>)}</tbody></table>
          <table className="items"><thead><tr><th>Otwór</th><th>Typ</th><th className="r">Szer. × wys.</th><th className="r">Parapet</th></tr></thead>
            <tbody>{x.openings.map(o => <tr key={o.id}><td>{o.id}</td><td className="dim">{o.type === 'window' ? 'okno' : o.type === 'door' ? 'drzwi' : 'przejście'}</td>
              <td className="r num">{Math.round(o.width.value)} × {Math.round(o.head.value - o.sill.value)}</td><td className="r num">{Math.round(o.sill.value)}</td></tr>)}</tbody></table>
        </section>
      </div>
    </div>);
}

// ---------- element w przygotowaniu ----------
export function PlannedEditor({ doc, item }: { doc: Doc; item: Item }) {
  const t = TYPES[item.type];
  return (
    <div className="page"><section className="card planned-card">
      <div className="row-head"><span className={'ticon lg t-' + t.stage}><Icon d={t.icon} size={28} /></span><div className="grow"><h2>{t.label}</h2><span className="meta">Edytor: {t.coming}</span></div></div>
      <p>{t.desc}</p>
      <p className="muted">Element już istnieje w projekcie: ma nazwę, powiązania („Oparty na”) i ustawienia. Gdy edytor powstanie, element otworzy się w nim bez przenoszenia danych.</p>
      {typeof item.settings?.room === 'string' && <p className="meta">Pomieszczenie: {doc.rooms.find(r => r.id === item.settings!.room)?.name ?? item.settings.room}</p>}
    </section></div>);
}
