// Panel dolny: Wpływ (co zmieni zapis), Problemy (kontrole v0), Historia (komendy, cofnij/ponów, zapis jako PR).
import { useMemo, useState } from 'react';
import type { Doc } from '../doc/schema';
import { derive } from '../doc/derive';
import { describe } from '../doc/commands';
import { store, useStore, type BottomTab } from '../doc/store';
import { toFiles } from '../doc/yaml';
import { saveAsPullRequest } from './save';

const m2 = (v: number) => v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export interface Finding { id: string; severity: 'error' | 'warning' | 'info'; element: string; text: string }

/** Kontrole v0 (§6.4) – czyste funkcje dokumentu. */
export function checks(doc: Doc): Finding[] {
  const d = derive(doc), out: Finding[] = [];
  for (const w of doc.walls) for (const [name, p] of [['oś', w.line], ['grubość', w.thickness]] as const) {
    const last = p.claims.at(-1)!;
    if (last.intent === 'unlock') out.push({ id: `unlock-${w.id}-${name}`, severity: 'warning', element: w.id, text: `${w.id}: pomiar (${name}) odblokowany jako założenie – wymaga sprawdzenia` });
    if (last.intent === 'change' && p.claims.some(c => c.status === 'measured')) out.push({ id: `change-${w.id}-${name}`, severity: 'info', element: w.id, text: `${w.id}: planowana zmiana względem stanu zmierzonego (${name})` });
  }
  for (const o of doc.openings) {
    const r = d.openings.get(o.id)!;
    for (const w of doc.walls) {
      if (w.id === o.host) continue;
      const q = d.walls.get(w.id)!, ix = Math.min(r[2], q[2]) - Math.max(r[0], q[0]), iy = Math.min(r[3], q[3]) - Math.max(r[1], q[1]);
      if (ix > 1 && iy > 1) { out.push({ id: `overlap-${o.id}-${w.id}`, severity: 'error', element: o.id, text: `${o.id} nachodzi na ścianę ${w.id} (${Math.round(Math.min(ix, iy))} mm)` }); break; }
    }
    if (o.sill.status === 'derived' || o.head.status === 'derived') out.push({ id: `height-${o.id}`, severity: 'info', element: o.id, text: `${o.id}: wysokość otworu przyjęta z parametrów domu – do pomiaru` });
  }
  for (const r of doc.rooms) {
    const a = d.rooms.get(r.id)!.area_m2;
    if (r.reported_area_m2 && Math.abs(a - r.reported_area_m2) / r.reported_area_m2 > 0.05)
      out.push({ id: `area-${r.id}`, severity: 'warning', element: r.id, text: `${r.id} ${r.name}: pole w modelu ${m2(a)} m² różni się od projektu (${m2(r.reported_area_m2)} m²) o ponad 5%` });
  }
  for (const f of doc.frozen_walls) out.push({ id: `frozen-${f.id}`, severity: 'info', element: f.id, text: `${f.id}: ściana zamrożona – ${f.reason}` });
  return out.sort((a, b) => ['error', 'warning', 'info'].indexOf(a.severity) - ['error', 'warning', 'info'].indexOf(b.severity));
}

function Impact({ base, doc }: { base: Doc; doc: Doc }) {
  const rows = useMemo(() => {
    const a = derive(base), b = derive(doc);
    const rooms = doc.rooms.map(r => ({ r, before: a.rooms.get(r.id)!.area_m2, after: b.rooms.get(r.id)!.area_m2 })).filter(x => Math.abs(x.after - x.before) > 0.0005);
    const walls = doc.walls.filter(w => { const o = base.walls.find(x => x.id === w.id)!; return o.line.value !== w.line.value || o.thickness.value !== w.thickness.value; });
    const openings = doc.openings.filter(o => JSON.stringify(a.openings.get(o.id)) !== JSON.stringify(b.openings.get(o.id)) || base.openings.find(x => x.id === o.id)!.sill.value !== o.sill.value || base.openings.find(x => x.id === o.id)!.head.value !== o.head.value);
    const files = Object.entries(toFiles(doc)).filter(([k, v]) => toFiles(base)[k as keyof ReturnType<typeof toFiles>] !== v).map(([k]) => k);
    return { rooms, walls, openings, files };
  }, [base, doc]);
  if (!rows.rooms.length && !rows.walls.length && !rows.openings.length) return <p className="muted">Brak zmian względem projektu w repozytorium.</p>;
  return (
    <div className="impact">
      {rows.rooms.length > 0 && <table><thead><tr><th>Pomieszczenie</th><th>przed</th><th>po</th><th>zmiana</th></tr></thead><tbody>
        {rows.rooms.map(({ r, before, after }) => <tr key={r.id} onClick={() => store.select(r.id)}><td>{r.id} · {r.name}</td><td>{m2(before)} m²</td><td>{m2(after)} m²</td><td className={after > before ? 'up' : 'down'}>{after > before ? '+' : ''}{m2(after - before)} m²</td></tr>)}
      </tbody></table>}
      <p className="muted">
        {rows.walls.length > 0 && <>Ściany: {rows.walls.map(w => w.id).join(', ')}. </>}
        {rows.openings.length > 0 && <>Otwory: {rows.openings.map(o => o.id).join(', ')}. </>}
        Pliki do zapisu: {rows.files.map(f => 'project/' + f).join(', ')}.
      </p>
    </div>);
}

