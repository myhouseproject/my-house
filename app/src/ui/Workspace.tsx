// Obszar roboczy jak w Fabric: lista elementów, lineage, strona elementu (źródło, specyfikacja, semantyka…).
import { useMemo, useState } from 'react';
import type { Doc, Item, Measurement } from '../doc/schema';
import { derive, polygonArea } from '../doc/derive';
import { store } from '../doc/store';
import { downstream, freshness, inputsHash, LAYERS, TYPE_LABEL, upstream, versions, type Freshness, type Manifest } from '../doc/workspace';
import { REPOSITORY } from '../config';
import { fmtMm, parseLength } from '../doc/expr';

export const FRESH: Record<Freshness, { label: string; cls: string }> = {
  fresh: { label: 'Aktualne', cls: 'ok' }, stale: { label: 'Do odświeżenia', cls: 'warn' },
  to_verify: { label: 'Do weryfikacji', cls: 'warn' }, planned: { label: 'Planowane', cls: 'plan' }, never: { label: 'Nieodświeżane', cls: 'warn' },
};
const layerLabel = (id: Item['layer']) => LAYERS.find(l => l.id === id)!.label;
export const go = (hash: string) => { location.hash = hash; };
export const rawUrl = (path: string) => `https://raw.githubusercontent.com/${REPOSITORY.owner}/${REPOSITORY.name}/${REPOSITORY.base}/${path.split('/').map(encodeURIComponent).join('/')}`;

export function Pill({ f }: { f: Freshness }) {
  return <span className={'pill ' + FRESH[f].cls}><span className="pdot" aria-hidden="true" />{FRESH[f].label}</span>;
}

/** Komenda odświeżenia: element (jeśli wymaga) + wszystko w dół, co jest nieaktualne. */
export function refreshFrom(doc: Doc, manifest: Manifest, id: string | null) {
  const f = freshness(doc, manifest), v = versions(doc, manifest), on = new Date().toISOString().slice(0, 10);
  const ids = id ? [id, ...downstream(doc, id)] : doc.items.map(i => i.id);
  const stamps: Record<string, { inputs: string; on: string }> = {};
  for (const x of ids) {
    const item = doc.items.find(i => i.id === x)!;
    if ((f.get(x) === 'stale' || f.get(x) === 'never') && (item.inputs ?? []).length) stamps[x] = { inputs: inputsHash(item, v), on };
  }
  if (Object.keys(stamps).length) store.execute({ type: 'refresh', stamps });
}

const NEW_TYPES: { layer: string; type: string; desc: string }[] = [
  { layer: 'ŹRÓDŁA', type: 'Źródło', desc: 'PDF z rzutem, zdjęcie szkicu, tekst, oferta, mapa.' },
  { layer: 'BRĄZ', type: 'Specyfikacja YAML', desc: 'Odczyty ze źródeł: wartość, status, dowód na zdjęciu.' },
  { layer: 'SREBRO', type: 'Rzut 2D', desc: 'Ściany, otwory, pomieszczenia – edycja wymiarem.' },
  { layer: 'ZŁOTO', type: 'Model 3D', desc: 'Wysokości, stropy, połączenia, wnęki.' },
  { layer: 'SEMANTYKA', type: 'Model semantyczny', desc: 'Elementy i miary: pola, obwody, powierzchnie ścian.' },
  { layer: 'WIZUALIZACJA', type: 'Projekt wnętrza', desc: 'Wykończenia, płytki, meble, warianty, decyzje.' },
  { layer: 'TEREN', type: 'Teren i ogród', desc: 'Działka i rzeźba terenu, wspólne współrzędne.' },
  { layer: 'ORKIESTRACJA', type: 'Potok odświeżania', desc: 'Nowe źródło → specyfikacja → rzut → 3D → wnętrze.' },
];

