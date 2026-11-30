// „Nowy element” – galeria typów pogrupowana po etapach (jak „Create” w Fabric), potem nazwa,
// projekt, „Oparty na” i ustawienia typu (np. pomieszczenie, pliki do przesłania).
import { useMemo, useState } from 'react';
import type { Doc, FileRef, Item, ItemType, Spec } from '../doc/schema';
import { store } from '../doc/store';
import { READINESS, STAGES, TYPES, TYPE_ORDER, type StageId } from './catalog';
import { blobs, slug } from './blobs';
import { Dialog, go, Icon, newId, today } from './common';
import { inputsHash, versions, type Manifest } from '../doc/workspace';

export async function stageFiles(workspace: string, itemId: string, files: File[]): Promise<FileRef[]> {
  const out: FileRef[] = [];
  for (const f of files) {
    const dot = f.name.lastIndexOf('.');
    const name = dot > 0 ? slug(f.name.slice(0, dot)) + f.name.slice(dot).toLowerCase() : slug(f.name);
    const path = `sources/uploads/${workspace}/${itemId}/${name}`;
    await blobs.put(path, f);
    out.push({ path, name: f.name, size: f.size, mime: f.type || undefined, added: today() });
  }
  return out;
}

export function NewItemDialog({ doc, manifest, workspace, initialType, onClose }: { doc: Doc; manifest: Manifest; workspace?: string; initialType?: ItemType; onClose: () => void }) {
  const [stage, setStage] = useState<StageId | 'all'>('all');
  const [type, setType] = useState<ItemType | null>(initialType ?? null);
  const [ws, setWs] = useState(workspace ?? doc.workspaces[0].id);
  const [name, setName] = useState(initialType ? TYPES[initialType].label : '');
  const [inputs, setInputs] = useState<string[]>([]);
  const [room, setRoom] = useState(doc.rooms[0]?.id ?? '');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);

  const pick = (t: ItemType) => {
    setType(t); setName(TYPES[t].label);
    const pref = doc.items.filter(i => i.workspace === ws && TYPES[t].basedOn.includes(i.type));
    setInputs(pref.length === 1 ? [pref[0].id] : pref.filter(i => i.type === TYPES[t].basedOn[0]).slice(0, 1).map(i => i.id));
  };
  const candidates = useMemo(() => doc.items.filter(i => i.workspace === ws), [doc, ws]);

  const create = async () => {
    if (!type || !name.trim()) return;
    setBusy(true);
    const id = newId(type);
    const info = TYPES[type];
    const item: Item = {
      id, name: name.trim(), type, workspace: ws,
      ...(inputs.length ? { inputs } : {}),
      ...(type === 'room' || type === 'cladding' || type === 'furnishing' || type === 'lighting' ? { settings: { room } } : {}),
      ...(info.readiness === 'planned' ? { planned: true } : {}),
    };
    const spec: Spec | undefined = type === 'survey' ? { id, measurements: [] } : undefined;
    store.execute({ type: 'addItem', item, ...(spec ? { spec } : {}) });
    if (type === 'documents' && files.length) store.execute({ type: 'addFiles', item: id, files: await stageFiles(ws, id, files) });
    // nowy element jest aktualny względem tego, na czym się opiera – zapisujemy stempel od razu
    const now = store.get().doc;
    if (now && inputs.length && !item.planned) {
      const fresh = now.items.find(i => i.id === id)!;
      store.execute({ type: 'updateItem', id, patch: { refreshed: { inputs: inputsHash(fresh, versions(now, manifest)), on: today() } }, label: `Nowy element „${item.name}”: powiązania` });
    }
    setBusy(false);
    onClose();
    go('#/item/' + id);
  };

  const shown = TYPE_ORDER.filter(t => stage === 'all' || TYPES[t].stage === stage);
  return (
    <Dialog title={type ? `Nowy element: ${TYPES[type].label}` : 'Nowy element'} onClose={onClose} wide
      footer={type ? <><button className="btn" onClick={() => setType(null)}>← Wróć do typów</button><span className="grow" /><button className="btn" onClick={onClose}>Anuluj</button><button className="btn primary" disabled={busy || !name.trim()} onClick={create}>Utwórz</button></> : undefined}>
      {!type ? (
        <div className="create">
          <nav className="create-nav" aria-label="Etapy">
            <button className={stage === 'all' ? 'on' : ''} onClick={() => setStage('all')}>Wszystkie typy</button>
            {STAGES.map(s => <button key={s.id} className={stage === s.id ? 'on' : ''} onClick={() => setStage(s.id)}>{s.label}</button>)}
          </nav>
          <div className="create-grid">
            {shown.map(t => (
              <button key={t} className="type-card" onClick={() => pick(t)}>
                <span className={'ticon t-' + TYPES[t].stage}><Icon d={TYPES[t].icon} size={22} /></span>
                <span className="tc-body">
                  <b>{TYPES[t].label}</b>
                  <span className="muted">{TYPES[t].desc}</span>
                  <span className={'ready r-' + TYPES[t].readiness}>{READINESS[TYPES[t].readiness]}{TYPES[t].coming && TYPES[t].readiness !== 'ready' ? ` · ${TYPES[t].coming}` : ''}</span>
                </span>
              </button>))}
          </div>
        </div>
      ) : (
        <div className="form">
          <p className="muted">{TYPES[type].desc}</p>
          {TYPES[type].readiness === 'planned' && <p className="note">Edytor tego typu powstaje w planie ({TYPES[type].coming}). Element możesz utworzyć już teraz – zachowa nazwę, powiązania i ustawienia.</p>}
          <label className="field"><span>Nazwa</span><input value={name} onChange={e => setName(e.target.value)} autoFocus /></label>
          <label className="field"><span>Projekt</span>
            <select value={ws} onChange={e => { setWs(e.target.value); setInputs([]); }}>{doc.workspaces.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
          {(type === 'room' || type === 'cladding' || type === 'furnishing' || type === 'lighting') && (
            <label className="field"><span>Pomieszczenie</span>
              <select value={room} onChange={e => setRoom(e.target.value)}>{doc.rooms.map(r => <option key={r.id} value={r.id}>{r.id} · {r.name}</option>)}</select></label>)}
          {type === 'documents' && (
            <label className="field"><span>Pliki (opcjonalnie)</span>
              <input type="file" multiple onChange={e => setFiles([...(e.target.files ?? [])])} />
              {files.length > 0 && <span className="meta">{files.length} {files.length === 1 ? 'plik' : 'pliki'} · {(files.reduce((s, f) => s + f.size, 0) / 1e6).toFixed(1)} MB</span>}</label>)}
          {candidates.length > 0 && type !== 'documents' && (
            <fieldset className="field"><legend>Oparty na</legend>
              <div className="checks">{candidates.map(i => (
                <label key={i.id} className={'check' + (TYPES[type].basedOn.includes(i.type) ? ' suggested' : '')}>
                  <input type="checkbox" checked={inputs.includes(i.id)} onChange={e => setInputs(e.target.checked ? [...inputs, i.id] : inputs.filter(x => x !== i.id))} />
                  <span className={'ticon sm t-' + TYPES[i.type].stage}><Icon d={TYPES[i.type].icon} size={14} /></span>{i.name}<span className="meta">{TYPES[i.type].label}</span>
                </label>))}</div>
              <span className="meta">Gdy coś, na czym element się opiera, zmieni się – element dostanie status „Wymaga aktualizacji”.</span>
            </fieldset>)}
        </div>)}
    </Dialog>);
}
