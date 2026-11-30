// Strony powłoki: Strona główna, Przeglądaj, Projekty, strona projektu (lista + etapy + powiązania).
import { useMemo, useRef, useState } from 'react';
import type { Doc, Item } from '../doc/schema';
import { store, useStore } from '../doc/store';
import { downstream, freshness, upstream, type Freshness, type Manifest } from '../doc/workspace';
import { STAGES, TYPES, type StageId } from './catalog';
import { Dialog, FRESH, go, I, Icon, Menu, needsUpdate, newId, Pill, refreshFrom, relDate, TypeIcon, useConfirm } from './common';
import { NewItemDialog, stageFiles } from './NewItem';

export const plural = (k: number, one: string, few: string, many: string) => `${k} ${k === 1 ? one : k % 10 >= 2 && k % 10 <= 4 && (k % 100 < 10 || k % 100 >= 20) ? few : many}`;
function useFresh(doc: Doc, manifest: Manifest) { return useMemo(() => freshness(doc, manifest), [doc, manifest]); }
const lastChange = (i: Item) => i.refreshed?.on ?? i.files?.at(-1)?.added;

// ---------- Strona główna ----------
export function Home({ doc, manifest, onNew }: { doc: Doc; manifest: Manifest; onNew: (ws?: string) => void }) {
  const f = useFresh(doc, manifest);
  const undo = useStore(s => s.undo);
  const recent = useRecent(doc);
  const attention = doc.items.filter(i => needsUpdate(f.get(i.id)) || f.get(i.id) === 'to_verify');
  return (
    <div className="page">
      <div className="page-head"><div className="grow"><div className="eyebrow">my-house</div><h1>Strona główna</h1>
        <p className="lead">{doc.workspaces.length} {doc.workspaces.length === 1 ? 'projekt' : 'projekty'} · {doc.items.length} elementów{undo.length ? ` · ${undo.length} niezapisanych zmian` : ''}</p></div>
        <div className="actions"><button className="btn primary" onClick={() => onNew()}><Icon d={I.create} />Nowy element</button></div></div>

      <section><h2 className="sec">Projekty</h2>
        <div className="ws-grid">{doc.workspaces.map(w => {
          const items = doc.items.filter(i => i.workspace === w.id);
          const warn = items.filter(i => needsUpdate(f.get(i.id)) || f.get(i.id) === 'to_verify').length;
          return (
            <a key={w.id} className="card ws-card" href={'#/ws/' + w.id}>
              <span className="ws-mark" aria-hidden="true">{w.name.slice(0, 2).toUpperCase()}</span>
              <span className="grow"><b>{w.name}</b><span className="meta">{items.length} elementów{warn ? ` · ${warn} wymaga uwagi` : ' · wszystko aktualne'}</span></span>
            </a>);
        })}
          <button className="card ws-card new" onClick={() => go('#/projects?new')}><span className="ws-mark" aria-hidden="true">+</span><b>Nowy projekt</b></button>
        </div></section>

      {attention.length > 0 && <section><h2 className="sec">Wymaga uwagi</h2><ItemTable doc={doc} items={attention} f={f} compact /></section>}
      <section><h2 className="sec">Ostatnio otwierane</h2>{recent.length ? <ItemTable doc={doc} items={recent} f={f} compact /> : <p className="muted">Otwórz element, a pojawi się tutaj.</p>}</section>
    </div>);
}

const RECENT_KEY = 'myhouse.recent';
export function touchRecent(id: string) {
  try { const r = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as string[]; localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...r.filter(x => x !== id)].slice(0, 12))); } catch { /* */ }
}
function useRecent(doc: Doc): Item[] {
  try { return (JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as string[]).map(id => doc.items.find(i => i.id === id)).filter((i): i is Item => !!i).slice(0, 6); } catch { return []; }
}

