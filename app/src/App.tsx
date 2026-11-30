// Powłoka platformy: pasek górny, nawigacja obszaru roboczego (warstwy i elementy), treść elementu.
import { useEffect, useMemo, useState } from 'react';
import yaml from 'js-yaml';
import { fromFiles, PROJECT_FILES } from './doc/yaml';
import { wallById } from './doc/derive';
import { store, useStore, type ViewMode } from './doc/store';
import { freshness, LAYERS, type Freshness, type Manifest } from './doc/workspace';
import { Plan, moveCommandFor } from './ui/Plan';
import { Scene3D } from './ui/Scene3D';
import { DimensionBox, Inspector, Outline } from './ui/Panels';
import { Bottom } from './ui/Bottom';
import { FRESH, ItemHeader, Lineage, PlannedView, SemanticView, SourceView, SpecView, WorkspaceHome } from './ui/Workspace';

const PROJECT_URL = `${import.meta.env.BASE_URL}project/`;

function useHash() {
  const [hash, setHash] = useState(location.hash || '#/');
  useEffect(() => { const on = () => setHash(location.hash || '#/'); addEventListener('hashchange', on); return () => removeEventListener('hashchange', on); }, []);
  return hash;
}

function Icon({ d }: { d: string }) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
}

export function App() {
  const doc = useStore(s => s.doc), error = useStore(s => s.error), view = useStore(s => s.view);
  const undo = useStore(s => s.undo), redoCount = useStore(s => s.redo.length), toast = useStore(s => s.toast), selected = useStore(s => s.selected);
  const [manifest, setManifest] = useState<Manifest>({});
  const [nav, setNav] = useState(false);
  const [panel, setPanel] = useState<'outline' | 'props' | null>(null);
  const hash = useHash();

  useEffect(() => {
    Promise.all(PROJECT_FILES.map(f => fetch(PROJECT_URL + f, { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r.text(); })))
      .then(texts => store.load(fromFiles(Object.fromEntries(PROJECT_FILES.map((f, i) => [f, texts[i]])))))
      .catch(e => store.fail('Nie udało się wczytać projektu: ' + (e as Error).message));
    fetch(PROJECT_URL + '_manifest.yaml', { cache: 'no-store' }).then(r => (r.ok ? r.text() : '')).then(t => { if (t) setManifest(((yaml.load(t) as { sources?: Manifest }) ?? {}).sources ?? {}); }).catch(() => undefined);
    const keys = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) store.redoLast(); else store.undoLast(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); store.redoLast(); return; }
      if (typing) return;
      if (e.key === 'Escape') store.select(null);
      const s = store.get();
      if (!s.doc || !s.selected || !e.key.startsWith('Arrow') || !location.hash.startsWith('#/item/plan')) return;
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
  useEffect(() => { setNav(false); }, [hash]);
  useEffect(() => { if (selected && matchMedia('(max-width: 767px)').matches && hash.startsWith('#/item/')) setPanel('props'); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (toast) { const t = setTimeout(() => store.toast(null), 6000); return () => clearTimeout(t); } }, [toast]);
  const f = useMemo(() => (doc ? freshness(doc, manifest) : new Map<string, Freshness>()), [doc, manifest]);

  if (error) return <div className="fatal">{error}</div>;
  if (!doc) return <div className="fatal">Wczytuję projekt…</div>;

  const itemId = hash.startsWith('#/item/') ? decodeURIComponent(hash.slice(7)) : null;
  const item = itemId ? doc.items.find(i => i.id === itemId) : undefined;
  const editor = item && (item.type === 'plan2d' || item.type === 'model3d') && !item.planned;

  let content: JSX.Element;
  if (hash === '#/lineage') content = <Lineage doc={doc} manifest={manifest} />;
  else if (!item) content = <WorkspaceHome doc={doc} manifest={manifest} />;
  else if (item.planned) content = <><ItemHeader doc={doc} manifest={manifest} item={item} /><PlannedView item={item} /></>;
  else if (item.type === 'source') content = <><ItemHeader doc={doc} manifest={manifest} item={item} /><SourceView item={item} manifest={manifest} /></>;
  else if (item.type === 'spec') content = <><ItemHeader doc={doc} manifest={manifest} item={item} /><SpecView doc={doc} item={item} manifest={manifest} /></>;
  else if (item.type === 'semantic') content = <><ItemHeader doc={doc} manifest={manifest} item={item} /><SemanticView doc={doc} /></>;
  else {
    const views: [ViewMode, string][] = [['split', '2D+3D'], ['plan', '2D'], ['3d', '3D']];
    const mode: ViewMode = item.type === 'model3d' ? (view === 'plan' ? '3d' : view === 'split' ? '3d' : view) : view;
    content = (
      <>
        <ItemHeader doc={doc} manifest={manifest} item={item}>
          {item.type === 'plan2d' && <nav className="seg2" aria-label="Widok">{views.map(([k, l]) => <button key={k} className={view === k ? 'on' : ''} onClick={() => store.setView(k)}>{l}</button>)}</nav>}
          <button className="btn mobile-only" onClick={() => setPanel(panel === 'outline' ? null : 'outline')}>Elementy</button>
          <button className="btn mobile-only" onClick={() => setPanel(panel === 'props' ? null : 'props')}>Właściwości</button>
        </ItemHeader>
        <div className={`editor view-${mode}`}>
          <aside className={`ed-left ${panel === 'outline' ? 'open' : ''}`}><Outline doc={doc} /></aside>
          <div className="ed-views">
            {mode !== '3d' && <section className="pane plan-pane"><Plan doc={doc} /><DimensionBox doc={doc} /></section>}
            {mode !== 'plan' && <section className="pane"><Scene3D doc={doc} /></section>}
          </div>
          <aside className={`ed-right ${panel === 'props' ? 'open' : ''}`}><button className="close mobile-only" onClick={() => setPanel(null)} aria-label="Zamknij">✕</button><Inspector doc={doc} /></aside>
        </div>
      </>);
  }

  const navItem = (href: string, label: string, icon: string, active: boolean) =>
    <a href={href} className={'nav-item' + (active ? ' on' : '')}><Icon d={icon} />{label}</a>;
  return (
    <div className={'shell' + (editor ? ' is-editor' : '')}>
      <header className="topbar">
        <button className="icon-btn menu-btn" aria-label="Menu" aria-expanded={nav} onClick={() => setNav(!nav)}><Icon d="M4 7h16M4 12h16M4 17h16" /></button>
        <a href="#/" className="brand"><Icon d="M3 11 12 4l9 7M5 10v10h14V10M10 20v-6h4v6" />my-house</a>
        <span className="ws-name">{doc.project.name}</span>
        <span className="grow" />
        <button className="icon-btn" title="Cofnij (Ctrl+Z)" aria-label="Cofnij" onClick={() => store.undoLast()} disabled={!undo.length}><Icon d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" /></button>
        <button className="icon-btn" title="Ponów (Ctrl+Shift+Z)" aria-label="Ponów" onClick={() => store.redoLast()} disabled={!redoCount}><Icon d="m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" /></button>
        {undo.length > 0 && <button className="draft" onClick={() => store.setBottom('history')} title="Zmiany w szkicu tej przeglądarki – zapisz jako PR">● {undo.length} niezapisane</button>}
      </header>
      <nav className={'sidebar' + (nav ? ' open' : '')} aria-label="Obszar roboczy">
        {navItem('#/', 'Elementy', 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', hash === '#/' || hash === '')}
        {navItem('#/lineage', 'Lineage', 'M3 9h5v6H3zM16 4h5v6h-5zM16 14h5v6h-5zM8 12h4m0 0V7h4m-4 5v5h4', hash === '#/lineage')}
        {LAYERS.map(l => {
          const items = doc.items.filter(i => i.layer === l.id);
          if (!items.length) return null;
          return (
            <div key={l.id} className="nav-group">
              <div className="caps">{l.short}</div>
              {items.map(i => (
                <a key={i.id} href={'#/item/' + i.id} className={'nav-item sub' + (itemId === i.id ? ' on' : '') + (i.planned ? ' planned' : '')}>
                  <span className={'ndot ' + FRESH[f.get(i.id) ?? 'fresh'].cls} aria-hidden="true" />{i.name}
                </a>))}
            </div>);
        })}
        <a href="../" className="nav-item legacy-link">Dotychczasowy portal</a>
      </nav>
      {nav && <div className="scrim" onClick={() => setNav(false)} />}
      <main className="content">{content}</main>
      <Bottom doc={doc} />
      {toast && <div className="toast" onClick={() => store.toast(null)}>{toast}</div>}
    </div>);
}
