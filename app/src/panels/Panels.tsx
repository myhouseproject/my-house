// Panele: drzewo elementów (lewy) i właściwości z pochodzeniem danych (prawy).
import { useMemo, useState } from 'react';
import type { Element, HouseDocument, Provenance } from '../model/schema';
import { STATUS_COLOR, STATUS_LABEL, bounds, elementById, polygonArea } from '../model/schema';
import { store, useStore } from '../model/store';
import { hostWalls } from '../geometry/walls';

const num = (v: number, d = 2) => v.toLocaleString('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d });
const mm = (v: number | null | undefined) => (v == null ? '—' : `${num(v, 0)} mm`);
const TYPE_LABEL: Record<string, string> = {
  room: 'Pomieszczenie', wall_core: 'Ściana konstrukcyjna', partition: 'Ścianka działowa', column: 'Słup',
  window: 'Okno', door: 'Drzwi', passage: 'Przejście',
};

export function Badge({ p }: { p: Provenance }) {
  return <span className="badge" style={{ background: STATUS_COLOR[p.status] }} title={p.source_status}>{STATUS_LABEL[p.status]}</span>;
}

function label(e: Element) {
  if (e.type === 'room') return `${e.id} · ${e.name}`;
  if (e.type === 'wall') return `${e.id} · ${TYPE_LABEL[e.kind]}`;
  return `${e.id} · ${TYPE_LABEL[e.type]}${e.label ? ' – ' + e.label : ''}`;
}

export function Outline({ doc }: { doc: HouseDocument }) {
  const selected = useStore(s => s.selected);
  const [q, setQ] = useState('');
  const groups: [string, Element[]][] = [
    ['Pomieszczenia', doc.rooms], ['Ściany', doc.walls], ['Okna i drzwi', doc.openings],
  ];
  const match = (e: Element) => !q || label(e).toLowerCase().includes(q.toLowerCase());
  return (
    <div className="outline">
      <input className="search" placeholder="Szukaj (np. R07, łazienka, DR12)" value={q} onChange={e => setQ(e.target.value)} />
      {groups.map(([name, items]) => (
        <details key={name} open>
          <summary>{name} <span className="count">{items.filter(match).length}</span></summary>
          <ul>
            {items.filter(match).map(e => (
              <li key={e.id} className={e.id === selected ? 'on' : ''} onClick={() => store.select(e.id)}
                onPointerEnter={() => store.hover(e.id)} onPointerLeave={() => store.hover(null)}>
                <span className="dot" style={{ background: STATUS_COLOR[e.provenance.status] }} />{label(e)}
              </li>))}
          </ul>
        </details>))}
    </div>);
}

function Row({ k, v, status }: { k: string; v: React.ReactNode; status?: keyof typeof STATUS_LABEL }) {
  return <><dt>{k}</dt><dd>{v}{status && <span className="mini" style={{ color: STATUS_COLOR[status] }}> · {STATUS_LABEL[status]}</span>}</dd></>;
}

export function Properties({ doc }: { doc: HouseDocument }) {
  const selected = useStore(s => s.selected);
  const host = useMemo(() => hostWalls(doc), [doc]);
  const e = selected ? elementById(doc, selected) : undefined;
  if (!e) return (
    <div className="props empty">
      <p>Wybierz element w rzucie, w 3D lub na liście.</p>
      <h4>Do wyjaśnienia ({doc.issues.length})</h4>
      <ul className="issues">{doc.issues.map(i => <li key={i.id}><b>{i.id}</b> {i.topic}<br /><small>{i.observation}</small></li>)}</ul>
    </div>);
  const p = e.provenance;
  let rows: JSX.Element;
  if (e.type === 'room') {
    const area = polygonArea(e.polygon_mm) / 1e6, [a, b, c, d] = bounds(e.polygon_mm);
    rows = <>
      <Row k="Nazwa" v={e.name} /><Row k="Numer" v={e.number} />
      <Row k="Pole (model)" v={`${num(area)} m²`} status={p.status} />
      <Row k="Pole (projekt)" v={e.reported_area_m2 != null ? `${num(e.reported_area_m2)} m²` : '—'} status="project" />
      <Row k="Gabaryt" v={`${num((c - a) / 1000)} × ${num((d - b) / 1000)} m`} />
      <Row k="Wysokość w świetle" v={mm(e.clear_height_mm)} />
      <Row k="Otwory" v={doc.openings.filter(o => o.rooms.includes(e.number)).map(o => o.id).join(', ') || '—'} />
    </>;
  } else if (e.type === 'wall') {
    const [a, b, c, d] = bounds(e.footprint_mm);
    rows = <>
      <Row k="Rodzaj" v={TYPE_LABEL[e.kind]} />
      <Row k="Grubość (najmniejszy wymiar)" v={mm(Math.min(c - a, d - b))} status={p.status} />
      <Row k="Gabaryt w rzucie" v={`${num((c - a) / 1000)} × ${num((d - b) / 1000)} m`} />
      <Row k="Wysokość" v={`${mm(e.z_bottom_mm)} → ${mm(e.z_top_mm)}`} status="derived" />
      <Row k="Pole przekroju" v={`${num(polygonArea(e.footprint_mm) / 1e6, 3)} m²`} />
      <Row k="Otwory w ścianie" v={[...host].filter(([, w]) => w === e.id).map(([o]) => o).join(', ') || '—'} />
    </>;
  } else {
    const [[x0, y0], [x1, y1]] = e.rect_mm;
    rows = <>
      <Row k="Rodzaj" v={TYPE_LABEL[e.type]} /><Row k="Opis" v={e.label ?? '—'} />
      <Row k="Szerokość otworu" v={mm(Math.max(x1 - x0, y1 - y0))} status={p.status} />
      <Row k="Wymiar nominalny" v={e.nominal_width_mm ? `${num(e.nominal_width_mm, 0)} × ${num(e.nominal_height_mm ?? 0, 0)} mm` : '—'} status="project" />
      <Row k="Parapet / dół" v={mm(e.sill_mm)} status={e.height_status} />
      <Row k="Góra otworu" v={mm(e.top_mm)} status={e.height_status} />
      <Row k="Ściana" v={host.get(e.id) ?? '—'} />
      <Row k="Pomieszczenia" v={e.rooms.filter(Boolean).map(n => 'R' + String(n).padStart(2, '0')).join(', ') || '—'} />
    </>;
  }
  return (
    <div className="props">
      <div className="props-head"><strong>{label(e)}</strong><Badge p={p} /></div>
      <dl>{rows}</dl>
      <h4>Pochodzenie</h4>
      <dl>
        <Row k="Status" v={`${STATUS_LABEL[p.status]} (${p.source_status ?? '—'})`} />
        {p.source_id && <Row k="Źródło" v={p.source_id} />}
        {p.source && Object.entries(p.source).map(([k, v]) => <Row key={k} k={k} v={String(v)} />)}
      </dl>
      {p.note && <p className="note">{p.note}</p>}
      <details className="raw"><summary>Dane elementu (dokument)</summary><pre>{JSON.stringify(e, null, 1)}</pre></details>
    </div>);
}