// ---------- Tabela elementów ----------
function ItemTable({ doc, items, f, compact, onRename, onDelete, onMove }: { doc: Doc; items: Item[]; f: Map<string, Freshness>; compact?: boolean; onRename?: (i: Item) => void; onDelete?: (i: Item) => void; onMove?: (i: Item) => void }) {
  const wsName = (id: string) => doc.workspaces.find(w => w.id === id)?.name ?? id;
  return (
    <div className="card table-wrap">
      <table className="items">
        <thead><tr><th>Nazwa</th><th>Typ</th>{compact ? <th>Projekt</th> : <th>Oparty na</th>}<th>Status</th><th>Zmieniono</th>{!compact && <th aria-label="Akcje" />}</tr></thead>
        <tbody>{items.map(i => (
          <tr key={i.id} onClick={() => go('#/item/' + i.id)}>
            <td><span className="name-cell"><TypeIcon item={i} /><a href={'#/item/' + i.id} className="strong" onClick={e => e.stopPropagation()}>{i.name}</a></span></td>
            <td className="dim">{TYPES[i.type].label}</td>
            {compact ? <td className="dim">{wsName(i.workspace)}</td> : <td className="dim">{(i.inputs ?? []).map(x => doc.items.find(y => y.id === x)?.name).filter(Boolean).join(', ') || (i.sources || i.files ? plural((i.sources?.length ?? 0) + (i.files?.length ?? 0), 'plik', 'pliki', 'plików') : '—')}</td>}
            <td><Pill f={f.get(i.id) ?? 'fresh'} /></td>
            <td className="meta">{relDate(lastChange(i))}</td>
            {!compact && <td className="r"><Menu label={`Akcje: ${i.name}`} items={[
              { label: 'Otwórz', onClick: () => go('#/item/' + i.id) },
              { label: 'Ustawienia (nazwa, oparty na)', onClick: () => onRename?.(i) },
              { label: 'Przenieś do folderu', onClick: () => onMove?.(i) },
              { label: 'Powiązania', onClick: () => go(`#/ws/${i.workspace}/links?focus=${i.id}`) },
              { label: 'Usuń', danger: true, onClick: () => onDelete?.(i) },
            ]} /></td>}
          </tr>))}</tbody>
      </table>
    </div>);
}