export function WorkspaceHome({ doc, manifest }: { doc: Doc; manifest: Manifest }) {
  const [layer, setLayer] = useState<string>('all');
  const [catalog, setCatalog] = useState(false);
  const f = useMemo(() => freshness(doc, manifest), [doc, manifest]);
  const stale = doc.items.filter(i => f.get(i.id) === 'stale' || f.get(i.id) === 'never');
  const verify = doc.items.filter(i => f.get(i.id) === 'to_verify');
  const rows = doc.items.filter(i => layer === 'all' || i.layer === layer);
  const lead = verify.length ? `${verify.map(i => i.name).join(', ')}: wartości czekają na weryfikację.`
    : stale.length ? `${stale.length} ${stale.length === 1 ? 'element czeka' : 'elementy czekają'} na odświeżenie po zmianie wejść.`
    : 'Wszystkie elementy są aktualne względem swoich źródeł.';
  return (
    <div className="page">
      <div className="page-head">
        <div className="grow">
          <div className="eyebrow">Obszar roboczy</div>
          <h1>{doc.project.name}</h1>
          <p className="lead">{lead}</p>
        </div>
        <div className="actions">
          {stale.length > 0 && <button className="btn" onClick={() => refreshFrom(doc, manifest, null)}>Odśwież nieaktualne ({stale.length})</button>}
          <button className="btn" onClick={() => go('#/lineage')}>Widok lineage</button>
          <button className="btn primary" aria-expanded={catalog} onClick={() => setCatalog(!catalog)}>+ Nowy element</button>
        </div>
      </div>
      {catalog && (
        <section className="card catalog" aria-label="Nowy element">
          <h2>Dodaj element do obszaru roboczego</h2>
          <p className="muted">Elementy łączą się w przepływ: wejścia → element → wyjścia. Dodawanie z interfejsu (z przesyłaniem plików do repozytorium) – w następnym kroku; dziś elementy definiuje <code>project/workspace.yaml</code>.</p>
          <div className="cat-grid">{NEW_TYPES.map(t => <div key={t.type} className="cat"><span className="caps">{t.layer}</span><b>{t.type}</b><span className="muted">{t.desc}</span></div>)}</div>
        </section>)}
      <div className="chips" role="group" aria-label="Filtr warstwy">
        {[{ id: 'all', label: 'Wszystkie' }, ...LAYERS.map(l => ({ id: l.id, label: l.label }))].map(l =>
          <button key={l.id} className={'chip' + (layer === l.id ? ' on' : '')} aria-pressed={layer === l.id} onClick={() => setLayer(l.id)}>{l.label}</button>)}
      </div>
      <section className="card table-wrap">
        <table className="items">
          <thead><tr><th>Nazwa</th><th>Typ</th><th>Warstwa</th><th>Status</th><th>Wejścia</th><th>Odświeżono</th></tr></thead>
          <tbody>{rows.map(i => (
            <tr key={i.id} onClick={() => go('#/item/' + i.id)}>
              <td><a href={'#/item/' + i.id} className="strong">{i.name}</a></td>
              <td><span className="kind">{TYPE_LABEL[i.type]}</span></td>
              <td className="dim">{layerLabel(i.layer)}</td>
              <td><Pill f={f.get(i.id)!} /></td>
              <td className="dim">{i.sources ? `${i.sources.length} ${i.sources.length === 1 ? 'plik' : 'pliki/usługi'}` : (i.inputs ?? []).map(x => doc.items.find(y => y.id === x)?.name).join(', ') || '—'}</td>
              <td className="meta">{i.refreshed?.on ?? '—'}</td>
            </tr>))}</tbody>
        </table>
      </section>
    </div>);
}

