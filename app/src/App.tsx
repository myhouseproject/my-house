// Powłoka my-house (model pracy jak Power BI Service / Fabric, słownictwo budowlane):
// wąski pasek nawigacji (Strona główna, Utwórz, Przeglądaj, Projekty + otwarty projekt), pasek górny
// z wyszukiwaniem i zmianami, a w treści – strony powłoki albo element otwarty we własnym edytorze.
import { useEffect, useMemo, useRef, useState } from 'react';
import yaml from 'js-yaml';
import { fromFiles, PROJECT_FILES } from './doc/yaml';
import { wallById } from './doc/derive';
import { store, useStore, type ViewMode } from './doc/store';
import type { Manifest } from './doc/workspace';
import { Plan, moveCommandFor } from './ui/Plan';
import { Scene3D } from './ui/Scene3D';
import { DimensionBox, Inspector, Outline } from './ui/Panels';
import { Bottom, History } from './ui/Bottom';
import { blobs } from './ui/blobs';
import { TYPES } from './ui/catalog';
import { go, I, Icon, TypeIcon } from './ui/common';
import { NewItemDialog } from './ui/NewItem';
import { Browse, Home, ProjectPage, Projects, touchRecent } from './ui/pages';
import { DocumentsEditor, ItemHeader, PlannedEditor, RoomEditor, ScheduleEditor, SurveyEditor } from './ui/editors';

const PROJECT_URL = `${import.meta.env.BASE_URL}project/`;
const LAST_WS = 'myhouse.lastWorkspace';

function useHash() {
  const [hash, setHash] = useState(location.hash || '#/');
  useEffect(() => { const on = () => setHash(location.hash || '#/'); addEventListener('hashchange', on); return () => removeEventListener('hashchange', on); }, []);
  return hash;
}