// ---------- Przeglądaj ----------
export function Browse({ doc, manifest }: { doc: Doc; manifest: Manifest }) {
  const f = useFresh(doc, manifest);
  const [q, setQ] = useState(''), [type, setType] = useState('all'), [status, setStatus] = useState('all');
  const rows = doc.items.filter(i => (!q || i.name.toLowerCase().includes(q.toLowerCase())) && (type === 'all' || i.type === type)
    && (status === 'all' || (status === 'attention' ? needsUpdate(f.get(i.id)) || f.get(i.id) === 'to_verify' : f.get(i.id) === status)));
  return (
    <div className="page">
      <div className="page-head"><div className="grow"><div className="eyebrow">Wszystkie projekty</div><h1>Przeglądaj</h1></div></div>
      <div className="toolbar">
        <label className="search-box"><Icon d={I.search} /><input placeholder="Szukaj elementu" value={q} onChange={e => setQ(e.target.value)} aria-label="Szukaj elementu" /></label>
        <select value={type} onChange={e => setType(e.target.value)} aria-label="Typ"><option value="all">Wszystkie typy</option>{Object.entries(TYPES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}</select>
        <select value={status} onChange={e => setStatus(e.target.value)} aria-label="Status"><option value="all">Każdy status</option><option value="attention">Wymaga uwagi</option><option value="fresh">Aktualne</option><option value="planned">W przygotowaniu</option></select>
      </div>
      <ItemTable doc={doc} items={rows} f={f} compact />
    </div>);
}

// ---------- Projekty ----------
export function Projects({ doc, manifest, wantNew }: { doc: Doc; manifest: Manifest; wantNew: boolean }) {
  const f = useFresh(doc, manifest);
  const [creating, setCreating] = useState(wantNew);
  return (
    <div className="page">
      <div className="page-head"><div className="grow"><div className="eyebrow">my-house</div><h1>Projekty</h1><p className="lead">Projekt grupuje elementy jednego domu, mieszkania albo działki.</p></div>
        <div className="actions"><button className="btn primary" onClick={() => setCreating(true)}><Icon d={I.create} />Nowy projekt</button></div></div>
      <div className="card table-wrap"><table className="items">
        <thead><tr><th>Projekt</th><th>Opis</th><th className="r">Elementy</th><th>Uwaga</th></tr></thead>
        <tbody>{doc.workspaces.map(w => {
          const items = doc.items.filter(i => i.workspace === w.id), warn = items.filter(i => needsUpdate(f.get(i.id))).length;
          return <tr key={w.id} onClick={() => go('#/ws/' + w.id)}><td><span className="name-cell"><span className="ws-mark sm">{w.name.slice(0, 2).toUpperCase()}</span><a className="strong" href={'#/ws/' + w.id}>{w.name}</a></span></td>
            <td className="dim">{w.description ?? '—'}</td><td className="r num">{items.length}</td><td>{warn ? <span className="pill warn">{warn} wymaga aktualizacji</span> : <span className="pill ok">Aktualne</span>}</td></tr>;
        })}</tbody></table></div>
      {creating && <ProjectDialog doc={doc} onClose={() => { setCreating(false); if (location.hash.includes('?new')) go('#/projects'); }} />}
    </div>);
}

export function ProjectDialog({ doc, edit, onClose }: { doc: Doc; edit?: string; onClose: () => void }) {
  const w = edit ? doc.workspaces.find(x => x.id === edit) : undefined;
  const [name, setName] = useState(w?.name ?? ''), [desc, setDesc] = useState(w?.description ?? '');
  const [confirm, ask] = useConfirm();
  const save = () => {
    if (!name.trim()) return;
    if (w) store.execute({ type: 'updateWorkspace', id: w.id, patch: { name: name.trim(), description: desc.trim() || undefined } });
    else { const id = newId('projekt'); store.execute({ type: 'addWorkspace', workspace: { id, name: name.trim(), ...(desc.trim() ? { description: desc.trim() } : {}) } }); go('#/ws/' + id); }
    onClose();
  };
  const empty = w && !doc.items.some(i => i.workspace === w.id);
  return (
    <Dialog title={w ? 'Ustawienia projektu' : 'Nowy projekt'} onClose={onClose}
      footer={<>{w && <button className="btn danger" disabled={!empty || doc.workspaces.length < 2} title={empty ? '' : 'Projekt zawiera elementy'} onClick={() => ask('Usunąć projekt?', `„${w.name}” zostanie usunięty. Zmianę można cofnąć do czasu zapisu.`, 'Usuń', () => { store.execute({ type: 'removeWorkspace', id: w.id }); onClose(); go('#/projects'); })}>Usuń projekt</button>}
        <span className="grow" /><button className="btn" onClick={onClose}>Anuluj</button><button className="btn primary" disabled={!name.trim()} onClick={save}>{w ? 'Zapisz' : 'Utwórz'}</button></>}>
      <div className="form">
        <label className="field"><span>Nazwa</span><input value={name} onChange={e => setName(e.target.value)} autoFocus placeholder="np. Dom – Podczele" /></label>
        <label className="field"><span>Opis</span><textarea value={desc} onChange={e => setDesc(e.target.value)} rows={3} placeholder="Adres, zakres, etap" /></label>
      </div>
      {confirm}
    </Dialog>);
}

// ---------- Strona projektu ----------
export function ProjectPage({ doc, manifest, wsId, view, focus }: { doc: Doc; manifest: Manifest; wsId: string; view: 'list' | 'links'; focus?: string }) {
  const w = doc.workspaces.find(x => x.id === wsId);
  const f = useFresh(doc, manifest);
  const [q, setQ] = useState(''), [type, setType] = useState('all');
  const [stage, setStage] = useState<StageId | null>(null);
  const [showStages, setShowStages] = useState(true);
  const [dialog, setDialog] = useState<null | { kind: 'new' } | { kind: 'rename' | 'move'; item: Item } | { kind: 'settings' }>(null);
  const [confirm, ask] = useConfirm();
  const upload = useRef<HTMLInputElement>(null);
  if (!w) return <div className="page"><p className="muted">Nie ma takiego projektu.</p></div>;
  const all = doc.items.filter(i => i.workspace === w.id);
  const rows = all.filter(i => (!q || i.name.toLowerCase().includes(q.toLowerCase())) && (type === 'all' || i.type === type) && (!stage || TYPES[i.type].stage === stage));
  const stale = all.filter(i => needsUpdate(f.get(i.id)));
  const folders = [...new Set([...(w.folders ?? []), ...all.map(i => i.folder).filter((x): x is string => !!x)])];

  const onUpload = async (files: File[]) => {
    if (!files.length) return;
    let target = all.find(i => i.type === 'documents' && i.name === 'Przesłane pliki');
    if (!target) {
      target = { id: newId('documents'), name: 'Przesłane pliki', type: 'documents', workspace: w.id };
      store.execute({ type: 'addItem', item: target });
    }
    store.execute({ type: 'addFiles', item: target.id, files: await stageFiles(w.id, target.id, files) });
    store.toast(`Przesłano ${files.length} ${files.length === 1 ? 'plik' : 'pliki'} do „${target.name}”. Trafią do repozytorium przy zapisie zmian.`);
  };
  const del = (i: Item) => {
    const dep = downstream(doc, i.id).map(x => doc.items.find(y => y.id === x)!.name);
    ask('Usunąć element?', `„${i.name}” zostanie usunięty z projektu.${dep.length ? ` Opierają się na nim: ${dep.join(', ')} – stracą to powiązanie.` : ''} Zmianę można cofnąć do czasu zapisu.`, 'Usuń', () => store.execute({ type: 'removeItem', id: i.id }));
  };

  const groups = folders.length ? [...folders.map(fo => ({ folder: fo, items: rows.filter(i => i.folder === fo) })), { folder: '', items: rows.filter(i => !i.folder) }] : [{ folder: '', items: rows }];
  return (
    <div className="page">
      <div className="page-head">
        <span className="ws-mark lg" aria-hidden="true">{w.name.slice(0, 2).toUpperCase()}</span>
        <div className="grow"><div className="eyebrow"><a href="#/projects">Projekty</a></div><h1>{w.name}</h1>{w.description && <p className="lead">{w.description}</p>}</div>
        <div className="actions"><button className="btn" onClick={() => setDialog({ kind: 'settings' })}><Icon d={I.settings} />Ustawienia</button></div>
      </div>
      <div className="toolbar">
        <button className="btn primary" onClick={() => setDialog({ kind: 'new' })}><Icon d={I.create} />Nowy element</button>
        <button className="btn" onClick={() => upload.current?.click()}><Icon d={I.upload} />Prześlij pliki</button>
        <input ref={upload} type="file" multiple hidden onChange={e => { onUpload([...(e.target.files ?? [])]); e.target.value = ''; }} />
        {stale.length > 0 && <button className="btn" onClick={() => refreshFrom(doc, manifest, null, w.id)}>Zaktualizuj ({stale.length})</button>}
        <span className="grow" />
        {view === 'list' && <label className="search-box"><Icon d={I.search} /><input placeholder="Szukaj w projekcie" value={q} onChange={e => setQ(e.target.value)} aria-label="Szukaj w projekcie" /></label>}
        {view === 'list' && <select value={type} onChange={e => setType(e.target.value)} aria-label="Filtr typu"><option value="all">Wszystkie typy</option>{[...new Set(all.map(i => i.type))].map(t => <option key={t} value={t}>{TYPES[t].label}</option>)}</select>}
        <div className="seg2" role="group" aria-label="Widok">
          <button className={view === 'list' ? 'on' : ''} onClick={() => go('#/ws/' + w.id)} title="Lista"><Icon d={I.list} /> Lista</button>
          <button className={view === 'links' ? 'on' : ''} onClick={() => go(`#/ws/${w.id}/links`)} title="Powiązania"><Icon d={I.links} /> Powiązania</button>
        </div>
      </div>

      {view === 'list' ? (<>
        <section className="card stages">
          <div className="stages-head"><b>Etapy</b><span className="meta">Klik w etap filtruje listę i podpowiada typy elementów.</span><span className="grow" /><button className="link" onClick={() => setShowStages(!showStages)}>{showStages ? 'Ukryj' : 'Pokaż'}</button></div>
          {showStages && <div className="stage-row">{STAGES.map((s, k) => {
            const items = all.filter(i => TYPES[i.type].stage === s.id), warn = items.filter(i => needsUpdate(f.get(i.id)) || f.get(i.id) === 'to_verify').length;
            return (
              <div key={s.id} className={'stage' + (stage === s.id ? ' on' : '')}>
                <button className="stage-main" aria-pressed={stage === s.id} onClick={() => setStage(stage === s.id ? null : s.id)}>
                  <span className="stage-n">{k + 1}</span><b>{s.label}</b>
                  <span className="meta">{plural(items.length, 'element', 'elementy', 'elementów')}{warn ? ` · ${warn} uwaga` : ''}</span>
                </button>
                <button className="stage-add" aria-label={`Nowy element w etapie ${s.label}`} title="Nowy element w tym etapie" onClick={() => { setStage(s.id); setDialog({ kind: 'new' }); }}><Icon d={I.create} size={16} /></button>
              </div>);
          })}</div>}
        </section>
        {groups.map(g => (g.items.length > 0 || g.folder) && (
          <div key={g.folder || '_'}>{g.folder && <h2 className="sec folder"><Icon d={I.folder} />{g.folder}</h2>}
            {g.items.length ? <ItemTable doc={doc} items={g.items} f={f} onRename={i => setDialog({ kind: 'rename', item: i })} onMove={i => setDialog({ kind: 'move', item: i })} onDelete={del} /> : <p className="muted">Pusty folder.</p>}</div>))}
        {!rows.length && <div className="card empty"><p>{all.length ? 'Nic nie pasuje do filtrów.' : 'Projekt jest pusty.'}</p><button className="btn primary" onClick={() => setDialog({ kind: 'new' })}>Nowy element</button></div>}
      </>) : <Links doc={doc} items={all} f={f} focus={focus} />}

      {dialog?.kind === 'new' && <NewItemDialog doc={doc} manifest={manifest} workspace={w.id} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'rename' && <RenameDialog doc={doc} item={dialog.item} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'move' && <MoveDialog doc={doc} item={dialog.item} folders={folders} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'settings' && <ProjectDialog doc={doc} edit={w.id} onClose={() => setDialog(null)} />}
      {confirm}
    </div>);
}

export function RenameDialog({ doc, item, onClose }: { doc: Doc; item: Item; onClose: () => void }) {
  const [name, setName] = useState(item.name), [desc, setDesc] = useState(item.description ?? '');
  const [inputs, setInputs] = useState<string[]>(item.inputs ?? []);
  const blocked = new Set([item.id, ...downstream(doc, item.id)]);
  const candidates = doc.items.filter(i => i.workspace === item.workspace && !blocked.has(i.id));
  const save = () => {
    if (!name.trim()) return;
    const same = JSON.stringify([...inputs].sort()) === JSON.stringify([...(item.inputs ?? [])].sort());
    store.execute({ type: 'updateItem', id: item.id, patch: { name: name.trim(), description: desc.trim() || undefined, ...(same ? {} : { inputs: inputs.length ? inputs : undefined }) } });
    onClose();
  };
  return (
    <Dialog title="Ustawienia elementu" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Anuluj</button><button className="btn primary" onClick={save} disabled={!name.trim()}>Zapisz</button></>}>
      <div className="form"><label className="field"><span>Nazwa</span><input value={name} onChange={e => setName(e.target.value)} autoFocus /></label>
        <label className="field"><span>Opis</span><textarea rows={3} value={desc} onChange={e => setDesc(e.target.value)} /></label>
        {item.type !== 'documents' && candidates.length > 0 && <fieldset className="field"><legend>Oparty na</legend><div className="checks">{candidates.map(i => (
          <label key={i.id} className={'check' + (TYPES[item.type].basedOn.includes(i.type) ? ' suggested' : '')}>
            <input type="checkbox" checked={inputs.includes(i.id)} onChange={e => setInputs(e.target.checked ? [...inputs, i.id] : inputs.filter(x => x !== i.id))} />
            <TypeIcon item={i} size={14} />{i.name}<span className="meta">{TYPES[i.type].label}</span></label>))}</div>
          <span className="meta">Zmiana powiązań oznacza element jako „Wymaga aktualizacji”.</span></fieldset>}
      </div>
    </Dialog>);
}