export function Lineage({ doc, manifest }: { doc: Doc; manifest: Manifest }) {
  const f = useMemo(() => freshness(doc, manifest), [doc, manifest]);
  const W = 196, H = 78, GX = 64, GY = 22, TOP = 34;
  const pos = new Map<string, { x: number; y: number }>();
  LAYERS.forEach((l, c) => doc.items.filter(i => i.layer === l.id).forEach((i, r) => pos.set(i.id, { x: c * (W + GX), y: TOP + r * (H + GY) })));
  const width = LAYERS.length * (W + GX) - GX, height = Math.max(...[...pos.values()].map(p => p.y)) + H + 8;
  const edges = doc.items.flatMap(i => (i.inputs ?? []).map(from => ({ from, to: i.id })));
  return (
    <div className="page">
      <div className="page-head"><div className="grow"><div className="eyebrow">Obszar roboczy · {doc.project.name}</div><h1>Lineage</h1>
        <p className="lead">Każdy element wie, z czego powstał. Zmiana źródła lub specyfikacji oznacza wszystko w dół przepływu jako „do odświeżenia”.</p></div>
        <div className="actions"><button className="btn" onClick={() => go('#/')}>Lista elementów</button></div></div>
      <section className="card lineage-wrap">
        <div className="lineage" style={{ width, height }}>
          {LAYERS.map((l, c) => <div key={l.id} className="lin-head caps" style={{ left: c * (W + GX), width: W }}>{l.short}</div>)}
          <svg width={width} height={height} className="lin-edges" aria-hidden="true">
            {edges.map(e => {
              const a = pos.get(e.from)!, b = pos.get(e.to)!;
              const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2, mx = (x1 + x2) / 2;
              const stale = ['stale', 'never'].includes(f.get(e.to)!);
              return <path key={e.from + e.to} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2 - 6},${y2}`} className={stale ? 'stale' : ''} markerEnd="url(#arr)" />;
            })}
            <defs><marker id="arr" viewBox="0 0 6 6" refX="1" refY="3" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#848D9A" /></marker></defs>
          </svg>
          {doc.items.map(i => { const p = pos.get(i.id)!; return (
            <a key={i.id} href={'#/item/' + i.id} className={'lin-card' + (i.planned ? ' planned' : '')} style={{ left: p.x, top: p.y, width: W, height: H }}>
              <b>{i.name}</b><span className="muted">{TYPE_LABEL[i.type]}</span><Pill f={f.get(i.id)!} />
            </a>); })}
        </div>
      </section>
    </div>);
}

function LineageStrip({ doc, item, f }: { doc: Doc; item: Item; f: Map<string, Freshness> }) {
  const chip = (id: string, self = false) => {
    const it = doc.items.find(x => x.id === id)!;
    return <a key={id} href={'#/item/' + id} className={'lchip ' + (self ? 'self' : FRESH[f.get(id)!].cls)}>{it.name}</a>;
  };
  const up = upstream(doc, item.id), down = downstream(doc, item.id);
  return (
    <div className="lstrip"><span className="caps">Lineage</span>
      {up.map(id => <span key={id} className="lpair">{chip(id)}<span aria-hidden="true">→</span></span>)}
      {chip(item.id, true)}
      {down.map(id => <span key={id} className="lpair"><span aria-hidden="true">→</span>{chip(id)}</span>)}
    </div>);
}

export function ItemHeader({ doc, manifest, item, children }: { doc: Doc; manifest: Manifest; item: Item; children?: React.ReactNode }) {
  const f = useMemo(() => freshness(doc, manifest), [doc, manifest]);
  const down = downstream(doc, item.id).filter(id => ['stale', 'never'].includes(f.get(id)!));
  const self = ['stale', 'never'].includes(f.get(item.id)!);
  return (
    <>
      <div className="item-head">
        <a href="#/" className="back">← {doc.project.name}</a>
        <h1>{item.name}</h1>
        <span className="kind">{TYPE_LABEL[item.type]} · {layerLabel(item.layer)}</span>
        <Pill f={f.get(item.id)!} />
        <span className="grow" />
        {children}
        {(self || down.length > 0) && <button className="btn primary" onClick={() => refreshFrom(doc, manifest, item.id)}>Odśwież{down.length ? ` w dół (${down.length + (self ? 1 : 0)})` : ''}</button>}
      </div>
      <LineageStrip doc={doc} item={item} f={f} />
    </>);
}

export function SourceView({ item, manifest }: { item: Item; manifest: Manifest }) {
  return (
    <div className="page"><div className="src-grid">
      {(item.sources ?? []).map(id => {
        const m = manifest[id] ?? {}, path = m.path ?? '', img = /\.(jpe?g|png|webp)$/i.test(path), pdf = /\.pdf$/i.test(path);
        return (
          <section key={id} className="card src">
            {img && <a href={rawUrl(path)} target="_blank" rel="noreferrer" className="thumb"><img src={rawUrl(path)} alt={m.original_name ?? id} loading="lazy" /></a>}
            <div className="src-body">
              <b>{m.original_name ?? path.split('/').pop() ?? id}</b>
              <div className="meta">{id} · {m.kind ?? '—'} · status: {m.status ?? '—'}</div>
              {m.note && <p className="note">{m.note}</p>}
              <div className="meta">{m.sha256 ? `sha256 ${m.sha256.slice(0, 12)}…` : 'bez pliku w repozytorium'}</div>
              {path && (pdf || !img) && <a href={rawUrl(path)} target="_blank" rel="noreferrer">Otwórz {pdf ? 'PDF' : 'plik'}</a>}
            </div>
          </section>);
      })}
    </div></div>);
}

const M_STATUS: Record<Measurement['status'], string> = { measured: 'Pomiar', project: 'Projekt', ordered: 'Zamówione', assumed: 'Założenie', derived: 'Wyliczone', to_verify: 'Do weryfikacji' };

export function SpecView({ doc, item, manifest }: { doc: Doc; item: Item; manifest: Manifest }) {
  const spec = doc.specs.find(s => s.id === item.id);
  const [tab, setTab] = useState<'values' | 'yaml'>('values');
  const [pinFor, setPinFor] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ key: string; text: string } | null>(null);
  if (!spec) return <div className="page"><p className="muted">Brak specyfikacji {item.id} w project/specs.yaml.</p></div>;
  const src = manifest[spec.source];
  const set = (key: string, patch: Partial<Pick<Measurement, 'status' | 'value' | 'pin' | 'expression'>>) =>
    store.execute({ type: 'setMeasurement', spec: spec.id, key, patch });
  const onPhoto = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!pinFor) return;
    const r = e.currentTarget.getBoundingClientRect();
    set(pinFor, { pin: [Math.round(((e.clientX - r.left) / r.width) * 1000) / 10, Math.round(((e.clientY - r.top) / r.height) * 1000) / 10] });
    setPinFor(null);
  };
  const yamlText = useMemo(() => spec.measurements.map(m => `- key: ${m.key}\n  value: ${m.value}\n  status: ${m.status}${m.expression ? `\n  expression: ${m.expression}` : ''}${m.pin ? `\n  pin: [${m.pin.join(', ')}]` : ''}`).join('\n'), [spec]);
  return (
    <div className="page"><div className="spec-grid">
      <section className="card evidence">
        <h2>Dowód: {src?.original_name ?? spec.source}</h2>
        <div className="meta">{spec.source} · status źródła: {src?.status ?? '—'}</div>
        {spec.evidence ? (
          <div className={'photo' + (pinFor ? ' picking' : '')} onClick={onPhoto} role={pinFor ? 'button' : undefined} aria-label={pinFor ? 'Kliknij miejsce na zdjęciu' : undefined}>
            <img src={rawUrl(spec.evidence)} alt="Zdjęcie dowodu" />
            {spec.measurements.map((m, k) => m.pin && <span key={m.key} className={'pin ' + (m.status === 'to_verify' ? 'v' : 'ok')} style={{ left: m.pin[0] + '%', top: m.pin[1] + '%' }}>{k + 1}</span>)}
          </div>) : <p className="muted">Źródło bez zdjęcia – wartości z dokumentu {spec.source}.</p>}
        {pinFor && <p className="hint">Kliknij na zdjęciu miejsce, z którego odczytano wartość nr {spec.measurements.findIndex(m => m.key === pinFor) + 1}. <button className="link" onClick={() => setPinFor(null)}>Anuluj</button></p>}
        {spec.note && <p className="note">{spec.note}</p>}
      </section>
      <section className="card values">
        <div className="row-head"><h2 className="grow">Odczyty ({spec.measurements.length})</h2>
          <div className="seg2" role="tablist"><button role="tab" aria-selected={tab === 'values'} className={tab === 'values' ? 'on' : ''} onClick={() => setTab('values')}>Wartości</button><button role="tab" aria-selected={tab === 'yaml'} className={tab === 'yaml' ? 'on' : ''} onClick={() => setTab('yaml')}>YAML</button></div></div>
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
                  {m.status === 'to_verify'
                    ? <button className="btn sm primary" onClick={() => set(m.key, { status: 'measured' })}>Zatwierdź</button>
                    : <button className="btn sm" onClick={() => set(m.key, { status: 'to_verify' })}>Do weryfikacji</button>}
                  {spec.evidence && <button className="btn sm" onClick={() => setPinFor(m.key)} aria-label={`Pinezka dla odczytu ${k + 1}`}>📍</button>}
                </td>
              </tr>))}</tbody>
          </table></div>) : <pre className="code">{yamlText}</pre>}
        <p className="hint">Poprawienie odczytu ustawia go „do weryfikacji”. Zatwierdzona zmiana oznacza rzut, model i miary jako do odświeżenia.</p>
      </section>
    </div></div>);
}

export function SemanticView({ doc }: { doc: Doc }) {
  const d = useMemo(() => derive(doc), [doc]);
  const rows = doc.rooms.map(r => {
    const p = d.rooms.get(r.id)!.polygon;
    const perimeter = p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + Math.hypot(b[0] - a[0], b[1] - a[1]); }, 0);
    const h = r.clear_height_mm ?? doc.levels[0].ceiling_mm;
    const openings = doc.openings.filter(o => o.rooms.includes(r.number));
    const openArea = openings.reduce((s, o) => s + o.width.value * (o.head.value - o.sill.value), 0);
    return { r, area: polygonArea(p) / 1e6, perimeter: perimeter / 1000, wall: (perimeter * h - openArea) / 1e6, openings: openings.length, h };
  });
  const sum = (k: 'area' | 'perimeter' | 'wall') => rows.reduce((s, x) => s + x[k], 0);
  const n = (v: number, dgt = 2) => v.toLocaleString('pl-PL', { minimumFractionDigits: dgt, maximumFractionDigits: dgt });
  return (
    <div className="page">
      <div className="kpis">
        <div className="card kpi"><span className="meta">Powierzchnia pomieszczeń</span><b>{n(sum('area'))} m²</b></div>
        <div className="card kpi"><span className="meta">Ściany do wykończenia (brutto − otwory)</span><b>{n(sum('wall'))} m²</b></div>
        <div className="card kpi"><span className="meta">Obwód pomieszczeń (listwy)</span><b>{n(sum('perimeter'), 1)} m</b></div>
        <div className="card kpi"><span className="meta">Elementy</span><b>{doc.walls.length} ścian · {doc.openings.length} otworów</b></div>
      </div>
      <section className="card table-wrap">
        <table className="items">
          <thead><tr><th>Pomieszczenie</th><th className="r">Pole</th><th className="r">Obwód</th><th className="r">Wysokość</th><th className="r">Ściany netto</th><th className="r">Otwory</th></tr></thead>
          <tbody>{rows.map(x => (
            <tr key={x.r.id}><td>{x.r.id} · {x.r.name}</td><td className="r num">{n(x.area)} m²</td><td className="r num">{n(x.perimeter)} m</td>
              <td className="r num">{fmtMm(x.h)}</td><td className="r num">{n(x.wall)} m²</td><td className="r num">{x.openings}</td></tr>))}</tbody>
        </table>
      </section>
      <p className="hint">Miary liczone na żywo z modelu (rdzeń ścian, bez tynku). To jeden zestaw liczb dla wnętrz, kosztów i raportów; definicje miar w YAML – w kolejnym kroku.</p>
    </div>);
}

export function PlannedView({ item }: { item: Item }) {
  const text: Partial<Record<Item['type'], string>> = {
    interior: 'Projekt wnętrza: wykończenia, płytki (silnik układu już działa), meble, światło, warianty A/B/C i karty decyzji na telefon.',
    site: 'Teren i ogród: ten sam przepływ – źródła z Geoportalu, specyfikacja działki, plan, teren 3D – połączony z domem wspólnymi współrzędnymi.',
    spec: 'Specyfikacja działki: granice, rzędne, istniejące drzewa – odczyty ze źródeł z Geoportalu.',
  };
  return (
    <div className="page"><section className="card planned-card">
      <h2>Element w planie</h2>
      <p>{text[item.type] ?? 'Ten element powstanie w kolejnej fazie.'}</p>
      <p className="muted">Wejścia są już podłączone w lineage – gdy element powstanie, od razu dostanie status i odświeżanie. Do tego czasu wizualizacja wnętrza i terenu jest w <a href="../">dotychczasowym portalu</a>.</p>
    </section></div>);
}