export function App() {
  const doc = useStore(s => s.doc), error = useStore(s => s.error), view = useStore(s => s.view);
  const undo = useStore(s => s.undo), redoCount = useStore(s => s.redo.length), toast = useStore(s => s.toast), selected = useStore(s => s.selected), base = useStore(s => s.base);
  const [manifest, setManifest] = useState<Manifest>({});
  const [flyout, setFlyout] = useState(false);
  const [changes, setChanges] = useState(false);
  const [creating, setCreating] = useState<string | null | undefined>(undefined);
  const [panel, setPanel] = useState<'outline' | 'props' | null>(null);
  const [q, setQ] = useState('');
  const hash = useHash();
  const flyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    Promise.all(PROJECT_FILES.map(f => fetch(PROJECT_URL + f, { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r.text(); })))
      .then(texts => store.load(fromFiles(Object.fromEntries(PROJECT_FILES.map((f, i) => [f, texts[i]])))))
      .catch(e => store.fail('Nie udało się wczytać projektu: ' + (e as Error).message));
    fetch(PROJECT_URL + '_manifest.yaml', { cache: 'no-store' }).then(r => (r.ok ? r.text() : '')).then(t => { if (t) setManifest(((yaml.load(t) as { sources?: Manifest }) ?? {}).sources ?? {}); }).catch(() => undefined);
    blobs.load();
    const keys = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, select');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); if (e.shiftKey) store.redoLast(); else store.undoLast(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); store.redoLast(); return; }
      if (typing) return;
      if (e.key === 'Escape') store.select(null);
      const s = store.get();
      const id = location.hash.startsWith('#/item/') ? decodeURIComponent(location.hash.slice(7)) : '';
      if (!s.doc || !s.selected || !e.key.startsWith('Arrow') || s.doc.items.find(i => i.id === id)?.type !== 'floorplan') return;
      const step = e.shiftKey ? 1 : 10, w = wallById(s.doc, s.selected), o = s.doc.openings.find(x => x.id === s.selected);
      const axis = w ? (w.axis === 'x' ? 'y' : 'x') : o ? (o.axis ?? wallById(s.doc, o.host)!.axis) : null;
      const dir = ({ ArrowLeft: ['x', -1], ArrowRight: ['x', 1], ArrowUp: ['y', -1], ArrowDown: ['y', 1] } as Record<string, ['x' | 'y', number]>)[e.key];
      if (!axis || !dir || dir[0] !== axis) return;
      e.preventDefault();
      const cmd = moveCommandFor(s.doc, s.selected, dir[1] * step);
      if (cmd) store.request(cmd);
    };
    addEventListener('keydown', keys);
    return () => removeEventListener('keydown', keys);
  }, []);
  useEffect(() => { setFlyout(false); setPanel(null); setQ(''); }, [hash]);
  useEffect(() => {
    if (!flyout) return;
    const close = (e: MouseEvent) => { if (!flyRef.current?.contains(e.target as Node)) setFlyout(false); };
    addEventListener('mousedown', close); return () => removeEventListener('mousedown', close);
  }, [flyout]);
  useEffect(() => { if (selected && matchMedia('(max-width: 767px)').matches && hash.startsWith('#/item/')) setPanel('props'); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (toast) { const t = setTimeout(() => store.toast(null), 6000); return () => clearTimeout(t); } }, [toast]);

  const route = useMemo(() => {
    const [path, query = ''] = hash.slice(1).split('?');
    const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
    return { parts, query: new URLSearchParams(query) };
  }, [hash]);
  const itemId = route.parts[0] === 'item' ? route.parts[1] : null;
  const item = itemId && doc ? doc.items.find(i => i.id === itemId) : undefined;
  const wsOpen = route.parts[0] === 'ws' ? route.parts[1] : item?.workspace;
  useEffect(() => { if (wsOpen) try { localStorage.setItem(LAST_WS, wsOpen); } catch { /* */ } }, [wsOpen]);
  useEffect(() => { if (item) touchRecent(item.id); }, [item?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <div className="fatal">{error}</div>;
  if (!doc || !base) return <div className="fatal">Wczytuję projekt…</div>;

  let lastWs: string | null = null;
  try { lastWs = localStorage.getItem(LAST_WS); } catch { /* */ }
  const current = doc.workspaces.find(w => w.id === (wsOpen ?? lastWs)) ?? doc.workspaces[0];
  const results = q.trim() ? doc.items.filter(i => i.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8) : [];

  let content: JSX.Element;
  let editor = false;
  const sec = route.parts[0] ?? '';
  if (sec === '' || sec === 'create') content = <Home doc={doc} manifest={manifest} onNew={ws => setCreating(ws ?? current.id)} />;
  else if (sec === 'browse') content = <Browse doc={doc} manifest={manifest} />;
  else if (sec === 'projects') content = <Projects doc={doc} manifest={manifest} wantNew={route.query.has('new')} />;
  else if (sec === 'ws') content = <ProjectPage key={route.parts[1]} doc={doc} manifest={manifest} wsId={route.parts[1]} view={route.parts[2] === 'links' ? 'links' : 'list'} focus={route.query.get('focus') ?? undefined} />;
  else if (sec === 'item' && !item) content = <div className="page"><div className="card empty"><p>Nie ma takiego elementu – mógł zostać usunięty.</p><button className="btn" onClick={() => go('#/ws/' + current.id)}>Wróć do projektu</button></div></div>;
  else if (item) {
    const head = (extra?: React.ReactNode) => <ItemHeader doc={doc} manifest={manifest} item={item}>{extra}</ItemHeader>;
    if (item.planned) content = <>{head()}<PlannedEditor doc={doc} item={item} /></>;
    else if (item.type === 'documents') content = <>{head()}<DocumentsEditor item={item} manifest={manifest} /></>;
    else if (item.type === 'survey') content = <>{head()}<SurveyEditor doc={doc} item={item} manifest={manifest} /></>;
    else if (item.type === 'schedule') content = <>{head()}<ScheduleEditor doc={doc} /></>;
    else if (item.type === 'room') content = <>{head()}<RoomEditor doc={doc} item={item} /></>;
    else if (item.type === 'floorplan' || item.type === 'model') {
      editor = true;
      const views: [ViewMode, string][] = [['plan', '2D'], ['split', '2D + 3D'], ['3d', '3D']];
      const mode: ViewMode = item.type === 'model' ? '3d' : view;
      content = (
        <>
          {head(<>
            {item.type === 'floorplan' && <nav className="seg2" aria-label="Widok">{views.map(([k, l]) => <button key={k} className={view === k ? 'on' : ''} onClick={() => store.setView(k)}>{l}</button>)}</nav>}
            <button className="btn mobile-only" onClick={() => setPanel(panel === 'outline' ? null : 'outline')}>Elementy</button>
            <button className="btn mobile-only" onClick={() => setPanel(panel === 'props' ? null : 'props')}>Właściwości</button>
          </>)}
          <div className={`editor view-${mode}`}>
            <aside className={`ed-left ${panel === 'outline' ? 'open' : ''}`}><Outline doc={doc} /></aside>
            <div className="ed-views">
              {mode !== '3d' && <section className="pane plan-pane"><Plan doc={doc} /><DimensionBox doc={doc} /></section>}
              {mode !== 'plan' && <section className="pane"><Scene3D doc={doc} /></section>}
            </div>
            <aside className={`ed-right ${panel === 'props' ? 'open' : ''}`}><button className="close mobile-only" onClick={() => setPanel(null)} aria-label="Zamknij">✕</button><Inspector doc={doc} /></aside>
          </div>
          <Bottom doc={doc} />
        </>);
    } else content = <>{head()}<PlannedEditor doc={doc} item={item} /></>;
  } else content = <div className="page"><p className="muted">Nie ma takiej strony.</p></div>;

  const railItem = (href: string, label: string, icon: string, active: boolean, onClick?: () => void) =>
    onClick ? <button className={'rail-item' + (active ? ' on' : '')} onClick={onClick} aria-expanded={active}><Icon d={icon} size={20} /><span>{label}</span></button>
      : <a href={href} className={'rail-item' + (active ? ' on' : '')} aria-current={active ? 'page' : undefined}><Icon d={icon} size={20} /><span>{label}</span></a>;

  return (
    <div className={'shell' + (editor ? ' is-editor' : '')}>
      <header className="topbar">
        <a href="#/" className="brand" aria-label="my-house – strona główna"><Icon d={I.home} />my-house</a>
        <div className="global-search">
          <label className="search-box"><Icon d={I.search} /><input placeholder="Szukaj elementów we wszystkich projektach" value={q} onChange={e => setQ(e.target.value)} aria-label="Szukaj" /></label>
          {results.length > 0 && <div className="menu results" role="listbox">{results.map(i => (
            <button key={i.id} role="option" aria-selected="false" onClick={() => go('#/item/' + i.id)}><TypeIcon item={i} size={16} /><span className="grow">{i.name}</span><span className="meta">{TYPES[i.type].label} · {doc.workspaces.find(w => w.id === i.workspace)?.name}</span></button>))}</div>}
        </div>
        <span className="grow" />
        <button className="icon-btn" title="Cofnij (Ctrl+Z)" aria-label="Cofnij" onClick={() => store.undoLast()} disabled={!undo.length}><Icon d={I.undo} /></button>
        <button className="icon-btn" title="Ponów (Ctrl+Shift+Z)" aria-label="Ponów" onClick={() => store.redoLast()} disabled={!redoCount}><Icon d={I.redo} /></button>
        <button className={'btn changes-btn' + (undo.length ? ' has' : '')} onClick={() => setChanges(!changes)} aria-expanded={changes}>
          {undo.length ? <><span className="pdot" aria-hidden="true" />Zmiany ({undo.length})</> : 'Zmiany'}</button>
      </header>

      <nav className="rail" aria-label="Nawigacja">
        {railItem('#/', 'Strona główna', I.home, sec === '')}
        {railItem('', 'Utwórz', I.create, creating !== undefined, () => setCreating(current.id))}
        {railItem('#/browse', 'Przeglądaj', I.browse, sec === 'browse')}
        <div className="rail-fly" ref={flyRef}>
          {railItem('', 'Projekty', I.projects, flyout || sec === 'projects', () => setFlyout(!flyout))}
          {flyout && (
            <div className="flyout" role="menu">
              <div className="caps">Projekty</div>
              {doc.workspaces.map(w => <a key={w.id} href={'#/ws/' + w.id} role="menuitem" className={w.id === wsOpen ? 'on' : ''}><span className="ws-mark sm">{w.name.slice(0, 2).toUpperCase()}</span>{w.name}</a>)}
              <hr /><a href="#/projects?new" role="menuitem">+ Nowy projekt</a><a href="#/projects" role="menuitem">Wszystkie projekty</a>
            </div>)}
        </div>
        <span className="rail-sep" aria-hidden="true" />
        <a href={'#/ws/' + current.id} className={'rail-item ws' + (wsOpen === current.id ? ' on' : '')} title={current.name}>
          <span className="ws-mark sm">{current.name.slice(0, 2).toUpperCase()}</span><span>{current.name.split(/[–-]/)[0].trim()}</span></a>
        <a href="../" className="rail-item legacy" title="Dotychczasowy portal"><Icon d="M14 3h7v7M10 14 21 3M19 14v7H3V5h7" size={18} /><span>Portal</span></a>
      </nav>

      <main className="content">{content}</main>

      {changes && (
        <aside className="drawer" aria-label="Zmiany">
          <header className="dialog-head"><h2>Zmiany w tej przeglądarce</h2><button className="icon-btn" aria-label="Zamknij" onClick={() => setChanges(false)}><Icon d={I.close} /></button></header>
          <div className="drawer-body">
            <p className="muted">Każda zmiana jest szkicem w tej przeglądarce. „Zapisz jako PR” tworzy jeden commit z plikami projektu i przesłanymi plikami; po zmergowaniu trafia do projektu.</p>
            <History base={base} doc={doc} />
          </div>
        </aside>)}
      {creating !== undefined && <NewItemDialog doc={doc} manifest={manifest} workspace={creating ?? current.id} onClose={() => setCreating(undefined)} />}
      {toast && <div className="toast" onClick={() => store.toast(null)}>{toast}</div>}
    </div>);
}
