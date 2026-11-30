// Panele: lista elementów, inspektor (parametry ze stosem twierdzeń), pole wymiaru z regułami statusu.
import { useEffect, useRef, useState } from 'react';
import type { Doc, Param } from '../doc/schema';
import { STATUS_COLOR, STATUS_LABEL } from '../doc/schema';
import { derive, wallById, wallRun } from '../doc/derive';
import { store, useStore } from '../doc/store';
import { fmtMm, parseLength } from '../doc/expr';
import type { Command } from '../doc/commands';

const KIND: Record<string, string> = { wall_core: 'Ściana konstrukcyjna', partition: 'Ścianka działowa', column: 'Słup', window: 'Okno', door: 'Drzwi', passage: 'Przejście' };

export function Badge({ status }: { status: keyof typeof STATUS_LABEL }) {
  return <span className="badge" style={{ background: STATUS_COLOR[status] }}>{STATUS_LABEL[status]}</span>;
}

export function Outline({ doc }: { doc: Doc }) {
  const selected = useStore(s => s.selected);
  const [q, setQ] = useState('');
  const match = (t: string) => !q || t.toLowerCase().includes(q.toLowerCase());
  const groups = [...new Set(doc.walls.map(w => w.group))];
  const item = (id: string, text: string, status: keyof typeof STATUS_LABEL, indent = false) => (
    <li key={id} className={(id === selected ? 'on' : '') + (indent ? ' sub' : '')} onClick={() => store.select(id)}
      onPointerEnter={() => store.hover(id)} onPointerLeave={() => store.hover(null)}>
      <span className="dot" style={{ background: STATUS_COLOR[status] }} />{text}
    </li>);
  return (
    <div className="outline">
      <input className="search" placeholder="Szukaj: R07, łazienka, P12, DR12" value={q} onChange={e => setQ(e.target.value)} />
      <details open><summary>Pomieszczenia</summary><ul>
        {doc.rooms.filter(r => match(r.id + r.name)).map(r => item(r.id, `${r.id} · ${r.name}`, r.provenance.status))}
      </ul></details>
      <details open><summary>Ściany</summary><ul>
        {groups.filter(g => match(g)).flatMap(g => {
          const segs = doc.walls.filter(w => w.group === g);
          return segs.length === 1 ? [item(segs[0].id, `${g} · ${KIND[segs[0].kind]}`, segs[0].line.status)]
            : segs.map((w, i) => item(w.id, `${g} · odcinek ${i + 1} (${w.axis === 'x' ? 'poziomy' : 'pionowy'})`, w.line.status, i > 0));
        })}
        {doc.frozen_walls.filter(w => match(w.id)).map(w => item(w.id, `${w.id} · zamrożona`, w.provenance.status))}
      </ul></details>
      <details open><summary>Okna i drzwi</summary><ul>
        {doc.openings.filter(o => match(o.id + (o.label ?? ''))).map(o => item(o.id, `${o.id} · ${KIND[o.type]}${o.label ? ' – ' + o.label : ''}`, o.along.status))}
      </ul></details>
    </div>);
}