function MoveDialog({ doc, item, folders, onClose }: { doc: Doc; item: Item; folders: string[]; onClose: () => void }) {
  const [folder, setFolder] = useState(item.folder ?? ''), [fresh, setFresh] = useState('');
  const save = () => {
    const target = fresh.trim() || folder;
    const w = doc.workspaces.find(x => x.id === item.workspace)!;
    if (fresh.trim() && !(w.folders ?? []).includes(fresh.trim())) store.execute({ type: 'updateWorkspace', id: w.id, patch: { folders: [...(w.folders ?? []), fresh.trim()] } });
    store.execute({ type: 'updateItem', id: item.id, patch: { folder: target || undefined } });
    onClose();
  };
  return (
    <Dialog title={`Przenieś „${item.name}”`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Anuluj</button><button className="btn primary" onClick={save}>Przenieś</button></>}>
      <div className="form">
        <label className="field"><span>Folder</span><select value={folder} onChange={e => setFolder(e.target.value)}><option value="">(bez folderu)</option>{folders.map(fo => <option key={fo}>{fo}</option>)}</select></label>
        <label className="field"><span>…albo nowy folder</span><input value={fresh} onChange={e => setFresh(e.target.value)} placeholder="np. Parter, Łazienki, Etap I" /></label>
      </div>
    </Dialog>);
}