export function History({ base, doc }: { base: Doc; doc: Doc }) {
  const undo = useStore(s => s.undo), redo = useStore(s => s.redo);
  const [token, setToken] = useState(() => { try { return localStorage.getItem('myhouse.gh_token') ?? ''; } catch { return ''; } });
  const [msg, setMsg] = useState<{ text: string; url?: string; err?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setMsg({ text: 'Zapisuję…' });
    try {
      try { localStorage.setItem('myhouse.gh_token', token); } catch { /* */ }
      const pr = await saveAsPullRequest(token.trim(), base, doc, undo.map(a => describe(a.command)));
      setMsg({ text: `Utworzono PR #${pr.number}. Po zmergowaniu zmiana trafi do projektu.`, url: pr.url });
      store.markSaved(doc);
    } catch (e) { setMsg({ text: 'Nie udało się zapisać: ' + (e as Error).message, err: true }); }
    setBusy(false);
  };
  return (
    <div className="history">
      <div className="row">
        <button onClick={() => store.undoLast()} disabled={!undo.length}>↶ Cofnij</button>
        <button onClick={() => store.redoLast()} disabled={!redo.length}>↷ Ponów</button>
        <button className="ghost" onClick={() => store.discard()} disabled={!undo.length}>Odrzuć szkic</button>
      </div>
      <ol>{undo.map((a, i) => <li key={i}>{describe(a.command)} <small>· {'claim' in a.command ? (a.command.claim.intent ? { correction: 'korekta pomiaru', change: 'planowana zmiana', unlock: 'odblokowanie' }[a.command.claim.intent] : a.command.claim.status) : 'projekt'}</small></li>)}</ol>
      {undo.length > 0 && (
        <div className="save">
          <input type="password" value={token} onChange={e => setToken(e.target.value)} placeholder="Token GitHub (fine-grained: Contents + Pull requests)" autoComplete="off" />
          <button onClick={save} disabled={busy || !token.trim()}>Zapisz jako PR ({undo.length})</button>
        </div>)}
      {msg && <p className={msg.err ? 'err' : 'muted'}>{msg.text} {msg.url && <a href={msg.url} target="_blank" rel="noreferrer">Otwórz PR</a>}</p>}
    </div>);
}

export function Bottom({ doc }: { doc: Doc }) {
  const tab = useStore(s => s.bottom), base = useStore(s => s.base)!, undo = useStore(s => s.undo);
  const findings = useMemo(() => checks(doc), [doc]);
  const tabs: [BottomTab, string][] = [['impact', 'Wpływ'], ['problems', `Problemy (${findings.filter(f => f.severity !== 'info').length})`], ['history', `Historia (${undo.length})`]];
  return (
    <section className={'bottom' + (tab ? ' open' : '')}>
      <nav>{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => store.setBottom(tab === k ? null : k)}>{l}</button>)}</nav>
      {tab && <div className="bottom-body">
        {tab === 'impact' && <Impact base={base} doc={doc} />}
        {tab === 'problems' && <ul className="findings">{findings.map(f => <li key={f.id} className={f.severity} onClick={() => store.select(f.element)}>{f.text}</li>)}</ul>}
        {tab === 'history' && <History base={base} doc={doc} />}
      </div>}
    </section>);
}