function ParamRow({ label, p, onSet }: { label: string; p: Param; onSet?: (value: number, expression: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  return (
    <div className="param">
      <div className="param-head" onClick={() => setOpen(!open)}>
        <span className="k">{label}</span>
        <span className="v">{fmtMm(p.value)}</span>
        <Badge status={p.status} />
        {p.claims.length > 1 && <span className="claims-count" title="Stos twierdzeń">{p.claims.length}</span>}
      </div>
      {open && (
        <div className="param-body">
          <ol className="claims">{[...p.claims].reverse().map((c, i) => (
            <li key={i} className={i === 0 && c.value === p.value ? 'win' : ''}>
              <b>{fmtMm(c.value)}</b> <Badge status={c.status} />
              {c.intent && <span className="intent">{{ correction: 'korekta pomiaru', change: 'planowana zmiana', unlock: 'odblokowane' }[c.intent]}</span>}
              <div className="meta">{[c.expression && `„${c.expression}”`, c.source_id, c.on, c.note].filter(Boolean).join(' · ')}</div>
            </li>))}</ol>
          {onSet && (
            <form className="inline-set" onSubmit={e => { e.preventDefault(); const r = parseLength(text); if (r && !r.relative) { onSet(r.value, r.expression); setText(''); } }}>
              <input value={text} onChange={e => setText(e.target.value)} placeholder="nowa wartość, np. 150 lub 15cm" />
              <button>Ustaw</button>
            </form>)}
        </div>)}
    </div>);
}

export function Inspector({ doc }: { doc: Doc }) {
  const selected = useStore(s => s.selected);
  if (!selected) return (
    <div className="props empty">
      <p>Wybierz element w rzucie, w 3D lub na liście.</p>
      <p className="hint">Zaznaczoną ścianę przeciągnij w rzucie albo wpisz w polu wymiaru np. <code>+52,6</code>. Strzałki: przesunięcie o 10 mm (Shift: 1 mm).</p>
    </div>);
  const d = derive(doc);
  const w = wallById(doc, selected), o = doc.openings.find(x => x.id === selected), r = doc.rooms.find(x => x.id === selected), f = doc.frozen_walls.find(x => x.id === selected);
  const set = (cmd: Command) => store.request(cmd);
  if (w) {
    const run = wallRun(doc, w.id), rect = d.walls.get(w.id)!;
    return (
      <div className="props">
        <div className="props-head"><strong>{w.id}</strong><span className="kind">{KIND[w.kind]}</span></div>
        <ParamRow label="Położenie osi" p={w.line} onSet={(v, e) => set({ type: 'setWallLine', wall: w.id, value: v, claim: { status: 'assumed', expression: e } })} />
        <ParamRow label="Grubość (rdzeń)" p={w.thickness} onSet={(v, e) => set({ type: 'setThickness', wall: w.id, value: v, claim: { status: 'assumed', expression: e } })} />
        <dl>
          <dt>Długość</dt><dd>{fmtMm(Math.max(rect[2] - rect[0], rect[3] - rect[1]))}</dd>
          <dt>Kierunek</dt><dd>{w.axis === 'x' ? 'poziomy (oś X)' : 'pionowy (oś Y)'}</dd>
          <dt>Końce</dt><dd>{[w.start, w.end].map(e => ('attach' in e ? `przy ${e.attach.wall}` : 'stały')).join(' / ')}</dd>
          {run.length > 1 && <><dt>Bieg ściany</dt><dd>{run.map(x => x.id).join(', ')} – przesuwane razem</dd></>}
          <dt>Otwory</dt><dd>{doc.openings.filter(x => run.some(s => s.id === x.host)).map(x => x.id).join(', ') || '—'}</dd>
          <dt>Wysokość</dt><dd>{fmtMm(w.z_bottom_mm)} → {fmtMm(w.z_top_mm)}</dd>
        </dl>
        {w.provenance.note && <p className="note">{w.provenance.note}</p>}
      </div>);
  }
  if (o) return (
    <div className="props">
      <div className="props-head"><strong>{o.id}</strong><span className="kind">{KIND[o.type]}{o.label ? ' – ' + o.label : ''}</span></div>
      <ParamRow label="Początek wzdłuż ściany" p={o.along} onSet={(v, e) => set({ type: 'setOpeningParam', opening: o.id, param: 'along', value: v, claim: { status: 'assumed', expression: e } })} />
      <ParamRow label="Szerokość" p={o.width} onSet={(v, e) => set({ type: 'setOpeningParam', opening: o.id, param: 'width', value: v, claim: { status: 'assumed', expression: e } })} />
      <ParamRow label="Dół (parapet)" p={o.sill} onSet={(v, e) => set({ type: 'setOpeningParam', opening: o.id, param: 'sill', value: v, claim: { status: 'assumed', expression: e } })} />
      <ParamRow label="Góra (nadproże)" p={o.head} onSet={(v, e) => set({ type: 'setOpeningParam', opening: o.id, param: 'head', value: v, claim: { status: 'assumed', expression: e } })} />
      <dl><dt>Ściana</dt><dd>{o.host}{o.cross_mm ? ' (własna oś)' : ''}</dd><dt>Pomieszczenia</dt><dd>{o.rooms.map(n => 'R' + String(n).padStart(2, '0')).join(', ') || '—'}</dd></dl>
    </div>);
  if (r) {
    const area = d.rooms.get(r.id)!.area_m2;
    return (
      <div className="props">
        <div className="props-head"><strong>{r.id} · {r.name}</strong><Badge status={r.provenance.status} /></div>
        <dl>
          <dt>Pole (model)</dt><dd>{area.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} m²</dd>
          {r.reported_area_m2 !== undefined && <><dt>Pole (projekt)</dt><dd>{r.reported_area_m2.toLocaleString('pl-PL')} m²</dd></>}
          <dt>Wysokość w świetle</dt><dd>{r.clear_height_mm ? fmtMm(r.clear_height_mm) : '—'}</dd>
          <dt>Krawędzie przy ścianach</dt><dd>{r.edges.filter(e => e.bind).length} z {r.edges.length}</dd>
          <dt>Otwory</dt><dd>{doc.openings.filter(x => x.rooms.includes(r.number)).map(x => x.id).join(', ') || '—'}</dd>
        </dl>
        <p className="hint">Obrys pomieszczenia wynika ze ścian – przesuń ścianę, a pole przeliczy się samo.</p>
      </div>);
  }
  if (f) return <div className="props"><div className="props-head"><strong>{f.id}</strong><span className="kind">zamrożona</span></div><p className="note">{f.reason}</p></div>;
  return null;
}

/** Pole wymiaru (zawsze pod rzutem) + decyzja przy wartości zmierzonej. */
export function DimensionBox({ doc }: { doc: Doc }) {
  const selected = useStore(s => s.selected), pending = useStore(s => s.pending);
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const w = selected ? wallById(doc, selected) : undefined, o = selected ? doc.openings.find(x => x.id === selected) : undefined;
  useEffect(() => { setText(''); setErr(''); }, [selected]);
  const target = w ? `${w.id} · oś ${fmtMm(w.line.value)}` : o ? `${o.id} · początek ${fmtMm(o.along.value)}` : 'Zaznacz ścianę lub otwór';
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = parseLength(text);
    if (!r) { setErr('Nie rozumiem wartości – przykłady: 2650, +52,6, 265cm, 75+100+90cm'); return; }
    setErr('');
    const claim = { status: 'assumed' as const, expression: r.expression };
    if (w) store.request(r.relative ? { type: 'moveWall', wall: w.id, delta: r.value, claim } : { type: 'setWallLine', wall: w.id, value: r.value, claim });
    else if (o) store.request(r.relative ? { type: 'moveOpening', opening: o.id, delta: r.value, claim } : { type: 'setOpeningParam', opening: o.id, param: 'along', value: r.value, claim });
    setText('');
  };
  return (
    <div className="dimbox">
      {pending && (
        <div className="decision" role="alertdialog" aria-label="Wartość zmierzona">
          <span>🔒 {pending.reason} Co chcesz zrobić?</span>
          <button onClick={() => store.resolve('correction')} title="Nowy pomiar zastępuje poprzedni (stary zostaje w historii)">Popraw pomiar</button>
          <button onClick={() => store.resolve('change')} title="Rzeczywistość zostaje; to projektowana zmiana">Zaplanuj zmianę</button>
          <button onClick={() => store.resolve('unlock')} title="Pomiar traci rangę – pojawi się w Problemach">Odblokuj jako założenie</button>
          <button className="ghost" onClick={() => store.resolve('cancel')}>Anuluj</button>
        </div>)}
      <form onSubmit={submit}>
        <label htmlFor="dim">{target}</label>
        <input id="dim" ref={input} value={text} onChange={e => setText(e.target.value)} disabled={!w && !o}
          placeholder={w || o ? 'np. +52,6 · 2650 · 75+100+90cm' : ''} inputMode="decimal" autoComplete="off" />
        <button disabled={!w && !o}>↵</button>
      </form>
      {err && <div className="err">{err}</div>}
    </div>);
}