// ---------- Powiązania ----------
export function Links({ doc, items, f, focus }: { doc: Doc; items: Item[]; f: Map<string, Freshness>; focus?: string }) {
  const [sel, setSel] = useState<string | null>(focus ?? null);
  const W = 210, H = 92, GX = 64, GY = 18, TOP = 8;
  // kolumna = głębokość w łańcuchu „oparty na” (źródła po lewej, to, co z nich powstaje – w prawo)
  const depth = new Map<string, number>(), ids = new Set(items.map(i => i.id));
  const dep = (id: string, seen = new Set<string>()): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (seen.has(id)) return 0;
    seen.add(id);
    const it = items.find(i => i.id === id);
    const d = Math.max(-1, ...(it?.inputs ?? []).filter(x => ids.has(x)).map(x => dep(x, seen))) + 1;
    depth.set(id, d); return d;
  };
  items.forEach(i => dep(i.id));
  const ncols = Math.max(0, ...depth.values()) + 1;
  const pos = new Map<string, { x: number; y: number }>();
  for (let c = 0; c < ncols; c++) items.filter(i => depth.get(i.id) === c).forEach((i, r) => pos.set(i.id, { x: c * (W + GX), y: TOP + r * (H + GY) }));
  const width = Math.max(1, ncols * (W + GX) - GX), height = Math.max(TOP + H, ...[...pos.values()].map(p => p.y + H)) + 8;
  const edges = items.flatMap(i => (i.inputs ?? []).filter(x => pos.has(x)).map(from => ({ from, to: i.id })));
  const lit = sel ? new Set([sel, ...upstream(doc, sel), ...downstream(doc, sel)]) : null;
  return (
    <section className="card lineage-wrap">
      <p className="meta lin-help">Strzałka prowadzi od elementu do tego, co się na nim opiera. Kliknij kartę, by podświetlić jej powiązania; dwuklik otwiera element.</p>
      <div className="lineage" style={{ width, height }}>
        <svg width={width} height={height} className="lin-edges" aria-hidden="true">
          <defs><marker id="arr" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#848D9A" /></marker></defs>
          {edges.map(e => {
            const a = pos.get(e.from)!, b = pos.get(e.to)!;
            const back = b.x <= a.x;
            const x1 = back ? a.x + W / 2 : a.x + W, y1 = back ? a.y + H : a.y + H / 2, x2 = back ? b.x + W / 2 : b.x, y2 = back ? b.y : b.y + H / 2, mx = (x1 + x2) / 2;
            const d = back ? `M${x1},${y1} C${x1},${y1 + 20} ${x2},${y2 - 20} ${x2},${y2 - 2}` : `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2 - 2},${y2}`;
            const cls = (needsUpdate(f.get(e.to)) ? 'stale' : '') + (lit && !(lit.has(e.from) && lit.has(e.to)) ? ' dim' : '');
            return <path key={e.from + e.to} d={d} className={cls} markerEnd="url(#arr)" />;
          })}
        </svg>
        {items.map(i => { const p = pos.get(i.id)!; return (
          <button key={i.id} className={'lin-card' + (i.planned ? ' planned' : '') + (sel === i.id ? ' on' : '') + (lit && !lit.has(i.id) ? ' dim' : '')} style={{ left: p.x, top: p.y, width: W, height: H }}
            onClick={() => setSel(sel === i.id ? null : i.id)} onDoubleClick={() => go('#/item/' + i.id)}>
            <span className="name-cell"><TypeIcon item={i} size={16} /><b>{i.name}</b></span><span className="muted">{TYPES[i.type].label}</span><Pill f={f.get(i.id) ?? 'fresh'} />
          </button>); })}
      </div>
      {sel && <div className="lin-foot"><b>{doc.items.find(i => i.id === sel)?.name}</b><span className="meta">{upstream(doc, sel).length} elementów, na których się opiera · {downstream(doc, sel).length} opiera się na nim</span><span className="grow" /><button className="btn sm primary" onClick={() => go('#/item/' + sel)}>Otwórz</button></div>}
    </section>);
}

export { FRESH };
